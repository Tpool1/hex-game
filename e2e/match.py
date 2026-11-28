"""Play a full match against the real app. Start the server with npm start first."""

import argparse
from collections import Counter
import re
import shutil

from playwright.sync_api import expect, sync_playwright


SAVE_KEY = "brinewick.game.v1"
CARD_NAMES = {"knight": "Knight", "roads": "Road Building", "plenty": "Invention", "monopoly": "Monopoly"}

# Only the private copy parsed here is used for planning. Every actual game change
# goes through a browser control or the running application's own bot scheduler.
READ_DECISION = """async key => {
  const saved = JSON.parse(localStorage.getItem(key));
  const {actor, score} = await import('./src/engine.js');
  const {stepBot} = await import('./src/ai.js');
  const {phase, turn, round, winner} = saved;
  const names = saved.players.map(p => p.name);
  const scores = saved.players.map(p => score(saved, p.id));
  const human = actor(saved) === 0;
  return {phase, turn, round, winner, names, scores, human,
    action: human && phase !== 'finished' ? stepBot(saved) : null};
}"""


def button(page, name, *, prefix=False):
    scope = page.locator('#dialog[open]') if page.locator('#dialog[open]').count() else page
    if prefix:
        return scope.get_by_role("button", name=re.compile("^" + re.escape(name), re.I))
    return scope.get_by_role("button", name=name, exact=True)


def choose_quantities(page, label, counts):
    for resource, count in counts.items():
        control = button(page, f"Add one {resource.title()} to {label}", prefix=True)
        for _ in range(count):
            control.click()


def perform(page, decision):
    action, phase = decision["action"], decision["phase"]
    kind = action["type"]
    if kind in ("roll", "end"):
        page.locator("#turn-button").click()
        if kind == "roll":
            page.clock.fast_forward(350)
    elif kind in ("road", "settlement", "city", "robber"):
        if phase == "main":
            page.locator("#build").click()
            button(page, kind.title(), prefix=True).click()
        mode = {"road": "edge", "settlement": "vertex", "city": "vertex", "robber": "tile"}[kind]
        target = page.locator(f'[data-board-type="{mode}"][data-board-id="{action["id"]}"]')
        if page.evaluate('navigator.maxTouchPoints > 0'):
            target.tap()
        else:
            target.click()
    elif kind == "steal":
        button(page, decision["names"][action["id"]], prefix=True).click()
    elif kind == "skipRoads":
        button(page, "Finish road building").click()
    elif kind == "discard":
        choose_quantities(page, "Choose ", action["cards"])
        button(page, "Discard cards", prefix=True).click()
    elif kind == "respond":
        button(page, "Accept trade" if action["accept"] else "Decline").click()
    elif kind == "bankTrade":
        page.locator("#trade").click()
        button(page, "Give " + action["give"].title()).click()
        button(page, "Receive " + action["get"].title()).click()
        page.locator("#dialog .action-primary").click()
    elif kind == "offer":
        page.locator("#trade").click()
        button(page, "Players").click()
        page.get_by_label("Trade with").select_option(str(action["to"]))
        choose_quantities(page, "You give", action["give"])
        choose_quantities(page, "You request", action["get"])
        button(page, "Send offer").click()
    elif kind == "buyDev":
        page.locator("#develop").click()
        button(page, "Draw a card", prefix=True).click()
    elif kind == "playDev":
        card = action["card"]
        page.locator("#develop").click()
        button(page, CARD_NAMES[card], prefix=True).click()
        if card == "plenty":
            choose_quantities(page, "Choose resources", Counter(action["resources"]))
            button(page, "Collect resources", prefix=True).click()
        elif card == "monopoly":
            button(page, action["resources"][0].title(), prefix=True).click()
    else:
        raise AssertionError(f"Unhandled human action {action}")


def visible_table(page):
    return page.evaluate("""() => {
      const fields = ['#turn-title', '#turn-number', '#round', '#players', '#hand', '#log'];
      const board = document.querySelector('#board svg.island-map-scene');
      return {
        labels: fields.map(selector => document.querySelector(selector).innerText),
        boardMode: board.dataset.mode,
        targets: [...board.querySelectorAll('[data-board-id]')].map(el => el.getAttribute('aria-label')),
        pieces: [...board.querySelectorAll('.island-map-piece')].map(el => el.outerHTML),
      };
    }""")


def verify_refresh(page):
    before = page.evaluate("k => localStorage.getItem(k)", SAVE_KEY)
    display = visible_table(page)
    page.reload()
    page.locator("#board svg.island-map-scene").wait_for()
    assert page.evaluate("k => localStorage.getItem(k)", SAVE_KEY) == before, "Saved state changed on refresh"
    assert len(display["pieces"]) >= 17, "Expected visible roads, buildings and robber"
    assert visible_table(page) == display, "Displayed board, hand, turn or standings changed on refresh"


def play(page, url, seed, manual):
    errors = []
    ad_requests = []

    def intercept_ad(route):
        ad_requests.append(route.request.url)
        route.abort()

    # Exercise the launch gate without contacting a publisher or creating impressions.
    page.route('https://pagead2.googlesyndication.com/**', intercept_ad)
    page.on("pageerror", lambda exc: errors.append(str(exc)))
    # Control initial entropy without changing game state or dice generation.
    page.add_init_script(f"""
      if (location.protocol.startsWith('http') && !localStorage.getItem('{SAVE_KEY}')) {{
        const nativeRandom = Math.random;
        let remainingStarts = {2 if manual else 1};
        Math.random = () => {{
          if (--remainingStarts === 0) Math.random = nativeRandom;
          return {seed & 0xffffffff} / 4294967296;
        }};
      }}
    """)
    page.clock.install()
    page.goto(url)
    page.locator("#board svg.island-map-scene").wait_for()
    page.wait_for_function("k => !!localStorage.getItem(k)", arg=SAVE_KEY)
    if manual:
        button(page, "New game").click()
        page.locator('input[name="setup"][value="manual"]').check()
        button(page, "Start match").click()
        assert page.evaluate("k => JSON.parse(localStorage.getItem(k)).phase", SAVE_KEY) == 'setupSettlement'
    counts = Counter()
    refresh_turn = None
    for _ in range(2000):
        decision = page.evaluate(READ_DECISION, SAVE_KEY)
        if decision["phase"] == "finished":
            break
        if not decision["human"]:
            # Fire native scheduled bot callbacks, bypassing their presentation delay.
            page.clock.fast_forward(1200)
            continue
        if refresh_turn is None and decision["turn"] >= 16 and decision["phase"] == "main":
            refresh_turn = decision["turn"]
            verify_refresh(page)
        before = page.evaluate("k => localStorage.getItem(k)", SAVE_KEY)
        try:
            perform(page, decision)
        except Exception as exc:
            raise AssertionError(f"UI action failed on turn {decision['turn']}: {decision['action']}") from exc
        after = page.evaluate("k => localStorage.getItem(k)", SAVE_KEY)
        assert before != after, f"No saved change after {decision['action']} on turn {decision['turn']}"
        counts[decision["action"].get("card", decision["action"]["type"])] += 1
    else:
        raise AssertionError("Game did not finish within the action limit")
    assert not errors, errors
    winner = decision["winner"]
    assert refresh_turn is not None and decision["scores"][winner] >= 10
    results = page.locator('#dialog[open]')
    expect(results).to_be_visible()
    expect(results).to_contain_text(f"{decision['scores'][winner]} victory points in round {decision['round']}")
    expect(page.locator('#turn-button')).to_have_text('Match results')
    assert not ad_requests, "Ad SDK loaded while the game was in progress"
    page.route('**/api/ads/config', lambda route: route.fulfill(
        json={'available': True, 'client': 'ca-pub-0000000000000000', 'slot': '0000000000'}
    ))
    results.get_by_role('link', name='Open match report').click()
    expect(page.get_by_role('table', name='Final standings')).to_be_visible()
    ad_button = page.get_by_role('button', name='Show advertisement')
    expect(ad_button).to_be_visible()
    assert not ad_requests, "Ad SDK loaded before opt-in"
    ad_button.click()
    expect(page.get_by_role('status')).to_contain_text('No advertisement available.')
    assert len(ad_requests) == 1
    assert not errors, errors
    print(f"Winner {decision['names'][winner]} · {decision['scores'][winner]} VP · "
          f"turn {decision['turn']} · round {decision['round']} · refreshed turn {refresh_turn}")
    print(f"{sum(counts.values())} human decisions through browser controls: {dict(counts)}")


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--url', default='http://localhost:5173/')
    parser.add_argument('--seed', type=int, default=7)
    parser.add_argument('--manual', action='store_true', help='Start a variable island and place initial settlements')
    parser.add_argument('--mobile', action='store_true', help='Use a Pixel 7 touch viewport')
    args = parser.parse_args()
    with sync_playwright() as pw:
        chromium = shutil.which('chromium') or shutil.which('google-chrome')
        browser = pw.chromium.launch(executable_path=chromium)
        device = pw.devices['Pixel 7'] if args.mobile else {'viewport': {'width': 1360, 'height': 900}}
        page = browser.new_page(**device, reduced_motion='reduce')
        page.set_default_timeout(5000)
        try:
            play(page, args.url, args.seed, args.manual)
        finally:
            browser.close()


if __name__ == '__main__':
    main()

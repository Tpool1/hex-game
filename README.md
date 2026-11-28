# Brinewick

Brinewick is a single-player browser strategy game. Settle a hex island, trade resources with three computer opponents, and build a network of roads and cities. Reach 10 victory points on your turn to win.

## Play locally

Use Node.js 20 or newer. From the repository root, run

```sh
npm start
```

Open [localhost:5173](http://localhost:5173). The game and server use native JavaScript and require no npm packages. Set `PORT` to change the listening port.

**Classic island** starts with settlements and roads already placed. Under **New game**, choose **Variable island** to play a shuffled map and place both settlements yourself. After rolling, use **Build**, **Trade**, or **Development**, then end your turn. The field guide includes placement rules, costs, port rates, and scoring.

The browser saves the match on this device. Reopen the same site in the same browser profile to resume. Clearing site storage removes the saved match and any locally stored cosmetic recovery credentials.

## Test and build

```sh
npm test
npm run build
```

The build creates a self-contained `dist/` directory with the game, its assets, and the Node server. To serve the artifact, run

```sh
cd dist
npm start
```

For the browser end-to-end test, leave a server running and run the following from the repository root in a second terminal. Use Python 3.10 or newer in a virtual environment.

```sh
python -m pip install playwright
python -m playwright install chromium
python e2e/match.py
```

Add `--mobile` to test a touch viewport, `--manual --seed 167` to play through manual settlement placement, or `--url https://your-game.example` to exercise a deployed instance. This test runs in an isolated browser profile.

## Deploy

On a Node web host, use `npm run build` as the build command and `node dist/server.js` as the start command. Route HTTPS traffic to the host-provided `PORT`. The server listens on all interfaces. Keep payment keys in the host’s secret store.

Alternatively, build and launch the container from the repository root.

```sh
docker build -t brinewick .
docker run --rm --name brinewick -p 5173:5173 -v brinewick-data:/data brinewick
```

This serves the game at [localhost:5173](http://localhost:5173). The container runs as the `node` user and stores any optional checkout records under `/data/checkout`. For checkout on a host with ephemeral storage, mount persistent storage there and use one app instance for that store.

| Setting | Purpose |
| --- | --- |
| `PORT` | HTTP listening port. Defaults to `5173`. |
| `PUBLIC_ORIGIN` | Player-facing origin for Stripe return URLs, such as `https://game.example.com`. Use the exact scheme, host, and port. Local development uses `http://localhost:5173` by default. |
| `STRIPE_SECRET_KEY` | Stripe sandbox secret starting with `sk_test_`. Enables the hosted test checkout. |
| `CHECKOUT_DATA_DIR` | Writable directory for device purchase records. Defaults to `.data/checkout` locally and `/data/checkout` in the container. |
| `CHECKOUT_SIGNING_SECRET` | Optional stable secret of at least 32 characters for signing ownership proofs. Use a host-managed secret. When omitted, the server uses the Stripe test key for signing. |
| `ADSENSE_CLIENT` | AdSense publisher ID in the form `ca-pub-` followed by 16 digits. Used with `ADSENSE_SLOT`. |
| `ADSENSE_SLOT` | Ten-digit ID of the manually placed display ad unit reserved for the match results. |

### Try the cosmetic checkout

Brinewick has one optional cosmetic, the **Dusk chart**. It changes the board’s appearance. Stripe Checkout runs in test mode and simulates a one-time US$2.99 purchase. The base game is fully playable with the payment settings empty.

1. In the Stripe Dashboard, open a sandbox or switch to test mode and obtain its secret API key. Supply `STRIPE_SECRET_KEY` to the server through your environment or secret manager. For a local server, set `PUBLIC_ORIGIN=http://localhost:5173`. Restart the server.
2. Open `/api/checkout/config` on the running host and check for `available: true` and `mode: "test"`. Open **Chart shop**, choose the Dusk chart, and follow the link to Stripe’s hosted checkout.
3. For a successful simulated payment, use Stripe’s test card `4242 4242 4242 4242`, a future expiration date, and any three-digit CVC. Return to the game to apply the cosmetic.
4. Return to the same browser profile and use **Chart shop → Restore purchase** to recover the cosmetic. The server verifies the payment status with Stripe. The browser keeps its device key and ownership proof, and the server keeps the pending purchase record so an interrupted return can be recovered.

The checkout uses Stripe’s hosted test page with server-side session verification and needs no webhook registration. [Stripe testing guide](https://docs.stripe.com/testing)

### Configure the post-match ad

Every finished match links to a separate report with final standings and awards. With ads configured, the player can select **Show advertisement** on that report to load one AdSense display unit. Gameplay never loads the ad SDK. Set both `ADSENSE_CLIENT` and `ADSENSE_SLOT` on the server and restart. Check `/api/ads/config` for `available: true`. The server also generates `/ads.txt` with your publisher ID for Google’s authorized sellers check. Leave the settings empty to keep ads off.

For a public rollout, add the game’s domain to AdSense, complete site approval, and create a manually placed display unit. Leave Auto ads disabled for the domain to preserve the post-match placement. Configure the privacy disclosures and certified consent platform that Google requires for the regions you serve before enabling inventory. The game’s opt-in controls when it requests the unit. Serving and fill depend on Google’s eligibility checks. Ad settings and the optional cosmetic checkout are independent. [AdSense site approval](https://support.google.com/adsense/answer/12169212) · [Consent requirements](https://support.google.com/adsense/answer/13554116)

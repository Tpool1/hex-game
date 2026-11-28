const chapters = [
  {
    id: 'turn', name: 'Your turn',
    intro: 'In Brinewick, the first settler to reach 10 victory points on their own turn wins. Everyone collects resources when the dice roll, so watch the island even between your turns.',
    sections: [
      ['Roll', 'Roll both dice. Each matching hex supplies the settlements and cities around it, unless the robber occupies it. A 7 activates the robber.'],
      ['Trade and build', 'After the roll, you can trade, build, or buy a development card in any order. When placing a piece, choose one of the highlighted spaces on the island.'],
      ['Pass the dice', 'Select End turn when you have finished. The other three seats take their turns automatically. You may still need to discard cards or answer a trade offer.']
    ]
  },
  {
    id: 'setup', name: 'Starting out',
    intro: 'Each player starts with two settlements and two roads. Classic island places these for you.',
    sections: [
      ['Place settlements', 'Choose New game → Variable island to place your own pieces. Pick an empty intersection, then place a road next to that settlement. Leave at least one empty intersection between buildings.'],
      ['Reverse the order', 'After every player has placed once, the last player places a second time. Play works back to the first player, who then takes the first turn.'],
      ['Collect your opening hand', 'Each productive hex touching your second settlement gives you one of its resources. Look for a mix of resources and numbers when picking a site.']
    ]
  },
  {
    id: 'resources', name: 'Land & resources',
    intro: 'A settlement earns one resource from each adjacent hex that produces. A city earns two. The dots on a number token show how many ways the dice can roll that total.',
    table: {head: ['Terrain', 'Produces'], rows: [['Forest', 'Lumber'], ['Hills', 'Brick'], ['Pasture', 'Wool'], ['Fields', 'Grain'], ['Mountains', 'Ore'], ['Desert', 'No resource']]},
    sections: [['Supply shortages', 'When the bank lacks enough of one resource to pay everyone owed, that resource stays in the bank. A sole recipient takes whatever remains.']]
  },
  {
    id: 'build', name: 'Building costs',
    intro: 'Pay the bank to build during your action phase. Each player has 15 roads, 5 settlements, and 4 cities.',
    table: {head: ['Build', 'Cost'], rows: [['Road', '1 lumber + 1 brick'], ['Settlement', '1 lumber + 1 brick + 1 grain + 1 wool'], ['City', '2 grain + 3 ore'], ['Development card', '1 grain + 1 wool + 1 ore']]},
    sections: [
      ['Roads and settlements', 'Extend a road from your own road or building along an empty edge. A rival building blocks passage. Place a settlement on your road at least two edges from every other building.'],
      ['Cities', 'Upgrade one of your settlements to a city. The settlement piece returns to your supply for later use.']
    ]
  },
  {
    id: 'trade', name: 'Trades & ports',
    intro: 'Open Trade after rolling. You can exchange resources with the bank or offer a deal to another player.',
    table: {head: ['Bank rate', 'What to give for 1 resource'], rows: [['Standard 4:1', '4 identical resources'], ['General port 3:1', '3 identical resources'], ['Special port 2:1', '2 of the resource pictured at the port']]},
    sections: [
      ['Using a port', 'Own a settlement or city at either end of the port to use its rate. Choose a different resource to receive from the bank.'],
      ['Player offers', 'Choose a partner, the resources you offer, and what you want in exchange. Both players must give something, and a resource can appear on only one side of a trade. All trades involve the player taking the turn.']
    ]
  },
  {
    id: 'robber', name: 'The robber',
    intro: 'The robber starts in the desert. While it occupies a hex, that hex cannot produce resources.',
    sections: [
      ['A roll of 7', 'Production pauses. Everyone holding eight or more resource cards discards half of those cards, rounded down. For example, a hand of nine gives up four. Development cards are safe.'],
      ['Move and steal', 'The player who rolled chooses a different hex. If any opponents with resource cards have a building there, choose one of them and take one random resource.'],
      ['Playing a Knight', 'A Knight also moves the robber and lets you steal. Other players keep their hands when a Knight is played, regardless of hand size.']
    ]
  },
  {
    id: 'develop', name: 'Development cards',
    intro: 'Play one action card per turn, before rolling or after resolving the roll. A newly bought action card becomes available on your next turn.',
    sections: [
      ['Knight', 'Move the robber, steal from an adjacent opponent if possible, and add one played Knight toward Largest Army.'],
      ['Road Building', 'Place up to two roads without spending resources. The usual connection and piece limits apply.'],
      ['Invention / Year of Plenty', 'Take two available resources from the bank. You may choose the same kind twice.'],
      ['Monopoly', 'Name one resource. Every opponent gives you all the cards they hold of that kind.'],
      ['Victory Point', 'Each of these hidden cards adds one point. You can win with a card bought this turn.']
    ]
  },
  {
    id: 'score', name: 'Victory & awards',
    intro: 'You win immediately if your total reaches 10 or more on your own turn. Your total includes any hidden victory point cards.',
    table: {head: ['Holding', 'Victory points'], rows: [['Settlement', '1 each'], ['City', '2 each'], ['Victory Point card', '1 each'], ['Longest Route or Largest Army', '2 per award']]},
    sections: [
      ['Longest Route (Longest Road)', 'Build a continuous route at least five roads long. Count each road once along a single path. Another player must exceed your length to take the award. An opposing settlement can split a route.'],
      ['Largest Army', 'Play three Knights to claim it first. Another player must play more Knights than the current holder to take it.']
    ]
  }
];

const aliases = {
  basics: 'turn', play: 'turn', building: 'build', trading: 'trade',
  development: 'develop', cards: 'develop', awards: 'score', victory: 'score'
};

function element(tag, className, content) {
  const node = document.createElement(tag);
  if (className) node.className = className;
  if (content) node.textContent = content;
  return node;
}

function referenceTable({head, rows}) {
  const table = element('table', 'guide-table');
  const header = table.createTHead().insertRow();
  for (const label of head) {
    const cell = element('th', '', label);
    cell.scope = 'col';
    header.append(cell);
  }
  const body = table.createTBody();
  for (const [label, detail] of rows) {
    const row = body.insertRow();
    const title = element('th', '', label);
    title.scope = 'row';
    row.append(title, element('td', '', detail));
  }
  return table;
}

export function createGuide({start = 'turn'} = {}) {
  const guide = element('div', 'field-guide');
  const navigation = element('nav', 'guide-contents');
  navigation.setAttribute('aria-label', 'Field guide topics');
  const page = element('article', 'guide-page');
  page.setAttribute('aria-live', 'polite');
  const contents = new Map();

  function read(chapter) {
    for (const [id, button] of contents) {
      if (id === chapter.id) button.setAttribute('aria-current', 'page');
      else button.removeAttribute('aria-current');
    }
    page.replaceChildren(element('h3', 'guide-title', chapter.name), element('p', 'guide-intro', chapter.intro));
    if (chapter.table) page.append(referenceTable(chapter.table));
    const entries = element('dl', 'guide-entries');
    for (const [label, copy] of chapter.sections) {
      entries.append(element('dt', '', label), element('dd', '', copy));
    }
    page.append(entries);
  }

  for (const chapter of chapters) {
    const button = element('button', 'guide-chapter', chapter.name);
    button.type = 'button';
    button.addEventListener('click', () => read(chapter));
    contents.set(chapter.id, button);
    navigation.append(button);
  }
  guide.append(navigation, page);
  read(chapters.find(chapter => chapter.id === (aliases[start] || start)) || chapters[0]);
  return guide;
}

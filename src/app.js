import { createGame, act, actor, score, RESOURCES, tradeRate, longestRoad } from './engine.js';
import { stepBot } from './ai.js';
import { renderBoard } from './board.js';
import { createActions } from './actions.js';
import { createGuide } from './guide.js';
import { initExtras } from './extras.js';
import { icon } from './icons.js';

const $ = selector => document.querySelector(selector);
const SAVE_KEY = 'brinewick.game.v1';
const SOUND_KEY = 'brinewick.sound';
const RESOURCE = {
  lumber: ['Lumber', 'Forest', 'forest'],
  brick: ['Brick', 'Hills', 'hills'],
  wool: ['Wool', 'Pasture', 'pasture'],
  grain: ['Grain', 'Fields', 'fields'],
  ore: ['Ore', 'Mountains', 'mountains'],
  desert: ['No resource', 'Desert', 'desert']
};
const SIGILS = ['ship','anchor','mountain','tree'];
const LOG_ICONS = { setup:'settlement', build:'build', roll:'dice', production:'inventory', trade:'trade', dev:'develop', robber:'knight', discard:'cards', award:'award', win:'flag' };
const total = cards => Object.values(cards).reduce((sum, n) => sum + n, 0);
const pad = n => String(n).padStart(2, '0');
function element(tag, className, text) {
  const node = document.createElement(tag);
  if (className) node.className = className;
  if (text !== undefined) node.textContent = text;
  return node;
}
function control(label, fn, className = 'button') {
  const b = element('button', className, label);
  b.type = 'button';
  b.addEventListener('click', fn);
  return b;
}
function readStorage(key) {
  try { return localStorage.getItem(key); } catch { return null; }
}
function decodeGame(raw) {
  try {
    const s = JSON.parse(raw);
    if (s?.version !== 1 || s.players?.length !== 4 || s.board?.tiles?.length !== 19 ||
      s.buildings?.length !== 54 || s.roads?.length !== 72 || !Array.isArray(s.log) || !Array.isArray(s.deck) ||
      !s.players.every(p => p.resources && Array.isArray(p.dev)) || !s.players[s.current] ||
      !['setupSettlement','setupRoad','roll','main','discard','robber','steal','tradeResponse','freeRoads','finished'].includes(s.phase)) return null;
    return s;
  } catch { return null; }
}
let lastSave = readStorage(SAVE_KEY);
let state = decodeGame(lastSave) || createGame();
let target = null, zoom = 1, timer = null, rolling = false, locked = false, noticeTimer = null;
let soundEnabled = readStorage(SOUND_KEY) === 'on';
let audioContext;
const dialog = $('#dialog');
const board = $('#board');
const actions = createActions({ getState: () => state, dispatch, selectBoard, openModal, closeModal, notify });
const extras = initExtras({ openModal, closeModal, notify, isPostgame: () => state.phase === 'finished' });

function save() {
  lastSave = JSON.stringify(state);
  try {
    localStorage.setItem(SAVE_KEY, lastSave);
    $('#save-status').textContent = 'Game saved on this device';
  } catch {
    $('#save-status').textContent = 'Storage unavailable · Keep this tab open to play';
  }
}
function notify(text) {
  const notice = $('#notice');
  notice.textContent = text;
  notice.classList.add('show');
  clearTimeout(noticeTimer);
  noticeTimer = setTimeout(() => notice.classList.remove('show'), 2900);
}
function openModal({ title, body, eyebrow = '', mandatory = false }) {
  clearTimeout(timer);
  locked = mandatory;
  $('#dialog-title').textContent = title;
  $('#dialog-eyebrow').textContent = eyebrow;
  $('#dialog-close').hidden = mandatory;
  $('#dialog-body').replaceChildren(body);
  dialog.classList.toggle('guide-dialog', body.classList.contains('field-guide'));
  if (!dialog.open) dialog.showModal();
}
function closeModal() {
  if (dialog.open) dialog.close();
  $('#dialog-body').replaceChildren();
  locked = false;
  scheduleBot();
}
function dismiss() {
  if (!locked) closeModal();
}
dialog.addEventListener('cancel', event => { event.preventDefault(); dismiss(); });
dialog.addEventListener('click', event => {
  if (event.target !== dialog) return;
  const r = dialog.getBoundingClientRect();
  if (event.clientX < r.left || event.clientX > r.right || event.clientY < r.top || event.clientY > r.bottom) dismiss();
});
$('#dialog-close').addEventListener('click', dismiss);

function tone(pitch = 310, duration = .07) {
  if (!soundEnabled) return;
  try {
    audioContext ||= new AudioContext();
    void audioContext.resume().catch(() => {});
    const osc = audioContext.createOscillator(), gain = audioContext.createGain();
    osc.type = 'sine';
    osc.frequency.setValueAtTime(pitch, audioContext.currentTime);
    gain.gain.setValueAtTime(.055, audioContext.currentTime);
    gain.gain.exponentialRampToValueAtTime(.001, audioContext.currentTime + duration);
    osc.connect(gain).connect(audioContext.destination);
    osc.start();
    osc.stop(audioContext.currentTime + duration);
  } catch { /* The table remains playable on devices without Web Audio. */ }
}
function drawSound() {
  const btn = $('#sound');
  btn.innerHTML = icon(soundEnabled ? 'sound' : 'muted', 18);
  btn.title = btn.ariaLabel = soundEnabled ? 'Mute game sound' : 'Enable game sound';
  btn.setAttribute('aria-pressed', String(soundEnabled));
}
$('#sound').onclick = () => {
  soundEnabled = !soundEnabled;
  try { localStorage.setItem(SOUND_KEY, soundEnabled ? 'on' : 'off'); } catch {}
  drawSound();
  tone(392);
};

function selectBoard(next) {
  target = next;
  paintMap();
}
function paintMap() {
  renderBoard(board, state, { mode: target?.mode || 'inspect', targets: target?.targets || [], zoom,
    onSelect: (id, type) => {
      if (target) target.onSelect(id);
      else if (type === 'tile') inspectTile(id);
    }
  });
  const prompt = $('#board-prompt');
  prompt.hidden = !target;
  prompt.replaceChildren();
  $('.map-coordinates').hidden = !!target;
  if (target) {
    prompt.append(document.createTextNode(target.prompt));
    if (!target.mandatory) prompt.append(control('Cancel', () => selectBoard(null), ''));
    if (target.alternate) prompt.append(control(target.alternate.label, target.alternate.onClick, ''));
  }
  $('#zoom-in').disabled = zoom >= 1.8;
  $('#zoom-out').disabled = zoom <= .8;
}
function line(body, label, value) {
  const row = element('div', 'detail-line');
  row.append(element('span', '', label), element('strong', '', value));
  body.append(row);
}
function inspectTile(id) {
  const tile = state.board.tiles[id], [resource, name, texture] = RESOURCE[tile.resource || 'desert'];
  const body = element('div','details');
  const pic = element('img','tile-hero');
  pic.src = './assets/terrain/' + texture + '.webp';
  pic.alt = name + ' terrain';
  body.append(pic);
  line(body, 'Produces', resource);
  if (tile.number) line(body, 'Dice total', tile.number);
  if (state.robber === id) body.append(element('p','','The robber is here and blocks production.'));
  const adjacent = tile.vertices.map(v => state.buildings[v]).filter(Boolean);
  if (adjacent.length) line(body, 'Neighboring settlers', [...new Set(adjacent.map(b => state.players[b.owner].name))].join(', '));
  openModal({title:name, eyebrow:'ISLAND MAP', body});
}
function showKey() {
  const body = element('div','details'), grid = element('div','key-grid');
  for (const [label,name,texture] of Object.values(RESOURCE)) {
    const item = element('div','key-item'), img = element('img'), words = element('span');
    img.src = './assets/terrain/' + texture + '.webp'; img.alt = '';
    words.append(element('strong','',name), element('small','',label));
    item.append(img, words); grid.append(item);
  }
  body.append(grid, element('p','','Number tokens show the dice total that produces on a hex. More dots mean a more likely roll. The dark robber piece blocks its hex.'),
    element('p','','Build on either end of a harbor to unlock its trade rate. The small colored houses and roads belong to the matching settler.'));
  openModal({title:'Map key',body});
}
function showResource(key) {
  const body = element('div','details'), [label, terrain] = RESOURCE[key];
  body.append(element('p','','Settlements next to ' + terrain.toLowerCase() + ' collect one ' + key + ' when their number is rolled. Cities collect two.'));
  line(body, 'In your hand', state.players[0].resources[key]);
  line(body, 'In the bank', state.bank[key]);
  line(body, 'Your exchange rate', tradeRate(state, 0, key) + ' for 1');
  openModal({title:label,eyebrow:'RESOURCE CARD',body});
}
function showPlayer(id) {
  const body = element('div', 'details'), p = state.players[id];
  line(body,'Victory points',score(state,id,id === 0 || state.phase === 'finished'));
  line(body,'Settlements',state.buildings.filter(b => b?.owner === id && b.kind === 'settlement').length);
  line(body,'Cities',state.buildings.filter(b => b?.owner === id && b.kind === 'city').length);
  line(body,'Longest route',longestRoad(state,id));
  line(body,'Knights played',p.knights);
  line(body,'Resource cards',total(p.resources));
  line(body,'Development cards',p.dev.length);
  openModal({title:id === 0 ? 'Your settlement record' : p.name, eyebrow:id === 0 ? 'HUMAN SETTLER' : 'COMPUTER SETTLER',body});
}
function paintHand() {
  const hand = state.players[0].resources;
  $('#resource-count').textContent = total(hand) + (total(hand) === 1 ? ' card in hand' : ' cards in hand');
  $('#hand').replaceChildren(...RESOURCES.map(key => {
    const [label] = RESOURCE[key], card = control('', () => showResource(key), 'res-card res-' + key);
    const img = element('img'); img.src = './assets/resources/' + key + '.webp'; img.alt = '';
    card.append(img, element('b','',hand[key]), element('span','',label));
    card.ariaLabel = label + ', ' + hand[key] + ' in hand. View resource details.';
    return card;
  }));
  $('#dev-count').textContent = state.players[0].dev.length || '';
}
function paintPlayers() {
  $('#players').replaceChildren(...state.players.map(p => {
    const item = control('',() => showPlayer(p.id),'player' + (p.id === state.current ? ' current' : ''));
    item.style.setProperty('--seat-color','var(--player-' + p.id + ')');
    const sig = element('span','sig'); sig.innerHTML = icon(SIGILS[p.id]);
    const info = element('span'), name = element('span','player-name',p.name), counts = element('span','player-metrics');
    if (p.id !== 0) name.append(element('small','ai-label','BOT'));
    const metrics = [['cards',total(p.resources),'resource cards'],['develop',p.dev.length,'development cards']];
    metrics.forEach(([symbol,count,label]) => {
      const c = element('span');
      c.title = count + ' ' + label;
      c.innerHTML = icon(symbol,12);
      c.append(document.createTextNode(String(count)));
      counts.append(c);
    });
    info.append(name,counts);
    const points = score(state, p.id, p.id === 0 || state.phase === 'finished');
    item.append(sig,info,element('span','score',points));
    item.ariaLabel = p.name + ', ' + points + ' victory points. View settler details.';
    return item;
  }));
}
function logRow(entry, full = false) {
  const row = element('li', 'log-row'), mark = element('span', 'log-symbol');
  mark.innerHTML = icon(LOG_ICONS[entry.kind] || 'compass',16);
  row.append(mark, element('span','',entry.text));
  if (full) row.append(element('span','log-turn','T' + pad(entry.turn)));
  return row;
}
function showLog() {
  const body = element('ol','whole-log');
  body.append(...[...state.log].reverse().map(entry => logRow(entry,true)));
  openModal({title:'Game log',eyebrow:'MATCH HISTORY',body});
}
const dots = [[4],[0,8],[0,4,8],[0,2,6,8],[0,2,4,6,8],[0,2,3,5,6,8]];
function die(value) {
  const face = element('span','die');
  for (let i=0;i<9;i++) face.append(element('i',dots[value-1].includes(i) ? 'hit' : ''));
  return face;
}
function turnDisplay() {
  const {phase, current, players, dice} = state;
  const me = actor(state) === 0;
  const finished = phase === 'finished';
  const setup = phase.startsWith('setup');
  const sum = dice ? dice[0]+dice[1] : null;
  const name = players[current].name;
  let title = current === 0 ? 'Your turn' : name + '’s turn';
  let copy = '', button = '', symbol = 'hourglass', enabled = false, handler = null;
  if (finished) {
    title = state.winner === 0 ? 'You win!' : players[state.winner].name + ' wins';
    copy = 'The island has a new champion.';
    button = 'Match results'; symbol = 'award'; enabled = true; handler = showResults;
  } else if (setup) {
    title = me ? 'Your first outposts' : name + ' is settling';
    copy = phase === 'setupRoad' ? 'Place a connecting road.' : 'Choose a settlement site.';
    button = me ? 'Choose on the map' : 'Placing pieces'; symbol = 'settlement';
  } else if (me && phase === 'roll') {
    copy = 'Roll to produce resources.'; button = rolling ? 'Rolling…' : 'Roll dice'; symbol = 'dice';
    enabled = !rolling; handler = roll;
  } else if (me && phase === 'main') {
    copy = 'Rolled ' + sum + ' · Build, trade, or develop.'; button = 'End turn'; symbol = 'arrow'; enabled = true; handler = () => dispatch({type:'end'});
  } else if (phase === 'tradeResponse') {
    title = me ? 'Trade offer' : 'Trade proposed';
    copy = me ? 'Review the offer from ' + name + '.' : players[actor(state)].name + ' is considering the offer.';
    button = me ? 'Review offer' : 'Awaiting reply'; symbol = 'trade'; enabled = me; handler = actions.onPhase;
  } else if (me) {
    const copyByPhase = {discard:'Choose cards to return to the bank.',robber:'Move the robber to another hex.',steal:'Choose a settler to steal from.',freeRoads:'Choose a route for a free road.'};
    copy = copyByPhase[phase] || 'Make your selection.';
    button = 'Choose ' + (['robber','freeRoads'].includes(phase) ? 'on the map' : 'cards or settler');
  } else {
    copy = phase === 'roll' ? 'Preparing to roll the dice.' : sum ? 'Rolled ' + sum + ' · Playing this turn.' : 'Choosing a move.';
    button = 'Computer playing';
  }
  $('#map-type').textContent = state.setup === 'manual' ? 'VARIABLE MAP' : 'CLASSIC MAP';
  $('#turn-number').textContent = setup ? 'ISLAND SETUP' : 'TURN ' + pad(state.turn);
  $('#round').textContent = 'Round ' + pad(state.round);
  $('#turn-title').textContent = title;
  $('#turn-copy').textContent = copy;
  const art = $('#dice-art');
  art.replaceChildren(...(dice || [3,5]).map(die));
  art.classList.toggle('rolling',rolling);
  const btn = $('#turn-button');
  btn.innerHTML = icon(symbol,18); btn.append(document.createTextNode(button)); btn.disabled = !enabled; btn.onclick = handler;
  btn.ariaLabel = button;
  for (const id of ['build','trade','develop']) $('#'+id).disabled = rolling || finished || !!target?.mandatory;
}
function paint() {
  paintMap();
  paintHand();
  paintPlayers();
  turnDisplay();
  $('#log').replaceChildren(...state.log.slice(-3).reverse().map(entry => logRow(entry)));
}
function roll() {
  if (rolling || state.phase !== 'roll' || actor(state) !== 0) return;
  rolling = true;
  tone(260);
  turnDisplay();
  setTimeout(() => {
    if (!rolling) return;
    rolling = false;
    dispatch({type:'roll'});
  }, 290);
}
function nextPhase() {
  clearTimeout(timer);
  target = null;
  paint();
  if (state.phase === 'finished') { showResults(); return; }
  actions.onPhase();
  turnDisplay();
  scheduleBot();
}
function syncSaved() {
  const raw = readStorage(SAVE_KEY);
  if (!raw || lastSave === raw) return false;
  const newer = decodeGame(raw);
  if (!newer) return false;
  lastSave = raw;
  state = newer;
  rolling = false;
  closeModal();
  nextPhase();
  return true;
}
function dispatch(action) {
  if (syncSaved() || actor(state) !== 0) return false;
  try {
    act(state,action);
  } catch (error) {
    notify(error.message);
    return false;
  }
  save();
  tone(action.type === 'roll' ? 440 : 335);
  nextPhase();
  return true;
}
function scheduleBot() {
  clearTimeout(timer);
  if (dialog.open || state.phase === 'finished' || actor(state) === 0 || document.hidden) return;
  timer = setTimeout(() => {
    if (syncSaved() || dialog.open || actor(state) === 0) return;
    stepBot(state);
    save();
    nextPhase();
  }, state.phase === 'roll' ? 540 : 355);
}
function newGame() {
  const body = element('div','details');
  body.append(element('p','','Starting a new match replaces the game saved on this device.'));
  for (const [mode,title,copy] of [['quick','Classic island','Begin with two settlements, two roads, and a starting hand.'],['manual','Variable island','Play on a shuffled map and place both starting settlements and roads.']]) {
    const card = element('label','choice-card'), input = element('input'), caption = element('span');
    input.type = 'radio'; input.name = 'setup'; input.value = mode; input.checked = mode === 'quick';
    caption.append(element('strong','',title),element('small','',copy)); card.append(input,caption); body.append(card);
  }
  const buttons = element('div','detail-actions');
  buttons.append(control('Cancel',closeModal),control('Start match',() => {
    clearTimeout(timer);
    rolling = false;
    state = createGame({setup:body.querySelector('input:checked').value});
    zoom = 1; closeModal(); save(); nextPhase();
  },'button primary')); body.append(buttons);
  openModal({title:'New game',eyebrow:'ONE PLAYER · THREE BOTS',body});
}
function showResults() {
  const body = element('div','details'), won = state.winner === 0;
  body.append(element('p','', (won ? 'You reached ' : state.players[state.winner].name + ' reached ') + score(state,state.winner) + ' victory points in round ' + state.round + '.'));
  for (const p of [...state.players].sort((a,b) => score(state,b.id)-score(state,a.id))) line(body,p.name, score(state,p.id) + ' VP');
  const buttons = element('div','detail-actions'); buttons.append(control('View island',closeModal),control('New game', newGame, 'button primary'));
  body.append(buttons, extras.postgame());
  openModal({title:won ? 'You won the island' : state.players[state.winner].name + ' won the island',eyebrow:'MATCH RESULTS',body});
}
function toggleMap() {
  const expanded = $('.map-panel').classList.toggle('expanded');
  $('#expand').ariaLabel = $('#expand').title = expanded ? 'Restore board size' : 'Expand board';
}
$('#map-key').onclick = showKey;
$('#zoom-in').onclick = () => { zoom = Math.min(1.8,Math.round((zoom+.2)*10)/10); paintMap(); };
$('#zoom-out').onclick = () => { zoom = Math.max(.8,Math.round((zoom-.2)*10)/10); paintMap(); };
$('#expand').onclick = toggleMap;
document.addEventListener('keydown', event => {
  if (event.key !== 'Escape' || dialog.open) return;
  if ($('.map-panel').classList.contains('expanded')) toggleMap();
  else if (target && !target.mandatory) selectBoard(null);
});
$('#full-log').onclick = showLog;
$('.new-game').onclick = newGame;
$('#build').onclick = () => actions.build();
$('#trade').onclick = () => actions.trade();
$('#develop').onclick = () => actions.develop();
$('#awards').onclick = () => actions.special();
$('#nav-guide').onclick = () => openModal({title:'Field guide',body:createGuide()});
$('#shop').onclick = () => extras.shop();
$('#nav-table').onclick = () => $('#table').scrollIntoView({block:'start'});
window.addEventListener('storage', event => { if (event.key === SAVE_KEY) syncSaved(); });
document.addEventListener('visibilitychange', () => { if (document.hidden) clearTimeout(timer); else { syncSaved(); scheduleBot(); } });
document.querySelectorAll('[data-icon]').forEach(node => { node.innerHTML = icon(node.dataset.icon); });
drawSound(); save(); nextPhase();

/* Ties it together: menu, turns, selection, computer player, online play. */
(() => {
  const { $, el } = UI;
  const store = { get(k, d) { try { const v = localStorage.getItem('rc-' + k); return v === null ? d : JSON.parse(v); } catch (e) { return d; } }, set(k, v) { try { localStorage.setItem('rc-' + k, JSON.stringify(v)); } catch (e) {} }, del(k) { try { localStorage.removeItem('rc-' + k); } catch (e) {} } };
  const cfg = Object.assign({ gm: 'std', mode: 'bot', bot: 1, level: 2, side: 'white', set: 'kiln', speed: 'normal', quality: 'high', flip: 'on' }, store.get('cfg', {}));
  if (!Pieces.SETS[cfg.set]) cfg.set = 'kiln'; if (!Rules.MODES[cfg.gm]) cfg.gm = 'std';
  const saveCfg = () => store.set('cfg', cfg);
  const TAU = { normal: 1, fast: 1.75 };

  // G is the running game. `token` changes whenever the game is replaced, so stale async work can tell.
  const G = { on: false, mode: 'bot', st: null, me: 0, bot: 1, hist: [], busy: false, token: 0, queue: [], sel: -1, act: null, moves: [], peek: -1, hover: -1, want: new Set(), botSeat: -1, buy: null };

  /* ---------- computer player in a worker, so the 3D never stutters ---------- */
  let worker = null, jobs = new Map(), jobId = 0;
  function brain() {
    if (worker) return worker;
    try {
      const src = 'const R=(' + createEngine.toString() + ')();onmessage=e=>{postMessage({id:e.data.id,m:R.think(e.data.st,e.data.lv)})}';
      worker = new Worker(URL.createObjectURL(new Blob([src], { type: 'text/javascript' })));
      worker.onmessage = e => { const f = jobs.get(e.data.id); jobs.delete(e.data.id); if (f) f(e.data.m); };
    } catch (e) { worker = null; }
    return worker;
  }
  const think = (st, lv) => new Promise(res => { const w = brain(); if (!w) { setTimeout(() => res(Rules.think(st, lv)), 30); return; } const id = ++jobId; jobs.set(id, res); w.postMessage({ id, st, lv }); });
  function stopThinking() { if (jobs.size && worker) { worker.terminate(); worker = null; } jobs.clear(); }

  /* ---------- starting and leaving ---------- */
  function begin(o) {
    G.token++; stopThinking(); UI.reelKill(); UI.shut(); UI.resetRules();
    Object.assign(G, { on: true, mode: o.mode, me: o.me, bot: o.bot, st: o.st, hist: o.hist || [], busy: false, queue: [], want: new Set(), botSeat: o.botSeat === undefined ? -1 : o.botSeat }); clearSel(); UI.offer(null); Rules.upgrade(G.st); document.body.classList.toggle('three', G.st.mode === 'extreme');
    document.body.dataset.screen = 'game'; document.body.classList.toggle('net', G.mode === 'net'); View.load(G.st); View.jitter = 0; layout(); View.setSide(viewSide()); View.wave(.9); Snd.play('thud'); paint(); next();
  }
  const newState = (level, gm) => Rules.newGame(level, (Math.random() * 4294967296) >>> 0, gm);
  const pickSide = (s, gm) => { const n = gm === 'extreme' ? 3 : 2; return s === 'white' ? 0 : s === 'black' ? 1 : s === 'king' && n === 3 ? 2 : s === 'king' ? 0 : Math.floor(Math.random() * n); };
  const viewSide = () => (G.mode === 'local' ? (cfg.flip === 'on' ? G.st.turn : 0) : G.me) === 1 ? 1 : 0;
  // Who controls a side: a person at this screen, the computer on this machine, or someone far away.
  const ctl = c => G.mode === 'local' || c === G.me ? 'me' : G.mode === 'bot' ? 'bot' : c === G.botSeat && Net.hosting ? 'bot' : 'far';
  function toMenu() {
    G.token++; G.on = false; stopThinking(); UI.reelKill(); UI.shut(); UI.card(null); UI.offer(null); if (G.mode === 'net') Net.close(); document.body.dataset.screen = 'menu'; document.body.classList.remove('net', 'three');
    View.load(Rules.newGame(0, 1)); View.setSide(0, true); View.meter = cfg.level / 5; View.jitter = jit(); layout(); resumeBtn();
  }
  function save() { if (G.mode === 'net') return; if (G.st.result) store.del('game'); else store.set('game', { mode: G.mode, me: G.me, bot: G.bot, st: G.st }); }
  function resumeBtn() { const g = store.get('game', null); $('resume').hidden = !(g && g.st && g.st.b && g.st.ply > 0); }

  /* ---------- turns ---------- */
  const mine = () => G.on && !G.busy && !G.st.result && ctl(Rules.actor(G.st)) === 'me' && (G.mode !== 'net' || Net.live);
  const free = () => mine() && !G.st.pick; // may move a piece
  let skip = null;
  const hooks = {
    chaos: async f => { UI.card(null); await UI.reel(f, G.st, { skip: () => skip && skip(), mine: f.by !== undefined && G.mode !== 'local' && f.by === G.me }); if (!f.of || f.at === f.of - 1) UI.rules(G.st); }, chaosEnd: f => UI.reelEnd(f),
    expire: f => { UI.toast(Rules.EVENTS[f.id].name + ' is over'); }, wallfall: () => { $('count').hidden = true; UI.toast('Time is up!', 2000); }, buy: f => { if (ctl(f.c) !== 'me') UI.toast(nameOf(f.c) + ' bought: ' + UI.ware(f.it).name, 3200); }, sell: f => { if (ctl(f.c) !== 'me') UI.toast(nameOf(f.c) + ' sold a piece', 3200); }, again: f => { UI.toast(UI.SIDE[f.c] + ' moves again'); Snd.play('turn'); },
  };
  const nameOf = c => G.mode === 'local' ? UI.SIDE[c] : c === G.me ? 'You' : c === 2 ? 'Reality King' : ctl(c) === 'bot' || c === G.botSeat ? (G.mode === 'bot' ? Rules.BOTS[G.bot].name : 'Computer') : 'Opponent';
  async function commit(a, remote) {
    if (G.busy || !G.st || G.st.result) return false;
    const prev = G.st, r = Rules.play(prev, a); if (!r) return false;
    const token = G.token; G.busy = true; G.st = r.state; if (G.mode !== 'net') G.hist.push(prev); if (G.hist.length > 80) G.hist.shift();
    if (G.mode === 'net' && !remote) Net.send({ t: 'act', n: prev.ply, a, h: Rules.hash(r.state) });
    clearSel(); UI.offer(null); layout(); paint(true); let cut = false; const skipped = new Promise(res => { skip = () => { cut = true; res(); }; });
    await Promise.race([View.play(r.fx, r.state, hooks), skipped]); if (token !== G.token) return true; if (cut) { UI.reelKill(); View.load(r.state); } skip = null;
    if (prev.rk && !r.state.rk) UI.toast(G.me === 2 && G.mode !== 'local' ? 'You have fallen, but you still pick the chaos' : 'The Reality King has fallen, but still picks the chaos', 6000);
    G.busy = false; save(); paint(); if (!G.st.result && G.st.turn < 2 && Rules.inCheck(G.st, G.st.turn)) { Snd.play('check'); UI.toast('Check!', 1500); } next(); return true;
  }
  async function next() {
    if (!G.on) return; const token = G.token; if (G.st.result) return finish();
    if (G.mode === 'local') View.setSide(viewSide()); if (mine() && G.st.pick) { View.pad = { b: innerWidth <= 860 ? 330 : 270 }; UI.offer(G.st, id => { if (mine() && G.st.pick) commit({ k: 'c', id }); }); return; }
    const who = ctl(Rules.actor(G.st)); if (who === 'me') return; if (who === 'far') { drain(); return; }
    const t0 = performance.now(), m = await think(G.st, G.mode === 'net' ? 1 : G.bot); if (token !== G.token) return;
    const pause = 420 - (performance.now() - t0); if (pause > 0) await new Promise(r => setTimeout(r, pause)); if (token !== G.token) return; if (m) commit(m, G.mode !== 'net');
  }
  function finish() {
    const r = G.st.result, w = r.winner, solo = G.mode !== 'local', won = solo && w === G.me; clearSel(); paint();
    if (w < 0) Snd.play('turn'); else if (!solo || won) { Snd.play('win'); View.confetti(); } else Snd.play('lose');
    const token = G.token; setTimeout(() => {
      if (token !== G.token) return; const title = w < 0 ? 'Draw' : solo ? (won ? 'You win' : 'You lose') : UI.SIDE[w] + ' wins';
      UI.over(title, r, [UI.btn('Main menu', leave), G.mode === 'net' ? UI.btn('Rematch', rematch, 'hot') : UI.btn('Play again', () => begin({ mode: G.mode, me: G.mode === 'bot' && cfg.side === 'random' ? pickSide('random', G.st.mode) : G.me, bot: G.bot, st: newState(G.st.level, G.st.mode) }), 'hot')]);
    }, 1300);
  }
  function undo() {
    if (G.mode === 'net' || !G.hist.length) return; let s; do { s = G.hist.pop(); } while (G.mode === 'bot' && Rules.actor(s) !== G.me && G.hist.length);
    if (G.mode === 'bot' && Rules.actor(s) !== G.me) { G.hist.push(s); return; } const h = G.hist; begin({ mode: G.mode, me: G.me, bot: G.bot, st: s, hist: h }); save();
  }
  function resign() { const c = G.mode === 'local' ? Math.min(1, G.st.turn) : G.me; UI.confirm('Resign this game?', UI.SIDE[1 - c] + ' wins.', 'Resign', () => { if (G.st.result) return; if (G.mode === 'net') Net.send({ t: 'resign', c }); endBy(1 - c, 'resign'); }); }
  function endBy(winner, reason) { G.token++; stopThinking(); UI.reelKill(); UI.offer(null); G.st = Object.assign({}, G.st, { result: { winner, reason } }); G.busy = false; View.load(G.st); save(); finish(); }
  const leave = () => toMenu();

  /* ---------- selecting and moving ---------- */
  function clearSel() { G.sel = -1; G.act = null; G.moves = []; G.peek = -1; G.hover = -1; G.buy = null; }
  function select(sq) { if (G.sel !== sq) { Snd.play('pick'); G.act = null; } G.sel = sq; G.peek = -1; G.moves = Rules.legal(G.st).filter(m => m.from === sq); show(); }
  const live = () => G.moves.filter(m => G.act ? m.ab === G.act : m.k === 'm');
  const COL = { move: '#fff3cf', capture: '#ff4a36', ability: '#ffd23f', threat: '#ff5a44' };
  function show() {
    const st = G.st;
    if (G.buy) { View.mark({ sel: -1, hover: -1, list: G.buy.sqs.map(q => [q, 'ability', COL.ability]) }); UI.placing(G.buy.it, () => { clearSel(); show(); }); return; }
    if (G.peek >= 0 && st.b[G.peek]) { const l = Rules.genFor(st, G.peek).filter(m => m.k === 'm'); View.mark({ sel: G.peek, color: COL.threat, still: true, hover: -1, list: [...new Set(l.map(m => m.to))].map(q => [q, 'threat', COL.threat]) }); UI.card({ p: st.b[G.peek] }); return; }
    if (G.sel < 0) { View.mark(null); UI.card(null); return; }
    const p = st.b[G.sel], seen = new Set(), list = []; for (const m of live()) if (!seen.has(m.to)) { seen.add(m.to); list.push(m.k === 'a' ? [m.to, 'ability', COL.ability] : [m.to, m.cap >= 0 ? 'capture' : 'move', m.cap >= 0 ? COL.capture : COL.move]); }
    View.mark({ sel: G.sel, list, hover: G.hover });
    UI.card({ p, sell: Rules.canSell(st, G.sel) ? () => sell(G.sel) : null, mode: G.act, count: k => G.moves.filter(m => m.ab === k).length, hint: G.act ? Rules.ABILITIES[G.act].how + ' Pick a glowing square.' : null, acts: k => { G.act = G.act === k ? null : k; Snd.play('ui'); show(); } });
  }
  function sell(sq) { const p = G.st.b[sq]; UI.confirm('Sell this ' + Rules.TYPES[p.t].name + '?', 'You get ' + UI.plural(Rules.resale(p), 'coin') + '.', 'Sell', () => { if (free() && G.st.b[sq] && G.st.b[sq].id === p.id) commit({ k: 's', from: sq }); }); }
  function openShop() { if (!free()) return; clearSel(); show(); UI.shop(G.st, it => { if (!free()) return; const sqs = Rules.shelf(G.st, it); if (!sqs.length) { UI.toast('There is no place for that right now'); return; } if (sqs[0] < 0) { commit({ k: 'b', it, to: -1 }); return; } G.buy = { it, sqs }; show(); }); }
  function choose(sq) {
    const l = live().filter(m => m.to === sq); if (!l.length) return false;
    if (l.length > 1) { const token = G.token; UI.promo(l.map(m => m.promo), G.st.turn, t => { if (t && token === G.token) commit(Rules.slim(l.find(m => m.promo === t))); }); } else commit(Rules.slim(l[0])); return true;
  }
  const isTarget = sq => sq >= 0 && live().some(m => m.to === sq);
  /* A tall piece can hide the square behind it. If the piece under the pointer is stuck but the square under the pointer holds one that can move, pick that one. */
  let movers = { st: null, set: null };
  const canMove = sq => { if (movers.st !== G.st) movers = { st: G.st, set: new Set(Rules.legal(G.st).map(m => m.from)) }; return movers.set.has(sq); };
  const mineAt = sq => { const p = sq >= 0 && G.st.b[sq]; return !!p && p.c === G.st.turn; };
  const spot = h => isTarget(h.piece) ? h.piece : isTarget(h.tile) ? h.tile : h.piece !== h.tile && mineAt(h.piece) && mineAt(h.tile) && !canMove(h.piece) && canMove(h.tile) ? h.tile : h.piece >= 0 ? h.piece : h.tile;
  View.input = {
    own: h => { if (!free() || G.buy) return false; if (G.sel >= 0 && (isTarget(h.piece) || isTarget(h.tile))) return false; const q = spot(h), p = q >= 0 && G.st.b[q]; return !!p && p.c === G.st.turn; },
    down: h => select(spot(h)),
    up: (h, dragged) => {
      if (!G.on || G.busy) return; const q = spot(h);
      if (G.buy) { const b = G.buy, t = b.sqs.includes(h.tile) ? h.tile : h.piece; if (!b.sqs.includes(t) || !free()) { clearSel(); show(); return; } commit({ k: 'b', it: b.it, to: t }); return; }
      if (free() && G.sel >= 0 && isTarget(q)) { choose(q); return; }
      if (dragged) return; const p = q >= 0 && G.st.b[q]; clearSel(); if (p) { G.peek = q; Snd.play('ui'); } show();
    },
    hover: h => { if (G.buy) { $('stage').style.cursor = G.buy.sqs.includes(h.tile) || G.buy.sqs.includes(h.piece) ? 'pointer' : ''; return; } const q = spot(h), can = free() && (isTarget(q) || (q >= 0 && G.st.b[q] && G.st.b[q].c === G.st.turn)); $('stage').style.cursor = can ? 'pointer' : ''; if (!free() || G.peek >= 0) return; const n = can ? q : -1; if (n === G.hover) return; G.hover = n; if (G.sel >= 0) show(); else View.mark(n >= 0 ? { sel: -1, hover: n } : null); },
  };

  /* ---------- full screen ---------- */
  const root = document.documentElement, canFull = !!(root.requestFullscreen || root.webkitRequestFullscreen), isFull = () => !!(document.fullscreenElement || document.webkitFullscreenElement);
  function full() { try { const p = isFull() ? (document.exitFullscreen || document.webkitExitFullscreen).call(document) : (root.requestFullscreen || root.webkitRequestFullscreen).call(root); if (p && p.catch) p.catch(() => UI.toast('Full screen was blocked by the browser')); } catch (e) { UI.toast('Full screen is not available here'); } }
  function fullLabel() { const b = $('menu-full'); b.hidden = !canFull; UI.put(b, UI.icon(isFull() ? 'minimize' : 'maximize', 17), isFull() ? 'Exit full screen' : 'Full screen'); if (G.on) tools(); }
  for (const n of ['fullscreenchange', 'webkitfullscreenchange']) document.addEventListener(n, fullLabel);

  /* ---------- drawing the panel ---------- */
  let where = {};
  function paint(moving) {
    if (!G.on) return; const st = G.st, three = st.mode === 'extreme', bottom = G.mode === 'local' ? 0 : G.me, value = c => st.b.reduce((a, p) => a + (p && p.c === c ? Rules.TYPES[p.t].v : 0), 0), lead = Math.round((value(0) - value(1)) / 100), act = Rules.actor(st), check = !st.result && !moving && Rules.inCheck(st, st.turn);
    const spots = [['p-bot', bottom]].concat([0, 1, 2].filter(c => c !== bottom && (c < 2 || three)).map((c, i) => [i ? 'p-mid' : 'p-top', c])); $('p-mid').hidden = !three; where = {};
    for (const [id, c] of spots) {
      const turn = !st.result && act === c, me = ctl(c) === 'me', out = c === 2 && !st.rk, root = $(id); where[c] = root;
      const status = st.result ? (st.result.winner === c ? 'Winner' : st.result.winner < 0 ? 'Draw' : 'Defeated') : G.mode === 'net' && !Net.live && !me && c !== G.botSeat ? 'Reconnecting…' : turn && st.pick ? (me ? 'Pick the chaos' : 'Picking the chaos…') : !turn ? (out ? 'Fallen, still picks' : c === 2 ? 'Playing alone' : 'Playing ' + UI.SIDE[c].toLowerCase()) : check ? (c === 2 ? 'Under attack' : 'In check') : me ? 'Your move' : ctl(c) === 'far' && c !== G.botSeat ? 'Their move' : 'Thinking…';
      UI.plate(root, { c, face: c === 2 || st.mode === 'rule' ? 'y' : 'k', name: nameOf(c), status, live: turn, danger: turn && check && !st.pick, took: c === 2 ? [] : st.lost[1 - c], plus: c === 2 ? 0 : c ? -lead : lead, coins: st.mode === 'shop' ? st.coins[c] : null, emote: G.mode === 'net' && c === G.me ? i => { Net.send({ t: 'say', i, c: G.me }); UI.say(root, i); } : null });
    }
    const sb = $('shop'); sb.hidden = st.mode !== 'shop'; if (!sb.hidden) { sb.disabled = !free(); sb.onclick = () => { Snd.play('ui'); openShop(); }; const c = G.mode === 'local' ? st.turn : G.me; UI.put(sb, UI.icon('shopping-cart', 19), 'Open shop', el('span', { className: 'coins' }, UI.plural(st.coins[c], 'coin'))); }
    if (!moving) UI.rules(st); const every = Rules.every(st); View.meter = st.wall > 0 ? 1 - st.wall / 20 : every ? (every - st.nextIn + 1) / every : 0; tools();
  }
  function tools() {
    const b = (ic, label, fn, off) => el('button', { type: 'button', 'aria-label': label, disabled: !!off, on: () => { Snd.play('ui'); fn(); } }, UI.icon(ic));
    const over = G.st && G.st.result;
    UI.put($('tools'), b('house', 'Main menu', () => G.mode === 'net' && !over ? UI.confirm('Leave this game?', 'Your opponent will be left waiting.', 'Leave', leave) : leave()), G.mode !== 'net' && b('undo-2', 'Take back', undo, !G.hist.length), b('video', 'View from above', () => View.topCam()), canFull && b(isFull() ? 'minimize' : 'maximize', isFull() ? 'Exit full screen' : 'Full screen', full), b(Snd.muted ? 'volume-x' : 'volume-2', Snd.muted ? 'Sound on' : 'Sound off', () => { Snd.muted = !Snd.muted; tools(); }), b('settings-2', 'Settings', () => UI.settings(cfg, change)), b('circle-help', 'How it works', () => UI.help()), !(G.mode !== 'local' && G.me === 2) && b('flag', 'Resign', resign, over));
  }
  function layout() { const m = innerWidth <= 860, menu = document.body.dataset.screen === 'menu'; View.pad = menu ? (m ? { l: 0, r: 0, t: 0, b: innerHeight * .45 } : { l: 440, r: 0, t: 0, b: 0 }) : m ? { l: 0, r: 0, t: 160, b: 125 } : { l: 0, r: 330, t: 20, b: 95 }; }
  addEventListener('resize', layout);
  function change(k, v) { cfg[k] = v; saveCfg(); if (k === 'speed') View.speed = TAU[v]; if (k === 'quality') View.setQuality(v); if (k === 'flip' && G.on) View.setSide(viewSide()); if (k === 'set') applySet(); }
  function applySet() { document.documentElement.dataset.set = cfg.set; View.useSet(cfg.set); if (G.on) paint(G.busy); }
  addEventListener('keydown', e => { if ((e.key === 'f' || e.key === 'F') && canFull && !e.ctrlKey && !e.metaKey && !e.altKey && !e.repeat && e.target.tagName !== 'INPUT') full(); if (!G.on || $('dlg').open) return; if (e.key === 'Escape') { clearSel(); show(); } const n = +e.key; if (G.st.pick && mine() && G.st.pick.opts[n - 1]) { commit({ k: 'c', id: G.st.pick.opts[n - 1] }); return; } if (n >= 1 && n <= 2 && G.sel >= 0 && free()) { const p = G.st.b[G.sel], a = p && p.ab && p.ab[n - 1]; if (a && !a.cd && G.moves.some(m => m.ab === a.k)) { G.act = G.act === a.k ? null : a.k; show(); } } });

  /* ---------- online ---------- */
  const okPiece = p => Rules.TYPES[p.t] && (p.c === 0 || p.c === 1 || (p.c === 2 && p.t === 'y')) && (p.ab || []).every(a => Rules.ABILITIES[a.k]) && (p.tr || []).every(k => Rules.TRAITS[k]);
  const validState = s => { try { return s && Array.isArray(s.b) && s.b.length === 64 && s.b.every(p => p === null || okPiece(p)) && Rules.LEVELS[s.level] && Array.isArray(s.rules) && s.rules.every(r => Rules.EVENTS[r.id]) && (!s.mode || Rules.MODES[s.mode]) && (!s.pick || s.pick.opts.every(id => Rules.EVENTS[id])) && Rules.kingSq(s, 0) >= 0 && Rules.kingSq(s, 1) >= 0; } catch (e) { return false; } };
  const VERSION = 3, OLD = 'You and your friend have different versions. Both refresh the page.'; // raise when the rules change
  const start = l => { Net.send({ t: 'start', v: VERSION, st: G.st, you: l.seat, bot: G.botSeat }, l); };
  const lobby = { box: null };
  const netCb = {
    message(d, l) {
      if ((d.t === 'hello' || d.t === 'start') && d.v !== VERSION) { if (d.t === 'hello') { Net.send({ t: 'old' }, l); if (Net.need > 1 || G.on) return; } d = { t: 'old' }; }
      if (d.t === 'old') { if (G.on) toMenu(); else { UI.shut(); Net.close(); } joinNote(OLD, true); UI.toast(OLD, 7000); return; }
      if (d.t === 'hello' && Net.hosting) { // a new friend, or one coming back
        if (G.on && G.mode === 'net') { const taken = Net.links.map(x => x.seat), seat = G.seats.find(c => !taken.includes(c)); if (seat === undefined) return; l.seat = seat; start(l); UI.toast('Opponent is back'); paint(G.busy); next(); return; }
        l.ready = true; if (ready().length >= Net.need) launch(); else { waiting(); } return;
      }
      if (d.t === 'wait' && !Net.hosting) { joinNote('You are in. Waiting for ' + UI.plural(Math.max(1, d.n | 0), 'more player') + '…'); return; }
      if (d.t === 'start' && !Net.hosting) { if (!validState(d.st) || ![0, 1, 2].includes(d.you)) return; const back = G.on; begin({ mode: 'net', me: d.you, bot: 0, st: d.st, botSeat: [0, 1, 2].includes(d.bot) ? d.bot : -1 }); if (!back) UI.toast(Rules.MODES[G.st.mode].name + ' mode. You play ' + (d.you === 2 ? 'the Reality King' : UI.SIDE[d.you].toLowerCase()) + '.', 5000); return; }
      if (d.t === 'full') { Net.close(); joinNote('That room is full.', true); return; }
      if (!G.on || G.mode !== 'net') return;
      if (Net.hosting && ['act', 'say', 'resign'].includes(d.t)) { if (d.t !== 'act') d.c = l.seat; Net.send(d, null, l); } // pass it on
      if (d.t === 'act' && d.a && typeof d.a === 'object') { if (Net.hosting) d.seat = l.seat; G.queue.push(d); drain(); }
      else if (d.t === 'need' && Net.hosting) start(l);
      else if (d.t === 'say') { Snd.play('hop'); if (where[d.c]) UI.say(where[d.c], d.i | 0); }
      else if (d.t === 'resign' && !G.st.result && (d.c === 0 || d.c === 1)) endBy(1 - d.c, 'resign');
      else if (d.t === 'again') { if (Net.hosting) { G.want.add(l.seat); again(); } if (!G.want.has(G.me)) UI.toast('Your opponent wants a rematch', 5000); }
    },
    joined: () => Net.send({ t: 'hello', v: VERSION }),
    quiet: () => UI.toast('A player is not responding', 5000), lost: l => { if (G.on) { UI.toast('Connection lost. Trying to reconnect', 5000); clearSel(); show(); UI.offer(null); paint(G.busy); } else if (Net.hosting) waiting(); },
    dead: () => { if (G.on) UI.over('Connection lost', { reason: '' }, [UI.btn('Main menu', leave, 'hot')]); }, error: t => { if (!G.on) { UI.shut(); Net.close(); joinNote(t, true); } },
  };
  const ready = () => Net.links.filter(l => l.ready);
  // Host: hand out the seats and go. Empty seats are played by the computer.
  function launch() {
    const st = newState(cfg.level, cfg.gm), me = pickSide(cfg.side, cfg.gm), left = [0, 1, 2].filter(c => c !== me && (c < 2 || st.mode === 'extreme')), l = ready(); if (!l.length) return;
    if (l.length === left.length && left.length === 2 && Math.random() < .5) left.reverse(); l.forEach((x, i) => { x.seat = left[i]; }); Net.need = l.length;
    begin({ mode: 'net', me, bot: 1, st, botSeat: left[l.length] === undefined ? -1 : left[l.length] }); G.seats = l.map(x => x.seat); l.forEach(start); UI.toast('Everyone is here. Good luck!'); next();
  }
  function waiting() { const n = ready().length, gap = Net.need - n; for (const l of ready()) Net.send({ t: 'wait', n: gap }, l); if (lobby.update) lobby.update(n); }
  async function drain() {
    if (G.busy || !G.queue.length || !G.on) return; const d = G.queue.shift(); if (d.n !== G.st.ply) { if (d.n > G.st.ply) desync(); else drain(); return; }
    const who = Rules.actor(G.st); if (ctl(who) !== 'far' || (Net.hosting && d.seat !== who)) { desync(); return; } const ok = commit(d.a, true), h = Rules.hash(G.st); if (d.h !== h || !(await ok)) desync();
  }
  // The host's board is the truth. If two ever disagree the guest simply reloads it.
  function desync() { G.queue = []; if (Net.hosting) Net.links.forEach(l => { if (l.seat >= 0) start(l); }); else Net.send({ t: 'need' }); }
  function rematch() { if (!Net.live) { UI.toast('Your opponent has left'); return; } G.want.add(G.me); Net.send({ t: 'again' }); if (Net.hosting && G.want.size > G.seats.length) again(); else UI.toast('Waiting for the others to accept', 6000); }
  function again() {
    if (G.want.size <= G.seats.length) return; UI.shut(); const turn = c => G.st.mode === 'extreme' && G.botSeat < 0 ? (c + 1) % 3 : c < 2 ? 1 - c : c, me = turn(G.me), seats = G.seats.map(turn), bot = G.botSeat < 0 ? -1 : turn(G.botSeat); for (const l of Net.links) l.seat = turn(l.seat);
    begin({ mode: 'net', me, bot: 1, st: newState(G.st.level, G.st.mode), botSeat: bot }); G.seats = seats; Net.links.forEach(start); next();
  }
  function joinNote(t, bad) { const n = $('join-note'); n.textContent = t; n.classList.toggle('bad', !!bad); }
  const JOIN = 'No code? Pick a chaos level and create a room.';
  function hostRoom() {
    const code = el('div', { className: 'code' }, '·····'), info = el('p', {}, 'Creating your room…'), row = el('div', { className: 'row' }), cancel = () => { Net.close(); UI.shut(); }, three = cfg.gm === 'extreme', early = UI.btn('Start, computer fills in', () => launch()); early.hidden = true;
    lobby.update = n => { early.hidden = !(three && n > 0); if (three && n > 0) info.textContent = 'One friend is in. Waiting for one more.'; else if (code.textContent.length === 5 && code.textContent[0] !== '·') info.textContent = ask; };
    const ask = three ? 'Send this code to two friends. With just one, the computer takes the empty seat.' : 'Send this code. The game starts as soon as they join.';
    UI.open([el('h3', {}, three ? 'Invite two friends' : 'Invite a friend'), info, code, row], false); row.append(UI.btn('Cancel', cancel), early);
    const copy = async (text, what) => { try { await navigator.clipboard.writeText(text); UI.toast(what + ' copied'); } catch (e) { UI.toast('Select the code and copy it by hand'); } };
    Net.host(three ? 2 : 1, Object.assign({}, netCb, { open: c => { code.textContent = c; info.textContent = ask; row.append(UI.btn('Copy code', () => copy(c, 'Code'), 'hot')); if (location.protocol.startsWith('http')) row.append(UI.btn('Copy link', () => copy(location.origin + location.pathname + '#' + c, 'Link'), 'hot')); } }));
  }
  function joinRoom(c) { c = c.toUpperCase().replace(/[^A-Z0-9]/g, ''); if (c.length !== 5) { joinNote('Codes have 5 characters.', true); return; } joinNote('Connecting…'); Net.join(c, netCb); }

  /* ---------- menu ---------- */
  const jit = () => [0, 0, .006, .013, .024, .042][cfg.level];
  const kingSide = () => cfg.gm === 'extreme';
  function sides() {
    if (!kingSide() && cfg.side === 'king') cfg.side = 'white';
    UI.seg($('side'), [{ v: 'white', label: 'White' }, { v: 'random', label: '', icon: 'dices', title: 'Random side' }, { v: 'black', label: 'Black' }].concat(kingSide() ? { v: 'king', label: '', icon: 'crown', title: 'The Reality King' } : []), cfg.side, (v, u) => { cfg.side = v; saveCfg(); if (u) Snd.play('ui'); });
  }
  function gameMode(id) {
    cfg.gm = id; saveCfg(); const m = Rules.MODES[id], min = m.min || 0; UI.modeButton(id, () => UI.modes(cfg.gm, v => { gameMode(v); Snd.play('magic'); View.wave(.7); }));
    $('l-chaos').textContent = m.chaos || 'Chaos'; $('chaos').firstChild.disabled = min > 0; if (cfg.level < min) $('chaos').children[min].click(); else $('chaos').children[cfg.level].click(); sides();
  }
  function menu() {
    UI.seg($('mode'), [{ v: 'bot', label: 'Computer', icon: 'bot' }, { v: 'net', label: 'Friend online', icon: 'globe' }, { v: 'local', label: 'Same screen', icon: 'monitor' }], cfg.mode, (v, u) => { if (v !== 'net') Net.close(); cfg.mode = v; saveCfg(); $('sec-bot').hidden = v !== 'bot'; $('sec-net').hidden = v !== 'net'; $('sec-side').style.visibility = v === 'local' ? 'hidden' : ''; $('start').textContent = v === 'net' ? 'Create a room' : 'Start game'; joinNote(JOIN); if (u) Snd.play('ui'); });
    UI.seg($('bot'), Rules.BOTS.map((b, i) => ({ v: i, label: b.name })), cfg.bot, (v, u) => { cfg.bot = v; saveCfg(); $('bot-note').textContent = Rules.BOTS[v].blurb; if (u) Snd.play('ui'); });
    UI.seg($('set'), Object.entries(Pieces.SETS).map(([k, s]) => ({ v: k, label: '', title: s.name + ': ' + s.note, swatch: `linear-gradient(115deg, ${s.side[0].base} 0 50%, ${s.side[1].base} 50%)` })), cfg.set, (v, u) => { if (!u) return; cfg.set = v; saveCfg(); applySet(); Snd.play('magic'); });
    const swatches = Object.values(Pieces.SETS); [...$('set').children].forEach((b, i) => { b.firstChild.style.background = `linear-gradient(115deg, ${swatches[i].side[0].base} 0 45%, ${swatches[i].side[1].vein} 45% 58%, ${swatches[i].side[1].base} 58%)`; });
    UI.seg($('chaos'), Rules.LEVELS.map((l, i) => ({ v: i, label: '', title: l.name })), cfg.level, (v, u) => {
      cfg.level = v; saveCfg(); const L = Rules.LEVELS[v]; [...$('chaos').children].forEach((b, i) => b.classList.toggle('on', i <= v)); $('chaos-note').replaceChildren(el('b', {}, L.name), v === 0 && cfg.gm !== 'std' ? 'No random events.' : L.blurb); View.jitter = jit(); View.meter = v / 5; if (u) { View.wave(.25 + v * .4); View.shake(v * .12); Snd.play(v > 3 ? 'slam' : v > 1 ? 'thud' : 'tap'); }
    });
    [...$('chaos').children].forEach((b, i) => { b.append(el('i', { style: `height:${24 + i * 13.5}%;--heat:${i * 20}%` })); });
    gameMode(cfg.gm);
    $('start').onclick = () => { if (cfg.mode === 'net') { hostRoom(); return; } const me = cfg.mode === 'local' ? 0 : pickSide(cfg.side, cfg.gm); begin({ mode: cfg.mode, me, bot: cfg.bot, st: newState(cfg.level, cfg.gm) }); };
    $('resume').onclick = () => { const g = store.get('game', null); if (g && validState(g.st)) { begin({ mode: g.mode === 'local' ? 'local' : 'bot', me: g.me === 2 ? 2 : g.me ? 1 : 0, bot: Rules.BOTS[g.bot] ? g.bot : 1, st: g.st }); } else { store.del('game'); resumeBtn(); } };
    $('menu-help').onclick = () => UI.help(); $('menu-full').onclick = full; fullLabel(); $('join').onsubmit = e => { e.preventDefault(); joinRoom($('code').value); };
  }

  try { View.init($('stage'), { set: cfg.set, quality: cfg.quality }); } catch (e) { console.error(e); document.body.replaceChildren(el('p', { style: 'padding:40px;font-size:18px' }, 'Random Chess needs WebGL to draw the board. Turn on hardware acceleration in your browser, or try another browser.')); return; }
  document.documentElement.dataset.set = cfg.set; View.speed = TAU[cfg.speed] || 1; menu(); toMenu();
  const link = location.hash.slice(1); if (/^[A-Za-z0-9]{5}$/.test(link)) { history.replaceState(null, '', location.pathname + location.search); $('mode').children[1].click(); $('code').value = link.toUpperCase(); joinRoom(link); }
  window.RC = { G, begin, commit, cfg }; // handy in the console
})();

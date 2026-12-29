/* Ties it together: menu, turns, selection, computer player, online play. */
(() => {
  const { $, el } = UI;
  const store = { get(k, d) { try { const v = localStorage.getItem('rc-' + k); return v === null ? d : JSON.parse(v); } catch (e) { return d; } }, set(k, v) { try { localStorage.setItem('rc-' + k, JSON.stringify(v)); } catch (e) {} }, del(k) { try { localStorage.removeItem('rc-' + k); } catch (e) {} } };
  const cfg = Object.assign({ mode: 'bot', bot: 1, level: 2, side: 'white', set: 'kiln', speed: 'normal', quality: 'high', flip: 'on' }, store.get('cfg', {}));
  if (!Pieces.SETS[cfg.set]) cfg.set = 'kiln';
  const saveCfg = () => store.set('cfg', cfg);
  const TAU = { normal: 1, fast: 1.75 };

  // G is the running game. `token` changes whenever the game is replaced, so stale async work can tell.
  const G = { on: false, mode: 'bot', st: null, me: 0, bot: 1, hist: [], busy: false, token: 0, queue: [], sel: -1, act: null, moves: [], peek: -1, hover: -1, want: false };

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
    Object.assign(G, { on: true, mode: o.mode, me: o.me, bot: o.bot, st: o.st, hist: o.hist || [], busy: false, queue: [], want: false, resigned: null }); clearSel();
    document.body.dataset.screen = 'game'; document.body.classList.toggle('net', G.mode === 'net'); View.load(G.st); View.jitter = 0; layout(); View.setSide(viewSide()); View.wave(.9); Snd.play('thud'); paint(); next();
  }
  const newState = level => Rules.newGame(level, (Math.random() * 4294967296) >>> 0);
  const pickSide = s => s === 'white' ? 0 : s === 'black' ? 1 : Math.random() < .5 ? 0 : 1;
  const viewSide = () => G.mode === 'local' ? (cfg.flip === 'on' ? G.st.turn : 0) : G.me;
  function toMenu() {
    G.token++; G.on = false; stopThinking(); UI.reelKill(); UI.shut(); UI.card(null); if (G.mode === 'net') Net.close(); document.body.dataset.screen = 'menu'; document.body.classList.remove('net');
    View.load(Rules.newGame(0, 1)); View.setSide(0, true); View.meter = cfg.level / 5; View.jitter = jit(); layout(); resumeBtn();
  }
  function save() { if (G.mode === 'net') return; if (G.st.result) store.del('game'); else store.set('game', { mode: G.mode, me: G.me, bot: G.bot, st: G.st }); }
  function resumeBtn() { const g = store.get('game', null); $('resume').hidden = !(g && g.st && g.st.b && g.st.ply > 0); }

  /* ---------- turns ---------- */
  const mine = () => G.on && !G.busy && !G.st.result && (G.mode === 'local' || G.st.turn === G.me) && (G.mode !== 'net' || Net.live);
  const hooks = {
    chaos: async f => { UI.card(null); await UI.reel(f, G.st); UI.rules(G.st); }, chaosEnd: () => UI.reelEnd(),
    expire: f => { UI.toast(Rules.EVENTS[f.id].name + ' is over'); }, again: f => { UI.toast(UI.SIDE[f.c] + ' moves again'); Snd.play('turn'); },
  };
  async function commit(a, remote) {
    if (G.busy || !G.st || G.st.result) return false;
    const prev = G.st, r = Rules.play(prev, a); if (!r) return false;
    const token = G.token; G.busy = true; G.st = r.state; if (G.mode !== 'net') G.hist.push(prev); if (G.hist.length > 80) G.hist.shift();
    if (G.mode === 'net' && !remote) Net.send({ t: 'act', n: prev.ply, a, h: Rules.hash(r.state) });
    clearSel(); paint(true); await View.play(r.fx, r.state, hooks); if (token !== G.token) return true;
    G.busy = false; save(); paint(); if (!G.st.result && Rules.inCheck(G.st, G.st.turn)) { Snd.play('check'); UI.toast('Check!', 1500); } next(); return true;
  }
  async function next() {
    if (!G.on) return; const token = G.token; if (G.st.result) return finish();
    if (G.mode === 'local') { View.setSide(viewSide()); return; }
    if (G.mode === 'net') { drain(); return; }
    if (G.st.turn === G.me) return;
    const t0 = performance.now(), m = await think(G.st, G.bot); if (token !== G.token) return;
    const pause = 420 - (performance.now() - t0); if (pause > 0) await new Promise(r => setTimeout(r, pause)); if (token !== G.token) return; if (m) commit(m, true);
  }
  function finish() {
    const r = G.st.result, w = r.winner, solo = G.mode !== 'local', won = solo && w === G.me; clearSel(); paint();
    if (w < 0) Snd.play('turn'); else if (!solo || won) { Snd.play('win'); View.confetti(); } else Snd.play('lose');
    const token = G.token; setTimeout(() => {
      if (token !== G.token) return; const title = w < 0 ? 'Draw' : solo ? (won ? 'You win' : 'You lose') : UI.SIDE[w] + ' wins';
      UI.over(title, r, [UI.btn('Main menu', leave), G.mode === 'net' ? UI.btn('Rematch', rematch, 'hot') : UI.btn('Play again', () => begin({ mode: G.mode, me: G.mode === 'bot' && cfg.side === 'random' ? pickSide('random') : G.me, bot: G.bot, st: newState(G.st.level) }), 'hot')]);
    }, 1300);
  }
  function undo() {
    if (G.mode === 'net' || !G.hist.length) return; let s; do { s = G.hist.pop(); } while (G.mode === 'bot' && s.turn !== G.me && G.hist.length);
    if (G.mode === 'bot' && s.turn !== G.me) { G.hist.push(s); return; } const h = G.hist; begin({ mode: G.mode, me: G.me, bot: G.bot, st: s, hist: h }); save();
  }
  function resign() { UI.confirm('Resign this game?', 'Your opponent wins.', 'Resign', () => { if (G.st.result) return; if (G.mode === 'net') Net.send({ t: 'resign' }); endBy(G.mode === 'local' ? 1 - G.st.turn : 1 - G.me, 'resign'); }); }
  function endBy(winner, reason) { G.token++; stopThinking(); UI.reelKill(); G.st = Object.assign({}, G.st, { result: { winner, reason } }); G.busy = false; View.load(G.st); save(); finish(); }
  const leave = () => toMenu();

  /* ---------- selecting and moving ---------- */
  function clearSel() { G.sel = -1; G.act = null; G.moves = []; G.peek = -1; G.hover = -1; }
  function select(sq) { if (G.sel !== sq) { Snd.play('pick'); G.act = null; } G.sel = sq; G.peek = -1; G.moves = Rules.legal(G.st).filter(m => m.from === sq); show(); }
  const live = () => G.moves.filter(m => G.act ? m.ab === G.act : m.k === 'm');
  const COL = { move: '#fff3cf', capture: '#ff4a36', ability: '#ffd23f', threat: '#ff5a44' };
  function show() {
    const st = G.st;
    if (G.peek >= 0 && st.b[G.peek]) { const l = Rules.genFor(st, G.peek).filter(m => m.k === 'm'); View.mark({ sel: G.peek, color: COL.threat, still: true, hover: -1, list: [...new Set(l.map(m => m.to))].map(q => [q, 'threat', COL.threat]) }); UI.card({ p: st.b[G.peek] }); return; }
    if (G.sel < 0) { View.mark(null); UI.card(null); return; }
    const p = st.b[G.sel], seen = new Set(), list = []; for (const m of live()) if (!seen.has(m.to)) { seen.add(m.to); list.push(m.k === 'a' ? [m.to, 'ability', COL.ability] : [m.to, m.cap >= 0 ? 'capture' : 'move', m.cap >= 0 ? COL.capture : COL.move]); }
    View.mark({ sel: G.sel, list, hover: G.hover });
    UI.card({ p, mode: G.act, count: k => G.moves.filter(m => m.ab === k).length, hint: G.act ? Rules.ABILITIES[G.act].how + ' Pick a glowing square.' : null, acts: k => { G.act = G.act === k ? null : k; Snd.play('ui'); show(); } });
  }
  function choose(sq) {
    const l = live().filter(m => m.to === sq); if (!l.length) return false;
    if (l.length > 1) { const token = G.token; UI.promo(l.map(m => m.promo), G.st.turn, t => { if (t && token === G.token) commit(Rules.slim(l.find(m => m.promo === t))); }); } else commit(Rules.slim(l[0])); return true;
  }
  const isTarget = sq => sq >= 0 && live().some(m => m.to === sq);
  const spot = h => isTarget(h.piece) ? h.piece : isTarget(h.tile) ? h.tile : h.piece >= 0 ? h.piece : h.tile;
  View.input = {
    own: h => { if (!mine()) return false; if (G.sel >= 0 && (isTarget(h.piece) || isTarget(h.tile))) return false; const q = spot(h), p = q >= 0 && G.st.b[q]; return !!p && p.c === G.st.turn; },
    down: h => select(spot(h)),
    up: (h, dragged) => {
      if (!G.on || G.busy) return; const q = spot(h);
      if (mine() && G.sel >= 0 && isTarget(q)) { choose(q); return; }
      if (dragged) return; const p = q >= 0 && G.st.b[q]; clearSel(); if (p) { G.peek = q; Snd.play('ui'); } show();
    },
    hover: h => { const q = spot(h), can = mine() && (isTarget(q) || (q >= 0 && G.st.b[q] && G.st.b[q].c === G.st.turn)); $('stage').style.cursor = can ? 'pointer' : ''; if (!mine() || G.peek >= 0) return; const n = can ? q : -1; if (n === G.hover) return; G.hover = n; if (G.sel >= 0) show(); else View.mark(n >= 0 ? { sel: -1, hover: n } : null); },
  };

  /* ---------- full screen ---------- */
  const root = document.documentElement, canFull = !!(root.requestFullscreen || root.webkitRequestFullscreen), isFull = () => !!(document.fullscreenElement || document.webkitFullscreenElement);
  function full() { try { const p = isFull() ? (document.exitFullscreen || document.webkitExitFullscreen).call(document) : (root.requestFullscreen || root.webkitRequestFullscreen).call(root); if (p && p.catch) p.catch(() => UI.toast('Full screen was blocked by the browser')); } catch (e) { UI.toast('Full screen is not available here'); } }
  function fullLabel() { const b = $('menu-full'); b.hidden = !canFull; UI.put(b, UI.icon(isFull() ? 'minimize' : 'maximize', 17), isFull() ? 'Exit full screen' : 'Full screen'); if (G.on) tools(); }
  for (const n of ['fullscreenchange', 'webkitfullscreenchange']) document.addEventListener(n, fullLabel);

  /* ---------- drawing the panel ---------- */
  function paint(moving) {
    if (!G.on) return; const st = G.st, bottom = G.mode === 'local' ? 0 : G.me, value = c => st.b.reduce((a, p) => a + (p && p.c === c ? Rules.TYPES[p.t].v : 0), 0), lead = Math.round((value(0) - value(1)) / 100), check = !st.result && !moving && Rules.inCheck(st, st.turn);
    for (const c of [0, 1]) {
      const turn = !st.result && st.turn === c, me = G.mode === 'local' || c === G.me, root = c === bottom ? $('p-bot') : $('p-top');
      const name = G.mode === 'local' ? UI.SIDE[c] : c === G.me ? 'You' : G.mode === 'bot' ? Rules.BOTS[G.bot].name : 'Opponent';
      const status = st.result ? (st.result.winner === c ? 'Winner' : st.result.winner < 0 ? 'Draw' : 'Defeated') : G.mode === 'net' && !Net.live && c !== G.me ? 'Reconnecting…' : !turn ? 'Playing ' + UI.SIDE[c].toLowerCase() : check ? 'In check' : me ? 'Your move' : G.mode === 'net' ? 'Their move' : 'Thinking…';
      UI.plate(root, { c, name, status, live: turn, danger: turn && check, took: st.lost[1 - c], plus: c ? -lead : lead, emote: G.mode === 'net' && c === G.me ? i => { Net.send({ t: 'say', i }); UI.say($('p-bot'), i); } : null });
    }
    if (!moving) UI.rules(st); const every = Rules.LEVELS[st.level].every; View.meter = every ? (every - st.nextIn + 1) / every : 0; tools();
  }
  function tools() {
    const b = (ic, label, fn, off) => el('button', { type: 'button', 'aria-label': label, disabled: !!off, on: () => { Snd.play('ui'); fn(); } }, UI.icon(ic));
    const over = G.st && G.st.result;
    UI.put($('tools'), b('house', 'Main menu', () => G.mode === 'net' && !over ? UI.confirm('Leave this game?', 'Your opponent will be left waiting.', 'Leave', leave) : leave()), G.mode !== 'net' && b('undo-2', 'Take back', undo, !G.hist.length), b('video', 'View from above', () => View.topCam()), canFull && b(isFull() ? 'minimize' : 'maximize', isFull() ? 'Exit full screen' : 'Full screen', full), b(Snd.muted ? 'volume-x' : 'volume-2', Snd.muted ? 'Sound on' : 'Sound off', () => { Snd.muted = !Snd.muted; tools(); }), b('settings-2', 'Settings', () => UI.settings(cfg, change)), b('circle-help', 'How it works', () => UI.help()), b('flag', 'Resign', resign, over));
  }
  function layout() { const m = innerWidth <= 860, menu = document.body.dataset.screen === 'menu'; View.pad = menu ? (m ? { l: 0, r: 0, t: 0, b: innerHeight * .45 } : { l: 440, r: 0, t: 0, b: 0 }) : m ? { l: 0, r: 0, t: 160, b: 125 } : { l: 0, r: 330, t: 20, b: 95 }; }
  addEventListener('resize', layout);
  function change(k, v) { cfg[k] = v; saveCfg(); if (k === 'speed') View.speed = TAU[v]; if (k === 'quality') View.setQuality(v); if (k === 'flip' && G.on) View.setSide(viewSide()); if (k === 'set') applySet(); }
  function applySet() { document.documentElement.dataset.set = cfg.set; View.useSet(cfg.set); if (G.on) paint(G.busy); }
  addEventListener('keydown', e => { if ((e.key === 'f' || e.key === 'F') && canFull && !e.ctrlKey && !e.metaKey && !e.altKey && !e.repeat && e.target.tagName !== 'INPUT') full(); if (!G.on || $('dlg').open) return; if (e.key === 'Escape') { clearSel(); show(); } const n = +e.key; if (n >= 1 && n <= 2 && G.sel >= 0 && mine()) { const p = G.st.b[G.sel], a = p && p.ab && p.ab[n - 1]; if (a && !a.cd && G.moves.some(m => m.ab === a.k)) { G.act = G.act === a.k ? null : a.k; show(); } } });

  /* ---------- online ---------- */
  const validState = s => { try { return s && Array.isArray(s.b) && s.b.length === 64 && s.b.every(p => p === null || (Rules.TYPES[p.t] && (p.c === 0 || p.c === 1))) && Rules.LEVELS[s.level] && Array.isArray(s.rules) && s.rules.every(r => Rules.EVENTS[r.id]) && Rules.kingSq(s, 0) >= 0 && Rules.kingSq(s, 1) >= 0; } catch (e) { return false; } };
  const VERSION = 2, OLD = 'You and your friend have different versions. Both refresh the page.'; // raise when the rules change
  const netCb = {
    message(d) {
      if ((d.t === 'hello' || d.t === 'start') && d.v !== VERSION) { if (d.t === 'hello') Net.send({ t: 'old' }); d = { t: 'old' }; }
      if (d.t === 'old') { if (G.on) toMenu(); else { UI.shut(); Net.close(); } joinNote(OLD, true); UI.toast(OLD, 7000); return; }
      if (d.t === 'hello' && Net.hosting) { // first join, or the same friend coming back
        if (G.on && G.mode === 'net') { Net.send({ t: 'start', v: VERSION, st: G.st, you: 1 - G.me }); UI.toast('Opponent is back'); paint(G.busy); next(); return; }
        const st = newState(cfg.level), me = pickSide(cfg.side); Net.send({ t: 'start', v: VERSION, st, you: 1 - me }); begin({ mode: 'net', me, bot: 0, st }); UI.toast('Your friend is here. Good luck!'); return;
      }
      if (d.t === 'start' && !Net.hosting) { if (!validState(d.st) || (d.you !== 0 && d.you !== 1)) return; const back = G.on; begin({ mode: 'net', me: d.you, bot: 0, st: d.st }); if (!back) UI.toast('Connected. You play ' + UI.SIDE[d.you].toLowerCase() + '.'); return; }
      if (d.t === 'full') { Net.close(); joinNote('That room already has two players.', true); return; }
      if (!G.on || G.mode !== 'net') return;
      if (d.t === 'act' && d.a && typeof d.a === 'object') { G.queue.push(d); drain(); }
      else if (d.t === 'need' && Net.hosting) { Net.send({ t: 'start', v: VERSION, st: G.st, you: 1 - G.me }); }
      else if (d.t === 'say') { Snd.play('hop'); UI.say($('p-top'), d.i | 0); }
      else if (d.t === 'resign' && !G.st.result) endBy(G.me, 'resign');
      else if (d.t === 'again') { G.want = G.want || 'them'; if (G.want === 'me') restart(); else UI.toast('Your opponent wants a rematch', 5000); }
    },
    joined: () => Net.send({ t: 'hello', v: VERSION }),
    quiet: on => { if (on) UI.toast('Your opponent is not responding', 5000); }, lost: () => { if (G.on) { UI.toast('Connection lost. Trying to reconnect', 5000); clearSel(); show(); paint(G.busy); } },
    dead: () => { if (G.on) UI.over('Connection lost', { reason: '' }, [UI.btn('Main menu', leave, 'hot')]); }, error: t => { if (!G.on) { UI.shut(); Net.close(); joinNote(t, true); } },
  };
  async function drain() {
    if (G.busy || !G.queue.length || !G.on) return; const d = G.queue.shift(); if (d.n !== G.st.ply) { if (d.n > G.st.ply) desync(); else drain(); return; }
    if (G.st.turn === G.me) { desync(); return; } const ok = commit(d.a, true), h = Rules.hash(G.st); if (d.h !== h || !(await ok)) desync();
  }
  // The host's board is the truth. If the two ever disagree the guest simply reloads it.
  function desync() { G.queue = []; if (Net.hosting) Net.send({ t: 'start', v: VERSION, st: G.st, you: 1 - G.me }); else Net.send({ t: 'need' }); }
  function rematch() { if (!Net.live) { UI.toast('Your opponent has left'); return; } Net.send({ t: 'again' }); if (G.want === 'them') { G.want = 'me'; restart(); } else { G.want = 'me'; UI.toast('Waiting for your opponent to accept', 6000); } }
  function restart() { UI.shut(); if (!Net.hosting) return; const st = newState(G.st.level), me = 1 - G.me; Net.send({ t: 'start', v: VERSION, st, you: 1 - me }); begin({ mode: 'net', me, bot: 0, st }); }
  function joinNote(t, bad) { const n = $('join-note'); n.textContent = t; n.classList.toggle('bad', !!bad); }
  const JOIN = 'No code? Pick a chaos level and create a room.';
  function hostRoom() {
    const code = el('div', { className: 'code' }, '·····'), info = el('p', {}, 'Creating your room…'), row = el('div', { className: 'row' }), cancel = () => { Net.close(); UI.shut(); };
    UI.open([el('h3', {}, 'Invite a friend'), info, code, row], false); row.append(UI.btn('Cancel', cancel));
    const copy = async (text, what) => { try { await navigator.clipboard.writeText(text); UI.toast(what + ' copied'); } catch (e) { UI.toast('Select the code and copy it by hand'); } };
    Net.host(Object.assign({}, netCb, { open: c => { code.textContent = c; info.textContent = 'Send this code. The game starts as soon as they join.'; row.append(UI.btn('Copy code', () => copy(c, 'Code'), 'hot')); if (location.protocol.startsWith('http')) row.append(UI.btn('Copy link', () => copy(location.origin + location.pathname + '#' + c, 'Link'), 'hot')); } }));
  }
  function joinRoom(c) { c = c.toUpperCase().replace(/[^A-Z0-9]/g, ''); if (c.length !== 5) { joinNote('Codes have 5 characters.', true); return; } joinNote('Connecting…'); Net.join(c, netCb); }

  /* ---------- menu ---------- */
  const jit = () => [0, 0, .006, .013, .024, .042][cfg.level];
  function menu() {
    UI.seg($('mode'), [{ v: 'bot', label: 'Computer', icon: 'bot' }, { v: 'net', label: 'Friend online', icon: 'globe' }, { v: 'local', label: 'Same screen', icon: 'monitor' }], cfg.mode, (v, u) => { if (v !== 'net') Net.close(); cfg.mode = v; saveCfg(); $('sec-bot').hidden = v !== 'bot'; $('sec-net').hidden = v !== 'net'; $('sec-side').style.visibility = v === 'local' ? 'hidden' : ''; $('start').textContent = v === 'net' ? 'Create a room' : 'Start game'; joinNote(JOIN); if (u) Snd.play('ui'); });
    UI.seg($('bot'), Rules.BOTS.map((b, i) => ({ v: i, label: b.name })), cfg.bot, (v, u) => { cfg.bot = v; saveCfg(); $('bot-note').textContent = Rules.BOTS[v].blurb; if (u) Snd.play('ui'); });
    UI.seg($('side'), [{ v: 'white', label: 'White' }, { v: 'random', label: '', icon: 'dices', title: 'Random side' }, { v: 'black', label: 'Black' }], cfg.side, (v, u) => { cfg.side = v; saveCfg(); if (u) Snd.play('ui'); });
    UI.seg($('set'), Object.entries(Pieces.SETS).map(([k, s]) => ({ v: k, label: '', title: s.name + ': ' + s.note, swatch: `linear-gradient(115deg, ${s.side[0].base} 0 50%, ${s.side[1].base} 50%)` })), cfg.set, (v, u) => { if (!u) return; cfg.set = v; saveCfg(); applySet(); Snd.play('magic'); });
    const swatches = Object.values(Pieces.SETS); [...$('set').children].forEach((b, i) => { b.firstChild.style.background = `linear-gradient(115deg, ${swatches[i].side[0].base} 0 45%, ${swatches[i].side[1].vein} 45% 58%, ${swatches[i].side[1].base} 58%)`; });
    UI.seg($('chaos'), Rules.LEVELS.map((l, i) => ({ v: i, label: '', title: l.name })), cfg.level, (v, u) => {
      cfg.level = v; saveCfg(); const L = Rules.LEVELS[v]; [...$('chaos').children].forEach((b, i) => b.classList.toggle('on', i <= v)); $('chaos-note').replaceChildren(el('b', {}, L.name), L.blurb); View.jitter = jit(); View.meter = v / 5; if (u) { View.wave(.25 + v * .4); View.shake(v * .12); Snd.play(v > 3 ? 'slam' : v > 1 ? 'thud' : 'tap'); }
    });
    [...$('chaos').children].forEach((b, i) => { b.append(el('i', { style: `height:${24 + i * 13.5}%;--heat:${i * 20}%` })); });
    $('start').onclick = () => { if (cfg.mode === 'net') { hostRoom(); return; } const me = cfg.mode === 'local' ? 0 : pickSide(cfg.side); begin({ mode: cfg.mode, me, bot: cfg.bot, st: newState(cfg.level) }); };
    $('resume').onclick = () => { const g = store.get('game', null); if (g && validState(g.st)) { g.st.crates = g.st.crates || []; begin({ mode: g.mode === 'local' ? 'local' : 'bot', me: g.me ? 1 : 0, bot: Rules.BOTS[g.bot] ? g.bot : 1, st: g.st }); } else { store.del('game'); resumeBtn(); } };
    $('menu-help').onclick = () => UI.help(); $('menu-full').onclick = full; fullLabel(); $('join').onsubmit = e => { e.preventDefault(); joinRoom($('code').value); };
  }

  try { View.init($('stage'), { set: cfg.set, quality: cfg.quality }); } catch (e) { console.error(e); document.body.replaceChildren(el('p', { style: 'padding:40px;font-size:18px' }, 'Random Chess needs WebGL to draw the board. Turn on hardware acceleration in your browser, or try another browser.')); return; }
  document.documentElement.dataset.set = cfg.set; View.speed = TAU[cfg.speed] || 1; menu(); toMenu();
  const link = location.hash.slice(1); if (/^[A-Za-z0-9]{5}$/.test(link)) { history.replaceState(null, '', location.pathname + location.search); $('mode').children[1].click(); $('code').value = link.toUpperCase(); joinRoom(link); }
  window.RC = { G, begin, commit, cfg }; // handy in the console
})();

/* DOM helpers and every panel of the interface. No game logic. */
const UI = (() => {
  const $ = id => document.getElementById(id);
  function el(tag, props, ...kids) {
    const e = document.createElement(tag);
    for (const k in props || {}) { const v = props[k]; if (k === 'html') e.innerHTML = v; else if (k === 'on') e.addEventListener('click', v); else if (k in e && k !== 'style') e[k] = v; else e.setAttribute(k, v); }
    for (const c of kids.flat()) if (c !== null && c !== undefined && c !== false) e.append(c);
    return e;
  }
  const put = (root, ...kids) => root.replaceChildren(...kids.flat().filter(x => x !== null && x !== undefined && x !== false));
  const icon = (n, s) => { const t = document.createElement('template'); t.innerHTML = iconSVG(n, s); return t.content.firstChild; };
  const turns = left => Math.max(1, Math.ceil(left / 2));
  const about = t => { const T = Rules.TYPES[t], A = T.born && Rules.ABILITIES[T.born]; return T.how + (A ? ' Built-in ability, ' + A.name + ': ' + A.how[0].toLowerCase() + A.how.slice(1) : ''); };
  const plural = (n, w) => n + ' ' + w + (n === 1 ? '' : 's');
  const SIDE = ['White', 'Black', 'The Reality King'];

  /* radio group with arrow keys */
  function seg(root, items, value, onPick) {
    root.replaceChildren(...items.map(it => {
      const b = el('button', { type: 'button', on: () => pick(it.v, true) }, it.icon && icon(it.icon, 17), it.swatch && el('i', { className: 'swatch', style: 'background:' + it.swatch }), it.label);
      b.setAttribute('role', 'radio'); if (it.title) { b.title = it.title; b.setAttribute('aria-label', it.title); } b.dataset.v = it.v; return b;
    }));
    function paint(v) { for (const b of root.children) { const on = b.dataset.v === String(v); b.setAttribute('aria-checked', on); b.tabIndex = on ? 0 : -1; } }
    function pick(v, user) { paint(v); onPick(v, user); }
    root.onkeydown = e => { const d = { ArrowRight: 1, ArrowDown: 1, ArrowLeft: -1, ArrowUp: -1 }[e.key]; if (!d) return; e.preventDefault(); const l = [...root.children], i = l.findIndex(b => b.getAttribute('aria-checked') === 'true'), n = l[(i + d + l.length) % l.length]; n.focus(); n.click(); };
    pick(value, false);
  }

  /* ---------- dialogs ---------- */
  const dlg = $('dlg'); let onClose = null;
  dlg.addEventListener('close', () => { const f = onClose; onClose = null; dlg.replaceChildren(); if (f) f(); });
  dlg.addEventListener('click', e => { if (e.target === dlg && dlg.dataset.soft) dlg.close(); });
  dlg.addEventListener('cancel', e => { if (!dlg.dataset.soft) e.preventDefault(); });
  function open(kids, soft, closed) { if (dlg.open) { onClose = null; dlg.close(); } dlg.classList.remove('wide'); dlg.replaceChildren(...kids.filter(Boolean)); if (soft) dlg.dataset.soft = 1; else delete dlg.dataset.soft; dlg.scrollTop = 0; dlg.showModal(); setTimeout(() => { onClose = closed || null; }, 0); }
  const shut = () => { onClose = null; if (dlg.open) dlg.close(); };
  const xBtn = () => el('button', { className: 'close', type: 'button', 'aria-label': 'Close', on: () => dlg.close() }, icon('x'));
  const btn = (label, fn, cls) => el('button', { className: 'btn ' + (cls || ''), type: 'button', on: () => { Snd.play('ui'); fn(); } }, label);

  function confirm(title, text, yes, fn) { open([el('h3', {}, title), el('p', {}, text), el('div', { className: 'row' }, btn('Cancel', shut), btn(yes, () => { shut(); fn(); }, 'hot'))], true); }

  function promo(list, c, done) {
    open([el('h3', {}, 'Promote to'), el('div', { className: 'promo' }, list.map(t => el('button', { type: 'button', on: () => { shut(); done(t); } }, el('img', { src: View.thumb(t, c), alt: '' }), el('b', {}, Rules.TYPES[t].name), el('span', {}, Rules.TYPES[t].how))))], true, () => done(null));
  }

  function help(tab) {
    const body = el('div', { className: 'list' }), T = Rules.TYPES;
    const line = (pic, name, text) => el('div', {}, pic, el('div', {}, el('b', {}, name), el('p', {}, text))), ic = n => el('span', { className: 'ic' }, icon(n));
    const pages = {
      basics: () => [
        line(ic('check'), 'It starts as normal chess', 'Checkmate still wins. You can never move into check, whatever the board is doing.'),
        line(ic('dices'), 'Then the randomizer kicks in', 'The meter in the side panel, and the strip around the edge of the board, show when the next chaos event hits. Higher chaos means more often and nastier.'),
        line(ic('zap'), 'Pieces can gain abilities', 'A yellow badge above a piece means its ability is ready, grey means recharging. Select the piece, press the ability button, then pick a target. Using it takes your turn.'),
        line(ic('sword'), 'Green badges are always on', 'They change how that piece moves, with nothing to press.'),
        line(ic('crown'), 'Kings are special', 'Abilities, bombs, meteors and random events never kill a king. The game ends by checkmate, or by the goal of the mode you picked.'),
        line(ic('video'), 'Look around', 'Drag the background to turn the board, scroll or pinch to zoom, press F for full screen. Select an enemy piece to see where it can go.'),
      ],
      modes: () => Object.values(Rules.MODES).map(m => line(ic(m.icon), m.name, m.how)),
      pieces: () => ['p', 'n', 'b', 'r', 'q', 'k', 'y'].concat(Rules.EXOTIC).map(t => line(el('img', { src: View.thumb(t, 0), alt: '' }), T[t].name, about(t))),
      powers: () => Object.values(Rules.ABILITIES).map(a => line(ic(a.icon), a.name, a.how + ' Recharges in ' + a.cd + ' turns.')).concat(Object.values(Rules.TRAITS).map(a => line(ic(a.icon), a.name, a.how))),
      events: () => Object.values(Rules.EVENTS).map(e => line(ic(e.icon), e.name, e.desc + ' (' + Rules.LEVELS[e.tier].name + (e.tier < 5 ? ' and up)' : ' only)'))),
    };
    const tabs = el('div', { className: 'seg tabs' }); tabs.setAttribute('role', 'radiogroup'); tabs.setAttribute('aria-label', 'Topic');
    open([xBtn(), el('h3', {}, 'How it works'), tabs, body], true);
    seg(tabs, [{ v: 'basics', label: 'Basics' }, { v: 'modes', label: 'Modes' }, { v: 'pieces', label: 'Pieces' }, { v: 'powers', label: 'Abilities' }, { v: 'events', label: 'Events' }], tab || 'basics', v => body.replaceChildren(...pages[v]()));
  }

  function settings(cfg, change) {
    const row = (label, note, key, items) => { const s = el('div', { className: 'seg' }); s.setAttribute('role', 'radiogroup'); s.setAttribute('aria-label', label); seg(s, items, cfg[key], (v, user) => { if (user) change(key, v); }); return el('div', { className: 'opt' }, el('div', {}, label, note && el('small', {}, note)), s); };
    open([xBtn(), el('h3', { style: 'margin-bottom:16px' }, 'Settings'),
      row('Animation speed', '', 'speed', [{ v: 'normal', label: 'Normal' }, { v: 'fast', label: 'Fast' }]),
      row('Graphics', 'Use Light if it stutters', 'quality', [{ v: 'high', label: 'Full' }, { v: 'low', label: 'Light' }]),
      row('Turn the board', 'Same-screen games only', 'flip', [{ v: 'on', label: 'Every move' }, { v: 'off', label: 'Never' }]),
      row('Piece set', '', 'set', Object.entries(Pieces.SETS).map(([k, s]) => ({ v: k, label: s.name }))),
    ], true);
  }

  const WHY = { checkmate: 'Checkmate.', capture: 'The king was captured.', hill: 'The king took the hill.', wiped: 'The last side with anything left standing.', bothbare: 'The disasters left nothing but kings.', stripped: 'A king was left without an army, and reality took over.', resign: 'By resignation.', left: 'The opponent left.', stalemate: 'Stalemate: no legal moves left.', fifty: '50 moves without a capture or pawn move.', repetition: 'The same position came up three times.', material: 'Not enough pieces left to checkmate.' };
  function over(title, res, buttons) { open([el('h3', {}, title), el('p', {}, WHY[res.reason] || ''), el('div', { className: 'row' }, buttons)], true); }

  /* ---------- choosing a mode ---------- */
  function modeButton(id, fn) { const m = Rules.MODES[id], b = $('gmode'); b.onclick = fn; put(b, el('span', { className: 'ic' }, icon(m.icon, 24)), el('span', { className: 'who' }, el('small', {}, 'Game mode'), el('b', {}, m.name), el('span', {}, m.short)), el('span', { className: 'go' }, 'Change')); }
  function modes(now, done) {
    open([xBtn(), el('h3', {}, 'Pick a mode'), el('div', { className: 'modes' }, Object.entries(Rules.MODES).map(([id, m]) => el('button', { type: 'button', 'aria-pressed': String(id === now), on: () => { shut(); done(id); } }, el('span', { className: 'ic' }, icon(m.icon, 22)), el('b', {}, m.name), el('span', {}, m.how))))], true); dlg.classList.add('wide');
  }

  /* ---------- a Reality King chooses what happens next ---------- */
  function offer(st, done) {
    const root = $('offer'); if (!st) { root.hidden = true; root.dataset.key = ''; return; }
    const key = st.ply + st.pick.opts.join(); if (root.dataset.key === key) return; root.dataset.key = key; root.hidden = false; const two = st.pick.c < 2;
    put(root, el('h3', {}, 'Bend reality'), el('p', {}, 'Pick what happens next.'), el('div', { className: 'opts' }, st.pick.opts.map(id => { const e = Rules.EVENTS[id]; return el('button', { type: 'button', on: () => { Snd.play('ui'); done(id); } }, el('span', { className: 'ic' }, icon(e.icon, 26)), el('b', {}, e.name), el('span', {}, e.desc), two && e.solo && el('em', {}, 'Only helps you')); })));
  }

  /* ---------- shop ---------- */
  const ware = it => { const [k, id] = it.split(':'); return k === 'p' ? Rules.TYPES[id] : k === 'a' ? Rules.ABILITIES[id] : Rules.EXTRAS[id]; };
  let aisle = 'p';
  function shop(st, buy) {
    const c = st.turn, have = st.coins[c], body = el('div', { className: 'promo' }), tabs = el('div', { className: 'seg tabs' }); tabs.setAttribute('role', 'radiogroup'); tabs.setAttribute('aria-label', 'Shelf');
    open([xBtn(), el('h3', {}, 'Shop'), el('p', {}, el('span', { className: 'coins' }, plural(have, 'coin')), ' to spend. Buying does not use up your move. To sell a piece, select it on the board.'), tabs, body], true); dlg.classList.add('wide');
    seg(tabs, [{ v: 'p', label: 'Pieces' }, { v: 'a', label: 'Abilities' }, { v: 'x', label: 'Tricks' }], aisle, v => {
      aisle = v; const l = Rules.wares().filter(it => it[0] === v).sort((a, b) => Rules.cost(a) - Rules.cost(b));
      put(body, l.map(it => { const w = ware(it), n = Rules.cost(it); return el('button', { type: 'button', disabled: n > have, on: () => { shut(); buy(it); } }, v === 'p' ? el('img', { src: View.thumb(it.slice(2), c), alt: '' }) : el('span', { className: 'ic' }, icon(w.icon, 26)), el('b', {}, w.name), el('span', { className: 'coins' }, plural(n, 'coin')), el('span', {}, v === 'p' ? about(it.slice(2)) : w.how)); }));
    });
  }

  /* ---------- side panel ---------- */
  function plate(root, o) {
    const took = Object.entries(o.took.reduce((a, t) => { a[t] = (a[t] || 0) + 1; return a; }, {})).sort((a, b) => Rules.TYPES[b[0]].v - Rules.TYPES[a[0]].v);
    root.className = 'plate' + (o.live ? ' live' : '') + (o.danger ? ' danger' : '');
    const say = [...root.querySelectorAll('.says')]; // keep a passing emoji alive through redraws
    put(root, el('img', { className: 'face', src: View.thumb(o.face || 'k', o.c), alt: SIDE[o.c] }), el('div', { className: 'who' }, el('b', {}, o.name), el('span', {}, o.status), o.coins !== null && o.coins !== undefined && el('span', { className: 'coins' }, plural(o.coins, 'coin'))), el('div', { className: 'plus', title: 'Material lead' }, o.plus > 0 ? '+' + o.plus : ''),
      el('div', { className: 'took' }, took.flatMap(([t, n]) => Array.from({ length: n }, () => el('img', { src: View.thumb(t, 1 - o.c), alt: Rules.TYPES[t].name, title: Rules.TYPES[t].name })))),
      o.emote && el('div', { className: 'emotes' }, EMOTES.map((e, i) => el('button', { type: 'button', 'aria-label': 'Send ' + e, on: () => o.emote(i) }, e))), say);
  }
  const EMOTES = ['👏', '😂', '😱', '🔥', '🤝', '😈'];
  function say(root, i) { if (!EMOTES[i]) return; root.querySelectorAll('.says').forEach(x => x.remove()); const s = el('div', { className: 'says' }, EMOTES[i]); root.append(s); setTimeout(() => s.remove(), 2400); }

  let shown = new Set();
  function rules(st) {
    const list = [], E = Rules.EVENTS;
    const add = (key, ic, name, text, left, side) => list.push({ key, ic, name, text, left, side });
    if (st.extra[0] || st.extra[1]) add('extra', 'fast-forward', 'Extra move', (st.extra[0] && st.extra[1] ? 'Both sides move' : SIDE[st.extra[0] ? 0 : 1] + ' moves') + ' twice on the next turn.');
    if (st.meteors.length) add('met', 'mountain', 'Meteors incoming', plural(st.meteors.length, 'marked square') + '.', st.meteors[0].left);
    const b = st.b.find(p => p && p.bomb); if (b) add('bomb', 'bomb', 'Ticking bomb', 'On the ' + SIDE[b.c].toLowerCase() + ' ' + Rules.TYPES[b.t].name.toLowerCase() + '. Destroys everything around it.', b.bomb);
    if (st.portal) add('portal', 'orbit', 'Portals', E.portals.desc, st.portal.left);
    for (const r of st.rules.slice().reverse()) add(r.id, E[r.id].icon, E[r.id].name, r.row === undefined ? E[r.id].desc : 'Row ' + (r.row + 1) + ' slides one square right every turn.', r.left, r.side);
    if (st.crates && st.crates.length) add('crates', 'package-open', 'Loot crates', plural(st.crates.length, 'crate') + ' left. Land on one to gain an ability.');
    for (const [k, id] of [['egg', 'eggs'], ['mine', 'minefield'], ['star', 'stars'], ['tramp', 'tramps'], ['potion', 'potions']]) { const l = (st.items || []).filter(q => q.k === k); if (l.length) add(id, E[id].icon, E[id].name, { egg: plural(l.length, 'egg') + ' left. Step on one to break it.', mine: plural(l.length, 'mine') + ' left. Do not step on them.', star: plural(l.length, 'star') + ' left. Step on one to upgrade a piece.', tramp: plural(l.length, 'trampoline') + ' left. Lands you somewhere random.', potion: plural(l.length, 'potion') + ' left. Good or bad, who knows.' }[k], k === 'egg' ? l[0].left : 0); }
    if (st.away && st.away.length) add('away', 'satellite', 'Abducted', st.away.map(a => SIDE[a.p.c] + '\'s ' + Rules.TYPES[a.p.t].name).join(' and ') + ' will be back, changed.', st.away[0].left);
    if (st.promos.length > 4) add('promos', 'user-plus', 'New promotions', st.promos.slice(4).map(t => Rules.TYPES[t].name).join(', ') + '.');
    const root = $('rules'); root.hidden = !list.length;
    root.replaceChildren(...list.map(r => { const low = r.left > 0 && r.left <= 4; return el('div', { className: 'rule' + (shown.has(r.key) ? '' : ' new'), title: r.text }, el('span', { className: 'ic' }, icon(r.ic, 18)), el('div', {}, el('b', {}, r.name), r.side >= 0 && el('span', { className: 'tag s' + r.side }, SIDE[r.side] + ' only'), el('p', {}, r.text)), r.left > 0 ? el('span', { className: 'left' + (low ? ' low' : ''), title: plural(turns(r.left), 'turn') + ' left' }, plural(turns(r.left), 'turn')) : el('span')); }));
    shown = new Set(list.map(r => r.key));
    // One line with a meter for everything that is counting down.
    const every = Rules.every(st), c = $('count'), rows = [], row = (label, left, of, word) => { rows.push(el('p', {}, label, el('b', {}, plural(left, word || 'move')))); rows.push(el('div', { className: 'pips' + (left <= 2 && of > 3 || left === 1 && of <= 3 ? ' soon' : '') }, Array.from({ length: of }, (_, i) => el('i', { className: i < of - left ? 'on' : '' })))); };
    if (st.wall > 0) row('The wall falls in', turns(st.wall), 10, 'turn');
    else if (st.mode === 'survival') rows.push(el('p', {}, 'A disaster after every move'));
    else if (every) row('Next chaos in', st.nextIn, every);
    if (st.mode === 'extreme') row('Reality bends in', st.pick ? 3 : st.pickIn[2], 3, 'round');
    if (st.mode === 'rule') for (const k of [0, 1]) row(SIDE[k] + ' picks in', st.pickIn[k], 3);
    c.hidden = !rows.length; c.replaceChildren(...rows);
  }

  /* ---------- the card at the bottom: what is this piece, what can it do ---------- */
  function card(o) {
    const root = $('card'); if (!o) { root.hidden = true; return; } const p = o.p, T = Rules.TYPES[p.t], st = [];
    if (o.hint) st.push(['', o.hint]);
    else {
      if (p.fz) st.push(['bad', 'Frozen for ' + plural(turns(p.fz), 'turn') + '.']);
      if (p.bomb) st.push(['bad', 'Carrying a bomb: ' + plural(turns(p.bomb), 'turn') + '.']);
      if (p.pox) st.push(['bad', 'Sick: dies in ' + plural(turns(p.pox), 'turn') + ' unless it captures something.']);
      if (p.link) st.push(['bad', 'Blood pact: dies if its partner dies.']);
      if (p.sh) st.push(['', 'Shielded: blocks one capture.']);
      if (p.t === 'j') st.push(['', 'Right now it moves like a ' + Rules.TYPES[p.mi || 'n'].name.toLowerCase() + '.']);
      for (const k of p.tr || []) st.push(['', Rules.TRAITS[k].name + '. ' + Rules.TRAITS[k].how]);
      if (!o.acts) for (const a of p.ab || []) st.push(['', 'Has ' + Rules.ABILITIES[a.k].name + (a.cd ? ', ready in ' + plural(a.cd, 'turn') : ', ready now') + '.']);
    }
    root.hidden = false;
    put(root, el('img', { src: View.thumb(p.t, p.c), alt: '' }), el('div', { className: 'who' }, el('b', {}, T.name), !o.hint && el('p', {}, T.how), st.map(s => el('p', { className: 'st ' + s[0] }, s[1]))),
      o.acts && (p.ab || o.sell) && el('div', { className: 'acts' }, el('button', { type: 'button', className: 'act', 'aria-pressed': String(!o.mode), on: () => o.acts(null) }, icon('footprints'), 'Move'), (p.ab || []).map(a => { const A = Rules.ABILITIES[a.k], n = o.count(a.k); return el('button', { type: 'button', className: 'act' + (a.cd ? '' : ' ready'), title: A.how, 'aria-pressed': String(o.mode === a.k), disabled: !!a.cd || !n, on: () => o.acts(a.k) }, icon(A.icon), A.name, el('small', {}, a.cd ? 'in ' + plural(a.cd, 'turn') : n ? 'Ready' : 'No target')); }), o.sell && el('button', { type: 'button', className: 'act', on: o.sell }, icon('coins'), 'Sell', el('small', {}, 'for ' + plural(Rules.resale(p), 'coin')))));
  }

  // While placing something from the shop.
  function placing(it, cancel) { const root = $('card'), w = ware(it); root.hidden = false; put(root, el('div', { className: 'who' }, el('b', {}, w.name), el('p', {}, 'Pick a glowing square.')), el('div', { className: 'acts' }, el('button', { type: 'button', className: 'act', on: cancel }, icon('x'), 'Cancel'))); }

  let tt = 0;
  function toast(text, ms) { const t = $('toast'); t.textContent = text; t.classList.add('on'); clearTimeout(tt); tt = setTimeout(() => t.classList.remove('on'), ms || 2600); }

  /* ---------- slot-machine reveal ---------- */
  let reelJob = 0;
  async function reel(f, st, o) {
    if (f.quick || f.by !== undefined) return flash(f, st, o || {}); const job = ++reelJob, root = $('reel'), E = Rules.EVENTS, ev = E[f.id], keys = Object.keys(E), H = innerWidth <= 860 ? 72 : 104, N = 17;
    const seq = Array.from({ length: N }, () => E[keys[Math.floor(Math.random() * keys.length)]].icon).concat(ev.icon), strip = el('div', { className: 'strip' }, seq.map(n => el('div', {}, icon(n, 56))));
    const r = st.rules.find(x => x.id === f.id), meta = [f.side < 0 ? 'Affects both sides' : SIDE[f.side] + ' only', r && 'Lasts ' + plural(turns(r.left), 'turn')].filter(Boolean).join(', ');
    root.className = 'spin'; root.hidden = false; root.replaceChildren(el('div', { className: 'win' }, strip), el('div', { className: 'txt' }, el('div', { className: 'meta' }, meta), el('h3', {}, ev.name), el('p', {}, f.text), el('small', {}, 'Click to continue')));
    let skip; const skipped = new Promise(res => { skip = res; }); root.onclick = () => skip();
    let go = true; const spin = strip.animate([{ transform: 'translateY(0)' }, { transform: `translateY(${-N * H}px)` }], { duration: f.nth ? 650 : 1150, easing: 'cubic-bezier(.15,.7,.2,1)', fill: 'forwards' });
    (async () => { for (let i = 0; i < 13 && go; i++) { Snd.play('tick'); await new Promise(q => setTimeout(q, 38 + i * i * 1.1)); } })();
    await Promise.race([View.wait(f.nth ? .7 : 1.2), skipped]); go = false; if (job !== reelJob) return; spin.finish(); root.className = 'landed'; Snd.play('reveal'); View.shake(.45); View.wave(.8);
    let skip2; const s2 = new Promise(res => { skip2 = res; }); root.onclick = () => skip2(); await Promise.race([new Promise(q => setTimeout(q, 2900 + f.text.length * 30)), s2]); if (job === reelJob) root.classList.add('dock');
  }
  // No slot machine: the event was chosen by someone, or there are too many to spin for each.
  async function flash(f, st, o) {
    const job = ++reelJob, root = $('reel'), ev = Rules.EVENTS[f.id], picked = f.by !== undefined, meta = picked ? (o.mine ? 'You picked' : SIDE[f.by] + ' picked') : f.of ? (f.at < f.of / 2 ? 'Disaster ' + (f.at + 1) : 'Chaos ' + (f.at + 1 - f.of / 2)) + ' of ' + f.of / 2 : 'Disaster';
    root.hidden = false; root.className = picked ? 'landed' : 'quick'; put(root, el('div', { className: 'win' }, el('div', { className: 'strip' }, el('div', {}, icon(ev.icon, 56)))), el('div', { className: 'txt' }, el('div', { className: 'meta' }, meta), el('h3', {}, ev.name), el('p', {}, f.text), picked && el('small', {}, 'Click to continue')), !picked && f.of && o.skip && el('button', { type: 'button', className: 'btn', on: e => { e.stopPropagation(); o.skip(); } }, 'Skip to the end'));
    Snd.play(picked ? 'reveal' : 'tick'); View.shake(.3); let go; const next = new Promise(res => { go = res; }); root.onclick = () => go();
    await Promise.race([new Promise(q => setTimeout(q, picked ? (o.mine ? 1500 : 2600 + f.text.length * 28) : f.of ? 1700 : 1500)), next]); if (picked && job === reelJob) root.classList.add('dock');
  }
  async function reelEnd(f) { const job = reelJob; if (f && f.quick) { setTimeout(() => { if (job === reelJob) $('reel').hidden = true; }, 5000); return; } await View.wait(1); if (job === reelJob) $('reel').hidden = true; }
  function reelKill() { reelJob++; $('reel').hidden = true; }

  return { $, el, put, icon, seg, open, shut, btn, confirm, promo, help, settings, over, plate, say, rules, card, placing, modeButton, modes, offer, shop, ware, toast, reel, reelEnd, reelKill, plural, SIDE, resetRules() { shown = new Set(); } };
})();

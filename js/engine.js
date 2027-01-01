/* RANDOM CHESS — rules engine.
   Pure logic, no DOM. The whole thing lives inside one function so its source can be
   handed to a Web Worker as a Blob (that keeps the game working from file://).
   State is plain JSON and every dice roll comes from state.rng, so two online players
   who apply the same actions always end up with the same board. */
function createEngine() {
  'use strict';

  const ORTH = [[1, 0], [-1, 0], [0, 1], [0, -1]];
  const DIAG = [[1, 1], [1, -1], [-1, 1], [-1, -1]];
  const ALL8 = ORTH.concat(DIAG);
  const KNIGHT = [[1, 2], [2, 1], [-1, 2], [-2, 1], [1, -2], [2, -1], [-1, -2], [-2, -1]];
  const CAMEL = [[1, 3], [3, 1], [-1, 3], [-3, 1], [1, -3], [3, -1], [-1, -3], [-3, -1]];
  const RING2 = [];
  for (let x = -2; x <= 2; x++) for (let y = -2; y <= 2; y++) if (Math.max(Math.abs(x), Math.abs(y)) === 2) RING2.push([x, y]);
  const FLY = ALL8.map(d => [d[0] * 2, d[1] * 2]).concat(ALL8.map(d => [d[0] * 3, d[1] * 3]));

  const TYPES = {
    p: { name: 'Pawn', v: 100, how: 'Steps forward, captures diagonally.' },
    n: { name: 'Knight', v: 320, how: 'Leaps in an L and slams down.' },
    b: { name: 'Bishop', v: 335, how: 'Glides along diagonals.' },
    r: { name: 'Rook', v: 500, how: 'Charges in straight lines.' },
    q: { name: 'Queen', v: 950, how: 'Any direction, any distance.' },
    k: { name: 'King', v: 0, how: 'One step any way. Immune to abilities and disasters.' },
    c: { name: 'Chancellor', v: 850, how: 'Rook and knight in one.' },
    a: { name: 'Archbishop', v: 800, how: 'Bishop and knight in one.' },
    z: { name: 'Amazon', v: 1250, how: 'Queen and knight in one.' },
    x: { name: 'Cannon', v: 430, how: 'Rolls like a rook. Captures by firing over exactly one piece.' },
    g: { name: 'Phantom', v: 390, how: 'Drifts up to 2 squares through anything. Captures only next to itself.' },
    o: { name: 'Golem', v: 370, how: 'Tumbles up to 2 squares. Armoured: survives the first hit.' },
    j: { name: 'Jester', v: 420, how: 'Moves like a different piece after every turn you take.' },
    d: { name: 'Drake', v: 480, how: 'Flies exactly 2 or 3 squares in any direction, over anything.' },
  };
  Object.assign(TYPES, {
    e: { name: 'Elephant', v: 440, how: 'Steps 1 straight or leaps 2 any way. Its landing shoves enemies back a square.' },
    f: { name: 'Frog', v: 300, how: 'Hops 1 or leaps over a neighbour. Captures the enemy it leaps over.' },
    h: { name: 'Kangaroo', v: 290, how: 'Runs in any line to the first piece, bounces over it and lands right behind.' },
    i: { name: 'Archer', v: 430, how: 'Walks 1 square. Shoots enemies up to 3 squares away without moving.' },
    l: { name: 'Lich', v: 460, how: 'Up to 3 diagonally or 1 straight. Each capture raises a pawn where it stood.' },
    m: { name: 'Magnet', v: 450, how: 'Slides up to 5 straight, then pulls the first piece in each straight line a square closer.' },
    s: { name: 'Serpent', v: 500, how: 'Slithers in a zigzag, as far as it likes.' },
    t: { name: 'Tank', v: 560, how: 'Drives up to 4 straight. Its shot also destroys the piece right behind the target.' },
    u: { name: 'Unicorn', v: 560, how: 'Keeps leaping like a knight in one direction until something is in the way.' },
    v: { name: 'Bomber', v: 270, how: 'Steps 1 any way, or 2 straight. Capturing blows up itself and everything around it.' },
    w: { name: 'Wizard', v: 360, how: 'Steps 1 diagonally or jumps 3 squares and 1 across.' },
    y: { name: 'Reality King', v: 0, how: 'Moves like a king, a knight and a rook. Picks the chaos every 3 moves.' },
  });
  // Third wave. The alphabet ran out, so these have whole words as ids. `born` is an ability the piece always comes with.
  Object.assign(TYPES, {
    ninja: { name: 'Ninja', v: 370, born: 'strike', how: 'Steps 1 straight or jumps 2 diagonally.' },
    angel: { name: 'Angel', v: 430, born: 'revive', how: 'Glides up to 4 squares diagonally, or steps 1 straight.' },
    goblin: { name: 'Goblin', v: 300, born: 'mine', how: 'Steps 1 any way, or jumps 2 straight.' },
    mason: { name: 'Mason', v: 380, born: 'build', how: 'Moves up to 3 squares straight.' },
    hound: { name: 'Hellhound', v: 450, born: 'flame', how: 'Three heads. Leaps like a knight or steps 1 straight.' },
    general: { name: 'General', v: 470, born: 'rally', how: 'Steps 1 any way or leaps like a knight.' },
    pirate: { name: 'Pirate', v: 500, born: 'hook', how: 'Moves up to 3 squares in any direction.' },
    witch: { name: 'Witch', v: 460, born: 'hex', how: 'Flies exactly 1 or 3 squares in any direction, over anything.' },
    vampire: { name: 'Vampire', v: 480, how: 'Leaps like a knight or moves up to 2 diagonally. Every capture gives it a shield.' },
    rhino: { name: 'Rhino', v: 380, how: 'Charges straight and cannot stop until something is in the way. Can also step 1 diagonally, without capturing.' },
    spider: { name: 'Spider', v: 540, how: 'Jumps to any square exactly 2 away. Webs the strongest enemy next to where it lands for 1 turn.' },
    mimic: { name: 'Mimic', v: 360, how: 'Leaps like a knight. Turns into whatever it captures, except pawns and kings.' },
    slime: { name: 'Slime', v: 320, how: 'Oozes 1 square any way. When captured, it splits into two pawns.' },
    hedgehog: { name: 'Hedgehog', v: 280, how: 'Rolls 1 square any way or 2 straight. Whatever captures it by moving onto it dies too, except a king.' },
    gargoyle: { name: 'Gargoyle', v: 430, how: 'Moves up to 4 diagonally or 1 straight. Moves can only capture it from the square right next to it.' },
  });
  const EXOTIC = ['c', 'a', 'z', 'x', 'g', 'o', 'j', 'd', 'e', 'f', 'h', 'i', 'l', 'm', 's', 't', 'u', 'v', 'w', 'ninja', 'angel', 'goblin', 'mason', 'hound', 'general', 'pirate', 'witch', 'vampire', 'rhino', 'spider', 'mimic', 'slime', 'hedgehog', 'gargoyle'];
  const GIFTED = EXOTIC.filter(t => TYPES[t].born);
  const LEAPERS = ['n', 'c', 'a', 'z', 'u', 'y', 'hound', 'general', 'vampire', 'mimic'], BUSY = ['e', 'm', 't', 'v', 'l', 'spider'];
  const royal = p => p.t === 'k' || p.t === 'y';        // cannot be hurt by anything but a move
  const crown = p => p.c < 2 && royal(p);                // the king whose loss ends the game
  // Side 2 is the Reality King of the three-player mode: one piece, its own turn, and no army.
  const worth = p => p.t === 'y' && p.c === 2 ? 900 : TYPES[p.t].v;
  const UP = { p: 'n', n: 'u', b: 'a', r: 'c', q: 'z' }, DOWN = { z: 'q', q: 'r', c: 'r', a: 'b', r: 'b', t: 'r', u: 'n' };

  /* `min` is the lowest chaos level that makes sense, `chaos` is what the level means in that mode. */
  const MODES = {
    std: { name: 'Standard', icon: 'crown', short: 'Chess with a randomizer.', how: 'Normal chess, with chaos events at the pace you pick. Checkmate wins.' },
    survival: { name: 'Survival', icon: 'skull', min: 1, chaos: 'Disaster strength', short: 'A disaster after every single move.', how: 'Nothing but disasters, one after every move. Win by checkmate, or be the last side with anything left besides a king.' },
    ten: { name: 'Time and 10', icon: 'hourglass', chaos: 'Chaos after the storm', short: '10 turns to prepare, then all hell breaks loose.', how: 'A wall splits the board. You each get 10 turns to set up behind it. Then it falls, and 10 disasters and 10 chaos events hit in a row.' },
    extreme: { name: 'Extreme player', icon: 'users', short: 'A third player bends reality.', how: 'White against Black against the Reality King, who plays alone and picks a chaos event every 3 moves. Every pick also gives him a shield that blocks one capture. He wins if either side is down to just its king. Capture him and he has lost, but he keeps picking.' },
    shop: { name: 'Shop', icon: 'shopping-cart', short: 'Earn coins. Buy and sell anything.', how: 'Collect coins from the board and by capturing. Spend them on pieces, abilities and tricks, before you move. Sell what you do not need.' },
    rule: { name: 'Rule', icon: 'scroll-text', min: 1, chaos: 'How wild the choices get', short: 'Both kings pick the chaos.', how: 'Both kings are Reality Kings. They move like a king, a knight and a rook, and pick a chaos event every 3 moves. Nothing else is random.' },
    mystery: { name: 'Mystery army', icon: 'dices', short: 'Random officers, the same for both.', how: 'Your back row is made of random pieces. Your opponent gets exactly the same ones.' },
    grave: { name: 'Body snatchers', icon: 'ghost', short: 'Captured pieces join your side.', how: 'Every piece you capture comes back on your side of the board, fighting for you.' },
    hill: { name: 'Hill rush', icon: 'mountain', short: 'First king to the centre wins.', how: 'Checkmate wins, and so does walking your king safely onto one of the four centre squares.' },
  };

  const ABILITIES = {
    laser: { name: 'Laser', cd: 3, icon: 'crosshair', how: 'Vaporise the first enemy in a straight line. You stay put.' },
    blink: { name: 'Blink', cd: 3, icon: 'sparkles', how: 'Teleport to any empty square within 3.' },
    shock: { name: 'Shockwave', cd: 3, icon: 'waves', how: 'Shove every neighbour one square away.' },
    shield: { name: 'Shield', cd: 4, icon: 'shield', how: 'Block one capture for this piece or a neighbour.' },
    freeze: { name: 'Freeze', cd: 4, icon: 'snowflake', how: 'Lock the first enemy in any line for 2 of its turns.' },
    swap: { name: 'Swap', cd: 4, icon: 'arrow-left-right', how: 'Trade places with any friendly piece.' },
    recruit: { name: 'Recruit', cd: 5, icon: 'user-plus', how: 'Drop a new pawn on an adjacent square.' },
    charge: { name: 'Charge', cd: 3, icon: 'fast-forward', how: 'Sprint forward and smash the first enemy in the way.' },
    grenade: { name: 'Grenade', cd: 5, icon: 'bomb', how: 'Blow up an enemy within 3, plus the 4 squares touching it.' },
    convert: { name: 'Convert', cd: 6, icon: 'heart-handshake', how: 'Turn an adjacent light piece to your side.' },
    strike: { name: 'Shadow strike', cd: 5, icon: 'swords', how: 'Vanish, then capture an enemy within 2 squares.' },
    revive: { name: 'Revive', cd: 7, icon: 'heart-pulse', how: 'Bring back your last fallen piece, not a pawn, next to this one.' },
    mine: { name: 'Lay mine', cd: 3, icon: 'circle-dot', how: 'Hide a mine on an adjacent square. It blows up whoever steps on it, you included.' },
    build: { name: 'Build', cd: 3, icon: 'brick-wall', how: 'Put a stone block on an adjacent square. It crumbles after a few turns.' },
    flame: { name: 'Fire breath', cd: 5, icon: 'flame', how: 'Burn every enemy within 2 squares in a straight line.' },
    rally: { name: 'Rally', cd: 3, icon: 'megaphone', how: 'Every friendly pawn next to this piece steps forward.' },
    hook: { name: 'Hook', cd: 3, icon: 'anchor', how: 'Drag the first enemy in any line right up to this piece.' },
    hex: { name: 'Hex', cd: 7, icon: 'wand-sparkles', how: 'Turn an enemy within 2 squares into a frog. Not pawns.' },
  };
  const TRAITS = {
    bayonet: { name: 'Bayonet', icon: 'sword', how: 'Always on: also captures straight ahead.' },
    spring: { name: 'Springs', icon: 'rabbit', how: 'Always on: can also jump like a knight.' },
  };

  const LEVELS = [
    { name: 'Classic', blurb: 'Plain chess. No surprises.', every: 0, tier: 0, cap: 0 },
    { name: 'Mild', blurb: 'A small twist every few turns.', every: 9, tier: 1, cap: 3 },
    { name: 'Spicy', blurb: 'New pieces, portals and powers.', every: 7, tier: 2, cap: 4 },
    { name: 'Wild', blurb: 'Bombs, meteors, tilting boards.', every: 5, tier: 3, cap: 5 },
    { name: 'Unhinged', blurb: 'Traitors, black holes, constant trouble.', every: 3, tier: 4, cap: 6 },
    { name: 'Meltdown', blurb: 'Three disasters at once, over and over.', every: 3, tier: 5, cap: 8 },
  ];

  /* ---------- helpers ---------- */
  const rel = (sq, c) => c ? 7 - (sq >> 3) : sq >> 3;
  const cheb = (a, b) => Math.max(Math.abs((a & 7) - (b & 7)), Math.abs((a >> 3) - (b >> 3)));
  const near = sq => {
    const o = [];
    for (const d of ALL8) { const f = (sq & 7) + d[0], r = (sq >> 3) + d[1]; if (f >= 0 && f < 8 && r >= 0 && r < 8) o.push(r * 8 + f); }
    return o;
  };
  const NEAR = []; for (let i = 0; i < 64; i++) NEAR.push(near(i));
  const HILL = [27, 28, 35, 36];

  function rnd(s) {
    s.rng = (s.rng + 0x6D2B79F5) >>> 0;
    let t = s.rng;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  }
  const ri = (s, n) => Math.floor(rnd(s) * n);
  const pick = (s, a) => a[ri(s, a.length)];
  function shuffle(s, a) { a = a.slice(); for (let i = a.length - 1; i > 0; i--) { const j = ri(s, i + 1); const t = a[i]; a[i] = a[j]; a[j] = t; } return a; }

  function make(s, t, c) {
    const p = { id: s.nextId++, t, c, m: true };
    dress(s, p); return p;
  }
  function dress(s, p) {
    if (p.t === 'o') p.sh = 1;
    if (p.t === 'j') p.mi = pick(s, ['n', 'b', 'r', 'q']); else delete p.mi;
    // Built-in powers come and go with the shape; powers won along the way stay.
    const own = TYPES[p.t].born;
    if (p.ab) { p.ab = p.ab.filter(a => !a.own && a.k !== own); if (!p.ab.length) delete p.ab; }
    if (own) p.ab = (p.ab || []).concat({ k: own, cd: 1, own: 1 });
  }

  function newGame(level, seed, mode) {
    mode = MODES[mode] ? mode : 'std'; level = Math.max(level, MODES[mode].min || 0);
    const s = {
      b: Array(64).fill(null), turn: 0, ply: 0, ep: null, rng: seed >>> 0, nextId: 1,
      level, nextIn: LEVELS[level].every, rules: [], f: {}, blocks: [], bk: null, portal: null, meteors: [], crates: [],
      mode, items: [], coins: mode === 'shop' ? [3, 3] : [0, 0], pick: null, pickIn: [3, 3, 3], wall: mode === 'ten' ? 20 : 0, away: [], past: [], recent: [], rk: 0,
      extra: [0, 0], promos: ['q', 'r', 'b', 'n'], lost: [[], [], []], half: 0, keys: {}, result: null, last: null,
    };
    let back = 'rnbqkbnr'; if (mode === 'rule') back = 'rnbqybnr';
    if (mode === 'mystery') back = Array.from({ length: 8 }, (_, f) => f === 4 ? 'k' : pick(s, ['n', 'b', 'r', 'q'].concat(EXOTIC.filter(t => t !== 'z'))));
    for (let f = 0; f < 8; f++) {
      s.b[f] = { id: s.nextId++, t: back[f], c: 0, m: false };
      s.b[8 + f] = { id: s.nextId++, t: 'p', c: 0, m: false };
      s.b[48 + f] = { id: s.nextId++, t: 'p', c: 1, m: false };
      s.b[56 + f] = { id: s.nextId++, t: back[f], c: 1, m: false };
    }
    if (mode === 'mystery') for (let f = 0; f < 8; f++) { dress(s, s.b[f]); s.b[56 + f].sh = s.b[f].sh; if (s.b[f].mi) s.b[56 + f].mi = s.b[f].mi; if (s.b[f].ab) s.b[56 + f].ab = s.b[f].ab.map(a => Object.assign({}, a)); }
    if (mode === 'extreme') { s.rk = 1; s.b[24 + ri(s, 16)] = { id: s.nextId++, t: 'y', c: 2, m: true, sh: 1 }; }
    if (mode === 'hill') s.rules.push({ id: 'hill', side: -1, left: -1 });
    s.nextIn = every(s); refresh(s);
    s.keys[keyOf(s)] = 1;
    return s;
  }

  // Saves from older versions lack the newer fields.
  function upgrade(s) { const d = { mode: 'std', items: [], coins: [0, 0], pick: null, pickIn: [3, 3, 3], wall: 0, away: [], recent: [], past: [], rk: 0, crates: [] }; for (const k in d) if (s[k] === undefined) s[k] = d[k]; if (s.lost.length < 3) s.lost.push([]); return s; }
  // Moves between random chaos events right now. 0 = none are coming.
  const every = s => s.mode === 'survival' ? 1 : s.mode === 'rule' || s.wall > 0 ? 0 : LEVELS[s.level].every;
  // Whose decision is the game waiting for?
  const actor = s => s.pick ? s.pick.c : s.turn;
  const after = (s, c) => s.rk ? (c + 1) % 3 : 1 - c;
  function refresh(s) {
    const f = {};
    for (const r of s.rules) { const bits = r.side < 0 ? 3 : 1 << r.side; f[r.id] = (f[r.id] || 0) | bits; }
    s.f = f;
    if (s.blocks.length) { s.bk = Array(64).fill(0); for (const b of s.blocks) s.bk[b.sq] = b.kind; } else s.bk = null;
  }

  function keyOf(s) {
    let k = s.turn + '';
    for (let i = 0; i < 64; i++) { const p = s.b[i]; k += p ? p.c === 2 ? '@' : (p.c ? p.t : p.t.toUpperCase()) + (p.sh ? '+' : '') + (p.fz ? '*' : '') : '.'; }
    const K = s.b[4], k2 = s.b[60];
    if (K && K.t === 'k' && !K.m) k += 'W'; if (k2 && k2.t === 'k' && !k2.m) k += 'B';
    if (s.ep) k += s.ep.sq;
    for (const r of s.rules) k += r.id;
    if (s.mode === 'shop') k += s.coins;
    return k;
  }

  /* ---------- move generation (pseudo-legal) ---------- */
  let S, B, F, BK, PO, OUT, CAPS, LEAN;
  function bind(st, caps, lean) { S = st; B = st.b; F = st.f; BK = st.bk; PO = st.portal; OUT = []; CAPS = caps; LEAN = lean; }
  const canHit = v => !(v.t === 'p' && F.union) && !F.peace;
  const crosses = (a, b) => S.wall > 0 && (a < 32) !== (b < 32);

  function push(from, to, cap) {
    let land = to;
    if (PO) { if (to === PO.a && !B[PO.b]) land = PO.b; else if (to === PO.b && !B[PO.a]) land = PO.a; }
    const m = { k: 'm', from, to, land, cap }, p = B[from];
    if (crosses(from, to) || (cap >= 0 && B[cap].t === 'gargoyle' && cheb(from, cap) > 1) || (p.c === 2 && cap >= 0 && royal(B[cap])) || (F.noretreat && !royal(p) && rel(to, p.c) < rel(from, p.c))) { m.no = true; return m; }
    OUT.push(m); return m;
  }
  function hop(from, p, df, dr, mode) { // mode 0 = both, 1 = quiet only, 2 = capture only
    let f = (from & 7) + df; const r = (from >> 3) + dr;
    if (r < 0 || r > 7) return;
    if (f < 0 || f > 7) { if (!F.wrap) return; f = (f + 8) & 7; }
    const to = r * 8 + f;
    if (to === from || (BK && BK[to])) return;
    const v = B[to];
    if (!v) { if (mode !== 2 && !CAPS) push(from, to, -1); }
    else if (v.c !== p.c && mode !== 1 && canHit(v)) push(from, to, to);
  }
  function hops(from, p, list, mode) { for (let i = 0; i < list.length; i++) hop(from, p, list[i][0], list[i][1], mode); }
  function slide(from, p, dirs, max) {
    const wrap = F.wrap, ice = F.ice, ghost = F.ghostwalk, ric = F.ricochet;
    for (let i = 0; i < dirs.length; i++) {
      let df = dirs[i][0]; const dr = dirs[i][1];
      let f = from & 7, r = from >> 3, last = -1;
      for (let n = 0; n < max; n++) {
        f += df; r += dr;
        if (r < 0 || r > 7) break;
        if (f < 0 || f > 7) { if (wrap) f = (f + 8) & 7; else if (ric && dr && (df === 1 || df === -1)) { df = -df; f += 2 * df; } else break; }
        const to = r * 8 + f;
        if (to === from || (BK && BK[to])) break;
        const v = B[to];
        if (v) { if (v.c === p.c && ghost) continue; if (v.c !== p.c && canHit(v)) push(from, to, to); break; }
        if (ice) last = to; else if (!CAPS) push(from, to, -1);
      }
      if (ice && last >= 0 && !CAPS) push(from, last, -1);
    }
  }
  function cannon(from, p) {
    const wrap = F.wrap, ice = F.ice;
    for (const d of ORTH) {
      let f = from & 7, r = from >> 3, screen = false, last = -1;
      for (let n = 0; n < 8; n++) {
        f += d[0]; r += d[1];
        if (r < 0 || r > 7) break;
        if (f < 0 || f > 7) { if (!wrap) break; f = (f + 8) & 7; }
        const to = r * 8 + f;
        if (to === from || (BK && BK[to])) break;
        const v = B[to];
        if (!screen) { if (v) screen = true; else if (ice) last = to; else if (!CAPS) push(from, to, -1); }
        else if (v) { if (v.c !== p.c && canHit(v)) push(from, to, to); break; }
      }
      if (ice && last >= 0 && !CAPS) push(from, last, -1);
    }
  }
  function frog(from, p) { // hops over a neighbour; an enemy it clears is captured
    hops(from, p, ALL8, 1); const f = from & 7, r = from >> 3;
    for (const d of ALL8) {
      const f2 = f + 2 * d[0], r2 = r + 2 * d[1]; if (f2 < 0 || f2 > 7 || r2 < 0 || r2 > 7) continue;
      const over = (r + d[1]) * 8 + f + d[0], to = r2 * 8 + f2, v = B[over]; if (!v || B[to] || (BK && BK[to])) continue;
      if (v.c === p.c) { if (!CAPS) push(from, to, -1); } else if (canHit(v)) push(from, to, over);
    }
  }
  function kangaroo(from, p) {
    for (const d of ALL8) {
      let f = from & 7, r = from >> 3, seen = false;
      for (let n = 0; n < 8; n++) {
        f += d[0]; r += d[1]; if (f < 0 || f > 7 || r < 0 || r > 7) break;
        const to = r * 8 + f, v = B[to]; if (BK && BK[to]) break;
        if (!seen) { if (v) seen = true; continue; }
        if (!v) { if (!CAPS) push(from, to, -1); } else if (v.c !== p.c && canHit(v)) push(from, to, to);
        break;
      }
    }
  }
  function archer(from, p) {
    hops(from, p, ALL8, 1);
    for (const d of ALL8) { const t = ray(from, d, 3); if (t >= 0 && B[t].c !== p.c && canHit(B[t])) push(from, t, t).land = from; }
  }
  function serpent(from, p) { // one long zigzag for each heading and each first swerve
    for (const d of ORTH) for (let side = -1; side <= 1; side += 2) {
      let f = from & 7, r = from >> 3, w = side;
      for (let n = 0; n < 7; n++) {
        if (d[0]) { f += d[0]; r += w; } else { r += d[1]; f += w; } w = -w;
        if (f < 0 || f > 7 || r < 0 || r > 7) break;
        const to = r * 8 + f, v = B[to]; if (BK && BK[to]) break;
        if (v) { if (v.c !== p.c && canHit(v)) push(from, to, to); break; }
        if (!CAPS && !(n === 0 && d[1])) push(from, to, -1); // the first swerve is shared with a sideways heading
      }
    }
  }
  function rhino(from, p) { // all the way or not at all
    hops(from, p, DIAG, 1);
    for (const d of ORTH) {
      let f = from & 7, r = from >> 3, last = -1;
      for (let n = 0; n < 7; n++) {
        f += d[0]; r += d[1]; if (f < 0 || f > 7 || r < 0 || r > 7) break;
        const to = r * 8 + f, v = B[to]; if ((BK && BK[to]) || crosses(from, to)) break;
        if (v) { if (v.c !== p.c && canHit(v)) { push(from, to, to); last = -1; } break; }
        last = to;
      }
      if (last >= 0 && !CAPS) push(from, last, -1);
    }
  }
  const DOUBLE = ALL8.map(d => [d[0] * 2, d[1] * 2]);
  function pawnPush(from, to, cap, p) {
    const m = push(from, to, cap); if (m.no) return m;
    const goal = F.runway && (F.runway & (1 << p.c)) ? 5 : 7;
    if (rel(m.land, p.c) >= goal && !(cap >= 0 && B[cap].sh)) {
      const list = LEAN ? (S.promos.indexOf('z') >= 0 ? ['z'] : ['q']) : S.promos;
      m.promo = list[0];
      for (let i = 1; i < list.length; i++) OUT.push({ k: 'm', from, to, land: m.land, cap, promo: list[i] });
    }
    return m;
  }
  function pawn(from, p) {
    const c = p.c, bit = 1 << c, dir = c ? -1 : 1, f = from & 7, r = from >> 3, r1 = r + dir;
    const free = sq => !B[sq] && !(BK && BK[sq]);
    if (r1 >= 0 && r1 < 8) {
      const one = r1 * 8 + f, v = B[one];
      if (free(one)) {
        if (!CAPS || rel(one, c) === 7) {
          pawnPush(from, one, -1, p);
          const r2 = r1 + dir, two = r2 * 8 + f;
          if (!CAPS && r2 >= 0 && r2 < 8 && (rel(from, c) === 1 || (F.sprint & bit)) && free(two)) pawnPush(from, two, -1, p).dbl = true;
        }
      } else if (v && v.c !== c && ((F.bayonet & bit) || (p.tr && p.tr.indexOf('bayonet') >= 0)) && canHit(v)) pawnPush(from, one, one, p);
      if (F.rabid) for (const q of NEAR[from]) if ((q >> 3) !== r1 && B[q] && B[q].c !== c && canHit(B[q])) push(from, q, q);
      for (let d = -1; d <= 1; d += 2) {
        let nf = f + d;
        if (nf < 0 || nf > 7) { if (!F.wrap) continue; nf = (nf + 8) & 7; }
        const to = r1 * 8 + nf, w = B[to];
        if (BK && BK[to]) continue;
        if (w) { if (w.c !== c && canHit(w)) pawnPush(from, to, to, p); }
        else if (S.ep && S.ep.sq === to) {
          const e = B[S.ep.v];
          if (e && e.c !== c && e.t === 'p' && canHit(e)) pawnPush(from, to, S.ep.v, p).ep = true;
        }
      }
    }
    if (CAPS) return;
    if (F.crab & bit) for (let d = -1; d <= 1; d += 2) {
      let nf = f + d; if (nf < 0 || nf > 7) { if (!F.wrap) continue; nf = (nf + 8) & 7; }
      if (free(r * 8 + nf)) pawnPush(from, r * 8 + nf, -1, p);
    }
    if ((F.moonwalk & bit) && rel(from, c) > 1 && free((r - dir) * 8 + f)) pawnPush(from, (r - dir) * 8 + f, -1, p);
  }
  function genPiece(from, p) {
    const bit = 1 << p.c;
    const t = p.t === 'j' ? (p.mi || 'n') : p.t;
    switch (t) {
      case 'p': pawn(from, p); break;
      case 'n': hops(from, p, KNIGHT, 0); if (F.longlegs & bit) hops(from, p, CAMEL, 0); break;
      case 'b': slide(from, p, DIAG, 7); if (F.sidestep & bit) hops(from, p, ORTH, 0); break;
      case 'r': slide(from, p, ORTH, F.rust ? 3 : 7); if (F.loose & bit) hops(from, p, DIAG, 0); break;
      case 'q': slide(from, p, ALL8, F.tired ? 3 : 7); break;
      case 'c': slide(from, p, ORTH, F.rust ? 3 : 7); hops(from, p, KNIGHT, 0); break;
      case 'a': slide(from, p, DIAG, 7); hops(from, p, KNIGHT, 0); break;
      case 'z': slide(from, p, ALL8, F.tired ? 3 : 7); hops(from, p, KNIGHT, 0); break;
      case 'x': cannon(from, p); break;
      case 'g': hops(from, p, ALL8, 0); hops(from, p, RING2, 1); break;
      case 'o': slide(from, p, ALL8, 2); break;
      case 'd': hops(from, p, FLY, 0); break;
      case 'e': hops(from, p, ORTH, 0); hops(from, p, DOUBLE, 0); break;
      case 'f': frog(from, p); break;
      case 'h': kangaroo(from, p); break;
      case 'i': archer(from, p); break;
      case 'l': slide(from, p, DIAG, 3); hops(from, p, ORTH, 0); break;
      case 'm': slide(from, p, ORTH, 5); break;
      case 's': serpent(from, p); break;
      case 't': slide(from, p, ORTH, F.rust ? 3 : 4); break;
      case 'u': slide(from, p, KNIGHT, 7); break;
      case 'v': hops(from, p, ALL8, 0); for (const d of ORTH) hop(from, p, 2 * d[0], 2 * d[1], 1); break;
      case 'w': hops(from, p, DIAG, 0); hops(from, p, CAMEL, 0); break;
      case 'ninja': hops(from, p, ORTH, 0); for (const d of DIAG) hop(from, p, 2 * d[0], 2 * d[1], 0); break;
      case 'angel': case 'gargoyle': slide(from, p, DIAG, 4); hops(from, p, ORTH, 0); break;
      case 'goblin': case 'hedgehog': hops(from, p, ALL8, 0); for (const d of ORTH) hop(from, p, 2 * d[0], 2 * d[1], 0); break;
      case 'mason': slide(from, p, ORTH, 3); break;
      case 'hound': hops(from, p, KNIGHT, 0); hops(from, p, ORTH, 0); break;
      case 'general': hops(from, p, KNIGHT, 0); hops(from, p, ALL8, 0); break;
      case 'pirate': slide(from, p, ALL8, 3); break;
      case 'witch': hops(from, p, ALL8, 0); for (const d of ALL8) hop(from, p, 3 * d[0], 3 * d[1], 0); break;
      case 'vampire': hops(from, p, KNIGHT, 0); slide(from, p, DIAG, 2); break;
      case 'rhino': rhino(from, p); break;
      case 'spider': hops(from, p, RING2, 0); break;
      case 'mimic': hops(from, p, KNIGHT, 0); break;
      case 'slime': hops(from, p, ALL8, 0); break;
      case 'y': if (F.glue && p.c < 2) break; hops(from, p, DIAG, 0); hops(from, p, KNIGHT, 0); slide(from, p, ORTH, 7); break;
      case 'k':
        if (F.glue) break;
        if (F.caffeine) slide(from, p, ALL8, 2); else hops(from, p, ALL8, 0);
        if (F.gallop & bit) hops(from, p, KNIGHT, 0);
        if (!CAPS && !p.m && !F.caffeine && (from & 7) === 4 && rel(from, p.c) === 0) {
          for (const side of [7, 0]) {
            const rs = from - 4 + side, R = B[rs];
            if (!R || R.t !== 'r' || R.c !== p.c || R.m) continue;
            const step = side ? 1 : -1; let ok = true;
            for (let q = from + step; q !== rs; q += step) if (B[q] || (BK && BK[q])) { ok = false; break; }
            if (ok) OUT.push({ k: 'm', from, to: from + 2 * step, land: from + 2 * step, cap: -1, castle: rs });
          }
        }
        break;
    }
    if (((p.tr && p.tr.indexOf('spring') >= 0) || (F.knightmare && !royal(p))) && LEAPERS.indexOf(t) < 0) hops(from, p, KNIGHT, 0);
  }

  function ray(from, d, max) { // first occupied square, or -1
    let f = from & 7, r = from >> 3;
    for (let n = 0; n < max; n++) {
      f += d[0]; r += d[1];
      if (f < 0 || f > 7 || r < 0 || r > 7) return -1;
      const to = r * 8 + f; if (BK && BK[to]) return -1;
      if (B[to]) return to;
    }
    return -1;
  }
  function genAbility(from, p) {
    for (const a of p.ab) {
      if (a.cd > 0) continue;
      const k = a.k, add = to => { if (!crosses(from, to)) OUT.push({ k: 'a', ab: k, from, to, land: from, cap: -1 }); };
      const free = sq => !B[sq] && !(BK && BK[sq]);
      const foe = sq => sq >= 0 && B[sq] && B[sq].c !== p.c && !royal(B[sq]);
      if (k === 'laser') { for (const d of ORTH) { const t = ray(from, d, 7); if (foe(t)) add(t); } }
      else if (k === 'freeze') { for (const d of ALL8) { const t = ray(from, d, 7); if (foe(t) && !B[t].fz) add(t); } }
      else if (k === 'blink') { for (let t = 0; t < 64; t++) if (cheb(from, t) <= 3 && free(t) && !(p.t === 'p' && (rel(t, p.c) > 4 || rel(t, p.c) < 1))) add(t); }
      else if (k === 'shock') { if (shoves(B, BK, from).length) add(from); }
      else if (k === 'shield') { if (!p.sh) add(from); for (const t of NEAR[from]) if (B[t] && B[t].c === p.c && !royal(B[t]) && !B[t].sh) add(t); }
      else if (k === 'swap') { for (let t = 0; t < 64; t++) if (t !== from && B[t] && B[t].c === p.c && B[t].t !== p.t && !(p.t === 'p' && rel(t, p.c) > 4)) add(t); }
      else if (k === 'recruit') { for (const t of NEAR[from]) if (free(t) && rel(t, p.c) > 0 && rel(t, p.c) < 5) add(t); }
      else if (k === 'charge') {
        const d = [0, p.c ? -1 : 1]; let f = from & 7, r = from >> 3, end = -1;
        for (;;) {
          r += d[1]; if (r < 0 || r > 7) break;
          const t = r * 8 + f; if (BK && BK[t]) break;
          if (B[t]) { if (foe(t)) end = t; break; }
          end = t;
        }
        if (end >= 0 && cheb(end, from) > 1 || end >= 0 && B[end]) add(end);
      }
      else if (k === 'grenade') { for (let t = 0; t < 64; t++) if (cheb(from, t) <= 3 && cheb(from, t) > 1 && foe(t)) add(t); }
      else if (k === 'convert') { for (const t of NEAR[from]) if (foe(t) && TYPES[B[t].t].v <= 370) add(t); }
      else if (k === 'strike') { for (let t = 0; t < 64; t++) if (t !== from && cheb(from, t) <= 2 && foe(t)) add(t); }
      else if (k === 'revive') { if (fallen(S, p.c)) for (const t of NEAR[from]) if (open(S, t)) add(t); }
      else if (k === 'mine') { if (S.items.filter(q => q.k === 'mine').length < 6) for (const t of NEAR[from]) if (open(S, t)) add(t); }
      else if (k === 'build') { for (const t of NEAR[from]) if (open(S, t)) add(t); }
      else if (k === 'flame') { for (const d of ORTH) { const t = burnt(B, BK, from, d, p.c); if (t.length) add(t[0]); } }
      else if (k === 'rally') { if (ralliers(B, BK, from, p.c).length) add(from); }
      else if (k === 'hook') { for (const d of ALL8) { const t = ray(from, d, 7); if (foe(t) && cheb(from, t) > 1) { const z = from + d[0] + 8 * d[1]; if (!crosses(from, z)) add(t); } } }
      else if (k === 'hex') { for (let t = 0; t < 64; t++) if (cheb(from, t) <= 2 && foe(t) && B[t].t !== 'p' && B[t].t !== 'f') add(t); }
    }
  }
  // The last piece this side lost that is worth bringing back.
  const fallen = (s, c) => { const l = s.lost[c]; for (let i = l.length - 1; i >= 0; i--) if (l[i] !== 'p' && l[i] !== 'k' && l[i] !== 'y') return l[i]; return null; };
  function burnt(b, bk, from, d, c) { // enemies in the next two squares of one line
    const o = [];
    for (let n = 1; n <= 2; n++) { const f = (from & 7) + d[0] * n, r = (from >> 3) + d[1] * n, q = r * 8 + f; if (f < 0 || f > 7 || r < 0 || r > 7 || (bk && bk[q])) break; if (b[q] && b[q].c !== c && !royal(b[q])) o.push(q); }
    return o;
  }
  function ralliers(b, bk, from, c) { // [from, to] for each neighbouring pawn with room ahead, front pawns first
    const o = [], step = c ? -8 : 8, gone = {};
    for (const q of NEAR[from].filter(i => b[i] && b[i].t === 'p' && b[i].c === c).sort((x, y) => rel(y, c) - rel(x, c))) {
      const z = q + step; if (z < 0 || z > 63 || (b[z] && !gone[z]) || (bk && bk[z]) || (S.wall > 0 && (q < 32) !== (z < 32))) continue; gone[q] = 1; o.push([q, z]);
    }
    return o;
  }
  function shoves(b, bk, from) {
    const out = [], f = from & 7, r = from >> 3;
    for (const d of ALL8) {
      const f1 = f + d[0], r1 = r + d[1], f2 = f1 + d[0], r2 = r1 + d[1];
      if (f2 < 0 || f2 > 7 || r2 < 0 || r2 > 7) continue;
      const a = r1 * 8 + f1, z = r2 * 8 + f2;
      if (b[a] && !royal(b[a]) && !b[z] && !(bk && bk[z])) out.push([a, z]);
    }
    return out;
  }

  function gen(st, c, caps, abil, lean) {
    bind(st, caps, lean);
    for (let i = 0; i < 64; i++) {
      const p = B[i];
      if (!p || p.c !== c || p.fz || (F.strike && p.t !== 'p' && !royal(p))) continue;
      genPiece(i, p);
      if (abil && p.ab) genAbility(i, p);
    }
    return OUT;
  }

  function kingSq(st, c) { for (let i = 0; i < 64; i++) { const p = st.b[i]; if (p && p.c === c && royal(p)) return i; } return -1; }
  function attacked(st, sq, by) {
    bind(st, true, true);
    for (let i = 0; i < 64; i++) {
      const p = B[i];
      if (!p || p.c !== by || p.fz || (F.strike && p.t !== 'p' && !royal(p))) continue;
      const n = OUT.length; genPiece(i, p);
      for (let j = n; j < OUT.length; j++) if (OUT[j].cap === sq) return true;
    }
    return false;
  }
  const inCheck = (st, c) => { const k = kingSq(st, c); return k >= 0 && (c === 2 ? attacked(st, k, 0) || attacked(st, k, 1) : attacked(st, k, 1 - c)); };
  // The king that must not be hanging when it is `turn`'s move. (The Reality King moves between Black and White and cannot take kings.)
  const guarded = t => t.turn === 1 ? 0 : 1;

  /* ---------- applying a move ---------- */
  function kill(s, sq, how, fx) {
    const v = s.b[sq];
    if (!v || royal(v)) return false;
    if (v.sh) { s.b[sq] = Object.assign({}, v, { sh: 0 }); if (fx) fx.push({ t: 'pop', id: v.id, sq }); return false; }
    s.b[sq] = null; s.half = 0;
    if (fx) { bury(s, v); fx.push({ t: 'die', id: v.id, sq, how }); }
    return true;
  }
  function bury(s, v) { s.lost = s.lost.map(l => l.slice()); s.lost[v.c].push(v.t); if (s.dead) s.dead.push({ t: v.t, c: v.c }); }
  function boom(s, sq, targets, fx, how) {
    const sub = fx ? [] : null;
    for (const t of targets) kill(s, t, how || 'boom', sub);
    if (fx) fx.push({ t: 'boom', sq, list: sub });
  }
  function crownPawns(s, fx) {
    for (let i = 0; i < 64; i++) {
      const p = s.b[i];
      if (p && p.t === 'p' && rel(i, p.c) === 7) { s.b[i] = Object.assign({}, p, { t: 'q' }); if (fx) fx.push({ t: 'morph', id: p.id, sq: i, piece: s.b[i] }); }
    }
  }

  function apply(st, mv, fx) {
    const s = Object.assign({}, st); s.b = st.b.slice();
    const b = s.b, c = st.turn; let p = b[mv.from];
    s.ep = null; s.half = st.half + 1;
    if (mv.k === 'a') useAbility(s, mv, p, fx);
    else {
      const victim = mv.cap >= 0 ? b[mv.cap] : null;
      if (p.t === 'p' || victim) s.half = 0;
      const shot = mv.land === mv.from; // an archer stays where it is
      if (victim && victim.sh) {
        b[mv.cap] = Object.assign({}, victim, { sh: 0 });
        b[mv.from] = Object.assign({}, p, { m: true });
        if (fx) fx.push({ t: 'bounce', id: p.id, from: mv.from, to: mv.cap, vid: victim.id });
      } else {
        const type0 = p.t;
        p = Object.assign({}, p, { m: true });
        b[mv.from] = null;
        if (victim) {
          b[mv.cap] = null;
          if (crown(victim)) s.result = { winner: c, reason: 'capture' };
          if (victim.c === 2) s.rk = 0;
          if (victim.bomb) p.bomb = victim.bomb;
          if (p.pox) p.pox = 0;
          if ((st.f.vampire || p.t === 'vampire') && !royal(p)) p.sh = 1;
          if (st.mode === 'shop') { s.coins = s.coins.slice(); s.coins[c] += bounty(victim); }
          if (fx) bury(s, victim);
        }
        b[mv.land] = p;
        if (s.items.length) for (const it of s.items) if (it.k === 'coin' && it.sq === mv.land && c < 2) { s.items = s.items.filter(q => q !== it); s.coins = s.coins.slice(); s.coins[c] += it.v; break; }
        if (fx) fx.push({ t: 'mv', id: p.id, type: type0, from: mv.from, to: mv.to, land: mv.land, cap: victim ? { id: victim.id, sq: mv.cap } : null });
        if (mv.castle !== undefined) {
          const R = Object.assign({}, b[mv.castle], { m: true }), rt = (mv.from + mv.to) >> 1;
          b[mv.castle] = null; b[rt] = R;
          if (fx) fx.push({ t: 'slide', id: R.id, from: mv.castle, to: rt, how: 'castle' });
        }
        let nt = null;
        if (mv.promo) nt = mv.promo;
        else if (victim && st.f.theft && !royal(p) && TYPES[victim.t].v > TYPES[p.t].v) nt = victim.t;
        else if (victim && type0 === 'mimic' && victim.t !== 'p' && victim.t !== 'mimic' && !royal(victim)) nt = victim.t;
        else if (p.t === 'p' && rel(mv.land, c) === 7) nt = 'q'; // got there by jumping
        if (nt) { p.t = nt; if (fx) dress(s, p); else if (nt === 'j') p.mi = 'q'; if (fx) fx.push({ t: 'morph', id: p.id, sq: mv.land, piece: p }); }
        if (mv.dbl && mv.land === mv.to) s.ep = { sq: (mv.from + mv.to) >> 1, v: mv.to };
        if (victim && st.f.volatile) {
          const mid = shot ? mv.cap : mv.land, hit = NEAR[mid].filter(q => b[q] && b[q].t !== 'p');
          if (!royal(p) && !shot) hit.push(mv.land);
          boom(s, mid, hit, fx);
        }
        if (BUSY.indexOf(type0) >= 0) aftermath(s, type0, mv, victim, c, fx);
        if (victim) revenge(s, victim, mv.cap, shot ? -1 : mv.land, fx);
        if (crown(p) && st.f.hill && !s.result && HILL.indexOf(mv.land) >= 0 && !inCheck(s, c)) s.result = { winner: c, reason: 'hill' };
      }
    }
    s.turn = after(s, c);
    if (st.extra[c] > 0 && !s.result) {
      s.extra = st.extra.slice(); s.extra[c]--;
      if (!inCheck(s, 1 - c)) { s.turn = c; if (fx) s.again = true; }
    }
    return s;
  }

  const bounty = v => Math.max(1, Math.round(worth(v) / 100));
  // Slimes and hedgehogs have the last word when they are captured. `at` is where the attacker ended up, -1 if it never came close.
  function revenge(s, v, sq, at, fx) {
    if (v.t === 'hedgehog' && at >= 0) kill(s, at, 'hit', fx);
    else if (v.t === 'slime') for (const q of NEAR[sq].filter(i => open(s, i) && rel(i, v.c) > 0 && rel(i, v.c) < 7 && !(s.wall > 0 && (i < 32) !== (sq < 32))).slice(0, 2)) { const n = { id: s.nextId++, t: 'p', c: v.c, m: true }; s.b[q] = n; if (fx) fx.push({ t: 'spawn', piece: n, sq: q, how: 'rise' }); }
  }
  // What elephants, magnets, tanks, bombers, liches and spiders do once they arrive.
  function aftermath(s, t, mv, victim, c, fx) {
    const b = s.b, L = mv.land, f = L & 7, r = L >> 3, list = [];
    const go = (a, z) => { const q = Object.assign({}, b[a], { m: true }); b[a] = null; b[z] = q; list.push({ t: 'slide', id: q.id, from: a, to: z, how: 'push' }); };
    if (t === 'e') { for (const m of shoves(b, s.bk, L)) if (b[m[0]].c !== c && !b[m[1]]) go(m[0], m[1]); }
    else if (t === 'm') {
      for (const d of ORTH) for (let n = 1; n < 8; n++) {
        const x = f + d[0] * n, y = r + d[1] * n; if (x < 0 || x > 7 || y < 0 || y > 7) break; const q = y * 8 + x; if (s.bk && s.bk[q]) break;
        if (b[q]) { if (n > 1 && !royal(b[q]) && !(s.wall > 0 && (q < 32) !== (L < 32))) go(q, q - d[0] - 8 * d[1]); break; }
      }
    }
    else if (victim && t === 't') {
      const x = Math.sign((mv.to & 7) - (mv.from & 7)), y = Math.sign((mv.to >> 3) - (mv.from >> 3)), X = (mv.to & 7) + x, Y = (mv.to >> 3) + y;
      if (X >= 0 && X < 8 && Y >= 0 && Y < 8 && b[Y * 8 + X] && b[Y * 8 + X].c !== c) kill(s, Y * 8 + X, 'laser', fx);
    }
    else if (victim && t === 'v') boom(s, L, NEAR[L].filter(q => b[q]).concat(L), fx);
    else if (victim && t === 'l' && !b[mv.from] && rel(mv.from, c) > 0 && rel(mv.from, c) < 7) { const n = { id: s.nextId++, t: 'p', c, m: true }; b[mv.from] = n; if (fx) fx.push({ t: 'spawn', piece: n, sq: mv.from, how: 'rise' }); }
    else if (t === 'spider') {
      let q = -1; for (const i of NEAR[L]) if (b[i] && b[i].c !== c && !royal(b[i]) && !b[i].fz && (q < 0 || TYPES[b[i].t].v > TYPES[b[q].t].v)) q = i;
      if (q >= 0) { b[q] = Object.assign({}, b[q], { fz: 2 }); if (fx) fx.push({ t: 'web', from: L, sq: q }, { t: 'stat', piece: b[q], sq: q }); }
    }
    if (list.length) { if (fx) fx.push({ t: 'par', list }); crownPawns(s, fx); }
  }

  function useAbility(s, mv, p, fx) {
    const b = s.b, from = mv.from, to = mv.to, k = mv.ab;
    p = Object.assign({}, p); p.ab = p.ab.map(a => a.k === k ? Object.assign({}, a, { cd: ABILITIES[k].cd }) : a);
    b[from] = p;
    if (fx) fx.push({ t: 'ab', k, id: p.id, from, to });
    if (k === 'laser') kill(s, to, 'laser', fx);
    else if (k === 'freeze') { b[to] = Object.assign({}, b[to], { fz: 4 }); if (fx) fx.push({ t: 'stat', piece: b[to] }); }
    else if (k === 'shield') { b[to] = Object.assign({}, b[to], { sh: 1 }); if (fx) fx.push({ t: 'stat', piece: b[to] }); }
    else if (k === 'blink') { b[from] = null; p.m = true; b[to] = p; if (fx) fx.push({ t: 'slide', id: p.id, from, to, how: 'blink' }); }
    else if (k === 'swap') {
      const o = Object.assign({}, b[to], { m: true }); p.m = true; b[to] = p; b[from] = o;
      if (fx) fx.push({ t: 'par', list: [{ t: 'slide', id: p.id, from, to, how: 'swap' }, { t: 'slide', id: o.id, from: to, to: from, how: 'swap' }] });
    }
    else if (k === 'recruit') { const n = { id: s.nextId++, t: 'p', c: p.c, m: true }; b[to] = n; if (fx) fx.push({ t: 'spawn', piece: n, sq: to }); }
    else if (k === 'shock') {
      const list = [];
      for (const m of shoves(b, s.bk, from)) { const q = Object.assign({}, b[m[0]], { m: true }); b[m[0]] = null; b[m[1]] = q; list.push({ t: 'slide', id: q.id, from: m[0], to: m[1], how: 'push' }); }
      if (fx) fx.push({ t: 'par', list });
    }
    else if (k === 'charge' || k === 'strike') {
      const v = b[to];
      if (v && v.sh) { b[to] = Object.assign({}, v, { sh: 0 }); if (fx) fx.push({ t: 'bounce', id: p.id, from, to, vid: v.id }); }
      else {
        if (v && fx) bury(s, v);
        if (v && v.bomb) p.bomb = v.bomb;
        b[from] = null; b[to] = p; p.m = true; s.half = 0;
        if (fx) fx.push({ t: 'mv', id: p.id, type: k, from, to, land: to, cap: v ? { id: v.id, sq: to } : null });
        if (v && s.mode === 'shop') { s.coins = s.coins.slice(); s.coins[p.c] += bounty(v); }
        if (v) revenge(s, v, to, to, fx);
      }
    }
    else if (k === 'grenade') {
      const hit = [to];
      for (const d of ORTH) { const f = (to & 7) + d[0], r = (to >> 3) + d[1]; if (f >= 0 && f < 8 && r >= 0 && r < 8 && r * 8 + f !== from) hit.push(r * 8 + f); }
      boom(s, to, hit, fx);
    }
    else if (k === 'convert') { b[to] = Object.assign({}, b[to], { c: p.c, m: true }); if (fx) fx.push({ t: 'turn', id: b[to].id, piece: b[to], sq: to }); }
    else if (k === 'revive') {
      const t = fallen(s, p.c), n = make(s, t, p.c); b[to] = n;
      s.lost = s.lost.map(l => l.slice()); s.lost[p.c].splice(s.lost[p.c].lastIndexOf(t), 1); if (fx) fx.push({ t: 'spawn', piece: n, sq: to, how: 'rise' });
    }
    else if (k === 'mine') s.items = s.items.concat({ k: 'mine', sq: to });
    else if (k === 'build') { s.blocks = s.blocks.concat({ sq: to, kind: 1, left: 8 }); refresh(s); }
    else if (k === 'flame') { const d = [Math.sign((to & 7) - (from & 7)), Math.sign((to >> 3) - (from >> 3))]; for (const q of burnt(b, s.bk, from, d, p.c)) kill(s, q, 'laser', fx); }
    else if (k === 'rally') {
      const list = []; S = s; for (const m of ralliers(b, s.bk, from, p.c)) { const q = Object.assign({}, b[m[0]], { m: true }); b[m[0]] = null; b[m[1]] = q; list.push({ t: 'slide', id: q.id, from: m[0], to: m[1], how: 'march' }); }
      s.half = 0; if (fx) fx.push({ t: 'seq', list });
    }
    else if (k === 'hook') {
      const z = from + Math.sign((to & 7) - (from & 7)) + 8 * Math.sign((to >> 3) - (from >> 3)), q = Object.assign({}, b[to], { m: true }); b[to] = null; b[z] = q; if (fx) fx.push({ t: 'slide', id: q.id, from: to, to: z, how: 'push' });
    }
    else if (k === 'hex') { const q = Object.assign({}, b[to], { t: 'f', sh: 0 }); dress(s, q); b[to] = q; if (fx) fx.push({ t: 'morph', id: q.id, sq: to, piece: q }); }
    crownPawns(s, fx);
  }

  function isLegal(st, mv) {
    const c = st.turn;
    if (mv.castle !== undefined) {
      if (inCheck(st, c)) return false;
      const mid = (mv.from + mv.to) >> 1, t = Object.assign({}, st); t.b = st.b.slice(); t.b[mid] = t.b[mv.from]; t.b[mv.from] = null;
      if (attacked(t, mid, 1 - c)) return false;
    }
    const s = apply(st, mv, null);
    if (c === 2) return !inCheck(s, 1);
    if (st.wall === 1) { s.wall = 0; } // the wall is about to fall, so mind what is behind it
    return !inCheck(s, c);
  }
  function legal(st) {
    if (st.result) return [];
    if (st.pick) return st.pick.opts.map(id => ({ k: 'c', id, from: -1, to: -1 }));
    const seen = {}; // two routes to the same square count as one move
    return gen(st, st.turn, false, true, false).filter(m => { const k = m.k + m.from + '-' + m.to + (m.promo || '') + (m.ab || ''); if (seen[k] || !isLegal(st, m)) return false; return seen[k] = true; });
  }
  function hasLegal(st) { const l = gen(st, st.turn, false, true, true); for (const m of l) if (isLegal(st, m)) return true; return false; }
  // Used after chaos: nobody's king may be hanging on the wrong turn, and the player to move must have a move.
  const sane = t => kingSq(t, 0) >= 0 && kingSq(t, 1) >= 0 && !inCheck(t, guarded(t)) && hasLegal(t);

  const sameMove = (m, a) => m.k === a.k && m.from === a.from && m.to === a.to && (m.promo || '') === (a.promo || '') && (m.ab || '') === (a.ab || '') && (m.id || '') === (a.id || '');
  const slim = m => {
    if (m.k !== 'm' && m.k !== 'a') return Object.assign({}, m); const o = { k: m.k, from: m.from, to: m.to }; if (m.promo) o.promo = m.promo; if (m.ab) o.ab = m.ab; return o; };

  /* ---------- full turn ---------- */
  // Old positions are never changed, so they can be shared instead of copied.
  function clone(s) { const t = JSON.parse(JSON.stringify(Object.assign({}, s, { past: 0, keys: 0 }))); t.past = s.past; t.keys = s.keys; return t; }
  function attempt(s, fn) {
    const t = clone(s), fx = [];
    const r = fn(t, fx); s.rng = t.rng;
    if (r === false) return null;
    refresh(t); if (!sane(t)) return null;
    Object.assign(s, t); return fx;
  }

  function settle(s) {
    if (s.result) return;
    if (s.turn === 2 && !hasLegal(s)) s.turn = 0; // a boxed-in Reality King just loses his turn
    if (!hasLegal(s)) { s.result = inCheck(s, s.turn) ? { winner: 1 - s.turn, reason: 'checkmate' } : { winner: -1, reason: 'stalemate' }; return; }
    if (s.wall > 0) return;
    if (s.half >= 100) { s.result = { winner: -1, reason: 'fifty' }; return; }
    const k = keyOf(s); s.keys = Object.assign({}, s.keys); s.keys[k] = (s.keys[k] || 0) + 1;
    if (s.keys[k] >= 3) { s.result = { winner: -1, reason: 'repetition' }; return; }
    if (s.level === 0 && s.mode !== 'shop' && s.mode !== 'grave' && s.mode !== 'hill' && s.mode !== 'extreme') {
      const left = s.b.filter(Boolean);
      if (left.length === 2 || (left.length === 3 && left.some(p => p.t === 'n' || p.t === 'b'))) s.result = { winner: -1, reason: 'material' };
    }
  }

  const army = (s, c) => { let n = 0; for (const p of s.b) if (p && p.c === c && !royal(p)) n++; for (const a of s.away) if (a.p.c === c) n++; return n; };
  // Wins that depend on who has anything left, checked after every kind of change.
  function verdict(s) {
    if (s.result) return; const a = army(s, 0), b = army(s, 1);
    if (s.mode === 'survival' && (!a || !b)) s.result = { winner: a ? 0 : b ? 1 : -1, reason: a || b ? 'wiped' : 'bothbare' };
    else if (s.rk && (!a || !b)) s.result = { winner: 2, reason: 'stripped' };
  }

  function tick(s, c, fx) {
    const expire = (get, kill1) => { // count one timer list down, undoing any expiry that would hang a king
      for (const key of get(s)) {
        const got = attempt(s, (t, f) => kill1(t, key, f));
        if (got) for (const g of got) fx.push(g); else kill1(s, key, null, true);
      }
    };
    s.rules = s.rules.map(r => r.left > 0 ? Object.assign({}, r, { left: r.left - 1 }) : r);
    expire(t => t.rules.filter(r => r.left === 0).map(r => r.id), (t, id, f, hold) => {
      if (hold) { t.rules = t.rules.map(r => r.id === id ? Object.assign({}, r, { left: 1 }) : r); return; }
      t.rules = t.rules.filter(r => r.id !== id); f.push({ t: 'expire', id });
    });
    const belt = s.rules.find(r => r.id === 'conveyor');
    if (belt && belt.left % 2 === 0) { const got = attempt(s, (t, f) => roll(t, belt.row, f)); if (got) for (const g of got) fx.push(g); }
    if (s.rules.some(r => r.id === 'haunted')) { // a ghost nudges one piece every turn
      const got = attempt(s, (t, f) => { const i = pick(t, where(t, (p, q) => p && !royal(p) && steps(t, q).length)); if (i === undefined) return false; hopTo(t, i, pick(t, steps(t, i)), f, 'push'); });
      if (got) for (const g of got) fx.push(g);
    }
    if (s.away.length) { // abducted pieces come home as something else
      s.away = s.away.map(a => ({ p: a.p, left: a.left - 1 }));
      for (const a of s.away.filter(a => a.left <= 0)) {
        const got = attempt(s, (t, f) => {
          const l = where(t, (p, i) => open(t, i) && i > 7 && i < 56); if (!l.length) return false; t.away = t.away.filter(x => x.p.id !== a.p.id);
          const i = pick(t, l), p = { id: a.p.id, t: pick(t, EXOTIC), c: a.p.c, m: true }; dress(t, p); t.b[i] = p; f.push({ t: 'ufo', sq: i }, { t: 'spawn', piece: p, sq: i });
        });
        if (got) for (const g of got) fx.push(g);
      }
    }
    for (const e of s.items.filter(e => e.k === 'egg')) {
      if (e.left > 1) { s.items = s.items.map(q => q.sq === e.sq ? Object.assign({}, q, { left: q.left - 1 }) : q); continue; }
      const got = attempt(s, (t, f) => { t.items = t.items.filter(q => q.sq !== e.sq); f.push({ t: 'item', k: 'hatch', sq: e.sq }); if (!t.b[e.sq]) spawn(t, e.sq, pick(t, EXOTIC), e.c, f); }); // a piece pushed onto it just squashes it
      if (got) for (const g of got) fx.push(g);
    }
    s.blocks = s.blocks.map(b => Object.assign({}, b, { left: b.left - 1 }));
    expire(t => t.blocks.filter(b => b.left <= 0).map(b => b.sq), (t, sq, f, hold) => {
      if (hold) { t.blocks.find(b => b.sq === sq).left = 1; return; }
      t.blocks = t.blocks.filter(b => b.sq !== sq);
    });
    if (s.portal) {
      s.portal = Object.assign({}, s.portal, { left: s.portal.left - 1 });
      if (s.portal.left <= 0) s.portal = null;
    }
    for (let i = 0; i < 64; i++) {
      const p = s.b[i];
      if (p && p.fz) s.b[i] = Object.assign({}, p, { fz: p.fz - 1, thaw: p.fz === 1 });
      if (p && p.bomb) s.b[i] = Object.assign({}, s.b[i], { bomb: p.bomb - 1, fuse: p.bomb === 1 });
      if (p && p.pox) s.b[i] = Object.assign({}, s.b[i], { pox: p.pox - 1, sick: p.pox === 1 });
    }
    for (let i = 0; i < 64; i++) if (s.b[i] && s.b[i].sick) { delete s.b[i].sick; const got = attempt(s, (t, f) => { t.b[i].sh = 0; kill(t, i, 'dust', f); }); if (got) for (const g of got) fx.push(g); else s.b[i].pox = 1; }
    for (let i = 0; i < 64; i++) if (s.b[i] && s.b[i].thaw) { const d = delete s.b[i].thaw; if (d && !attempt(s, () => {})) s.b[i].fz = 1; }
    for (let i = 0; i < 64; i++) if (s.b[i] && s.b[i].fuse) {
      delete s.b[i].fuse;
      const got = attempt(s, (t, f) => { t.b[i].bomb = 0; boom(t, i, [i].concat(NEAR[i]), f); });
      if (got) for (const g of got) fx.push(g); else s.b[i].bomb = 1;
    }
    s.meteors = s.meteors.map(m => Object.assign({}, m, { left: m.left - 1 }));
    for (const m of s.meteors.filter(m => m.left <= 0)) {
      const got = attempt(s, (t, f) => {
        t.meteors = t.meteors.filter(x => x.sq !== m.sq);
        const list = []; kill(t, m.sq, 'meteor', list); f.push({ t: 'impact', sq: m.sq, list });
        if (!t.b[m.sq] && !t.blocks.some(b => b.sq === m.sq) && !(t.portal && (t.portal.a === m.sq || t.portal.b === m.sq))) { t.blocks.push({ sq: m.sq, kind: 2, left: 8 }); t.crates = t.crates.filter(q => q !== m.sq); t.items = t.items.filter(q => q.sq !== m.sq); }
      });
      if (got) for (const g of got) fx.push(g); else s.meteors.find(x => x.sq === m.sq).left = 1;
    }
    for (let i = 0; i < 64; i++) if (s.b[i] && s.b[i].t === 'j' && s.b[i].c === c) {
      const got = attempt(s, (t, f) => { const q = t.b[i]; q.mi = pick(t, ['n', 'b', 'r', 'q', 'o', 'd'].filter(x => x !== q.mi)); f.push({ t: 'stat', piece: q }); });
      if (got) for (const g of got) fx.push(g);
    }
    refresh(s);
  }

  // Conveyor belt: the row moves one square right, the last piece comes back in on the left. Kings stand still.
  function roll(s, row, fx) {
    const at = f => row * 8 + f, b = s.b, free = i => !b[i] && !(s.bk && s.bk[i]), end = b[at(7)], list = [];
    const go = (p, from, to) => { b[to] = Object.assign({}, p, { m: true }); list.push({ t: 'slide', id: p.id, from, to, how: to < from ? 'blink' : 'belt' }); };
    const wraps = end && !royal(end); if (wraps) b[at(7)] = null;
    for (let f = 6; f >= 0; f--) { const p = b[at(f)]; if (p && !royal(p) && free(at(f + 1))) { b[at(f)] = null; go(p, at(f), at(f + 1)); } }
    if (wraps) { if (!free(at(0))) return false; go(end, at(7), at(0)); }
    if (!list.length) return false; s.ep = null; fx.push({ t: 'par', list });
  }

  const spill = (fx, got) => { if (got) for (const g of got) fx.push(g); };
  function play(st, act) {
    if (!act || st.result) return null;
    if (st.pick) return choose(st, act);
    if (act.k === 'b' || act.k === 's') return trade(st, act);
    const mv = legal(st).find(m => sameMove(m, act));
    if (!mv) return null;
    const fx = [], c = st.turn, base = Object.assign({}, st, { dead: [] });
    const s = apply(base, mv, fx), prey = mv.cap >= 0 && !st.b[mv.cap].sh ? st.b[mv.cap] : null;
    s.past = st.past.concat([st.b]).slice(-6);
    if (s.coins !== st.coins) fx.push({ t: 'coins', c, sq: s.b[mv.land] ? mv.land : mv.to, n: s.coins[c] - st.coins[c] });
    const again = s.again; delete s.again;
    const dead = s.dead; delete s.dead;
    s.ply = st.ply + 1; s.last = { from: mv.from, to: mv.k === 'a' ? mv.to : mv.land };
    for (let i = 0; i < 64; i++) {
      const p = s.b[i];
      if (p && p.c === c && p.ab && p.ab.some(a => a.cd > 0)) {
        const used = mv.k === 'a' && p.id === st.b[mv.from].id ? mv.ab : '';
        s.b[i] = Object.assign({}, p, { ab: p.ab.map(a => a.cd > 0 && a.k !== used ? Object.assign({}, a, { cd: Math.max(0, a.cd - (s.f.overclock ? 2 : 1)) }) : a) });
      }
    }
    if (!s.result && prey && s.mode === 'grave' && prey.c < 2 && c < 2) spill(fx, attempt(s, (t, f) => {
      const h = homeSpots(t, c, 3).filter(i => prey.t !== 'p' || rel(i, c) > 0); if (!h.length) return false;
      const sq = pick(t, h), n = make(t, prey.t, c); n.sh = 0; t.b[sq] = n; f.push({ t: 'spawn', piece: n, sq, how: 'rise' });
    }));
    if (!s.result && s.f.recycle) for (const d of dead) if (d.t !== 'p' && d.c < 2) {
      const got = attempt(s, (t, f) => {
        const spots = []; for (let i = 0; i < 64; i++) if (rel(i, d.c) === 1 && !t.b[i] && !(t.bk && t.bk[i])) spots.push(i);
        if (!spots.length) return false;
        const sq = pick(t, spots), n = make(t, 'p', d.c); t.b[sq] = n; f.push({ t: 'spawn', piece: n, sq });
      });
      if (got) for (const g of got) fx.push(g);
    }
    for (const sq of s.crates) if (s.b[sq]) { // first piece to step on a crate opens it
      s.crates = s.crates.filter(q => q !== sq); fx.push({ t: 'loot', sq });
      if (plain(s.b[sq])) { s.b[sq] = Object.assign({}, s.b[sq]); grant(s, sq); fx.push({ t: 'stat', piece: s.b[sq], sq, gift: true }); }
    }
    if (!s.result) for (const it of s.items) if (it.k !== 'coin' && s.b[it.sq]) spill(fx, stepOn(s, it));
    // Blood pact: when one partner falls, so does the other.
    if (!s.result) for (let i = 0; i < 64; i++) { const p = s.b[i]; if (p && p.link && !s.b.some(q => q && q.id === p.link)) { if (s.away.some(a => a.p.id === p.link)) continue; const got = attempt(s, (t, f) => { t.b[i].sh = 0; kill(t, i, 'dust', f); }); if (got) spill(fx, got); else s.b[i] = Object.assign({}, p, { link: 0 }); } }
    refresh(s); settle(s); verdict(s);
    if (!s.result) {
      if (again) fx.push({ t: 'again', c });
      tick(s, c, fx);
      if (s.wall > 0) { if (--s.wall === 0) collapse(s, fx); }
      else if (every(s) && --s.nextIn <= 0) { chaos(s, fx, s.mode === 'survival' ? { n: 1, pool: 'bad', quick: 1 } : null); s.nextIn = every(s); }
      if (s.mode === 'shop' && s.ply % 2 === 0 && s.items.filter(q => q.k === 'coin').length < 5) { const l = where(s, (p, i) => open(s, i) && i > 7 && i < 56); if (l.length) s.items = s.items.concat({ k: 'coin', sq: pick(s, l), v: pick(s, [1, 1, 2, 2, 3]) }); }
      verdict(s); bend(s, c, fx);
    }
    return { state: s, fx, move: mv };
  }

  /* ---------- modes ---------- */
  const steps = (s, i) => NEAR[i].filter(q => open(s, q) && !(s.b[i].t === 'p' && (q < 8 || q > 55)));
  function hopTo(s, from, to, fx, how) { const p = s.b[from]; s.b[from] = null; s.b[to] = p; p.m = true; fx.push({ t: 'slide', id: p.id, from, to, how }); }

  // Things lying on the board that react to whoever lands on them.
  function stepOn(s, it) {
    const off = t => { t.items = t.items.filter(q => q.sq !== it.sq); }, sq = it.sq;
    const got = attempt(s, (t, f) => {
      off(t); const p = t.b[sq]; f.push({ t: 'item', k: it.k, sq });
      if (it.k === 'mine') boom(t, sq, [sq], f, 'boom');
      else if (it.k === 'star') { if (!royal(p)) morph(t, sq, UP[p.t] || 'q', f); }
      else if (it.k === 'tramp') { const l = where(t, (x, i) => open(t, i) && i > 7 && i < 56); if (!l.length) return false; hopTo(t, sq, pick(t, l), f, 'fling'); }
      else if (it.k === 'potion' && !royal(p)) {
        const n = ri(t, 5); if (n === 0) p.fz = 4; else if (n === 1) p.sh = 1; else if (n === 2 && plain(p)) grant(t, sq); else { morph(t, sq, pick(t, EXOTIC), f); return; }
        f.push({ t: 'stat', piece: p, sq, gift: n > 0 });
      }
    });
    if (!got) off(s); // using it now would hang a king, so it just fizzles
    return got || [{ t: 'item', k: it.k, sq }];
  }

  // Time and 10: the wall drops, then twenty things happen in a row.
  function collapse(s, fx) {
    let got = attempt(s, t => { t.wall = 0; }), c = guarded(s);
    if (!got) for (const q of shuffle(s, homeSpots(s, c, 3))) { got = attempt(s, (t, f) => { t.wall = 0; hopTo(t, kingSq(t, c), q, f, 'blink'); }); if (got) break; }
    if (!got) { s.wall = 2; return; }
    fx.push({ t: 'wallfall' }); spill(fx, got); s.nextIn = every(s);
    for (let i = 0; i < 20; i++) chaos(s, fx, { n: 1, pool: i < 10 ? 'bad' : 'good', quick: 1, at: i, of: 20, floor: 5 });
  }

  // Reality Kings: every third move they get three events to choose from.
  function bend(s, c, fx) {
    if (s.result || (s.mode !== 'extreme' && s.mode !== 'rule')) return;
    if (s.mode === 'extreme' && c !== (s.rk ? 2 : 1)) return; const who = s.mode === 'extreme' ? 2 : c;
    s.pickIn = s.pickIn.slice(); if (--s.pickIn[who] > 0) return; s.pickIn[who] = 3;
    const tier = Math.max(LEVELS[s.level].tier, 2), opts = [], bag = [];
    for (const e in EVENTS) if (EVENTS[e].tier <= tier && !EVENTS[e].show) for (let i = 0; i < (EVENTS[e].tier === tier ? 2 : 1); i++) bag.push(e);
    for (const e of shuffle(s, bag)) { if (opts.indexOf(e) >= 0) continue; FAV = who; const ok = fire(clone(s), e, 0); FAV = -1; if (ok && opts.push(e) === 3) break; }
    if (opts.length) { s.pick = { c: who, opts }; fx.push({ t: 'offer', c: who }); }
  }
  function choose(st, act) {
    if (act.k !== 'c' || st.pick.opts.indexOf(act.id) < 0) return null;
    const s = clone(st), fx = [], c = st.pick.c; s.pick = null; s.ply++; FAV = c;
    let got = null; for (const id of [act.id].concat(st.pick.opts)) { for (let n = 0; n < 12 && !got; n++) got = fire(s, id, 0); if (got) break; }
    FAV = -1; if (got) { got.by = c; fx.push(got); }
    if (s.rk && !s.b[kingSq(s, 2)].sh) { const q = kingSq(s, 2); s.b[q].sh = 1; fx.push({ t: 'stat', piece: s.b[q], sq: q, gift: true }); } /* every pick renews his shield */ refresh(s); verdict(s); return { state: s, fx, move: act };
  }

  /* ---------- the shop ---------- */
  const PRICE = { laser: 5, blink: 4, shock: 3, shield: 3, freeze: 4, swap: 3, recruit: 5, charge: 3, grenade: 6, convert: 7, strike: 6, revive: 8, mine: 3, build: 3, flame: 6, rally: 3, hook: 4, hex: 7 };
  const EXTRAS = {
    shield: { name: 'Shield', icon: 'shield', price: 3, how: 'One of your pieces blocks one capture.' },
    freeze: { name: 'Cold snap', icon: 'snowflake', price: 4, how: 'Freeze an enemy piece for 2 of its turns.' },
    extra: { name: 'Extra move', icon: 'fast-forward', price: 5, how: 'Move twice this turn, unless the first move gives check.' },
    star: { name: 'Upgrade', icon: 'star', price: 6, how: 'Turn a piece into the next better one.' },
    chaos: { name: 'Mystery ticket', icon: 'dices', price: 2, how: 'Sets off a random chaos event right now.' },
    bomb: { name: 'Bomb', icon: 'bomb', price: 7, how: 'Strap a ticking bomb to an enemy piece.' },
  };
  const cost = it => { const [k, id] = it.split(':'); return k === 'p' ? id === 'p' ? 2 : Math.round(TYPES[id].v / 80) : k === 'a' ? PRICE[id] : EXTRAS[id].price; };
  const resale = p => Math.max(1, Math.floor(TYPES[p.t].v / 160)) + (p.ab && p.ab.length ? 1 : 0);
  function wares() { return ['p', 'n', 'b', 'r', 'q'].concat(EXOTIC).map(t => 'p:' + t).concat(Object.keys(ABILITIES).map(a => 'a:' + a), Object.keys(EXTRAS).map(x => 'x:' + x)); }
  const known = it => typeof it === 'string' && wares().indexOf(it) >= 0;
  function deliver(s, it, to, fx) { // false if it cannot go there
    const [k, id] = it.split(':'), c = s.turn, p = s.b[to];
    if (k === 'p') { if (!Number.isInteger(to) || !(to >= 0 && to < 64) || !open(s, to) || rel(to, c) > 2 || (id === 'p' && rel(to, c) < 1)) return false; spawn(s, to, id, c, fx); return; }
    if (id === 'chaos' && k === 'x') { if (!chaos(s, fx, { n: 1, tier: 3 })) return false; return; }
    if (id === 'extra' && k === 'x') { if (s.extra[c]) return false; s.extra[c] = 1; return; }
    if (!p || royal(p)) return false;
    if (k === 'a') { if (p.c !== c || !plain(p)) return false; p.ab = [{ k: id, cd: 0 }]; }
    else if (id === 'shield') { if (p.c !== c || p.sh) return false; p.sh = 1; }
    else if (id === 'freeze') { if (p.c === c || p.fz) return false; p.fz = 4; }
    else if (id === 'bomb') { if (p.c === c || p.bomb) return false; p.bomb = 5; }
    else if (id === 'star') { if (p.c !== c || !UP[p.t]) return false; morph(s, to, UP[p.t], fx); return; }
    fx.push({ t: 'stat', piece: p, sq: to, gift: true });
  }
  function trade(st, act) {
    if (st.mode !== 'shop') return null; const s = clone(st), c = s.turn, fx = [];
    let got = null;
    if (act.k === 'b') {
      if (!known(act.it) || cost(act.it) > s.coins[c]) return null; s.coins[c] -= cost(act.it);
      got = attempt(s, (t, f) => deliver(t, act.it, act.to, f)); if (got) fx.push({ t: 'buy', c, it: act.it, to: act.to });
    } else {
      const p = s.b[act.from]; if (!p || p.c !== c || royal(p)) return null; s.coins[c] += resale(p);
      got = attempt(s, (t, f) => { t.b[act.from].sh = 0; kill(t, act.from, 'sold', f); t.lost[c].pop(); }); if (got) fx.push({ t: 'sell', c, n: resale(p), sq: act.from });
    }
    if (!got) return null; spill(fx, got); s.ply++; s.ep = st.ep; refresh(s); return { state: s, fx, move: act };
  }
  // Squares where this item could go right now. [-1] means it needs no square.
  function shelf(st, it) {
    if (st.mode !== 'shop' || st.result || st.pick || cost(it) > st.coins[st.turn]) return [];
    if (it === 'x:chaos') return [-1]; if (it === 'x:extra') return st.extra[st.turn] ? [] : [-1];
    const o = []; for (let i = 0; i < 64; i++) if (attempt(clone(st), (t, f) => deliver(t, it, i, f))) o.push(i); return o;
  }
  const canSell = (st, sq) => st.mode === 'shop' && !!trade(st, { k: 's', from: sq });

  /* ---------- the randomizer ---------- */
  const mat = (s, c) => { let v = 0; for (const p of s.b) if (p && p.c === c) v += TYPES[p.t].v; return v; };
  let FAV = -1; // whoever is picking the event gets the benefit of one-sided ones
  const underdog = s => { if (FAV === 0 || FAV === 1) return FAV; const d = mat(s, 0) - mat(s, 1); const u = d > 0 ? 1 : d < 0 ? 0 : ri(s, 2); return rnd(s) < 0.7 ? u : 1 - u; };
  const where = (s, fn) => { const o = []; for (let i = 0; i < 64; i++) if (fn(s.b[i], i)) o.push(i); return o; };
  const open = (s, i) => !s.b[i] && !(s.bk && s.bk[i]) && !(s.portal && (s.portal.a === i || s.portal.b === i)) && !s.meteors.some(m => m.sq === i) && s.crates.indexOf(i) < 0 && !s.items.some(q => q.sq === i);
  const homeSpots = (s, c, deep) => where(s, (p, i) => open(s, i) && rel(i, c) < deep);

  const LIKES = { p: ['charge', 'charge', 'recruit', 'blink', '+bayonet', '+bayonet'], n: ['laser', 'laser', 'laser', 'shock', 'grenade'], b: ['convert', 'freeze', 'laser', 'blink'], r: ['shock', 'grenade', 'shield', '+spring'], q: ['freeze', 'blink', 'swap', '+spring'] };
  Object.assign(LIKES, { p: LIKES.p.concat('mine', 'build'), n: LIKES.n.concat('strike', 'rally'), b: LIKES.b.concat('hex', 'revive'), r: LIKES.r.concat('hook', 'flame', 'build') });
  function grant(s, sq, force) {
    const p = s.b[sq]; let k = force || pick(s, LIKES[p.t] || Object.keys(ABILITIES).filter(x => x !== 'charge'));
    if (!force && k[0] !== '+' && rnd(s) < 0.2) k = pick(s, Object.keys(ABILITIES).filter(x => x !== 'charge'));
    if (k[0] === '+') p.tr = [k.slice(1)]; else p.ab = [{ k, cd: 1 }];
    return k;
  }
  const plain = p => p && !royal(p) && !(p.ab && p.ab.length) && !(p.tr && p.tr.length);
  function power(s, fx, c, n) {
    let spots = shuffle(s, where(s, p => plain(p) && p.c === c));
    // Lean towards officers so the powers are visible, but let pawns in too.
    spots = spots.filter(i => s.b[i].t !== 'p' || rnd(s) < 0.45).slice(0, n);
    for (const i of spots) { grant(s, i); fx.push({ t: 'stat', piece: s.b[i], sq: i, gift: true }); }
    return spots.length;
  }
  function morph(s, sq, t, fx) { const p = s.b[sq]; p.t = t; p.sh = 0; dress(s, p); fx.push({ t: 'morph', id: p.id, sq, piece: p }); }
  function spawn(s, sq, t, c, fx) { const p = make(s, t, c); s.b[sq] = p; fx.push({ t: 'spawn', piece: p, sq }); }
  const oneSide = s => FAV === 0 || FAV === 1 ? FAV : rnd(s) < 0.35 ? underdog(s) : -1;
  function lasting(id, dur, oneSided) {
    return (s, fx, info) => {
      if (s.rules.some(r => r.id === id)) return false;
      const side = oneSided ? oneSide(s) : -1;
      info.side = side; s.rules.push({ id, side, left: dur, max: dur });
    };
  }

  /* who: shown as a tag. 'both' unless the event picks a side at runtime. */
  const aAn = t => (/^[AEIO]/.test(TYPES[t].name) ? 'an ' : 'a ') + TYPES[t].name;
  const EVENTS = {
    bayonet: { tier: 1, w: 3, name: 'Bayonets', icon: 'sword', desc: 'Pawns can also capture straight ahead.', run: lasting('bayonet', 24, true) },
    sprint: { tier: 1, w: 2, name: 'Pawn sprint', icon: 'chevrons-up', desc: 'Pawns can always move two squares.', run: lasting('sprint', 20, true) },
    crab: { tier: 1, w: 2, name: 'Crab pawns', icon: 'move-horizontal', desc: 'Pawns can step sideways.', run: lasting('crab', 20, true) },
    moonwalk: { tier: 1, w: 1, name: 'Moonwalk', icon: 'undo-2', desc: 'Pawns can step backwards.', run: lasting('moonwalk', 20, true) },
    sidestep: { tier: 1, w: 2, name: 'Side-stepping bishops', icon: 'footprints', desc: 'Bishops can also move one square straight.', run: lasting('sidestep', 22, true) },
    loose: { tier: 1, w: 2, name: 'Loose rooks', icon: 'castle', desc: 'Rooks can also move one square diagonally.', run: lasting('loose', 22, true) },
    recruits: {
      tier: 1, w: 3, name: 'New recruits', icon: 'user-plus', desc: 'New pieces join the promotion list.', run(s, fx, info) {
        const l = shuffle(s, EXOTIC.filter(t => s.promos.indexOf(t) < 0)).slice(0, 2); if (!l.length) return false;
        s.promos = s.promos.concat(l); info.text = 'Pawns can now also promote to: ' + l.map(t => TYPES[t].name).join(' and ') + '.';
      }
    },
    power: {
      tier: 1, w: 5, name: 'Power surge', icon: 'zap', desc: 'One or two pieces on each side gain an ability.', run(s, fx) {
        const n = 1 + (rnd(s) < 0.4 ? 1 : 0); return power(s, fx, 0, n) + power(s, fx, 1, n) >= 2;
      }
    },
    wrapup: {
      tier: 1, w: 2, name: 'Bubble wrap', icon: 'shield', desc: 'Random pieces get a shield that blocks one capture.', run(s, fx, info) {
        const side = oneSide(s); info.side = side; let n = 0;
        for (const c of side < 0 ? [0, 1] : [side]) for (const i of shuffle(s, where(s, p => p && p.c === c && !royal(p) && !p.sh)).slice(0, 2)) { s.b[i].sh = 1; fx.push({ t: 'stat', piece: s.b[i], sq: i, gift: true }); n++; }
        return n > 0;
      }
    },
    march: {
      tier: 1, w: 2, name: 'Forward march', icon: 'arrow-up-to-line', desc: 'Every pawn takes one step forward.', run(s, fx) {
        const list = [];
        for (const c of [0, 1]) for (const i of where(s, p => p && p.t === 'p' && p.c === c).sort((a, b) => rel(b, c) - rel(a, c))) {
          const to = i + (c ? -8 : 8);
          if (to >= 0 && to < 64 && !s.b[to] && !(s.bk && s.bk[to])) { s.b[to] = s.b[i]; s.b[i] = null; s.b[to].m = true; list.push({ t: 'slide', id: s.b[to].id, from: i, to, how: 'march' }); }
        }
        if (list.length < 2) return false; s.ep = null; fx.push({ t: 'par', list }); crownPawns(s, fx);
      }
    },
    dark: { tier: 1, w: 1, name: 'Lights out', icon: 'lightbulb-off', desc: 'Somebody forgot to pay the power bill.', run: lasting('dark', 8) },
    big: { tier: 1, w: 1, name: 'Big head mode', icon: 'baby', desc: 'Changes nothing. Looks great.', run: lasting('big', 14) },
    walls: {
      tier: 1, w: 2, name: 'Roadworks', icon: 'brick-wall', desc: 'Stone blocks drop onto the board. Nothing gets through.', run(s) {
        const l = shuffle(s, where(s, (p, i) => open(s, i) && rel(i, 0) > 1 && rel(i, 0) < 6)).slice(0, 4); if (l.length < 2) return false;
        for (const sq of l) s.blocks.push({ sq, kind: 1, left: 14 }); s.ep = null;
      }
    },
    crates: {
      tier: 1, w: 4, name: 'Loot crates', icon: 'package-open', desc: 'Three crates appear. Land on one to give that piece an ability.', run(s) {
        if (s.crates.length) return false; const l = shuffle(s, where(s, (p, i) => open(s, i) && rel(i, 0) > 1 && rel(i, 0) < 6)).slice(0, 3); if (l.length < 3) return false; s.crates = l;
      }
    },
    quake: {
      tier: 2, w: 3, name: 'Earthquake', icon: 'waves', desc: 'Pieces stumble onto neighbouring squares.', run(s, fx) {
        const list = [];
        for (const i of shuffle(s, where(s, p => p && !royal(p)))) {
          if (list.length >= 7) break; const o = NEAR[i].filter(q => open(s, q) && !(s.b[i].t === 'p' && (q < 8 || q > 55))); if (!o.length) continue;
          const to = pick(s, o), p = s.b[i]; s.b[i] = null; s.b[to] = p; p.m = true; list.push({ t: 'slide', id: p.id, from: i, to, how: 'push' });
        }
        // a square freed by one piece may be taken by a later one, so play these in order
        if (list.length < 3) return false; s.ep = null; fx.push({ t: 'seq', list });
      }
    },
    clone: {
      tier: 2, w: 3, name: 'Copy machine', icon: 'copy-plus', desc: 'One piece on each side gets a twin right next to it.', run(s, fx) {
        for (const c of [0, 1]) {
          const room = i => NEAR[i].filter(q => open(s, q) && !(s.b[i].t === 'p' && (q < 8 || q > 55)));
          const l = where(s, (p, i) => p && p.c === c && !royal(p) && room(i).length); if (!l.length) return false; const i = pick(s, l); spawn(s, pick(s, room(i)), s.b[i].t, c, fx);
        }
      }
    },
    rain: {
      tier: 2, w: 3, name: 'Pawn rain', icon: 'cloud-rain', desc: 'Three pawns per side fall from the sky, anywhere.', run(s, fx) {
        const l = shuffle(s, where(s, (p, i) => open(s, i) && rel(i, 0) > 1 && rel(i, 0) < 6)).slice(0, 6); if (l.length < 6) return false; l.forEach((q, i) => spawn(s, q, 'p', i % 2, fx));
      }
    },
    ghostwalk: { tier: 2, w: 2, name: 'Ghost walk', icon: 'ghost', desc: 'Rooks, bishops and queens glide through their own pieces.', run: lasting('ghostwalk', 10) },
    caffeine: { tier: 2, w: 2, name: 'Caffeinated kings', icon: 'coffee', desc: 'Kings can move two squares in a straight line.', run: lasting('caffeine', 20) },
    reinforce: {
      tier: 2, w: 4, name: 'Reinforcements', icon: 'swords', desc: 'Both sides receive the same new piece.', run(s, fx, info) {
        const t = pick(s, EXOTIC.filter(t => t !== 'z' && t !== 'c'));
        for (const c of [0, 1]) { const h = homeSpots(s, c, 3); if (!h.length) return false; spawn(s, pick(s, h), t, c, fx); }
        info.text = 'Both sides receive ' + aAn(t) + '. ' + TYPES[t].how;
      }
    },
    mutate: {
      tier: 2, w: 3, name: 'Mutation', icon: 'dna', desc: 'One piece on each side turns into something else.', run(s, fx) {
        for (const c of [0, 1]) {
          const l = where(s, p => p && p.c === c && !royal(p) && p.t !== 'p'); if (!l.length) return false;
          const i = pick(s, l); morph(s, i, pick(s, ['n', 'b', 'r'].concat(EXOTIC).filter(t => t !== s.b[i].t && t !== 'z')), fx);
        }
      }
    },
    gallop: { tier: 2, w: 2, name: 'Royal gallop', icon: 'crown', desc: 'Kings can also jump like knights.', run: lasting('gallop', 24) },
    longlegs: { tier: 2, w: 2, name: 'Long legs', icon: 'rabbit', desc: 'Knights can also leap 3 squares and 1 across.', run: lasting('longlegs', 20, true) },
    portals: {
      tier: 2, w: 3, name: 'Portals', icon: 'orbit', desc: 'Land on one portal, come out of the other.', run(s) {
        if (s.portal) return false;
        const l = shuffle(s, where(s, (p, i) => open(s, i) && i > 7 && i < 56)); const a = l[0], b = l.find(x => cheb(a, x) >= 4);
        if (a === undefined || b === undefined) return false; s.portal = { a, b, left: 18 }; s.ep = null;
      }
    },
    ice: { tier: 2, w: 2, name: 'Ice rink', icon: 'snowflake', desc: 'Sliding pieces cannot stop until they hit something.', run: lasting('ice', 8) },
    frost: {
      tier: 2, w: 2, name: 'Flash freeze', icon: 'snowflake', desc: 'Two pieces on each side are frozen for 2 turns.', run(s, fx) {
        for (const c of [0, 1]) { const l = shuffle(s, where(s, p => p && p.c === c && !royal(p) && !p.fz)).slice(0, 2); if (!l.length) return false; for (const i of l) { s.b[i].fz = 4; fx.push({ t: 'stat', piece: s.b[i], sq: i }); } }
      }
    },
    runway: { tier: 2, w: 2, name: 'Short runway', icon: 'arrow-up-from-line', desc: 'Pawns promote two rows early.', run: lasting('runway', 18, true) },
    conscript: {
      tier: 2, w: 2, name: 'Conscription', icon: 'users', desc: 'Each side gets up to three fresh pawns.', run(s, fx) {
        let n = 0; for (const c of [0, 1]) for (const i of shuffle(s, where(s, (p, q) => open(s, q) && rel(q, c) === 1)).slice(0, 3)) { spawn(s, i, 'p', c, fx); n++; }
        return n > 1;
      }
    },
    recycle: { tier: 2, w: 2, name: 'Recycling', icon: 'recycle', desc: 'Captured officers come back as pawns.', run: lasting('recycle', 20) },
    tired: { tier: 2, w: 1, name: 'Tired queens', icon: 'bed', desc: 'Queens move at most 3 squares.', run: lasting('tired', 14) },
    union: { tier: 2, w: 2, name: 'Pawn union', icon: 'hand-metal', desc: 'Pawns cannot be captured by normal moves.', run: lasting('union', 8) },
    double: { tier: 2, w: 2, name: 'Double time', icon: 'fast-forward', desc: 'Each side gets one extra move, unless the first gives check.', run(s) { if (s.extra[0] || s.extra[1]) return false; s.extra = [1, 1]; } },
    chairs: {
      tier: 2, w: 2, name: 'Musical chairs', icon: 'shuffle', desc: 'Random pieces swap places.', run(s, fx) {
        const l = shuffle(s, where(s, p => p && !royal(p))); const list = []; if (l.length < 4) return false;
        for (let n = 0; n + 1 < l.length && n < 6; n += 2) {
          const a = l[n], b = l[n + 1], x = s.b[a], y = s.b[b]; s.b[a] = y; s.b[b] = x; x.m = y.m = true;
          list.push({ t: 'slide', id: x.id, from: a, to: b, how: 'swap' }, { t: 'slide', id: y.id, from: b, to: a, how: 'swap' });
        }
        s.ep = null; fx.push({ t: 'par', list }); crownPawns(s, fx);
      }
    },
    tilt: {
      tier: 3, w: 3, name: 'Board tilt', icon: 'rotate-3d', desc: 'The table tips. Everything but the kings slides a square.', run(s, fx) {
        const d = rnd(s) < 0.5 ? 1 : -1, list = [];
        for (let k = 0; k < 8; k++) { const f = d > 0 ? 7 - k : k; for (let r = 0; r < 8; r++) {
          const i = r * 8 + f, p = s.b[i], nf = f + d; if (!p || royal(p) || nf < 0 || nf > 7) continue;
          const to = r * 8 + nf; if (s.b[to] || (s.bk && s.bk[to])) continue;
          s.b[to] = p; s.b[i] = null; p.m = true; list.push({ t: 'slide', id: p.id, from: i, to, how: 'tilt' });
        } }
        if (list.length < 3) return false; s.ep = null; fx.push({ t: 'tilt', d }, { t: 'par', list }, { t: 'tilt', d: 0 });
      }
    },
    conveyor: {
      tier: 3, w: 3, name: 'Conveyor belt', icon: 'arrow-right-left', desc: 'One row slides a square to the right every turn. Kings stand firm.', run(s, fx, info) {
        if (s.rules.some(r => r.id === 'conveyor')) return false; const row = 2 + ri(s, 4); s.rules.push({ id: 'conveyor', side: -1, left: 16, max: 16, row });
        info.text = 'Row ' + (row + 1) + ' slides one square to the right every turn. Kings stand firm.';
      }
    },
    lightning: {
      tier: 3, w: 4, name: 'Lightning storm', icon: 'cloud-lightning', desc: 'Four pieces are struck. Some gain a power, some don\'t survive.', run(s, fx) {
        const l = shuffle(s, where(s, p => p && !royal(p))).slice(0, 4); if (l.length < 4) return false;
        l.forEach((i, n) => { fx.push({ t: 'bolt', sq: i }); if (n % 2 && plain(s.b[i])) { grant(s, i); fx.push({ t: 'stat', piece: s.b[i], sq: i, gift: true }); } else kill(s, i, 'laser', fx); }); s.ep = null;
      }
    },
    mirror: {
      tier: 3, w: 2, name: 'Mirror world', icon: 'flip-horizontal-2', desc: 'The whole board flips left to right.', run(s, fx) {
        if (s.blocks.length) return false; const b = Array(64).fill(null), list = [];
        for (const i of where(s, p => p)) { const to = i ^ 7; b[to] = s.b[i]; b[to].m = true; list.push({ t: 'slide', id: b[to].id, from: i, to, how: 'mirror' }); }
        s.b = b; s.ep = null; fx.push({ t: 'par', list });
      }
    },
    knightmare: { tier: 3, w: 3, name: 'Knightmare', icon: 'rabbit', desc: 'Every piece except the kings can also jump like a knight.', run: lasting('knightmare', 6) },
    overclock: {
      tier: 3, w: 2, name: 'Overclock', icon: 'gauge', desc: 'Every ability is ready now and recharges twice as fast.', run(s, fx, info) {
        const l = where(s, p => p && p.ab); if (l.length < 2 || lasting('overclock', 20)(s, fx, info) === false) return false;
        for (const i of l) { s.b[i].ab.forEach(a => { a.cd = 0; }); fx.push({ t: 'stat', piece: s.b[i], sq: i, gift: true }); }
      }
    },
    tax: {
      tier: 3, w: 2, name: 'Wealth tax', icon: 'scale', desc: 'The richer side\'s best piece is cut down to a pawn.', run(s, fx, info) {
        const d = mat(s, 0) - mat(s, 1); if (!d) return false; const c = FAV === 0 || FAV === 1 ? 1 - FAV : d > 0 ? 0 : 1, l = where(s, p => p && p.c === c && !royal(p) && p.t !== 'p').sort((a, b) => TYPES[s.b[b].t].v - TYPES[s.b[a].t].v);
        if (!l.length || rel(l[0], c) === 7) return false; info.side = c; info.text = (c ? 'Black' : 'White') + (FAV < 0 ? ' is ahead, so its ' : ' pays up: its ') + TYPES[s.b[l[0]].t].name + ' is cut down to a pawn.'; morph(s, l[0], 'p', fx);
      }
    },
    volatile: { tier: 3, w: 3, name: 'Volatile captures', icon: 'flame', desc: 'Every capture explodes. Only pawns and kings survive next to one.', run: lasting('volatile', 12) },
    theft: { tier: 3, w: 2, name: 'Identity theft', icon: 'venetian-mask', desc: 'Capture something stronger and become it.', run: lasting('theft', 20) },
    bomb: {
      tier: 3, w: 3, name: 'Ticking bomb', icon: 'bomb', desc: 'One piece carries a bomb. Capture it and the bomb is yours.', run(s, fx) {
        const l = where(s, p => p && !royal(p) && p.t !== 'p' && !p.bomb); if (!l.length) return false;
        const i = pick(s, l); s.b[i].bomb = 7; fx.push({ t: 'stat', piece: s.b[i], sq: i });
      }
    },
    meteors: {
      tier: 3, w: 4, name: 'Meteor shower', icon: 'mountain', desc: 'Marked squares get hit in 2 turns. Move, or don\'t.', run(s) {
        if (s.meteors.length) return false;
        const l = shuffle(s, where(s, (p, i) => !(p && royal(p)) && !(s.bk && s.bk[i]))).slice(0, 6);
        s.meteors = l.map(sq => ({ sq, left: 4 }));
      }
    },
    wrap: { tier: 3, w: 2, name: 'Wraparound', icon: 'infinity', desc: 'The left and right edges of the board are connected.', run: lasting('wrap', 14) },
    hill: { tier: 3, w: 2, name: 'King of the hill', icon: 'mountain', desc: 'Walk your king to a centre square and you win.', run: lasting('hill', 24) },
    lucky: {
      tier: 3, w: 2, name: 'Lucky break', icon: 'gift', desc: 'One side gets a powerful new piece.', run(s, fx, info) {
        const c = underdog(s), h = homeSpots(s, c, 2); if (!h.length) return false;
        const t = pick(s, ['c', 'a', 'z', 'd', 'q', 't', 'u', 's']); spawn(s, pick(s, h), t, c, fx); info.side = c;
        info.text = (c ? 'Black' : 'White') + ' gets ' + aAn(t) + ' for free. ' + TYPES[t].how;
      }
    },
    cavalry: {
      tier: 3, w: 2, name: 'Laser cavalry', icon: 'crosshair', desc: 'Every knight gets a laser.', run(s, fx) {
        const l = where(s, p => p && p.t === 'n' && !(p.ab && p.ab.some(a => a.k === 'laser'))); if (!l.length) return false;
        for (const i of l) { grant(s, i, 'laser'); fx.push({ t: 'stat', piece: s.b[i], sq: i, gift: true }); }
      }
    },
    arsenal: { tier: 4, w: 3, name: 'Arsenal', icon: 'rocket', desc: 'Up to four pieces on each side gain an ability.', run(s, fx) { return power(s, fx, 0, 4) + power(s, fx, 1, 4) >= 4; } },
    betrayal: {
      tier: 4, w: 3, name: 'Double agents', icon: 'scan-face', desc: 'One piece on each side switches teams.', run(s, fx) {
        const l = [0, 1].map(c => where(s, p => p && p.c === c && 'pnbo'.indexOf(p.t) >= 0)); if (!l[0].length || !l[1].length) return false;
        for (const a of l) { const i = pick(s, a), p = s.b[i]; p.c = 1 - p.c; p.m = true; fx.push({ t: 'turn', id: p.id, piece: p, sq: i }); }
        s.ep = null; crownPawns(s, fx);
      }
    },
    clowns: {
      tier: 4, w: 2, name: 'Clown college', icon: 'party-popper', desc: 'All knights and bishops become Jesters.', run(s, fx) {
        const l = where(s, p => p && (p.t === 'n' || p.t === 'b')); if (l.length < 2) return false; for (const i of l) morph(s, i, 'j', fx);
      }
    },
    party: {
      tier: 4, w: 3, name: 'Promotion party', icon: 'sparkles', desc: 'Each side\'s most advanced pawn promotes on the spot.', run(s, fx) {
        for (const c of [0, 1]) { const l = where(s, p => p && p.t === 'p' && p.c === c).sort((a, b) => rel(b, c) - rel(a, c)); if (!l.length) return false; morph(s, l[0], pick(s, ['q'].concat(EXOTIC)), fx); }
      }
    },
    blackhole: {
      tier: 4, w: 3, name: 'Black hole', icon: 'circle-dot', desc: 'It swallows everything next to it and drags the rest closer.', run(s, fx) {
        const l = where(s, (p, i) => open(s, i) && rel(i, 0) > 1 && rel(i, 0) < 6); if (!l.length) return false; const h = pick(s, l), pull = [], gone = [];
        for (const i of NEAR[h]) if (s.b[i] && !royal(s.b[i])) { const p = s.b[i]; p.sh = 0; s.b[i] = null; s.b[h] = p; pull.push({ t: 'slide', id: p.id, from: i, to: h, how: 'push' }); kill(s, h, 'dust', gone); }
        for (const i of where(s, (p, i) => p && !royal(p) && cheb(i, h) === 2)) {
          const to = i + Math.sign((h & 7) - (i & 7)) + 8 * Math.sign((h >> 3) - (i >> 3)); if (!open(s, to)) continue;
          const p = s.b[i]; s.b[i] = null; s.b[to] = p; p.m = true; pull.push({ t: 'slide', id: p.id, from: i, to, how: 'push' });
        }
        if (pull.length < 2) return false; s.blocks.push({ sq: h, kind: 2, left: 10 }); s.ep = null; fx.push({ t: 'par', list: pull }, { t: 'par', list: gone });
      }
    },
    exchange: {
      tier: 4, w: 2, name: 'Hostage exchange', icon: 'repeat', desc: 'The best piece on each side switches teams.', run(s, fx) {
        const l = [0, 1].map(c => where(s, p => p && p.c === c && !royal(p) && p.t !== 'p').sort((a, b) => TYPES[s.b[b].t].v - TYPES[s.b[a].t].v)[0]); if (l[0] === undefined || l[1] === undefined) return false;
        for (const i of l) { const p = s.b[i]; p.c = 1 - p.c; p.m = true; fx.push({ t: 'turn', id: p.id, piece: p, sq: i }); }
      }
    },
    coronation: {
      tier: 4, w: 2, name: 'Coronation day', icon: 'crown', desc: 'Two random pawns on each side become queens.', run(s, fx) {
        for (const c of [0, 1]) { const l = shuffle(s, where(s, p => p && p.t === 'p' && p.c === c)).slice(0, 2); if (l.length < 2) return false; for (const i of l) morph(s, i, 'q', fx); }
      }
    },
    revolution: {
      tier: 5, w: 3, name: 'Revolution', icon: 'swords', desc: 'Pawns become officers. Officers become pawns.', run(s, fx) {
        const l = where(s, p => p && !royal(p)); if (l.length < 8) return false; for (const i of l) morph(s, i, s.b[i].t === 'p' ? pick(s, ['n', 'b', 'r', 'd', 'x', 'g', 'e', 'f', 'i', 'w']) : 'p', fx); s.ep = null; crownPawns(s, fx);
      }
    },
    crisis: {
      tier: 5, w: 3, name: 'Identity crisis', icon: 'refresh-cw', desc: 'Every officer turns into a random piece.', run(s, fx) {
        const l = where(s, p => p && !royal(p) && p.t !== 'p'); if (l.length < 4) return false;
        for (const i of l) morph(s, i, pick(s, ['n', 'b', 'r', 'q'].concat(EXOTIC)), fx);
      }
    },
    snap: {
      tier: 5, w: 2, name: 'The snap', icon: 'skull', desc: 'A third of all pieces turn to dust.', run(s, fx) {
        const l = where(s, p => p && !royal(p)); if (l.length < 10) return false; const list = [];
        for (const i of l) if (rnd(s) < 0.33) kill(s, i, 'dust', list); fx.push({ t: 'par', list }); s.ep = null;
      }
    },
    apocalypse: {
      tier: 5, w: 2, name: 'Apocalypse', icon: 'flame', desc: 'Fourteen meteors. Two turns. Run.', run(s) {
        if (s.meteors.length) return false;
        s.meteors = shuffle(s, where(s, (p, i) => !(p && royal(p)) && !(s.bk && s.bk[i]))).slice(0, 14).map(sq => ({ sq, left: 4 }));
      }
    },
  };

  /* ---- second batch ---- */
  const officers = (s, c) => where(s, p => p && p.c === c && !royal(p) && p.t !== 'p');
  const middle = (s, n) => { const l = shuffle(s, where(s, (p, i) => open(s, i) && rel(i, 0) > 1 && rel(i, 0) < 6)).slice(0, n); return l.length < n ? null : l; };
  const litter = (k, n, extra) => s => { if (s.items.some(q => q.k === k)) return false; const l = middle(s, n); if (!l) return false; s.items = s.items.concat(l.map(sq => Object.assign({ k, sq }, extra))); };
  const crumble = (s, sq, left) => { if (!s.blocks.some(b => b.sq === sq)) s.blocks.push({ sq, kind: 2, left }); s.crates = s.crates.filter(q => q !== sq); s.items = s.items.filter(q => q.sq !== sq); };
  const targets = s => where(s, (p, i) => !(p && royal(p)) && !(s.bk && s.bk[i]));
  const doom = (s, l) => { if (s.meteors.length || l.length < 4) return false; s.meteors = l.map(sq => ({ sq, left: 4 })); };
  // Everything that can slides one square along d, front pieces first.
  function sweep(s, fx, dirOf, how) {
    const list = [], order = where(s, p => p && !royal(p)).map(i => [i, dirOf(i)]).filter(x => x[1]).sort((a, b) => b[1][2] - a[1][2]);
    for (const [i, d] of order) { const f = (i & 7) + d[0], r = (i >> 3) + d[1], p = s.b[i]; if (f < 0 || f > 7 || r < 0 || r > 7) continue; const to = r * 8 + f; if (!open(s, to)) continue; s.b[i] = null; s.b[to] = p; p.m = true; list.push({ t: 'slide', id: p.id, from: i, to, how }); }
    if (list.length < 3) return false; s.ep = null; fx.push({ t: 'par', list }); crownPawns(s, fx);
  }
  // Turns the board into `nb` and describes the difference.
  function become(s, nb, fx) {
    const was = new Map(), now = new Set(), gone = [], move = [], late = []; s.b.forEach((p, i) => { if (p) was.set(p.id, i); });
    nb.forEach((p, i) => {
      if (!p) return; now.add(p.id); const from = was.get(p.id); if (from === undefined) { late.push({ t: 'spawn', piece: p, sq: i, how: 'rise' }); return; }
      if (from !== i) move.push({ t: 'slide', id: p.id, from, to: i, how: 'swap' }); const o = s.b[from];
      if (o.c !== p.c) late.push({ t: 'turn', id: p.id, piece: p, sq: i }); if (o.t !== p.t) late.push({ t: 'morph', id: p.id, sq: i, piece: p }); const look = q => [q.sh, q.fz, q.bomb, q.pox, q.link, q.ab, q.tr]; if (JSON.stringify(look(o)) !== JSON.stringify(look(p))) late.push({ t: 'stat', piece: p, sq: i });
    });
    const rank = ['spawn', 'turn', 'morph', 'stat']; late.sort((a, b) => rank.indexOf(a.t) - rank.indexOf(b.t)); // alike effects play together
    s.b.forEach((p, i) => { if (p && !now.has(p.id)) gone.push({ t: 'die', id: p.id, sq: i, how: 'dust' }); });
    s.b = nb; s.ep = null; if (gone.length) fx.push({ t: 'par', list: gone }); if (move.length) fx.push({ t: 'par', list: move }); for (const l of late) fx.push(l);
  }
  const swapAll = (map, min) => (s, fx) => { const l = where(s, p => p && map[p.t]); if (l.length < min) return false; for (const i of l) morph(s, i, map[s.b[i].t], fx); };

  Object.assign(EVENTS, {
    /* disasters */
    tornado: { tier: 2, w: 3, bad: 1, name: 'Tornado', icon: 'tornado', desc: 'It picks up five pieces and drops them wherever it likes.', run(s, fx) {
      const l = shuffle(s, where(s, p => p && !royal(p))).slice(0, 5), list = []; if (l.length < 2) return false;
      for (const i of l) { const o = where(s, (p, q) => open(s, q) && q > 7 && q < 56); if (!o.length) return false; const to = pick(s, o), p = s.b[i]; s.b[i] = null; s.b[to] = p; p.m = true; list.push({ t: 'slide', id: p.id, from: i, to, how: 'spin' }); }
      s.ep = null; fx.push({ t: 'seq', list });
    } },
    avalanche: { tier: 2, w: 3, bad: 1, name: 'Avalanche', icon: 'mountain-snow', desc: 'Everything but the kings slides one row towards the same side.', run(s, fx, info) {
      const d = rnd(s) < 0.5 ? 1 : -1; info.text = 'Everything but the kings slides one row towards ' + (d > 0 ? 'Black' : 'White') + '.'; return sweep(s, fx, i => [0, d, d * (i >> 3)], 'tilt');
    } },
    duel: { tier: 2, w: 3, bad: 1, name: 'Duel at dawn', icon: 'swords', desc: 'One piece from each side fights it out. A coin decides who dies.', run(s, fx, info) {
      const l = [0, 1].map(c => { const o = where(s, p => p && p.c === c && !royal(p)); return o.length ? pick(s, o) : -1; }); if (l[0] < 0 || l[1] < 0) return false; const lose = ri(s, 2), dead = s.b[l[lose]], win = s.b[l[1 - lose]];
      info.text = (lose ? 'White\'s ' : 'Black\'s ') + TYPES[win.t].name + ' beats ' + (lose ? 'Black\'s ' : 'White\'s ') + TYPES[dead.t].name + '.'; dead.sh = 0; fx.push({ t: 'shot', from: l[1 - lose], to: l[lose] }); kill(s, l[lose], 'laser', fx); s.ep = null;
    } },
    sinkhole: { tier: 3, w: 3, bad: 1, name: 'Sinkholes', icon: 'circle-dashed', desc: 'Four squares collapse, along with whatever stands on them.', run(s, fx) {
      const l = shuffle(s, targets(s)).slice(0, 4), list = []; if (l.length < 4) return false; for (const q of l) { if (s.b[q]) { s.b[q].sh = 0; kill(s, q, 'fall', list); } crumble(s, q, 12); } s.portal = null; s.ep = null; fx.push({ t: 'par', list }, { t: 'holes' });
    } },
    flood: { tier: 3, w: 3, bad: 1, name: 'Flash flood', icon: 'waves', desc: 'A wave washes one column clean. Kings and shields hold.', run(s, fx, info) {
      const f = pick(s, [0, 1, 2, 5, 6, 7]), list = []; for (let r = 0; r < 8; r++) kill(s, r * 8 + f, 'wash', list); if (list.length < 2) return false; info.text = 'A wave washes column ' + 'ABCDEFGH'[f] + ' clean. Kings and shields hold.'; s.ep = null; fx.push({ t: 'flood', file: f }, { t: 'par', list });
    } },
    grid: { tier: 4, w: 3, bad: 1, name: 'Laser grid', icon: 'grid-3x3', desc: 'One row and one column are burned from end to end.', run(s, fx) {
      const f = ri(s, 8), r = 1 + ri(s, 6), list = []; for (let i = 0; i < 64; i++) if ((i & 7) === f || (i >> 3) === r) kill(s, i, 'laser', list); if (list.length < 2) return false; s.ep = null; fx.push({ t: 'grid', file: f, row: r }, { t: 'par', list });
    } },
    volcano: { tier: 3, w: 3, bad: 1, name: 'Volcano', icon: 'flame-kindling', desc: 'It erupts in the middle of the board and spits out five burning rocks.', run(s, fx) {
      const v = middle(s, 1); if (!v) return false; const l = shuffle(s, targets(s).filter(q => q !== v[0] && cheb(q, v[0]) <= 4)).slice(0, 5), list = []; crumble(s, v[0], 14); if (l.length < 4) return false;
      for (const q of l) { const sub = []; kill(s, q, 'meteor', sub); list.push({ t: 'impact', sq: q, from: v[0], list: sub }); } s.ep = null; fx.push({ t: 'erupt', sq: v[0] }, { t: 'seq', list });
    } },
    plague: { tier: 3, w: 3, bad: 1, name: 'Plague', icon: 'biohazard', desc: 'Two pieces on each side fall ill and die in 3 turns. Capturing something cures them.', run(s, fx) {
      for (const c of [0, 1]) { const l = shuffle(s, where(s, p => p && p.c === c && !royal(p) && !p.pox)).slice(0, 2); if (!l.length) return false; for (const i of l) { s.b[i].pox = 6 + c; fx.push({ t: 'stat', piece: s.b[i], sq: i }); } }
    } },
    ufo: { tier: 3, w: 3, bad: 1, name: 'Alien abduction', icon: 'satellite', desc: 'One piece from each side is beamed up. They return in 3 turns, changed.', run(s, fx) {
      for (const c of [0, 1]) { const l = where(s, p => p && p.c === c && !royal(p)); if (!l.length) return false; const i = pick(s, l), p = s.b[i]; s.b[i] = null; s.away = s.away.concat({ p: { id: p.id, t: p.t, c }, left: 6 }); fx.push({ t: 'ufo', sq: i }, { t: 'die', id: p.id, sq: i, how: 'beam' }); } s.ep = null;
    } },
    carpet: { tier: 3, w: 2, bad: 1, name: 'Bombing run', icon: 'plane', desc: 'A whole row is marked. In 2 turns it gets bombed.', run(s) { const r = 1 + ri(s, 6); return doom(s, targets(s).filter(q => (q >> 3) === r)); } },
    firewall: { tier: 3, w: 2, bad: 1, name: 'Firewall', icon: 'fire-extinguisher', desc: 'A whole column is marked. In 2 turns it burns.', run(s) { const f = ri(s, 8); return doom(s, targets(s).filter(q => (q & 7) === f)); } },
    minefield: { tier: 2, w: 3, bad: 1, name: 'Minefield', icon: 'locate-fixed', desc: 'Five mines land on the board. Whoever steps on one blows up. Kings survive.', run: litter('mine', 5) },
    assassin: { tier: 4, w: 2, bad: 1, name: 'Assassins', icon: 'drama', desc: 'The most valuable piece on each side is taken out.', run(s, fx) {
      const l = [0, 1].map(c => officers(s, c).sort((a, b) => TYPES[s.b[b].t].v - TYPES[s.b[a].t].v)[0]); if (l[0] === undefined || l[1] === undefined) return false; for (const i of l) { s.b[i].sh = 0; kill(s, i, 'dust', fx); }
    } },
    bigone: { tier: 5, w: 3, bad: 1, name: 'The big one', icon: 'earth', desc: 'One gigantic meteor flattens a 3 by 3 area. No warning.', run(s, fx) {
      const l = where(s, (p, i) => (i & 7) > 0 && (i & 7) < 7 && i > 7 && i < 56 && [i].concat(NEAR[i]).filter(q => s.b[q] && !royal(s.b[q])).length > 1); if (!l.length) return false; const q = pick(s, l), list = [];
      for (const i of [q].concat(NEAR[q])) if (s.b[i]) { s.b[i].sh = 0; kill(s, i, 'meteor', list); } if (!(s.b[q])) crumble(s, q, 12); s.ep = null; fx.push({ t: 'impact', sq: q, big: 1, list });
    } },

    /* rules that last */
    rust: { tier: 2, w: 2, name: 'Rusty rooks', icon: 'wrench', desc: 'Rooks, chancellors and tanks move at most 3 squares.', run: lasting('rust', 14) },
    peace: { tier: 2, w: 2, name: 'Ceasefire', icon: 'bird', desc: 'Nobody can capture anything for 2 turns.', run: lasting('peace', 4) },
    strike: { tier: 3, w: 2, name: 'Officers on strike', icon: 'megaphone', desc: 'Only pawns and kings are willing to move.', run: lasting('strike', 4) },
    noretreat: { tier: 2, w: 2, name: 'No retreat', icon: 'arrow-up', desc: 'Only kings can move backwards.', run: lasting('noretreat', 12) },
    vampire: { tier: 3, w: 3, name: 'Vampirism', icon: 'droplet', desc: 'A piece that captures gets a shield.', run: lasting('vampire', 16) },
    ricochet: { tier: 2, w: 3, name: 'Ricochet', icon: 'zap', desc: 'Diagonal moves bounce off the left and right edges.', run: lasting('ricochet', 18) },
    rabid: { tier: 3, w: 3, name: 'Rabid pawns', icon: 'dog', desc: 'Pawns can capture sideways and backwards too.', run: lasting('rabid', 16) },
    glue: { tier: 3, w: 1, name: 'Glued kings', icon: 'magnet', desc: 'Kings are stuck to their square.', run: lasting('glue', 6) },
    haunted: { tier: 2, w: 3, name: 'Haunted board', icon: 'ghost', desc: 'Every turn a ghost shoves one random piece to a neighbouring square.', run: lasting('haunted', 14) },
    disco: { tier: 1, w: 1, show: 1, name: 'Disco floor', icon: 'music', desc: 'Changes nothing. Dance.', run: lasting('disco', 14) },
    dizzy: { tier: 1, w: 1, show: 1, name: 'Sea legs', icon: 'ship', desc: 'The whole table starts to sway.', run: lasting('dizzy', 12) },

    /* things on the board */
    eggs: { tier: 2, w: 3, name: 'Dragon eggs', icon: 'egg', desc: 'Each side gets two eggs. They hatch into something odd in 3 turns, unless somebody steps on them.', run(s) {
      if (s.items.some(q => q.k === 'egg')) return false; for (const c of [0, 1]) { const l = shuffle(s, where(s, (p, i) => open(s, i) && rel(i, c) > 0 && rel(i, c) < 4)).slice(0, 2); if (l.length < 2) return false; s.items = s.items.concat(l.map(sq => ({ k: 'egg', sq, c, left: 6 }))); }
    } },
    stars: { tier: 2, w: 3, name: 'Shooting stars', icon: 'star', desc: 'Three stars land. Step on one to turn into the next better piece.', run: litter('star', 3) },
    tramps: { tier: 2, w: 3, name: 'Trampolines', icon: 'move-up-right', desc: 'Land on one and it throws you to a random square.', run: litter('tramp', 4) },
    potions: { tier: 1, w: 3, name: 'Mystery potions', icon: 'flask-conical', desc: 'Four potions appear. Drinking one can be great, or awful.', run: litter('potion', 4) },

    /* one-off twists */
    lottery: { tier: 2, w: 2, name: 'Pawn lottery', icon: 'ticket', desc: 'One random pawn wins and becomes a queen.', run(s, fx, info) {
      const l = where(s, p => p && p.t === 'p' && (FAV < 0 || FAV > 1 || p.c === FAV)); if (!l.length) return false; const i = pick(s, l); info.side = s.b[i].c; info.text = 'A ' + (s.b[i].c ? 'black' : 'white') + ' pawn wins and becomes a queen.'; morph(s, i, 'q', fx);
    } },
    trade: { tier: 2, w: 2, name: 'Career change', icon: 'briefcase', desc: 'All knights become bishops, and all bishops become knights.', run: swapAll({ n: 'b', b: 'n' }, 2) },
    evolve: { tier: 2, w: 3, name: 'Evolution', icon: 'dna', desc: 'One officer on each side grows into its stronger form.', run(s, fx) {
      for (const c of [0, 1]) { const l = officers(s, c).filter(i => UP[s.b[i].t]); if (!l.length) return false; const i = pick(s, l); morph(s, i, UP[s.b[i].t], fx); }
    } },
    shrink: { tier: 2, w: 2, name: 'Shrink ray', icon: 'shrink', desc: 'One officer on each side shrinks into its weaker form.', run(s, fx) {
      for (const c of [0, 1]) { const l = officers(s, c).filter(i => DOWN[s.b[i].t]); if (!l.length) return false; const i = pick(s, l); morph(s, i, DOWN[s.b[i].t], fx); }
    } },
    guard: { tier: 2, w: 2, name: 'Royal guard', icon: 'shield-check', desc: 'Up to three pawns appear around each king.', run(s, fx) {
      let n = 0; for (const c of [0, 1]) for (const q of shuffle(s, NEAR[kingSq(s, c)].filter(q => open(s, q) && rel(q, c) > 0 && rel(q, c) < 6)).slice(0, 3)) { spawn(s, q, 'p', c, fx); n++; } return n > 1;
    } },
    secondwind: { tier: 3, w: 2, name: 'Second wind', icon: 'wind', desc: 'The side that is behind gets two extra moves.', run(s, fx, info) {
      const d = mat(s, 0) - mat(s, 1); if (s.extra[0] || s.extra[1] || (!d && FAV < 0)) return false; const c = FAV === 0 || FAV === 1 ? FAV : d > 0 ? 1 : 0; s.extra[c] = 2; info.side = c; info.text = (c ? 'Black' : 'White') + ' gets two extra moves in a row. Giving check ends the streak.';
    } },
    autopilot: { tier: 2, w: 3, name: 'Autopilot', icon: 'bot', desc: 'The board plays one random move for each side.', run(s, fx) {
      const turn = s.turn, extra = s.extra, coins = s.coins; let n = 0;
      for (const c of [0, 1]) { s.turn = c; s.extra = [0, 0]; const l = legal(s).filter(m => m.k === 'm' && !royal(s.b[m.from]) && !m.promo); if (!l.length) continue; const t = apply(s, pick(s, l), fx); delete t.again; if (t.result) return false; Object.assign(s, t); refresh(s); n++; }
      s.turn = s.rk || turn !== 2 ? turn : 0; s.extra = extra; s.coins = coins; s.ep = null; return n === 2;
    } },
    bigbang: { tier: 3, w: 3, name: 'Big bang', icon: 'expand', desc: 'Everything but the kings is pushed away from the centre.', run(s, fx) { return sweep(s, fx, i => { const x = (i & 7) - 3.5, y = (i >> 3) - 3.5, m = Math.max(Math.abs(x), Math.abs(y)); return [Math.abs(x) === m ? Math.sign(x) : 0, Math.abs(y) === m ? Math.sign(y) : 0, m]; }, 'push'); } },
    zoo: { tier: 3, w: 3, name: 'Zoo escape', icon: 'paw-print', desc: 'Two runaway animals join each side.', run(s, fx, info) {
      const l = shuffle(s, ['e', 'f', 'h', 's', 'u', 'd']).slice(0, 2); for (const c of [0, 1]) for (const t of l) { const h = homeSpots(s, c, 3); if (!h.length) return false; spawn(s, pick(s, h), t, c, fx); }
      info.text = 'Each side gets ' + l.map(aAn).join(' and ') + '.';
    } },
    frogs: { tier: 3, w: 2, name: 'Plague of frogs', icon: 'bug', desc: 'Three pawns on each side turn into frogs.', run(s, fx) { for (const c of [0, 1]) { const l = shuffle(s, where(s, p => p && p.t === 'p' && p.c === c)).slice(0, 3); if (!l.length) return false; for (const i of l) morph(s, i, 'f', fx); } } },
    bodyswap: { tier: 3, w: 2, name: 'Body swap', icon: 'arrow-left-right', desc: 'Each king trades places with one of its own pieces.', run(s, fx) {
      for (const c of [0, 1]) { const k = kingSq(s, c), l = where(s, (p, i) => p && p.c === c && !royal(p) && rel(k, c) > (p.t === 'p' ? 0 : -1)); if (!l.length) return false; const i = pick(s, l), a = s.b[k], b = s.b[i]; s.b[k] = b; s.b[i] = a; a.m = b.m = true; fx.push({ t: 'par', list: [{ t: 'slide', id: a.id, from: k, to: i, how: 'swap' }, { t: 'slide', id: b.id, from: i, to: k, how: 'swap' }] }); } s.ep = null;
    } },
    emp: { tier: 3, w: 2, name: 'Power cut', icon: 'plug-zap', desc: 'Every ability and shield on the board is wiped.', run(s, fx) { const l = where(s, p => p && (p.ab || p.tr || p.sh)); if (l.length < 3) return false; for (const i of l) { const p = s.b[i]; delete p.ab; delete p.tr; p.sh = 0; fx.push({ t: 'stat', piece: p, sq: i }); } } },
    pact: { tier: 3, w: 3, name: 'Blood pact', icon: 'link', desc: 'A white and a black piece are linked. If one dies, so does the other.', run(s, fx, info) {
      if (s.b.some(p => p && p.link)) return false; const l = [0, 1].map(c => officers(s, c)); if (!l[0].length || !l[1].length) return false; const a = s.b[pick(s, l[0])], b = s.b[pick(s, l[1])]; a.link = b.id; b.link = a.id;
      info.text = 'White\'s ' + TYPES[a.t].name + ' and Black\'s ' + TYPES[b.t].name + ' are linked. If one dies, so does the other.'; for (const p of [a, b]) fx.push({ t: 'stat', piece: p, sq: s.b.indexOf(p), gift: true });
    } },
    undead: { tier: 4, w: 3, name: 'Night of the dead', icon: 'skull', desc: 'Up to three captured pieces on each side climb out of the ground.', run(s, fx) {
      let n = 0; for (const c of [0, 1]) for (const t of shuffle(s, s.lost[c]).slice(0, 3)) { const l = where(s, (p, i) => open(s, i) && rel(i, c) > 0 && rel(i, c) < 5); if (!l.length) break; const q = pick(s, l), p = make(s, t, c); s.b[q] = p; s.lost[c].splice(s.lost[c].indexOf(t), 1); fx.push({ t: 'spawn', piece: p, sq: q, how: 'rise' }); n++; } return n > 1;
    } },
    specialists: {
      tier: 2, w: 5, name: 'Specialists', icon: 'briefcase', desc: 'Each side gets a new piece with its own special ability.', run(s, fx) {
        for (const c of [0, 1]) { const h = homeSpots(s, c, 3); if (!h.length) return false; spawn(s, pick(s, h), pick(s, GIFTED), c, fx); }
      }
    },
    monsters: { tier: 4, w: 2, name: 'Monster night', icon: 'ghost', desc: 'Knights become vampires and bishops become gargoyles.', run: swapAll({ n: 'vampire', b: 'gargoyle' }, 2) },
    school: { tier: 4, w: 2, name: 'Magic school', icon: 'wand-sparkles', desc: 'Bishops become wizards and knights become liches.', run: swapAll({ b: 'w', n: 'l' }, 2) },
    modern: { tier: 4, w: 2, name: 'Modern warfare', icon: 'crosshair', desc: 'Rooks become tanks, bishops become archers, knights become bombers.', run: swapAll({ r: 't', b: 'i', n: 'v' }, 3) },
    rewind: { tier: 4, w: 3, name: 'Rewind', icon: 'rewind', desc: 'The board jumps back to how it was 3 turns ago. The dead are alive again.', run(s, fx) {
      const o = s.past[0]; if (s.past.length < 6 || !o || o.some((p, i) => p && s.bk && s.bk[i])) return false; const nb = JSON.parse(JSON.stringify(o)); for (const p of nb) if (p) p.m = true; become(s, nb, fx);
      const ids = new Set(nb.filter(Boolean).map(p => p.id)); s.away = s.away.filter(a => !ids.has(a.p.id)); s.rk = nb.some(p => p && p.c === 2) ? 1 : 0; s.items = s.items.filter(q => !nb[q.sq]); s.crates = s.crates.filter(q => !nb[q]); if (s.portal && (nb[s.portal.a] || nb[s.portal.b])) s.portal = null;
    } },
    reset: { tier: 4, w: 2, name: 'Factory reset', icon: 'rotate-ccw', desc: 'All survivors go back to where armies start.', run(s, fx) {
      const nb = Array(64).fill(null), rk = s.b.findIndex(p => p && p.c === 2); if (rk >= 0) nb[rk] = s.b[rk]; const free = i => !nb[i] && !(s.bk && s.bk[i]);
      for (const c of [0, 1]) {
        const at = (r, f) => (c ? 7 - r : r) * 8 + f, C = [4, 3, 2, 5, 1, 6, 0, 7], k = kingSq(s, c); if (!free(at(0, 4))) return false; nb[at(0, 4)] = s.b[k];
        const spots = r => C.map(f => at(r, f)); const put = (l, rows) => { for (const i of l) { const q = [].concat(...rows.map(spots)).find(free); if (q === undefined) return false; nb[q] = s.b[i]; } return true; };
        if (!put(where(s, p => p && p.c === c && p.t === 'p'), [1, 2]) || !put(officers(s, c).sort((a, b) => TYPES[s.b[b].t].v - TYPES[s.b[a].t].v), [0, 1, 2])) return false;
      }
      const b2 = nb.map(p => p && Object.assign({}, p, { m: true })); if (b2.filter((p, i) => p && !(s.b[i] && s.b[i].id === p.id)).length < 4) return false; become(s, b2, fx); s.portal = null; s.items = s.items.filter(q => !b2[q.sq]); s.crates = s.crates.filter(q => !b2[q]);
    } },
    switcheroo: { tier: 5, w: 3, name: 'Switcheroo', icon: 'refresh-cw', desc: 'You swap armies and positions with your opponent. Whoever was winning is not any more.', run(s, fx) {
      const nb = Array(64).fill(null); for (let i = 0; i < 64; i++) { const p = s.b[i]; if (p) { if (s.bk && s.bk[i ^ 56]) return false; nb[i ^ 56] = Object.assign({}, p, { m: true, c: p.c === 2 ? 2 : 1 - p.c }); } }
      become(s, nb, fx); s.lost = [s.lost[1], s.lost[0], s.lost[2]]; s.portal = null; s.items = []; s.crates = [];
    } },
  });
  for (const e of ['quake', 'frost', 'tilt', 'lightning', 'bomb', 'meteors', 'volatile', 'blackhole', 'snap', 'apocalypse']) EVENTS[e].bad = 1;
  for (const e of ['dark', 'big']) EVENTS[e].show = 1;
  // These favour whoever picks them when a king is choosing.
  for (const e of ['bayonet', 'sprint', 'crab', 'moonwalk', 'sidestep', 'loose', 'longlegs', 'runway', 'wrapup', 'lucky', 'lottery', 'secondwind']) EVENTS[e].solo = 1;

  // Runs one event on a copy and keeps it only if nobody's king ends up hanging and there is still a move to make.
  function fire(s, id, floor) {
    const info = { side: -1 }, cap = Math.max(LEVELS[s.level].cap, s.mode === 'ten' ? 7 : 4), n = [army(s, 0), army(s, 1)];
    const got = attempt(s, (t, f) => {
      if (EVENTS[id].run(t, f, info) === false) return false; crownPawns(t, f);
      if (floor) for (const c of [0, 1]) if (army(t, c) < Math.min(floor, n[c])) return false;
      while (t.rules.filter(r => r.left >= 0).length > cap) { const r = t.rules.find(r => r.left >= 0); f.push({ t: 'expire', id: r.id }); t.rules = t.rules.filter(q => q !== r); }
    });
    return got && { t: 'chaos', id, side: info.side, text: info.text || EVENTS[id].desc, list: got };
  }
  /* o: an event id to force, or { n, pool: 'bad' | 'good', tier, quick, at, of, floor } */
  function chaos(s, fx, o) {
    const forced = typeof o === 'string' ? o : null; o = forced || !o ? {} : o; const L = LEVELS[s.level], tier = o.tier || (o.of ? 4 : L.tier);
    const n = forced ? 1 : o.n || (s.level >= 5 ? 3 : s.level === 4 ? 1 + (rnd(s) < 0.5 ? 1 : 0) : s.level === 3 ? 1 + (rnd(s) < 0.25 ? 1 : 0) : 1);
    let nth = 0;
    for (let k = 0; k < n; k++) for (let tries = 0; tries < 24; tries++) {
      let id = forced;
      if (!id) {
        // Bigger events get likelier at the tier they belong to. Disasters on demand ignore tiers but lean on them.
        const pool = Object.keys(EVENTS).filter(e => { const E = EVENTS[e]; return (o.pool === 'bad' ? E.bad : E.tier <= tier && !(o.pool === 'good' && E.bad)) && s.recent.indexOf(e) < 0; });
        const wt = e => { const E = EVENTS[e]; return E.w * (o.pool === 'bad' ? E.tier <= tier ? 1 : 0.12 : E.tier === tier ? 1.6 : E.tier < tier - 2 ? 0.5 : 1); };
        let x = rnd(s) * pool.reduce((a, e) => a + wt(e), 0); id = pool[0];
        for (const e of pool) { x -= wt(e); if (x <= 0) { id = e; break; } }
      }
      const got = fire(s, id, o.floor); if (!got) { if (forced) return false; continue; }
      s.recent = s.recent.concat(id).slice(o.of ? -20 : -8); got.nth = nth++;
      if (o.quick) { got.quick = 1; got.nth = 0; if (o.of) { got.at = o.at; got.of = o.of; } }
      fx.push(got); break;
    }
    refresh(s); return nth > 0;
  }

  function hash(s) {
    const str = keyOf(s) + s.rng + JSON.stringify([s.b, s.rules, s.blocks, s.portal, s.meteors, s.crates, s.extra, s.promos, s.nextIn, s.items, s.coins, s.pick, s.pickIn, s.wall, s.away, s.recent, s.turn]);
    let h = 2166136261; for (let i = 0; i < str.length; i++) h = Math.imul(h ^ str.charCodeAt(i), 16777619); return h >>> 0;
  }

  /* ---------- computer player ---------- */
  const MATE = 100000;
  const CEN = []; for (let i = 0; i < 64; i++) { const f = i & 7, r = i >> 3; CEN.push(7 - (Math.abs(f - 3.5) + Math.abs(r - 3.5))); }
  const ADV = [0, 0, 6, 14, 28, 55, 95, 0];
  function evaluate(s) {
    const b = s.b; let v = 0, m0 = 0, m1 = 0, k0 = 0, k1 = 0;
    for (let i = 0; i < 64; i++) {
      const p = b[i]; if (!p) continue;
      if (p.c === 2) continue;
      if (royal(p)) { if (p.c) k1 = i; else k0 = i; continue; }
      const base = TYPES[p.t].v; let x = base; const r = p.c ? 7 - (i >> 3) : i >> 3;
      if (p.t === 'p') x += ADV[r] + (CEN[i] > 4 ? 8 : 0);
      else { x += CEN[i] * (p.t === 'q' || p.t === 'r' ? 1 : 5); if (r === 0 && p.t !== 'r') x -= 10; }
      if (p.ab) x += 70; if (p.tr) x += 40; if (p.sh) x += 45; if (p.fz) x -= base * 0.12;
      if (p.bomb) x -= base * 0.55; if (p.pox) x -= base * 0.4;
      if (s.meteors.length) for (const q of s.meteors) if (q.sq === i) x -= base * (q.left <= 2 ? 0.6 : 0.25);
      if (s.crates.length && s.crates.indexOf(i) >= 0) x += 60;
      if (p.c) { v -= x; if (p.t !== 'p') m1 += base; } else { v += x; if (p.t !== 'p') m0 += base; }
    }
    const king = (i, foe, c) => {
      if (s.f.hill) return CEN[i] * 45;
      if (foe < 1400) return CEN[i] * 6;
      const r = c ? 7 - (i >> 3) : i >> 3, f = i & 7; return -r * 22 + (r === 0 && (f > 5 || f < 3) ? 28 : 0);
    };
    v += king(k0, m1, 0) - king(k1, m0, 1) + (s.coins[0] - s.coins[1]) * 45;
    if (s.items.length) for (const q of s.items) if (b[q.sq] && q.k === 'mine') v += (b[q.sq].c ? 1 : -1) * worth(b[q.sq]) * 0.8;
    return s.turn ? -v : v;
  }
  const HOT = ['laser', 'grenade', 'convert', 'strike', 'flame', 'hex', 'revive'];
  let nodes = 0, deadline = 0, stop = false, killers = [], hist = {};
  function order(st, l, ply) {
    const b = st.b, k = killers[ply];
    for (const m of l) {
      let x = 0;
      if (m.cap >= 0) { const v = b[m.cap]; x = 10000 + (crown(v) ? 1e6 : worth(v) * 10) - TYPES[b[m.from].t].v; }
      else if (m.k === 'a') x = HOT.indexOf(m.ab) >= 0 ? 9000 + (b[m.to] ? TYPES[b[m.to].t].v : 0) : 50;
      if (m.promo) x += 9000;
      if (k && k.from === m.from && k.to === m.to) x += 5000;
      x += Math.min(4000, hist[m.from * 64 + m.to] || 0); m.o = x;
    }
    l.sort((a, c) => c.o - a.o); return l;
  }
  function timeUp() { if ((++nodes & 511) === 0 && Date.now() > deadline) stop = true; return stop; }
  function quiet(st, a, b, ply, left) {
    if (timeUp()) return 0;
    let best = evaluate(st);
    const l = gen(st, st.turn, true, false, true);
    for (const m of l) if (m.cap >= 0 && crown(st.b[m.cap])) return MATE - ply;
    if (best >= b || left <= 0) return best; if (best > a) a = best;
    for (const m of order(st, l, 99)) {
      const s = apply(st, m, null);
      const v = s.result ? (s.result.winner === st.turn ? MATE - ply : 0) : s.turn === st.turn ? quiet(s, a, b, ply + 1, left - 1) : -quiet(s, -b, -a, ply + 1, left - 1);
      if (stop) return 0;
      if (v > best) { best = v; if (v > a) a = v; if (a >= b) break; }
    }
    return best;
  }
  function search(st, depth, a, b, ply) {
    if (depth <= 0) return quiet(st, a, b, ply, 6);
    if (timeUp()) return 0;
    const l = order(st, gen(st, st.turn, false, depth >= 2, true), ply); let best = -Infinity;
    for (const m of l) {
      if (m.cap >= 0 && crown(st.b[m.cap])) return MATE - ply;
      const s = apply(st, m, null);
      const v = s.result ? (s.result.winner === st.turn ? MATE - ply : 0) : s.turn === st.turn ? search(s, depth - 1, a, b, ply + 1) : -search(s, depth - 1, -b, -a, ply + 1);
      if (stop) return 0;
      if (v > best) best = v;
      if (v > a) a = v;
      if (a >= b) { if (m.cap < 0) { killers[ply] = m; const h = m.from * 64 + m.to; hist[h] = (hist[h] || 0) + depth * depth; } break; }
    }
    if (best === -Infinity || best === -(MATE - ply - 1)) return inCheck(st, st.turn) ? -(MATE - ply - 1) : 0;
    return best;
  }
  const BOTS = [
    { name: 'Rookie', blurb: 'Makes mistakes. Be nice.', depth: 1, ms: 300, noise: 130, slip: 0.22 },
    { name: 'Club', blurb: 'Knows the basics.', depth: 2, ms: 600, noise: 35, slip: 0.03 },
    { name: 'Shark', blurb: 'Punishes loose pieces.', depth: 4, ms: 1100, noise: 6, slip: 0 },
    { name: 'Monster', blurb: 'Thinks as deep as it can.', depth: 20, ms: 3200, noise: 0, slip: 0 },
  ];
  /* Three players: everyone else is assumed to work against `me`. The Reality King wants either army gone, and to stay alive. */
  function score3(s, me) {
    const v = evaluate(s.turn === 0 ? s : Object.assign({}, s, { turn: 0 })); if (me < 2) return (me ? -v : v) + (s.rk ? 0 : 350);
    const m = [0, 0]; for (const p of s.b) if (p && p.c < 2) m[p.c] += TYPES[p.t].v + 60; return (s.rk ? 4000 : 0) - Math.min(m[0], m[1]) * 1.2 - Math.max(m[0], m[1]) * 0.35;
  }
  function search3(st, depth, a, b, me, left) {
    if (timeUp()) return 0; const mine = st.turn === me, calm = depth <= 0; let best = mine ? -Infinity : Infinity;
    if (calm) { const v = score3(st, me); if (left <= 0) return v; best = v; if (mine) { if (v >= b) return v; a = Math.max(a, v); } else { if (v <= a) return v; b = Math.min(b, v); } }
    const l = order(st, gen(st, st.turn, calm, false, true), 90);
    for (const m of l) {
      const s = apply(st, m, null), v = s.result ? (s.result.winner === me ? MATE : -MATE) : search3(s, depth - 1, a, b, me, calm ? left - 1 : left);
      if (stop) return 0; if (mine ? v > best : v < best) best = v; if (mine) a = Math.max(a, v); else b = Math.min(b, v); if (a >= b) break;
    }
    return Math.abs(best) === Infinity ? score3(st, me) : best;
  }
  function think3(st, cfg, root) {
    const me = st.turn, kids = root.map(m => ({ m, s: apply(st, m, null), n: (Math.random() - 0.5) * 2 * cfg.noise, v: 0 })); let best = kids[0], depth = 0;
    for (let d = 1; d <= Math.min(cfg.depth, 6); d++) {
      let top = null, a = -Infinity; for (const k of kids) { const v = k.s.result ? (k.s.result.winner === me ? MATE : -MATE) : search3(k.s, d - 1, -Infinity, Infinity, me, 3); if (stop) break; k.v = v + k.n; if (k.v > a) { a = k.v; top = k; } }
      if (stop) break; best = top; depth = d; kids.sort((x, y) => y.v - x.v);
    }
    think.info = { nodes, depth }; return slim(best.m);
  }
  // Try each offered event a few times on copies and take the kindest one.
  function thinkPick(st, cfg) {
    const c = st.pick.c; let best = null, top = -Infinity; if (Math.random() < cfg.slip * 2) return { k: 'c', id: st.pick.opts[Math.floor(Math.random() * st.pick.opts.length)] };
    for (const id of st.pick.opts) { let v = 0; for (let n = 0; n < 4; n++) { const t = clone(st); t.rng = Math.floor(Math.random() * 4294967296); const r = choose(t, { k: 'c', id }); v += r.state.result ? (r.state.result.winner === c ? 9000 : -9000) : score3(r.state, c); } v += Math.random() * 160; if (v > top) { top = v; best = id; } }
    return { k: 'c', id: best };
  }
  function thinkShop(st, level) { // now and then spend: a strong piece if affordable, otherwise a power
    const c = st.turn, have = st.coins[c]; if (have < 3 || Math.random() > [0.35, 0.55, 0.8, 0.9][level] || (have < 9 && Math.random() < 0.6)) return null;
    const l = wares().filter(it => cost(it) <= have && it !== 'x:chaos').sort((a, b) => cost(b) - cost(a) + (Math.random() - 0.5) * 4);
    for (const it of l.slice(0, 5)) { const sq = shelf(st, it); if (!sq.length) continue; const rate = i => i < 0 ? 0 : st.b[i] ? TYPES[st.b[i].t].v : CEN[i] * 9; sq.sort((a, b) => rate(b) - rate(a) + (Math.random() - 0.5) * 30); return { k: 'b', it, to: sq[0] }; }
    return null;
  }
  function think(st, level) {
    const cfg = BOTS[level]; if (st.pick) return thinkPick(st, cfg);
    if (st.mode === 'shop' && !st.result) { const b = thinkShop(st, level); if (b) return b; }
    const root = legal(st);
    if (!root.length) return null;
    if (Math.random() < cfg.slip) return slim(root[Math.floor(Math.random() * root.length)]);
    nodes = 0; stop = false; killers = []; hist = {}; deadline = Date.now() + cfg.ms;
    if (st.rk) return think3(st, cfg, root);
    order(st, root, 0); let bestMove = root[0], reached = 0;
    const kids = root.map(m => ({ m, s: apply(st, m, null), n: (Math.random() - 0.5) * 2 * cfg.noise, v: 0 }));
    for (const k of kids) k.rep = (st.keys[keyOf(k.s)] || 0) > 0;
    for (let d = 1; d <= cfg.depth; d++) {
      let a = -Infinity, top = null;
      for (const k of kids) {
        const lo = cfg.noise > 10 ? -Infinity : a - k.n; let v;
        if (k.s.result) v = k.s.result.winner === st.turn ? MATE : 0;
        else v = k.s.turn === st.turn ? search(k.s, d - 1, lo, Infinity, 1) : -search(k.s, d - 1, -Infinity, -lo, 1);
        if (stop) break;
        if (k.rep && v > 0) v *= 0.2;
        k.v = v + (Math.abs(v) < MATE / 2 ? k.n : 0);
        if (k.v > a) { a = k.v; top = k; }
      }
      if (stop && !(top && d > 1 && top !== kids[0])) break;
      if (top) { bestMove = top.m; reached = d; }
      if (stop || a > MATE - 50) break;
      kids.sort((x, y) => (y === top) - (x === top) || y.v - x.v);
    }
    const out = slim(bestMove); think.info = { nodes, depth: reached }; return out;
  }

  return { MODES, EXTRAS, royal, every, actor, upgrade, cost, resale, wares, shelf, canSell, army, TYPES, EXOTIC, ABILITIES, TRAITS, LEVELS, EVENTS, BOTS, NEAR, HILL, newGame, legal, play, apply, inCheck, kingSq, hash, think, sameMove, slim, rel, refresh, chaos, gen, isLegal, genFor(st, sq) { // moves of any one piece, for previewing threats
    const t = Object.assign({}, st, { turn: st.b[sq].c }); return gen(t, t.turn, false, true, false).filter(m => m.from === sq && isLegal(t, m)); } };
}
if (typeof module !== 'undefined') module.exports = createEngine;

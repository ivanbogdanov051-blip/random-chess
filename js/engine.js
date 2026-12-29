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
  const EXOTIC = ['c', 'a', 'z', 'x', 'g', 'o', 'j', 'd'];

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
    convert: { name: 'Convert', cd: 6, icon: 'heart-handshake', how: 'Turn an adjacent pawn, knight, bishop or golem to your side.' },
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
  }

  function newGame(level, seed) {
    const s = {
      b: Array(64).fill(null), turn: 0, ply: 0, ep: null, rng: seed >>> 0, nextId: 1,
      level, nextIn: LEVELS[level].every, rules: [], f: {}, blocks: [], bk: null, portal: null, meteors: [], crates: [],
      extra: [0, 0], promos: ['q', 'r', 'b', 'n'], lost: [[], []], half: 0, keys: {}, result: null, last: null,
    };
    const back = 'rnbqkbnr';
    for (let f = 0; f < 8; f++) {
      s.b[f] = { id: s.nextId++, t: back[f], c: 0, m: false };
      s.b[8 + f] = { id: s.nextId++, t: 'p', c: 0, m: false };
      s.b[48 + f] = { id: s.nextId++, t: 'p', c: 1, m: false };
      s.b[56 + f] = { id: s.nextId++, t: back[f], c: 1, m: false };
    }
    s.keys[keyOf(s)] = 1;
    return s;
  }

  function refresh(s) {
    const f = {};
    for (const r of s.rules) { const bits = r.side < 0 ? 3 : 1 << r.side; f[r.id] = (f[r.id] || 0) | bits; }
    s.f = f;
    if (s.blocks.length) { s.bk = Array(64).fill(0); for (const b of s.blocks) s.bk[b.sq] = b.kind; } else s.bk = null;
  }

  function keyOf(s) {
    let k = s.turn + '';
    for (let i = 0; i < 64; i++) { const p = s.b[i]; k += p ? (p.c ? p.t : p.t.toUpperCase()) + (p.sh ? '+' : '') + (p.fz ? '*' : '') : '.'; }
    const K = s.b[4], k2 = s.b[60];
    if (K && K.t === 'k' && !K.m) k += 'W'; if (k2 && k2.t === 'k' && !k2.m) k += 'B';
    if (s.ep) k += s.ep.sq;
    for (const r of s.rules) k += r.id;
    return k;
  }

  /* ---------- move generation (pseudo-legal) ---------- */
  let S, B, F, BK, PO, OUT, CAPS, LEAN;
  function bind(st, caps, lean) { S = st; B = st.b; F = st.f; BK = st.bk; PO = st.portal; OUT = []; CAPS = caps; LEAN = lean; }
  const canHit = v => !(v.t === 'p' && F.union);

  function push(from, to, cap) {
    let land = to;
    if (PO) { if (to === PO.a && !B[PO.b]) land = PO.b; else if (to === PO.b && !B[PO.a]) land = PO.a; }
    const m = { k: 'm', from, to, land, cap };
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
    const wrap = F.wrap, ice = F.ice, ghost = F.ghostwalk;
    for (let i = 0; i < dirs.length; i++) {
      const df = dirs[i][0], dr = dirs[i][1];
      let f = from & 7, r = from >> 3, last = -1;
      for (let n = 0; n < max; n++) {
        f += df; r += dr;
        if (r < 0 || r > 7) break;
        if (f < 0 || f > 7) { if (!wrap) break; f = (f + 8) & 7; }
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
  function pawnPush(from, to, cap, p) {
    const m = push(from, to, cap);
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
      case 'r': slide(from, p, ORTH, 7); if (F.loose & bit) hops(from, p, DIAG, 0); break;
      case 'q': slide(from, p, ALL8, F.tired ? 3 : 7); break;
      case 'c': slide(from, p, ORTH, 7); hops(from, p, KNIGHT, 0); break;
      case 'a': slide(from, p, DIAG, 7); hops(from, p, KNIGHT, 0); break;
      case 'z': slide(from, p, ALL8, F.tired ? 3 : 7); hops(from, p, KNIGHT, 0); break;
      case 'x': cannon(from, p); break;
      case 'g': hops(from, p, ALL8, 0); hops(from, p, RING2, 1); break;
      case 'o': slide(from, p, ALL8, 2); break;
      case 'd': hops(from, p, FLY, 0); break;
      case 'k':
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
    if (((p.tr && p.tr.indexOf('spring') >= 0) || (F.knightmare && p.t !== 'k')) && 'ncaz'.indexOf(t) < 0) hops(from, p, KNIGHT, 0);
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
      const k = a.k, add = to => OUT.push({ k: 'a', ab: k, from, to, land: from, cap: -1 });
      const free = sq => !B[sq] && !(BK && BK[sq]);
      const foe = sq => sq >= 0 && B[sq] && B[sq].c !== p.c && B[sq].t !== 'k';
      if (k === 'laser') { for (const d of ORTH) { const t = ray(from, d, 7); if (foe(t)) add(t); } }
      else if (k === 'freeze') { for (const d of ALL8) { const t = ray(from, d, 7); if (foe(t) && !B[t].fz) add(t); } }
      else if (k === 'blink') { for (let t = 0; t < 64; t++) if (cheb(from, t) <= 3 && free(t) && !(p.t === 'p' && (rel(t, p.c) > 4 || rel(t, p.c) < 1))) add(t); }
      else if (k === 'shock') { if (shoves(B, BK, from).length) add(from); }
      else if (k === 'shield') { if (!p.sh) add(from); for (const t of NEAR[from]) if (B[t] && B[t].c === p.c && B[t].t !== 'k' && !B[t].sh) add(t); }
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
    }
  }
  function shoves(b, bk, from) {
    const out = [], f = from & 7, r = from >> 3;
    for (const d of ALL8) {
      const f1 = f + d[0], r1 = r + d[1], f2 = f1 + d[0], r2 = r1 + d[1];
      if (f2 < 0 || f2 > 7 || r2 < 0 || r2 > 7) continue;
      const a = r1 * 8 + f1, z = r2 * 8 + f2;
      if (b[a] && b[a].t !== 'k' && !b[z] && !(bk && bk[z])) out.push([a, z]);
    }
    return out;
  }

  function gen(st, c, caps, abil, lean) {
    bind(st, caps, lean);
    for (let i = 0; i < 64; i++) {
      const p = B[i];
      if (!p || p.c !== c || p.fz) continue;
      genPiece(i, p);
      if (abil && p.ab) genAbility(i, p);
    }
    return OUT;
  }

  function kingSq(st, c) { for (let i = 0; i < 64; i++) { const p = st.b[i]; if (p && p.t === 'k' && p.c === c) return i; } return -1; }
  function attacked(st, sq, by) {
    bind(st, true, true);
    for (let i = 0; i < 64; i++) {
      const p = B[i];
      if (!p || p.c !== by || p.fz) continue;
      const n = OUT.length; genPiece(i, p);
      for (let j = n; j < OUT.length; j++) if (OUT[j].cap === sq) return true;
    }
    return false;
  }
  const inCheck = (st, c) => { const k = kingSq(st, c); return k >= 0 && attacked(st, k, 1 - c); };

  /* ---------- applying a move ---------- */
  function kill(s, sq, how, fx) {
    const v = s.b[sq];
    if (!v || v.t === 'k') return false;
    if (v.sh) { s.b[sq] = Object.assign({}, v, { sh: 0 }); if (fx) fx.push({ t: 'pop', id: v.id, sq }); return false; }
    s.b[sq] = null; s.half = 0;
    if (fx) { bury(s, v); fx.push({ t: 'die', id: v.id, sq, how }); }
    return true;
  }
  function bury(s, v) { s.lost = [s.lost[0].slice(), s.lost[1].slice()]; s.lost[v.c].push(v.t); if (s.dead) s.dead.push({ t: v.t, c: v.c }); }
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
          if (victim.t === 'k') s.result = { winner: c, reason: 'capture' };
          if (victim.bomb) p.bomb = victim.bomb;
          if (fx) bury(s, victim);
        }
        b[mv.land] = p;
        if (fx) fx.push({ t: 'mv', id: p.id, type: type0, from: mv.from, to: mv.to, land: mv.land, cap: victim ? { id: victim.id, sq: mv.cap } : null });
        if (mv.castle !== undefined) {
          const R = Object.assign({}, b[mv.castle], { m: true }), rt = (mv.from + mv.to) >> 1;
          b[mv.castle] = null; b[rt] = R;
          if (fx) fx.push({ t: 'slide', id: R.id, from: mv.castle, to: rt, how: 'castle' });
        }
        let nt = null;
        if (mv.promo) nt = mv.promo;
        else if (victim && st.f.theft && p.t !== 'k' && TYPES[victim.t].v > TYPES[p.t].v) nt = victim.t;
        if (nt) { p.t = nt; if (fx) dress(s, p); else if (nt === 'j') p.mi = 'q'; if (fx) fx.push({ t: 'morph', id: p.id, sq: mv.land, piece: p }); }
        if (mv.dbl && mv.land === mv.to) s.ep = { sq: (mv.from + mv.to) >> 1, v: mv.to };
        if (victim && st.f.volatile) {
          const hit = NEAR[mv.land].filter(q => b[q] && b[q].t !== 'p');
          if (p.t !== 'k') hit.push(mv.land);
          boom(s, mv.land, hit, fx);
        }
        if (p.t === 'k' && st.f.hill && !s.result && HILL.indexOf(mv.land) >= 0 && !inCheck(s, c)) s.result = { winner: c, reason: 'hill' };
      }
    }
    s.turn = 1 - c;
    if (st.extra[c] > 0 && !s.result) {
      s.extra = st.extra.slice(); s.extra[c]--;
      if (!inCheck(s, 1 - c)) { s.turn = c; if (fx) s.again = true; }
    }
    return s;
  }

  function useAbility(s, mv, p, fx) {
    const b = s.b, from = mv.from, to = mv.to, k = mv.ab;
    p = Object.assign({}, p); p.ab = p.ab.map(a => a.k === k ? { k, cd: ABILITIES[k].cd } : a);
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
    else if (k === 'charge') {
      const v = b[to];
      if (v && v.sh) { b[to] = Object.assign({}, v, { sh: 0 }); if (fx) fx.push({ t: 'bounce', id: p.id, from, to, vid: v.id }); }
      else {
        if (v && fx) bury(s, v);
        if (v && v.bomb) p.bomb = v.bomb;
        b[from] = null; b[to] = p; p.m = true; s.half = 0;
        if (fx) fx.push({ t: 'mv', id: p.id, type: 'charge', from, to, land: to, cap: v ? { id: v.id, sq: to } : null });
      }
    }
    else if (k === 'grenade') {
      const hit = [to];
      for (const d of ORTH) { const f = (to & 7) + d[0], r = (to >> 3) + d[1]; if (f >= 0 && f < 8 && r >= 0 && r < 8 && r * 8 + f !== from) hit.push(r * 8 + f); }
      boom(s, to, hit, fx);
    }
    else if (k === 'convert') { b[to] = Object.assign({}, b[to], { c: p.c, m: true }); if (fx) fx.push({ t: 'turn', id: b[to].id, piece: b[to], sq: to }); }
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
    return !inCheck(s, c);
  }
  function legal(st) { return st.result ? [] : gen(st, st.turn, false, true, false).filter(m => isLegal(st, m)); }
  function hasLegal(st) { const l = gen(st, st.turn, false, true, true); for (const m of l) if (isLegal(st, m)) return true; return false; }
  // Used after chaos: nobody's king may be hanging on the wrong turn, and the player to move must have a move.
  const sane = t => kingSq(t, 0) >= 0 && kingSq(t, 1) >= 0 && !inCheck(t, 1 - t.turn) && hasLegal(t);

  const sameMove = (m, a) => m.k === a.k && m.from === a.from && m.to === a.to && (m.promo || '') === (a.promo || '') && (m.ab || '') === (a.ab || '');
  const slim = m => { const o = { k: m.k, from: m.from, to: m.to }; if (m.promo) o.promo = m.promo; if (m.ab) o.ab = m.ab; return o; };

  /* ---------- full turn ---------- */
  function attempt(s, fn) {
    const t = JSON.parse(JSON.stringify(s)), fx = [];
    const r = fn(t, fx); s.rng = t.rng;
    if (r === false) return null;
    refresh(t); if (!sane(t)) return null;
    Object.assign(s, t); return fx;
  }

  function settle(s) {
    if (s.result) return;
    if (!hasLegal(s)) { s.result = inCheck(s, s.turn) ? { winner: 1 - s.turn, reason: 'checkmate' } : { winner: -1, reason: 'stalemate' }; return; }
    if (s.half >= 100) { s.result = { winner: -1, reason: 'fifty' }; return; }
    const k = keyOf(s); s.keys = Object.assign({}, s.keys); s.keys[k] = (s.keys[k] || 0) + 1;
    if (s.keys[k] >= 3) { s.result = { winner: -1, reason: 'repetition' }; return; }
    if (s.level === 0) {
      const left = s.b.filter(Boolean);
      if (left.length === 2 || (left.length === 3 && left.some(p => p.t === 'n' || p.t === 'b'))) s.result = { winner: -1, reason: 'material' };
    }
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
    }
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
        if (!t.b[m.sq] && !t.blocks.some(b => b.sq === m.sq) && !(t.portal && (t.portal.a === m.sq || t.portal.b === m.sq))) { t.blocks.push({ sq: m.sq, kind: 2, left: 8 }); t.crates = t.crates.filter(q => q !== m.sq); }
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
    const wraps = end && end.t !== 'k'; if (wraps) b[at(7)] = null;
    for (let f = 6; f >= 0; f--) { const p = b[at(f)]; if (p && p.t !== 'k' && free(at(f + 1))) { b[at(f)] = null; go(p, at(f), at(f + 1)); } }
    if (wraps) { if (!free(at(0))) return false; go(end, at(7), at(0)); }
    if (!list.length) return false; s.ep = null; fx.push({ t: 'par', list });
  }

  function play(st, act) {
    const mv = legal(st).find(m => sameMove(m, act));
    if (!mv) return null;
    const fx = [], c = st.turn, base = Object.assign({}, st, { dead: [] });
    const s = apply(base, mv, fx);
    const again = s.again; delete s.again;
    const dead = s.dead; delete s.dead;
    s.ply = st.ply + 1; s.last = { from: mv.from, to: mv.k === 'a' ? mv.to : mv.land };
    for (let i = 0; i < 64; i++) {
      const p = s.b[i];
      if (p && p.c === c && p.ab && p.ab.some(a => a.cd > 0)) {
        const used = mv.k === 'a' && p.id === st.b[mv.from].id ? mv.ab : '';
        s.b[i] = Object.assign({}, p, { ab: p.ab.map(a => a.cd > 0 && a.k !== used ? { k: a.k, cd: Math.max(0, a.cd - (s.f.overclock ? 2 : 1)) } : a) });
      }
    }
    if (!s.result && s.f.recycle) for (const d of dead) if (d.t !== 'p') {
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
    refresh(s); settle(s);
    if (!s.result) {
      if (again) fx.push({ t: 'again', c });
      tick(s, c, fx);
      if (s.level > 0 && --s.nextIn <= 0) { s.nextIn = LEVELS[s.level].every; chaos(s, fx); }
    }
    return { state: s, fx, move: mv };
  }

  /* ---------- the randomizer ---------- */
  const mat = (s, c) => { let v = 0; for (const p of s.b) if (p && p.c === c) v += TYPES[p.t].v; return v; };
  const underdog = s => { const d = mat(s, 0) - mat(s, 1); const u = d > 0 ? 1 : d < 0 ? 0 : ri(s, 2); return rnd(s) < 0.7 ? u : 1 - u; };
  const where = (s, fn) => { const o = []; for (let i = 0; i < 64; i++) if (fn(s.b[i], i)) o.push(i); return o; };
  const open = (s, i) => !s.b[i] && !(s.bk && s.bk[i]) && !(s.portal && (s.portal.a === i || s.portal.b === i)) && !s.meteors.some(m => m.sq === i) && s.crates.indexOf(i) < 0;
  const homeSpots = (s, c, deep) => where(s, (p, i) => open(s, i) && rel(i, c) < deep);

  const LIKES = { p: ['charge', 'charge', 'recruit', 'blink', '+bayonet', '+bayonet'], n: ['laser', 'laser', 'laser', 'shock', 'grenade'], b: ['convert', 'freeze', 'laser', 'blink'], r: ['shock', 'grenade', 'shield', '+spring'], q: ['freeze', 'blink', 'swap', '+spring'] };
  function grant(s, sq, force) {
    const p = s.b[sq]; let k = force || pick(s, LIKES[p.t] || Object.keys(ABILITIES).filter(x => x !== 'charge'));
    if (!force && k[0] !== '+' && rnd(s) < 0.2) k = pick(s, Object.keys(ABILITIES).filter(x => x !== 'charge'));
    if (k[0] === '+') p.tr = [k.slice(1)]; else p.ab = [{ k, cd: 1 }];
    return k;
  }
  const plain = p => p && p.t !== 'k' && !(p.ab && p.ab.length) && !(p.tr && p.tr.length);
  function power(s, fx, c, n) {
    let spots = shuffle(s, where(s, p => plain(p) && p.c === c));
    // Lean towards officers so the powers are visible, but let pawns in too.
    spots = spots.filter(i => s.b[i].t !== 'p' || rnd(s) < 0.45).slice(0, n);
    for (const i of spots) { grant(s, i); fx.push({ t: 'stat', piece: s.b[i], sq: i, gift: true }); }
    return spots.length;
  }
  function morph(s, sq, t, fx) { const p = s.b[sq]; p.t = t; p.sh = 0; dress(s, p); fx.push({ t: 'morph', id: p.id, sq, piece: p }); }
  function spawn(s, sq, t, c, fx) { const p = make(s, t, c); s.b[sq] = p; fx.push({ t: 'spawn', piece: p, sq }); }
  function lasting(id, dur, oneSided) {
    return (s, fx, info) => {
      if (s.rules.some(r => r.id === id)) return false;
      const side = oneSided && rnd(s) < 0.35 ? underdog(s) : -1;
      info.side = side; s.rules.push({ id, side, left: dur, max: dur });
    };
  }

  /* who: shown as a tag. 'both' unless the event picks a side at runtime. */
  const aAn = t => (/^A/.test(TYPES[t].name) ? 'an ' : 'a ') + TYPES[t].name;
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
        const side = rnd(s) < 0.35 ? underdog(s) : -1; info.side = side; let n = 0;
        for (const c of side < 0 ? [0, 1] : [side]) for (const i of shuffle(s, where(s, p => p && p.c === c && p.t !== 'k' && !p.sh)).slice(0, 2)) { s.b[i].sh = 1; fx.push({ t: 'stat', piece: s.b[i], sq: i, gift: true }); n++; }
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
        for (const i of shuffle(s, where(s, p => p && p.t !== 'k'))) {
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
          const l = where(s, (p, i) => p && p.c === c && p.t !== 'k' && room(i).length); if (!l.length) return false; const i = pick(s, l); spawn(s, pick(s, room(i)), s.b[i].t, c, fx);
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
        const t = pick(s, ['x', 'g', 'o', 'j', 'd', 'a', 'x', 'd']);
        for (const c of [0, 1]) { const h = homeSpots(s, c, 3); if (!h.length) return false; spawn(s, pick(s, h), t, c, fx); }
        info.text = 'Both sides receive ' + aAn(t) + '. ' + TYPES[t].how;
      }
    },
    mutate: {
      tier: 2, w: 3, name: 'Mutation', icon: 'dna', desc: 'One piece on each side turns into something else.', run(s, fx) {
        for (const c of [0, 1]) {
          const l = where(s, p => p && p.c === c && p.t !== 'k' && p.t !== 'p'); if (!l.length) return false;
          const i = pick(s, l); morph(s, i, pick(s, ['n', 'b', 'r', 'x', 'g', 'o', 'j', 'd', 'a', 'c'].filter(t => t !== s.b[i].t)), fx);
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
        for (const c of [0, 1]) { const l = shuffle(s, where(s, p => p && p.c === c && p.t !== 'k' && !p.fz)).slice(0, 2); if (!l.length) return false; for (const i of l) { s.b[i].fz = 4; fx.push({ t: 'stat', piece: s.b[i], sq: i }); } }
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
        const l = shuffle(s, where(s, p => p && p.t !== 'k')); const list = []; if (l.length < 4) return false;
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
          const i = r * 8 + f, p = s.b[i], nf = f + d; if (!p || p.t === 'k' || nf < 0 || nf > 7) continue;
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
        const l = shuffle(s, where(s, p => p && p.t !== 'k')).slice(0, 4); if (l.length < 4) return false;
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
        const d = mat(s, 0) - mat(s, 1); if (!d) return false; const c = d > 0 ? 0 : 1, l = where(s, p => p && p.c === c && p.t !== 'k' && p.t !== 'p').sort((a, b) => TYPES[s.b[b].t].v - TYPES[s.b[a].t].v);
        if (!l.length || rel(l[0], c) === 7) return false; info.side = c; info.text = (c ? 'Black' : 'White') + ' is ahead, so its ' + TYPES[s.b[l[0]].t].name + ' is cut down to a pawn.'; morph(s, l[0], 'p', fx);
      }
    },
    volatile: { tier: 3, w: 3, name: 'Volatile captures', icon: 'flame', desc: 'Every capture explodes. Only pawns and kings survive next to one.', run: lasting('volatile', 12) },
    theft: { tier: 3, w: 2, name: 'Identity theft', icon: 'venetian-mask', desc: 'Capture something stronger and become it.', run: lasting('theft', 20) },
    bomb: {
      tier: 3, w: 3, name: 'Ticking bomb', icon: 'bomb', desc: 'One piece carries a bomb. Capture it and the bomb is yours.', run(s, fx) {
        const l = where(s, p => p && p.t !== 'k' && p.t !== 'p' && !p.bomb); if (!l.length) return false;
        const i = pick(s, l); s.b[i].bomb = 7; fx.push({ t: 'stat', piece: s.b[i], sq: i });
      }
    },
    meteors: {
      tier: 3, w: 4, name: 'Meteor shower', icon: 'mountain', desc: 'Marked squares get hit in 2 turns. Move, or don\'t.', run(s) {
        if (s.meteors.length) return false;
        const l = shuffle(s, where(s, (p, i) => !(p && p.t === 'k') && !(s.bk && s.bk[i]))).slice(0, 6);
        s.meteors = l.map(sq => ({ sq, left: 4 }));
      }
    },
    wrap: { tier: 3, w: 2, name: 'Wraparound', icon: 'infinity', desc: 'The left and right edges of the board are connected.', run: lasting('wrap', 14) },
    hill: { tier: 3, w: 2, name: 'King of the hill', icon: 'mountain', desc: 'Walk your king to a centre square and you win.', run: lasting('hill', 24) },
    lucky: {
      tier: 3, w: 2, name: 'Lucky break', icon: 'gift', desc: 'One side gets a powerful new piece.', run(s, fx, info) {
        const c = underdog(s), h = homeSpots(s, c, 2); if (!h.length) return false;
        const t = pick(s, ['c', 'a', 'z', 'd', 'q']); spawn(s, pick(s, h), t, c, fx); info.side = c;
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
        for (const c of [0, 1]) { const l = where(s, p => p && p.t === 'p' && p.c === c).sort((a, b) => rel(b, c) - rel(a, c)); if (!l.length) return false; morph(s, l[0], pick(s, ['c', 'a', 'x', 'd', 'j', 'q', 'g']), fx); }
      }
    },
    blackhole: {
      tier: 4, w: 3, name: 'Black hole', icon: 'circle-dot', desc: 'It swallows everything next to it and drags the rest closer.', run(s, fx) {
        const l = where(s, (p, i) => open(s, i) && rel(i, 0) > 1 && rel(i, 0) < 6); if (!l.length) return false; const h = pick(s, l), pull = [], gone = [];
        for (const i of NEAR[h]) if (s.b[i] && s.b[i].t !== 'k') { const p = s.b[i]; p.sh = 0; s.b[i] = null; s.b[h] = p; pull.push({ t: 'slide', id: p.id, from: i, to: h, how: 'push' }); kill(s, h, 'dust', gone); }
        for (const i of where(s, (p, i) => p && p.t !== 'k' && cheb(i, h) === 2)) {
          const to = i + Math.sign((h & 7) - (i & 7)) + 8 * Math.sign((h >> 3) - (i >> 3)); if (!open(s, to)) continue;
          const p = s.b[i]; s.b[i] = null; s.b[to] = p; p.m = true; pull.push({ t: 'slide', id: p.id, from: i, to, how: 'push' });
        }
        if (pull.length < 2) return false; s.blocks.push({ sq: h, kind: 2, left: 10 }); s.ep = null; fx.push({ t: 'par', list: pull }, { t: 'par', list: gone });
      }
    },
    exchange: {
      tier: 4, w: 2, name: 'Hostage exchange', icon: 'repeat', desc: 'The best piece on each side switches teams.', run(s, fx) {
        const l = [0, 1].map(c => where(s, p => p && p.c === c && p.t !== 'k' && p.t !== 'p').sort((a, b) => TYPES[s.b[b].t].v - TYPES[s.b[a].t].v)[0]); if (l[0] === undefined || l[1] === undefined) return false;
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
        const l = where(s, p => p && p.t !== 'k'); if (l.length < 8) return false; for (const i of l) morph(s, i, s.b[i].t === 'p' ? pick(s, ['n', 'b', 'r', 'n', 'b', 'd', 'x', 'g']) : 'p', fx); s.ep = null; crownPawns(s, fx);
      }
    },
    crisis: {
      tier: 5, w: 3, name: 'Identity crisis', icon: 'refresh-cw', desc: 'Every officer turns into a random piece.', run(s, fx) {
        const l = where(s, p => p && p.t !== 'k' && p.t !== 'p'); if (l.length < 4) return false;
        for (const i of l) morph(s, i, pick(s, ['n', 'b', 'r', 'q', 'c', 'a', 'x', 'g', 'o', 'j', 'd']), fx);
      }
    },
    snap: {
      tier: 5, w: 2, name: 'The snap', icon: 'skull', desc: 'A third of all pieces turn to dust.', run(s, fx) {
        const l = where(s, p => p && p.t !== 'k'); if (l.length < 10) return false; const list = [];
        for (const i of l) if (rnd(s) < 0.33) kill(s, i, 'dust', list); fx.push({ t: 'par', list }); s.ep = null;
      }
    },
    apocalypse: {
      tier: 5, w: 2, name: 'Apocalypse', icon: 'flame', desc: 'Fourteen meteors. Two turns. Run.', run(s) {
        if (s.meteors.length) return false;
        s.meteors = shuffle(s, where(s, (p, i) => !(p && p.t === 'k') && !(s.bk && s.bk[i]))).slice(0, 14).map(sq => ({ sq, left: 4 }));
      }
    },
  };

  function chaos(s, fx, forced) {
    const L = LEVELS[s.level];
    const n = forced ? 1 : s.level >= 5 ? 3 : s.level === 4 ? 1 + (rnd(s) < 0.5 ? 1 : 0) : s.level === 3 ? 1 + (rnd(s) < 0.25 ? 1 : 0) : 1;
    let nth = 0;
    const done = {};
    for (let k = 0; k < n; k++) for (let tries = 0; tries < 14; tries++) {
      let id = forced;
      if (!id) {
        // Bigger events get likelier at the tier they belong to.
        const pool = Object.keys(EVENTS).filter(e => EVENTS[e].tier <= L.tier && !done[e] && e !== s.lastEvent);
        const wt = e => EVENTS[e].w * (EVENTS[e].tier === L.tier ? 1.6 : EVENTS[e].tier < L.tier - 2 ? 0.5 : 1);
        let x = rnd(s) * pool.reduce((a, e) => a + wt(e), 0); id = pool[0];
        for (const e of pool) { x -= wt(e); if (x <= 0) { id = e; break; } }
      }
      const info = { side: -1 };
      const got = attempt(s, (t, f) => {
        if (EVENTS[id].run(t, f, info) === false) return false;
        while (t.rules.length > L.cap && t.rules.length > 1) { f.push({ t: 'expire', id: t.rules[0].id }); t.rules.shift(); }
      });
      if (!got) { if (forced) return false; continue; }
      done[id] = 1; s.lastEvent = id;
      fx.push({ t: 'chaos', id, nth: nth++, side: info.side, text: info.text || EVENTS[id].desc, list: got });
      break;
    }
    refresh(s); return true;
  }

  function hash(s) {
    const str = keyOf(s) + s.rng + JSON.stringify([s.b, s.rules, s.blocks, s.portal, s.meteors, s.crates, s.extra, s.promos, s.nextIn]);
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
      if (p.t === 'k') { if (p.c) k1 = i; else k0 = i; continue; }
      const base = TYPES[p.t].v; let x = base; const r = p.c ? 7 - (i >> 3) : i >> 3;
      if (p.t === 'p') x += ADV[r] + (CEN[i] > 4 ? 8 : 0);
      else { x += CEN[i] * (p.t === 'q' || p.t === 'r' ? 1 : 5); if (r === 0 && p.t !== 'r') x -= 10; }
      if (p.ab) x += 70; if (p.tr) x += 40; if (p.sh) x += 45; if (p.fz) x -= base * 0.12;
      if (p.bomb) x -= base * 0.55;
      if (s.meteors.length) for (const q of s.meteors) if (q.sq === i) x -= base * (q.left <= 2 ? 0.6 : 0.25);
      if (s.crates.length && s.crates.indexOf(i) >= 0) x += 60;
      if (p.c) { v -= x; if (p.t !== 'p') m1 += base; } else { v += x; if (p.t !== 'p') m0 += base; }
    }
    const king = (i, foe, c) => {
      if (s.f.hill) return CEN[i] * 45;
      if (foe < 1400) return CEN[i] * 6;
      const r = c ? 7 - (i >> 3) : i >> 3, f = i & 7; return -r * 22 + (r === 0 && (f > 5 || f < 3) ? 28 : 0);
    };
    v += king(k0, m1, 0) - king(k1, m0, 1);
    return s.turn ? -v : v;
  }
  let nodes = 0, deadline = 0, stop = false, killers = [], hist = {};
  function order(st, l, ply) {
    const b = st.b, k = killers[ply];
    for (const m of l) {
      let x = 0;
      if (m.cap >= 0) { const v = b[m.cap]; x = 10000 + (v.t === 'k' ? 1e6 : TYPES[v.t].v * 10) - TYPES[b[m.from].t].v; }
      else if (m.k === 'a') x = m.ab === 'laser' || m.ab === 'grenade' || m.ab === 'convert' ? 9000 + (b[m.to] ? TYPES[b[m.to].t].v : 0) : 50;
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
    for (const m of l) if (m.cap >= 0 && st.b[m.cap].t === 'k') return MATE - ply;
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
      if (m.cap >= 0 && st.b[m.cap].t === 'k') return MATE - ply;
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
  function think(st, level) {
    const cfg = BOTS[level], root = legal(st);
    if (!root.length) return null;
    if (Math.random() < cfg.slip) return slim(root[Math.floor(Math.random() * root.length)]);
    nodes = 0; stop = false; killers = []; hist = {}; deadline = Date.now() + cfg.ms;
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

  return { TYPES, EXOTIC, ABILITIES, TRAITS, LEVELS, EVENTS, BOTS, NEAR, HILL, newGame, legal, play, apply, inCheck, kingSq, hash, think, sameMove, slim, rel, refresh, chaos, gen, isLegal, genFor(st, sq) { // moves of any one piece, for previewing threats
    const t = Object.assign({}, st, { turn: st.b[sq].c }); return gen(t, t.turn, false, true, false).filter(m => m.from === sq && isLegal(t, m)); } };
}
if (typeof module !== 'undefined') module.exports = createEngine;

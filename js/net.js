/* Rooms over PeerJS for two or three players. Only moves travel; everyone runs the same engine.
   Guests talk to the host only, and the host passes messages on.
   Messages: hello, wait, start, act, need, say, resign, again, full, old, ping. */
const Net = (() => {
  const ABC = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789', PREFIX = 'randomchess-';
  let peer = null, conn = null, hosting = false, code = '', cb = {}, tries = 0, closed = true, need = 1, beat = null;
  let links = []; // one per live connection: { c, last, seat, warned }
  const mk = () => { const a = new Uint32Array(5); crypto.getRandomValues(a); return [...a].map(x => ABC[x % ABC.length]).join(''); };

  function wire(c) {
    const l = { c, last: Date.now(), seat: -1, warned: false }; links.push(l); if (!hosting) conn = l;
    c.on('data', d => { l.last = Date.now(); if (links.includes(l) && d && typeof d === 'object' && typeof d.t === 'string' && d.t !== 'ping') cb.message && cb.message(d, l); });
    c.on('close', () => dropped(l)); c.on('error', () => dropped(l));
    clearInterval(beat); beat = setInterval(pulse, 3000);
  }
  function pulse() {
    send({ t: 'ping' });
    for (const l of links.slice()) {
      const gap = Date.now() - l.last;
      if (gap > 12000 && !l.warned) { l.warned = true; cb.quiet && cb.quiet(l); } else if (gap < 6000) l.warned = false;
      if (gap > 30000) { try { l.c.close(); } catch (e) {} dropped(l); }
    }
  }
  function dropped(l) {
    if (closed || !links.includes(l)) return;
    links = links.filter(x => x !== l); if (conn === l) conn = null; if (!links.length) clearInterval(beat); cb.lost && cb.lost(l);
    if (!hosting) { tries = 0; retry(); }
  }
  function retry() {
    if (closed || conn || hosting) return;
    if (++tries > 12) { cb.dead && cb.dead(); return; }
    if (peer && peer.disconnected && !peer.destroyed) peer.reconnect();
    dial(); setTimeout(retry, 3000);
  }
  function dial() {
    if (!peer || peer.destroyed || !peer.open) return;
    const c = peer.connect(PREFIX + code, { reliable: true }); if (!c) return;
    c.on('open', () => { if (conn || closed) { c.close(); return; } wire(c); cb.joined && cb.joined(); });
  }
  const WHY = {
    'peer-unavailable': 'No room with that code. Check it and try again.',
    'browser-incompatible': 'This browser does not support online play.',
    network: 'Cannot reach the matchmaking server. Check your connection.',
    'server-error': 'The matchmaking server is not answering. Try again soon.',
    'socket-error': 'Cannot reach the matchmaking server. Check your connection.',
  };
  const why = e => WHY[e.type] || 'Something went wrong with the connection.';
  // To everyone, or only to `to`, or to everyone but `not`.
  function send(m, to, not) { let n = 0; for (const l of links) if ((!to || l === to) && l !== not && l.c.open) { l.c.send(m); n++; } return n > 0; }

  function host(guests, c) {
    close(); cb = c; hosting = true; closed = false; need = guests; let n = 0;
    const open = () => {
      code = mk(); const p = peer = new Peer(PREFIX + code);
      p.on('open', () => { if (peer === p) cb.open && cb.open(code); });
      p.on('connection', k => k.on('open', () => {
        if (peer !== p) return;
        if (links.filter(l => l.c.open).length >= need) { k.send({ t: 'full' }); setTimeout(() => k.close(), 400); return; }
        wire(k);
      }));
      p.on('disconnected', () => setTimeout(() => { if (peer === p && !p.destroyed && p.disconnected) p.reconnect(); }, 1500));
      p.on('error', e => {
        if (peer !== p) return;
        if (e.type === 'unavailable-id' && n++ < 4) { p.destroy(); open(); } else if (!links.length) cb.error && cb.error(why(e));
      });
    };
    open();
  }
  function join(id, c) {
    close(); cb = c; hosting = false; closed = false; code = id; need = 1; let first = true; const p = peer = new Peer();
    p.on('open', () => {
      if (!first || peer !== p) return; first = false; dial();
      setTimeout(() => { if (peer === p && !conn && !tries) cb.error && cb.error('The room did not answer. Is the host still waiting?'); }, 15000);
    });
    p.on('error', e => { if (peer === p && !conn && !tries) cb.error && cb.error(why(e)); });
  }
  function close() {
    closed = true; tries = 0; clearInterval(beat); conn = null; links = [];
    if (peer) { const p = peer; peer = null; try { p.destroy(); } catch (e) {} }
  }
  addEventListener('pagehide', close);
  return { host, join, send, close, get hosting() { return hosting; }, get code() { return code; }, get links() { return links; }, get need() { return need; }, set need(n) { need = n; }, get live() { return !closed && links.filter(l => l.c.open).length >= need; } };
})();

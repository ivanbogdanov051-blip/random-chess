/* Two-player rooms over PeerJS. Only moves travel; both sides run the same engine.
   Messages: hello, start, act, need, say, resign, again, full, ping. */
const Net = (() => {
  const ABC = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789', PREFIX = 'randomchess-';
  let peer = null, conn = null, hosting = false, code = '', cb = {}, last = 0, beat = null, tries = 0, closed = true;
  const mk = () => { const a = new Uint32Array(5); crypto.getRandomValues(a); return [...a].map(x => ABC[x % ABC.length]).join(''); };

  function wire(c) {
    conn = c; last = Date.now();
    c.on('data', d => { last = Date.now(); if (conn === c && d && typeof d === 'object' && typeof d.t === 'string' && d.t !== 'ping') cb.message && cb.message(d); });
    c.on('close', () => { if (conn === c) dropped(); });
    c.on('error', () => { if (conn === c) dropped(); });
    clearInterval(beat); let warned = false;
    beat = setInterval(() => {
      send({ t: 'ping' }); const gap = Date.now() - last;
      if (gap > 12000 && !warned) { warned = true; cb.quiet && cb.quiet(true); }
      else if (gap < 6000 && warned) { warned = false; cb.quiet && cb.quiet(false); }
      if (gap > 30000 && conn === c) { conn = null; try { c.close(); } catch (e) {} conn = c; dropped(); }
    }, 3000);
  }
  function dropped() {
    if (closed || !conn) return;
    conn = null; clearInterval(beat); cb.lost && cb.lost();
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
  function send(m) { if (conn && conn.open) { conn.send(m); return true; } return false; }

  function host(c) {
    close(); cb = c; hosting = true; closed = false; let n = 0;
    const open = () => {
      code = mk(); const p = peer = new Peer(PREFIX + code);
      p.on('open', () => { if (peer === p) cb.open && cb.open(code); });
      p.on('connection', k => k.on('open', () => {
        if (peer !== p) return;
        if (conn && conn.open) { k.send({ t: 'full' }); setTimeout(() => k.close(), 400); return; }
        wire(k);
      }));
      p.on('disconnected', () => setTimeout(() => { if (peer === p && !p.destroyed && p.disconnected) p.reconnect(); }, 1500));
      p.on('error', e => {
        if (peer !== p) return;
        if (e.type === 'unavailable-id' && n++ < 4) { p.destroy(); open(); } else if (!conn) cb.error && cb.error(why(e));
      });
    };
    open();
  }
  function join(id, c) {
    close(); cb = c; hosting = false; closed = false; code = id; let first = true; const p = peer = new Peer();
    p.on('open', () => {
      if (!first || peer !== p) return; first = false; dial();
      setTimeout(() => { if (peer === p && !conn && !tries) cb.error && cb.error('The room did not answer. Is the host still waiting?'); }, 15000);
    });
    p.on('error', e => { if (peer === p && !conn && !tries) cb.error && cb.error(why(e)); });
  }
  function close() {
    closed = true; tries = 0; clearInterval(beat); conn = null;
    if (peer) { const p = peer; peer = null; try { p.destroy(); } catch (e) {} }
  }
  addEventListener('pagehide', close);
  return { host, join, send, close, get hosting() { return hosting; }, get code() { return code; }, get live() { return !!(conn && conn.open); } };
})();

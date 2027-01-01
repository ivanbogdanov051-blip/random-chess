/* Every sound is synthesised on the fly with WebAudio. */
const Snd = (() => {
  let ctx = null, out = null, noiseBuf = null, muted = false;
  try { muted = localStorage.getItem('rc-muted') === '1'; } catch (e) {}

  function boot() {
    if (ctx) { if (ctx.state === 'suspended') ctx.resume(); return; }
    const AC = window.AudioContext || window.webkitAudioContext; if (!AC) return;
    ctx = new AC(); const comp = ctx.createDynamicsCompressor(); out = ctx.createGain(); out.gain.value = muted ? 0 : .5; out.connect(comp); comp.connect(ctx.destination);
    noiseBuf = ctx.createBuffer(1, ctx.sampleRate * 2, ctx.sampleRate); const d = noiseBuf.getChannelData(0); for (let i = 0; i < d.length; i++) d[i] = Math.random() * 2 - 1;
  }
  function env(g, t, a, peak, d) { g.gain.setValueAtTime(.0001, t); g.gain.exponentialRampToValueAtTime(peak, t + a); g.gain.exponentialRampToValueAtTime(.0001, t + a + d); }
  function tone(type, f0, f1, dur, vol, delay, attack) {
    const t = ctx.currentTime + (delay || 0), o = ctx.createOscillator(), g = ctx.createGain(); o.type = type;
    o.frequency.setValueAtTime(f0, t); o.frequency.exponentialRampToValueAtTime(Math.max(20, f1), t + dur); env(g, t, attack || .004, vol, dur); o.connect(g); g.connect(out); o.start(t); o.stop(t + dur + .1);
  }
  function noise(type, f0, f1, q, dur, vol, delay, attack) {
    const t = ctx.currentTime + (delay || 0), s = ctx.createBufferSource(), f = ctx.createBiquadFilter(), g = ctx.createGain(); s.buffer = noiseBuf; s.loop = true;
    f.type = type; f.Q.value = q; f.frequency.setValueAtTime(f0, t); f.frequency.exponentialRampToValueAtTime(Math.max(30, f1), t + dur); env(g, t, attack || .004, vol, dur);
    s.connect(f); f.connect(g); g.connect(out); s.start(t, Math.random()); s.stop(t + dur + .1);
  }
  const r = (a, b) => a + Math.random() * (b - a);
  const S = {
    ui: () => tone('triangle', 620, 760, .06, .12),
    pick: () => { tone('triangle', 420, 640, .09, .16); },
    deny: () => tone('square', 170, 120, .1, .06),
    hop: () => tone('sine', r(300, 340), 520, .09, .14),
    tap: () => { tone('sine', r(190, 220), 90, .1, .35); noise('lowpass', 1800, 400, 1, .05, .15); },
    thud: () => { tone('sine', 130, 38, .28, .9); noise('lowpass', 900, 120, 1, .16, .4); },
    slam: () => { tone('sine', 105, 28, .5, 1.1); noise('lowpass', 1500, 90, 1, .3, .55); tone('triangle', 260, 60, .12, .3); },
    whoosh: () => noise('bandpass', 400, 1900, 1.2, .28, .3, 0, .1),
    grind: () => { noise('bandpass', 220, 520, 2.5, .38, .55, 0, .05); tone('sawtooth', 48, 74, .36, .12); },
    glide: () => { tone('sine', 520, 1040, .5, .1, 0, .12); tone('sine', 780, 1560, .5, .05, .04, .12); noise('bandpass', 1500, 4200, 2, .45, .1, 0, .15); },
    royal: () => { tone('triangle', 330, 660, .35, .12, 0, .06); tone('triangle', 495, 990, .35, .09, .03, .06); noise('bandpass', 700, 3600, 1, .35, .2, .05, .12); },
    shatter: () => { for (let i = 0; i < 9; i++) tone('triangle', r(1700, 4600), r(900, 1800), r(.05, .16), .09, i * .017); noise('highpass', 2600, 1400, 1, .22, .28); tone('sine', 170, 60, .16, .5); },
    laser: () => { tone('sawtooth', 1900, 120, .42, .22); tone('square', 2600, 200, .32, .08); noise('bandpass', 5200, 700, 1, .4, .2); },
    boom: () => { tone('sine', 95, 22, .85, 1.2); noise('lowpass', 2600, 70, 1, .75, .85); noise('bandpass', 1200, 300, 1, .3, .3); },
    cannon: () => { tone('sine', 150, 30, .4, 1); noise('lowpass', 3200, 150, 1, .28, .7); },
    blink: () => { tone('sine', 1400, 300, .16, .15); tone('sine', 300, 1700, .2, .15, .16); },
    freeze: () => { for (let i = 0; i < 7; i++) tone('sine', 2100 + i * 310, 1900 + i * 310, .28, .05, i * .03); noise('highpass', 5000, 7000, 1, .4, .1); },
    shield: () => { tone('sine', 440, 880, .3, .16); tone('sine', 660, 1320, .35, .1, .05); },
    clang: () => { for (const f of [523, 1307, 2093, 2790]) tone('triangle', f, f * .985, .42, .11); noise('highpass', 3000, 2000, 1, .06, .3); },
    magic: () => [523, 659, 784, 1047, 1319].forEach((f, i) => tone('triangle', f, f, .22, .1, i * .055)),
    poof: () => noise('lowpass', 1500, 200, 1, .3, .35),
    fall: () => { tone('sine', 1500, 260, .45, .14); noise('bandpass', 2400, 500, 2, .45, .2); },
    tick: () => tone('square', 1050, 900, .025, .06),
    reveal: () => { tone('sawtooth', 110, 55, .7, .3); [392, 523, 784].forEach(f => tone('triangle', f, f, .5, .12)); noise('lowpass', 3500, 200, 1, .4, .4); },
    turn: () => { tone('sine', 660, 660, .1, .1); tone('sine', 880, 880, .14, .1, .08); },
    check: () => { tone('square', 740, 740, .09, .1); tone('square', 740, 740, .09, .1, .13); },
    honk: () => { tone('sawtooth', 300, 260, .11, .13); tone('sawtooth', 380, 330, .14, .13, .13); },
    trumpet: () => { tone('sawtooth', 240, 520, .34, .1, 0, .05); tone('sawtooth', 360, 790, .3, .06, .03, .05); },
    croak: () => { for (let i = 0; i < 4; i++) tone('sawtooth', 150 - i * 6, 110, .05, .13, i * .045); },
    splat: () => { noise('lowpass', 900, 160, 2, .14, .5); tone('sine', 210, 70, .1, .3); },
    draw: () => { noise('bandpass', 500, 900, 6, .3, .16, 0, .12); tone('triangle', 160, 260, .3, .05, 0, .1); },
    ghost: () => { tone('sine', 420, 230, .7, .08, 0, .2); tone('sine', 427, 226, .7, .08, 0, .2); noise('bandpass', 600, 300, 3, .6, .12, 0, .2); },
    hum: () => { tone('sawtooth', 58, 88, .4, .12, 0, .1); tone('sine', 116, 176, .4, .14, 0, .1); },
    hiss: () => noise('highpass', 4200, 6500, 1, .5, .12, 0, .1),
    chomp: () => { noise('lowpass', 2400, 300, 1, .07, .5); noise('lowpass', 2400, 300, 1, .07, .4, .09); },
    engine: () => { for (let i = 0; i < 9; i++) tone('sawtooth', 62 + i * 2, 44, .05, .16, i * .055); noise('lowpass', 300, 200, 1, .5, .25, 0, .1); },
    bark: () => { for (const d of [0, .11]) { tone('sawtooth', 330, 120, .09, .16, d); noise('bandpass', 900, 400, 3, .08, .3, d); } },
    growl: () => { for (let i = 0; i < 8; i++) tone('sawtooth', 78 + (i % 2) * 14, 60, .05, .13, i * .045); },
    cackle: () => { for (let i = 0; i < 6; i++) tone('triangle', 900 - i * 70, 640 - i * 50, .07, .13, i * .085); },
    bats: () => { for (let i = 0; i < 9; i++) tone('sine', r(2400, 3800), r(1800, 2600), .04, .05, i * .035); noise('bandpass', 700, 1500, 2, .35, .2); },
    squelch: () => { noise('lowpass', 500, 1300, 5, .13, .5); tone('sine', 130, 330, .13, .3); },
    fire: () => { noise('lowpass', 700, 2600, 1, .5, .6, 0, .08); noise('bandpass', 1800, 500, 2, .6, .3, .1, .1); },
    chain: () => { for (let i = 0; i < 8; i++) tone('triangle', r(1500, 2600), r(1300, 2000), .03, .08, i * .035); },
    choir: () => [392, 494, 587, 784].forEach((f, i) => tone('sine', f, f, .8, .09, i * .05, .2)),
    fuse: () => noise('highpass', 3000, 5200, 1, .7, .09, 0, .05),
    wind: () => { noise('bandpass', 260, 900, 2, 1, .4, 0, .35); noise('bandpass', 700, 300, 3, .9, .25, .2, .3); },
    spring: () => { tone('sine', 180, 900, .22, .3); tone('triangle', 240, 1200, .26, .12, .02); },
    coin: () => { tone('square', 988, 988, .06, .07); tone('square', 1319, 1319, .22, .07, .06); },
    crack: () => { for (let i = 0; i < 5; i++) noise('highpass', r(1500, 3500), 900, 1, .03, .3, i * .05); },
    wave: () => { noise('lowpass', 300, 1500, 1, .7, .6, 0, .4); noise('highpass', 1800, 700, 1, .8, .2, .4, .2); },
    ufo: () => { for (let i = 0; i < 6; i++) tone('sine', i % 2 ? 520 : 680, i % 2 ? 680 : 520, .15, .1, i * .14); },
    win: () => [523, 659, 784, 1047, 784, 1047, 1319].forEach((f, i) => tone('triangle', f, f, .3, .16, i * .12)),
    lose: () => [440, 392, 330, 262].forEach((f, i) => tone('triangle', f, f * .97, .4, .14, i * .2)),
  };
  addEventListener('pointerdown', boot, { capture: true }); addEventListener('keydown', boot, { capture: true });
  return {
    play(n) { if (ctx && !muted && !document.hidden && S[n]) try { S[n](); } catch (e) {} },
    get muted() { return muted; },
    set muted(v) { muted = v; if (out) out.gain.value = v ? 0 : .5; try { localStorage.setItem('rc-muted', v ? '1' : '0'); } catch (e) {} },
  };
})();

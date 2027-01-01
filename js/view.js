/* The 3D side: scene, springy board, camera, particles and all animation.
   It never decides rules. It is handed a list of effects by the engine and acts them out. */
const View = (() => {
  const T = THREE, V3 = (x, y, z) => new T.Vector3(x, y, z);
  const rand = (a, b) => a + Math.random() * (b - a), clamp = (x, a, b) => Math.min(b, Math.max(a, x)), lerp = (a, b, k) => a + (b - a) * k;
  const W = sq => [(sq & 7) - 3.5, 3.5 - (sq >> 3)];

  let renderer, scene, camera, composer, bloomPass, board, canvas, keyLight, rimLight, hemi, sky, envTex, pmrem;
  let set = Pieces.SETS.kiln, quality = 'high', speed = 1, time = 0, lastT = 0, showBadges = true;
  const pieces = new Map(), tiles = [], tweens = [], stones = new Map(), decor = [];
  let meter, sparks, dust, shards, coreMat;
  const icons = {};

  /* ---------- tweening ---------- */
  const E = {
    lin: k => k, in: k => k * k, in3: k => k * k * k, out: k => 1 - (1 - k) * (1 - k), out3: k => 1 - Math.pow(1 - k, 3), io: k => k < .5 ? 2 * k * k : 1 - Math.pow(-2 * k + 2, 2) / 2,
    back: k => 1 + 2.7 * Math.pow(k - 1, 3) + 1.7 * Math.pow(k - 1, 2), elastic: k => k === 0 || k === 1 ? k : Math.pow(2, -10 * k) * Math.sin((k * 10 - .75) * (2 * Math.PI) / 3) + 1,
  };
  function tw(dur, fn, ease) { return new Promise(res => { tweens.push({ t: 0, dur: Math.max(.001, dur), fn, ease: ease || E.io, res }); }); }
  const wait = s => tw(s, () => {}, E.lin);
  function stepTweens(dt) {
    for (let i = 0; i < tweens.length; i++) {
      const w = tweens[i]; w.t += dt * speed; const k = Math.min(1, w.t / w.dur);
      try { w.fn(w.ease(k), k); } catch (e) { console.error(e); }
      if (k >= 1) { tweens.splice(i--, 1); w.res(); }
    }
  }

  /* ---------- particles ---------- */
  class Cloud {
    constructor(max, additive) {
      this.max = max; this.n = 0; this.p = []; const g = this.g = new T.BufferGeometry();
      for (const [n, s] of [['position', 3], ['color', 3], ['aS', 1], ['aA', 1]]) { const a = new T.BufferAttribute(new Float32Array(max * s), s); a.setUsage(T.DynamicDrawUsage); g.setAttribute(n, a); }
      this.m = new T.Points(g, new T.ShaderMaterial({
        transparent: true, depthWrite: false, blending: additive ? T.AdditiveBlending : T.NormalBlending, uniforms: { uS: { value: 800 } },
        vertexShader: 'attribute float aS,aA; attribute vec3 color; varying vec3 vC; varying float vA; uniform float uS; void main(){vC=color;vA=aA;vec4 m=modelViewMatrix*vec4(position,1.);gl_Position=projectionMatrix*m;gl_PointSize=aS*uS/-m.z;}',
        fragmentShader: additive ? 'varying vec3 vC;varying float vA;void main(){float d=length(gl_PointCoord-.5)*2.;float a=smoothstep(1.,.0,d);gl_FragColor=vec4(vC*(1.+a*1.5),a*a*vA);}' : 'varying vec3 vC;varying float vA;void main(){float d=length(gl_PointCoord-.5)*2.;gl_FragColor=vec4(vC,smoothstep(1.,.2,d)*vA);}',
      }));
      this.m.frustumCulled = false; this.m.renderOrder = 5;
    }
    add(o) { if (this.p.length >= this.max) this.p.shift(); o.t = 0; this.p.push(o); }
    step(dt) {
      if (!this.p.length) { this.m.visible = false; return; } this.m.visible = true;
      const a = this.g.attributes; let n = 0;
      for (let i = this.p.length - 1; i >= 0; i--) { const q = this.p[i]; q.t += dt; if (q.t >= q.life) this.p.splice(i, 1); }
      for (const q of this.p) {
        const dr = Math.exp(-(q.drag || 0) * dt); q.vx *= dr; q.vy = q.vy * dr - (q.g || 0) * dt; q.vz *= dr; q.x += q.vx * dt; q.y += q.vy * dt; q.z += q.vz * dt;
        if (q.y < .02 && q.g && Math.abs(q.x) < 4.5 && Math.abs(q.z) < 4.5) { q.y = .02; q.vy *= -.35; }
        const k = q.t / q.life; a.position.setXYZ(n, q.x, q.y, q.z); a.color.setXYZ(n, q.c.r, q.c.g, q.c.b); a.aS.setX(n, q.s * (q.grow ? 1 + k * q.grow : 1 - k * .6)); a.aA.setX(n, (q.a || 1) * (k < .1 ? k * 10 : 1 - (k - .1) / .9)); n++;
      }
      for (const k in a) { a[k].clearUpdateRanges(); a[k].addUpdateRange(0, n * a[k].itemSize); a[k].needsUpdate = true; } this.g.setDrawRange(0, n);
    }
  }
  const col = c => c instanceof T.Color ? c : new T.Color(c);
  function burst(x, y, z, n, c, o) {
    o = o || {}; c = col(c);
    for (let i = 0; i < n; i++) { const a = rand(0, 6.283), u = rand(o.flat ? -.1 : -.4, 1), s = Math.sqrt(Math.max(0, 1 - u * u)), v = rand(.3, 1) * (o.v || 4); sparks.add({ x, y, z, vx: Math.cos(a) * s * v + (o.dx || 0), vy: u * v + (o.up || 0), vz: Math.sin(a) * s * v + (o.dz || 0), g: o.g === undefined ? 7 : o.g, drag: 1.4, life: rand(.3, o.life || .8), s: rand(.04, .1) * (o.s || 1), c }); }
  }
  function puff(x, z, n, r, c) {
    c = col(c || set.light2);
    for (let i = 0; i < n; i++) { const a = i / n * 6.283 + rand(-.2, .2), v = rand(.6, 1) * (r || 2); dust.add({ x: x + Math.cos(a) * .25, y: .06, z: z + Math.sin(a) * .25, vx: Math.cos(a) * v, vy: rand(.1, .6), vz: Math.sin(a) * v, drag: 4, life: rand(.4, .8), s: rand(.18, .34), grow: 1.6, a: .34, c }); }
  }

  /* ---------- shards: what is left of a captured piece ---------- */
  const SH = 420, shardList = [];
  function initShards() {
    const g = new T.TetrahedronGeometry(1, 0); g.scale(1, .62, .8);
    shards = new T.InstancedMesh(g, new T.MeshStandardMaterial({ roughness: .25, metalness: .1, flatShading: true }), SH); shards.castShadow = true; shards.frustumCulled = false; shards.count = 0;
    shards.setColorAt(0, new T.Color(1, 1, 1)); board.add(shards);
  }
  const _m = new T.Matrix4(), _q = new T.Quaternion(), _p = V3(0, 0, 0), _s = V3(1, 1, 1);
  function stepShards(dt) {
    let n = 0; shards.visible = shardList.length > 0; if (!shards.visible) return;
    for (let i = shardList.length - 1; i >= 0; i--) {
      const s = shardList[i]; s.t += dt; if (s.t > s.life) { shardList.splice(i, 1); continue; }
      s.v.y -= 13 * dt; s.p.addScaledVector(s.v, dt);
      const inside = Math.abs(s.p.x) < 4.5 && Math.abs(s.p.z) < 4.5;
      if (inside && s.p.y < .07 && s.v.y < 0) { s.p.y = .07; s.v.y *= -.38; s.v.x *= .66; s.v.z *= .66; s.w *= .55; }
      _q.setFromAxisAngle(s.ax, s.w * dt); s.q.premultiply(_q);
    }
    for (const s of shardList) { const k = Math.min(1, (s.life - s.t) / .35) * s.s; shards.setMatrixAt(n, _m.compose(s.p, s.q, _s.set(k, k, k))); shards.setColorAt(n, s.c); n++; }
    shards.count = n; shards.instanceMatrix.needsUpdate = true; shards.instanceColor.needsUpdate = true;
  }
  function shatter(pv, dir, power, n) {
    const pos = pv.m.root.children[0].children[0].geometry.attributes.position, side = set.side[pv.c], c0 = col(side.base), c1 = col(side.b2); power = power || 1;
    pv.m.rig.updateWorldMatrix(true, false); const inv = board.matrixWorld.clone().invert().multiply(pv.m.rig.matrixWorld);
    for (let i = 0; i < (n || 30); i++) {
      if (shardList.length >= SH) shardList.shift();
      const k = Math.floor(Math.random() * pos.count), p = V3(pos.getX(k), pos.getY(k) - pv.m.mid, pos.getZ(k)).applyMatrix4(inv);
      const v = V3(p.x - pv.holder.position.x, 0, p.z - pv.holder.position.z).multiplyScalar(rand(3, 7) * power).add(V3((dir ? dir[0] : 0) * rand(1, 4.5) * power, rand(1.5, 4.8) * power, (dir ? dir[1] : 0) * rand(1, 4.5) * power));
      shardList.push({ p, v, q: new T.Quaternion().random(), ax: V3(rand(-1, 1), rand(-1, 1), rand(-1, 1)).normalize(), w: rand(5, 16), s: rand(.045, .13), t: 0, life: rand(1.2, 2.3), c: Math.random() < .74 ? c0 : c1 });
    }
  }

  /* ---------- ribbons, flashes, beams ---------- */
  function flash(x, y, z, c, power) { sparks.add({ x, y, z, vx: 0, vy: 0, vz: 0, life: .3, s: 1.2 + power * .035, a: .55, c: col(c) }); }
  // Effect meshes are made once and reused, so no shader is ever compiled in the middle of a move.
  const pools = {};
  function borrow(kind, make) { const l = pools[kind] = pools[kind] || []; let m = l.find(x => !x.visible); if (!m) { m = make(); m.frustumCulled = false; l.push(m); fxg.add(m); } m.visible = true; return m; }
  function fireball(x, y, z, r, c) {
    const m = borrow('ball', () => new T.Mesh(new T.SphereGeometry(1, 20, 14), new T.ShaderMaterial({ transparent: true, depthWrite: false, blending: T.AdditiveBlending, uniforms: { k: { value: 0 }, c: { value: new T.Color() } }, vertexShader: 'varying vec3 n,v;void main(){n=normalize(normalMatrix*normal);vec4 p=modelViewMatrix*vec4(position,1.);v=normalize(-p.xyz);gl_Position=projectionMatrix*p;}', fragmentShader: 'varying vec3 n,v;uniform float k;uniform vec3 c;void main(){float f=clamp(dot(n,v),.001,1.);gl_FragColor=vec4(mix(vec3(1.4,1.2,.9),c*1.5,smoothstep(0.,.5,k)),pow(f,1.+k*3.)*(1.-k));}' })));
    m.material.uniforms.c.value.set(c || set.core); m.position.set(x, y, z);
    tw(.42, k => { m.scale.setScalar(.2 + r * k); m.material.uniforms.k.value = k; }, E.out3).then(() => { m.visible = false; });
  }
  // Solid projectiles: cannonball, grenade, meteor.
  const missile = (r, c, glow) => { const m = borrow('missile', () => { const q = new T.Mesh(new T.IcosahedronGeometry(1, 1), new T.MeshStandardMaterial({ roughness: .4, flatShading: true })); q.castShadow = true; return q; }); m.material.color.set(c); m.material.emissive.set('#ff5a1c'); m.material.emissiveIntensity = glow; m.scale.setScalar(r); return m; };
  // A straight beam of light from a to b, made of three nested tubes.
  function beam(a, b, colors, dur) {
    const d = b.clone().sub(a), L = d.length(), q = new T.Quaternion().setFromUnitVectors(V3(1, 0, 0), d.normalize());
    const parts = colors.map(([r, c, o]) => { const m = borrow('beam', () => new T.Mesh(new T.CylinderGeometry(1, 1, 1, 10, 1, true).rotateZ(Math.PI / 2), new T.MeshBasicMaterial({ transparent: true, blending: T.AdditiveBlending, depthWrite: false }))); m.material.color.set(c).multiplyScalar(1.6); m.material.opacity = o; m.position.copy(a).add(b).multiplyScalar(.5); m.quaternion.copy(q); m.scale.set(L, r, r); return [m, r]; });
    return tw(dur, k => { for (const [m, r] of parts) m.scale.y = m.scale.z = Math.max(.001, r * (1 - k) * (1 + .3 * Math.sin(k * 60))); }, E.in).then(() => { for (const [m] of parts) m.visible = false; });
  }
  function explode(x, z, r) {
    fireball(x, .45, z, r, set.core); flash(x, 1.2, z, '#ffb066', 60, .5); burst(x, .4, z, 46, '#ffb04d', { v: 7, up: 1.5, s: 1.3 }); puff(x, z, 18, 4, '#6b5a52'); ripple(x, z, 1.7, 5.5); shake(.65); Snd.play('boom');
  }
  // A ribbon that hangs in the air behind a moving piece.
  function ribbon(pv, c, h0, h1, life) {
    const N = 40, m = borrow('ribbon', () => {
      const g = new T.BufferGeometry(), idx = []; for (let i = 0; i < N - 1; i++) idx.push(i * 2, i * 2 + 1, i * 2 + 2, i * 2 + 1, i * 2 + 3, i * 2 + 2);
      g.setAttribute('position', new T.BufferAttribute(new Float32Array(N * 6), 3)); g.setAttribute('a', new T.BufferAttribute(new Float32Array(N * 2), 1)); g.setIndex(idx);
      return new T.Mesh(g, new T.ShaderMaterial({ transparent: true, depthWrite: false, side: T.DoubleSide, forceSinglePass: true, blending: T.AdditiveBlending, uniforms: { c: { value: new T.Color() } }, vertexShader: 'attribute float a;varying float v;void main(){v=a;gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.);}', fragmentShader: 'varying float v;uniform vec3 c;void main(){gl_FragColor=vec4(c,v*v*.24);}' }));
    });
    m.material.uniforms.c.value.set(c); const g = m.geometry, pos = g.attributes.position.array, al = g.attributes.a.array, pts = [], tail = life || .35; let on = true;
    const f = dt => {
      if (on) { pts.unshift({ x: pv.holder.position.x, y: pv.y, z: pv.holder.position.z, t: 0 }); if (pts.length > N) pts.pop(); }
      for (const p of pts) p.t += dt; while (pts.length && pts[pts.length - 1].t > tail) pts.pop();
      for (let i = 0; i < N; i++) { const p = pts[Math.min(i, pts.length - 1)] || { x: 0, y: -50, z: 0, t: 9 }; pos[i * 6] = pos[i * 6 + 3] = p.x; pos[i * 6 + 1] = p.y + h0; pos[i * 6 + 4] = p.y + h1; pos[i * 6 + 2] = pos[i * 6 + 5] = p.z; al[i * 2] = al[i * 2 + 1] = Math.max(0, 1 - p.t / tail); }
      g.attributes.position.needsUpdate = g.attributes.a.needsUpdate = true;
      if (!on && !pts.length) { m.visible = false; return true; }
    };
    steppers.push(f); return () => { on = false; };
  }
  const steppers = [], fxg = new T.Group();

  /* ---------- board ---------- */
  const MARK = { none: 0, move: 1, capture: 2, selected: 3, last: 4, check: 5, hover: 6, ability: 7, meteor: 8, portal: 9, threat: 10, belt: 11 };
  const markGeo = new T.PlaneGeometry(.94, .94).rotateX(-Math.PI / 2);
  function markMaterial() {
    return new T.ShaderMaterial({
      transparent: true, depthWrite: false, uniforms: { m: { value: 0 }, c: { value: new T.Color() }, k: { value: 0 }, uTime: Pieces.shared.uTime },
      vertexShader: 'varying vec2 u;void main(){u=position.xz/.47;gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.);}',
      fragmentShader: `varying vec2 u;uniform int m;uniform vec3 c;uniform float k,uTime;
      float bx(vec2 p,float b,float r){vec2 d=abs(p)-b+r;return length(max(d,0.))+min(max(d.x,d.y),0.)-r;}
      void main(){float d=length(u),a=0.;vec3 o=c;float w=fwidth(d)*1.2;float an=atan(u.y,u.x);float b=bx(u,.9,.2);float edge=smoothstep(.1,.07,abs(b+.05));float fill=smoothstep(w,-w,b);
      if(m==1){float p=.5+.5*sin(uTime*3.2);a=smoothstep(.31+w,.31-w,d);o=mix(vec3(.004,.02,.025),c*1.25,smoothstep(.22+w,.22-w,d));float r2=smoothstep(.05,.0,abs(d-(.46+.06*p)))*(.7-.4*p);o=mix(o,c,step(a,r2));a=max(a,r2);}
      else if(m==2){float cr=step(.42,min(abs(u.x),abs(u.y)));float pu=.04*sin(uTime*5.);float bb=bx(u,.88+pu,.16);a=max(smoothstep(.13,.09,abs(bb+.08))*cr,fill*.26);}
      else if(m==3){a=max(edge,fill*.34);}
      else if(m==4){a=fill*.3;}
      else if(m==5){float p=.5+.5*sin(uTime*6.);a=(1.-smoothstep(.2,1.1,d))*(.65+.35*p)+edge*.7;}
      else if(m==6){a=max(edge,fill*.12);}
      else if(m==7){float r=abs(d-.66);float dash=smoothstep(-.1,.1,sin(an*4.+uTime*2.5));a=smoothstep(.09,.05,r)*dash;a=max(a,smoothstep(.17+w,.17-w,d));float t=step(abs(u.x),.045)+step(abs(u.y),.045);a=max(a,min(t,1.)*step(.78,d)*step(d,.98));a=max(a,fill*.16);}
      else if(m==8){float f=fract(d*1.6-uTime*(.5+k*1.6));a=smoothstep(.5,.0,abs(f-.5))*(.55+.4*k)*(1.-smoothstep(.8,1.05,d));a=max(a,edge*(.75+.25*k));a=max(a,fill*(.34+.2*k));}
      else if(m==9){float s=sin(an*3.+d*11.-uTime*5.);a=smoothstep(-.2,.9,s)*(1.-smoothstep(.7,.95,d));a=max(a,smoothstep(.09,.04,abs(d-.88)));o=mix(c,vec3(1.),smoothstep(.5,.0,d)*.8);a=max(a,smoothstep(.5,.0,d));}
      else if(m==10){float h=smoothstep(-.2,.2,sin((u.x+u.y)*13.));a=fill*(.14+.22*h);a=max(a,edge*.6);}
      else if(m==11){float q=fract(u.x*.9+abs(u.y)*.55-uTime*.55);a=smoothstep(.0,.12,q)*smoothstep(.42,.3,q)*.42*step(abs(u.y),.8);}
      if(a<.004)discard;gl_FragColor=vec4(o,min(a,1.));}`,
    });
  }
  function buildBoard() {
    const tg = new T.RoundedBoxGeometry(.965, .34, .965, 2, .05); tg.translate(0, -.17, 0);
    const plain = (rough, body, key) => Pieces.patch(new T.MeshPhongMaterial({ shininess: rough, specular: '#3a3a3a' }), Pieces.uni('#fff', '#fff', 3, '#fff'), body, key);
    // All 64 tiles are one draw call. Each instance carries its own colour; the shading only adds a soft grain.
    tileMesh = new T.InstancedMesh(tg, plain(60, 'pC=vColor*(.9+.2*fbm(vOP*1.3));', 'tile'), 64); tileMesh.receiveShadow = true; tileMesh.frustumCulled = false; tileMesh.renderOrder = 1; tileMesh.boundingSphere = new T.Sphere(V3(0, 0, 0), 12); board.add(tileMesh);
    for (let i = 0; i < 64; i++) {
      const light = ((i & 7) + (i >> 3)) % 2 === 1, mesh = new T.Group(), [x, z] = W(i); mesh.position.set(x, 0, z); board.add(mesh); tileMesh.setColorAt(i, new T.Color('#fff'));
      const low = new T.Mesh(markGeo, markMaterial()), top = new T.Mesh(markGeo, markMaterial()); low.position.y = .006; top.position.y = .012; low.renderOrder = 1; top.renderOrder = 2; low.visible = top.visible = false; mesh.add(low, top);
      tiles.push({ mesh, low, top, light, x, z, y: 0, vy: 0, ty: 0, rx: 0, rz: 0, vrx: 0, vrz: 0, q: [], raise: 0, hole: false });
    }
    const fm = plain(50, 'pC=mix(uBase,uB2,smoothstep(.45,.75,fbm(vec3(vOP.x*.7,vOP.y*3.,vOP.z*.7)))*.3);', 'frame');
    board.userData.frame = fm;
    const beam = (w, d, x, z) => { const m = new T.Mesh(new T.RoundedBoxGeometry(w, 1.05, d, 4, .12), fm); m.position.set(x, -.44, z); m.receiveShadow = true; m.renderOrder = 2; board.add(m); };
    beam(9.3, .62, 0, 4.34); beam(9.3, .62, 0, -4.34); beam(.62, 8.2, 4.34, 0); beam(.62, 8.2, -4.34, 0);
    // The molten core you see when a tile falls out.
    coreMat = new T.ShaderMaterial({ uniforms: { uTime: Pieces.shared.uTime, uN: Pieces.shared.uN, c: { value: new T.Color() } }, vertexShader: 'varying vec3 p;void main(){p=position;gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.);}', fragmentShader: 'varying vec3 p;uniform float uTime;uniform vec3 c;' + Pieces.NOISE + 'void main(){float n=fbm(vec3(p.xz*1.4,uTime*.18));float v=smoothstep(.35,.7,n);gl_FragColor=vec4(mix(c*.04,c*.8,v*v),1.);}' });
    const core = new T.Mesh(new T.PlaneGeometry(8.4, 8.4).rotateX(-Math.PI / 2), coreMat); core.position.y = -.85; core.renderOrder = 3; board.add(core);

    // Matte strip around the frame: fills up as the next chaos event approaches.
    const mm = q => new T.ShaderMaterial({ uniforms: { q: { value: q }, k: meter = meter || { value: 0 }, c: { value: new T.Color() }, uTime: Pieces.shared.uTime }, vertexShader: 'varying vec2 u;void main(){u=uv;gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.);}', fragmentShader: 'varying vec2 u;uniform float q,k,uTime;uniform vec3 c;void main(){float t=(q+u.x)/4.;float on=1.-smoothstep(k-.004,k+.004,t);gl_FragColor=vec4(c*(.08+on*.42),1.);}' });
    board.userData.meter = [];
    for (let q = 0; q < 4; q++) { const s = new T.Mesh(new T.PlaneGeometry(8.36, .05).rotateX(-Math.PI / 2), mm(q)); const piv = new T.Group(); s.position.set(0, .088, 4.12); piv.rotation.y = q * Math.PI / 2; piv.add(s); board.add(piv); board.userData.meter.push(s.material); }

    const cv = document.createElement('canvas'); cv.width = cv.height = 2048; const tex = new T.CanvasTexture(cv), lm = new T.MeshBasicMaterial({ map: tex, transparent: true, depthWrite: false }); for (const [w, h, x, z] of [[9.3, .62, 0, 4.34], [9.3, .62, 0, -4.34], [.62, 8.06, -4.34, 0], [.62, 8.06, 4.34, 0]]) { const g = new T.PlaneGeometry(w, h).rotateX(-Math.PI / 2), p = g.attributes.position, uv = g.attributes.uv; for (let i = 0; i < 4; i++) uv.setXY(i, (p.getX(i) + x + 4.65) / 9.3, 1 - (p.getZ(i) + z + 4.65) / 9.3); const m = new T.Mesh(g, lm); m.position.set(x, .09, z); m.renderOrder = 1; board.add(m); } board.userData.label = [cv, tex];
  }
  function drawLabels() {
    const [cv, tex] = board.userData.label, x = cv.getContext('2d'), S = 2048 / 9.3; x.clearRect(0, 0, 2048, 2048); x.fillStyle = set.light; x.globalAlpha = .72; x.font = '600 38px Unbounded, sans-serif'; x.textAlign = 'center'; x.textBaseline = 'middle';
    const put = (s, wx, wz, r) => { x.save(); x.translate((wx + 4.65) * S, (wz + 4.65) * S); x.rotate(r); x.fillText(s, 0, 0); x.restore(); };
    for (let i = 0; i < 8; i++) { put('abcdefgh'[i].toUpperCase(), i - 3.5, 4.4, 0); put('abcdefgh'[i].toUpperCase(), i - 3.5, -4.4, Math.PI); put(String(i + 1), -4.4, 3.5 - i, 0); put(String(i + 1), 4.4, 3.5 - i, Math.PI); }
    tex.anisotropy = 8; tex.colorSpace = T.SRGBColorSpace; tex.needsUpdate = true;
  }
  // Hit the board at (x,z): the wave runs outwards, tiles drop, bounce back and rock the pieces on them.
  function ripple(x, z, str, radius) {
    for (const t of tiles) { const dx = t.x - x, dz = t.z - z, d = Math.hypot(dx, dz); if (d > radius) continue; const k = Math.pow(1 - d / radius, 1.4) * str; t.q.push({ at: d * .052, v: -3.1 * k, rx: d > .1 ? dz / d * k * 2.6 : 0, rz: d > .1 ? -dx / d * k * 2.6 : 0 }); }
  }
  function stepTiles(dt) {
    for (const t of tiles) {
      if (t.q.length) stir = true;
      for (let i = t.q.length - 1; i >= 0; i--) { const q = t.q[i]; q.at -= dt; if (q.at <= 0) { t.vy += q.v; t.vrx += q.rx; t.vrz += q.rz; const p = t.on; if (p) { p.wvx += q.rx * 1.5; p.wvz += q.rz * 1.5; } t.q.splice(i, 1); } }
      const ty = t.hole ? -2.2 : t.raise;
      const st = t.hole ? 20 : 260, da = t.hole ? 6 : 15;
      t.vy += ((ty - t.y) * st - t.vy * da) * dt; t.y += t.vy * dt; t.vrx += (-t.rx * 240 - t.vrx * 13) * dt; t.rx += t.vrx * dt; t.vrz += (-t.rz * 240 - t.vrz * 13) * dt; t.rz += t.vrz * dt;
      t.mesh.position.y = t.y + jitterAmt * Math.sin(time * 5 + t.x * 3.1 + t.z * 4.7); t.mesh.rotation.x = t.rx * .5; t.mesh.rotation.z = t.rz * .5; t.mesh.visible = t.y > -1.6;
      _e.set(t.mesh.rotation.x, 0, t.mesh.rotation.z); const s = t.mesh.visible ? 1 : 0; tileMesh.setMatrixAt(tiles.indexOf(t), _m.compose(t.mesh.position, _q.setFromEuler(_e), _s.set(s, s, s))); if (Math.abs(t.vy) > .03 || Math.abs(t.vrx) > .03) stir = true;
    }
    tileMesh.instanceMatrix.needsUpdate = true;
  }
  let jitterAmt = 0, jitterGoal = 0, tileMesh, stir = true, calm = 0; const _e = new T.Euler();

  /* ---------- pieces ---------- */
  const shieldMat = () => new T.ShaderMaterial({ transparent: true, depthWrite: false, blending: T.AdditiveBlending, uniforms: { c: { value: new T.Color('#8fe9ff') }, k: { value: 0 }, uTime: Pieces.shared.uTime }, vertexShader: 'varying vec3 n,v,p;void main(){p=position;n=normalize(normalMatrix*normal);vec4 q=modelViewMatrix*vec4(position,1.);v=normalize(-q.xyz);gl_Position=projectionMatrix*q;}', fragmentShader: 'varying vec3 n,v,p;uniform vec3 c;uniform float uTime,k;void main(){float f=pow(clamp(1.-abs(dot(n,v)),0.,1.),2.2);float b=smoothstep(.93,1.,sin(p.y*16.-uTime*2.5));gl_FragColor=vec4(c,(f*.85+b*.16)*k);}' });
  function iconTex(name, bg, fg, text) {
    const key = [name, bg, fg, text].join(); if (icons[key]) return icons[key];
    const cv = document.createElement('canvas'); cv.width = cv.height = 128; const x = cv.getContext('2d'), tex = new T.CanvasTexture(cv); tex.colorSpace = T.SRGBColorSpace;
    const disc = () => { x.clearRect(0, 0, 128, 128); x.beginPath(); x.arc(64, 64, 58, 0, 7); x.fillStyle = bg; x.fill(); x.lineWidth = 6; x.strokeStyle = 'rgba(0,0,0,.35)'; x.stroke(); };
    disc();
    if (text) { x.fillStyle = fg; x.font = '700 62px Unbounded, sans-serif'; x.textAlign = 'center'; x.textBaseline = 'middle'; x.fillText(text, 64, 68); }
    else { const im = new Image(); im.onload = () => { disc(); x.drawImage(im, 28, 28, 72, 72); tex.needsUpdate = true; }; im.src = 'data:image/svg+xml;utf8,' + encodeURIComponent('<svg xmlns="http://www.w3.org/2000/svg" width="72" height="72" viewBox="0 0 24 24" fill="none" stroke="' + fg + '" stroke-width="2.6" stroke-linecap="round" stroke-linejoin="round">' + (ICONS[name] || '') + '</svg>'); }
    return icons[key] = tex;
  }
  const SHIELD = shieldMat(), SHIELD_GEO = new T.SphereGeometry(.56, 28, 20).scale(1, 1.3, 1), ICE = new T.MeshPhongMaterial({ color: '#bfefff', specular: '#ffffff', shininess: 90, transparent: true, opacity: .45, flatShading: true, depthWrite: false }); SHIELD.uniforms.k.value = 1;
  const HOME_YAW = c => c ? -Math.PI / 2 - .7 : Math.PI / 2 - .7;

  class PV {
    constructor(p, sq) {
      this.id = p.id; this.holder = new T.Group(); board.add(this.holder); this.y = 0; this.wx = this.wz = this.wvx = this.wvz = 0; this.seed = (p.id * 7.31) % 40; this.badges = []; this.lift = 0; this.liftGoal = 0; this.phase = rand(0, 6.28);
      const c = new T.Mesh(PV.proxy, PV.ghost); c.visible = false; c.userData.pv = this; this.holder.add(c); this.hit = c;
      this.skin(p.t, p.c); this.place(sq); this.update(p);
    }
    skin(t, c) {
      if (this.m) { this.holder.remove(this.m.root); this.m.mats.forEach(m => m.dispose()); }
      this.t = t; this.c = c; this.m = Pieces.build(t, set.side[c], this.seed); this.holder.add(this.m.root); this.yaw = HOME_YAW(c); this.m.root.rotation.y = this.yaw; this.hit.scale.y = this.m.h; this.hit.position.y = this.m.h / 2;
    }
    place(sq) { const [x, z] = W(sq); this.sq = sq; this.holder.position.x = x; this.holder.position.z = z; this.y = 0; this.fly = false; this.m.root.scale.set(1, 1, 1); this.m.rig.rotation.set(0, 0, 0); this.m.rig.position.set(0, this.m.mid, 0); this.m.root.rotation.y = this.yaw; }
    dis(k) { for (const m of this.m.mats) m.userData.u.uDis.value = k; }
    flash(k) { for (const m of this.m.mats) m.userData.u.uFlash.value = k; }
    update(p) { // shields, ice, bombs and floating badges
      this.p = p;
      const want = (key, on, make) => { if (on && !this[key]) { const o = this[key] = make(); this.holder.add(o); o.scale.setScalar(.01); tw(.45, k => o.scale.setScalar(Math.max(.01, k)), E.back); } else if (!on && this[key]) { const o = this[key]; this[key] = null; tw(.2, k => o.scale.setScalar(Math.max(.01, 1 + k * .5)), E.out).then(() => { this.holder.remove(o); }); } };
      want('shield', !!p.sh, () => { const m = new T.Mesh(SHIELD_GEO, SHIELD); m.position.y = this.m.h * .5; m.renderOrder = 4; return m; });
      want('ice', !!p.fz, () => { const g = new T.Group(), mat = ICE; for (const [r, x, y, z] of [[.5, 0, .38, 0], [.3, .28, .2, .2], [.28, -.26, .2, -.18], [.24, -.2, .62, .16]]) { const m = new T.Mesh(new T.IcosahedronGeometry(r, 0), mat); m.position.set(x, y, z); m.rotation.set(x * 5, y * 7, z * 4); m.scale.y = 1.15; g.add(m); } return g; });
      const list = [];
      if (p.bomb) list.push(['', '#ff3b2f', '#fff', String(Math.ceil(p.bomb / 2))]);
      if (p.pox) list.push(['', '#8fbf3f', '#14200a', String(Math.ceil(p.pox / 2))]); if (p.link) list.push(['link', '#f08aa8', '#2a0610']);
      const E1 = Rules.ABILITIES, T1 = Rules.TRAITS;
      if (p.ab) for (const a of p.ab) list.push([E1[a.k].icon, a.cd > 0 ? '#5d6b6e' : '#ffd23f', a.cd > 0 ? '#cfd8d8' : '#1a1206']);
      if (p.tr) for (const k of p.tr) list.push([T1[k].icon, '#8ff0c8', '#0c2a22']);
      if (p.t === 'j' && p.mi) list.push(['', '#ffffff', '#1a1206', { n: '♞', b: '♝', r: '♜', q: '♛', o: 'G', d: 'D' }[p.mi]]);
      const key = JSON.stringify(list); if (key === this.bkey) return; this.bkey = key;
      for (const s of this.badges) { this.holder.remove(s); s.material.dispose(); }
      this.badges = list.map((b, i) => { const s = new T.Sprite(new T.SpriteMaterial({ map: iconTex(b[0], b[1], b[2], b[3]), depthTest: true, transparent: true, toneMapped: false })); s.scale.setScalar(.42); s.userData.x = (i - (list.length - 1) / 2) * .44; s.renderOrder = 6; this.holder.add(s); return s; });
    }
    step(dt) {
      const t = tiles[this.sq], on = !this.fly && t;
      this.wvx += (-this.wx * 190 - this.wvx * 9) * dt; this.wx += this.wvx * dt; this.wvz += (-this.wz * 190 - this.wvz * 9) * dt; this.wz += this.wvz * dt;
      this.wx = clamp(this.wx, -.5, .5); this.wz = clamp(this.wz, -.5, .5); this.lift += (this.liftGoal - this.lift) * Math.min(1, dt * 14);
      const hover = this.m.float ? .07 + .05 * Math.sin(time * 1.9 + this.phase) : 0;
      this.holder.position.y = this.y + hover + this.lift + (on ? Math.max(-.4, t.y) : 0); this.holder.rotation.x = this.wx * .55 + (on ? t.rx * .5 : 0); this.holder.rotation.z = this.wz * .55 + (on ? t.rz * .5 : 0);
      const fz = this.p.fz;
      if (this.m.spin && !fz) { this.m.spin.rotation.y += dt * (this.lift > .02 ? 3.5 : .8); this.m.spin.position.y = this.m.spinY - this.m.mid + .025 * Math.sin(time * 1.6 + this.phase); }
      if (this.m.wings && !fz) for (const w of this.m.wings) w.rotation.x = -w.userData.s * (.12 + (this.flap || .16) * Math.sin(time * (this.flap ? 22 : 2) + this.phase));
      const top = this.m.h + .3 + .03 * Math.sin(time * 2 + this.phase);
      for (const s of this.badges) { s.visible = showBadges; s.position.set(s.userData.x * Math.cos(cam.azN), top, -s.userData.x * Math.sin(cam.azN)); }
      if (this.p.bomb && Math.random() < dt * 14) burst(this.holder.position.x, this.holder.position.y + this.m.h, this.holder.position.z, 1, '#ff8a3d', { v: 1.6, life: .5 });
    }
    drop() { board.remove(this.holder); this.m.mats.forEach(m => m.dispose()); for (const s of this.badges) s.material.dispose(); pieces.delete(this.id); }
  }
  PV.proxy = new T.CylinderGeometry(.34, .36, 1, 8); PV.ghost = new T.MeshBasicMaterial();

  /* ---------- how each piece moves ---------- */
  const yawOf = (dx, dz) => Math.atan2(-dz, dx);
  const near = (from, to) => { let d = (to - from) % 6.28318; if (d > Math.PI) d -= 6.28318; if (d < -Math.PI) d += 6.28318; return from + d; };
  function face(p, dx, dz, dur) { const a = p.m.root.rotation.y, b = near(a, yawOf(dx, dz)); return tw(dur || .12, k => { p.m.root.rotation.y = a + (b - a) * k; }, E.out); }
  function unface(p, dur) { const r = p.m.root, a = r.rotation.y, b = near(a, p.yaw); return tw(dur || .3, k => { r.rotation.y = a + (b - a) * k; }, E.io).then(() => { r.rotation.y = p.yaw; }); }
  const squash = (p, s) => p.m.root.scale.set(1 + (1 - s) * .6, s, 1 + (1 - s) * .6);
  const at = (p, A, B, k) => { p.holder.position.x = lerp(A[0], B[0], k); p.holder.position.z = lerp(A[1], B[1], k); };
  const settle = (p, s) => tw(.5, k => squash(p, lerp(s, 1, k)), E.elastic);
  const vein = p => set.side[p.c].trail;

  const MOVE = {
    async pawn(p, A, B, hit, D) { // one springy hop per square
      const n = Math.max(1, Math.round(Math.max(Math.abs(B[0] - A[0]), Math.abs(B[1] - A[1])))); face(p, B[0] - A[0], B[1] - A[1]);
      await tw(.09, k => squash(p, 1 - .28 * k), E.out);
      for (let i = 0; i < n; i++) {
        const a = [lerp(A[0], B[0], i / n), lerp(A[1], B[1], i / n)], b = [lerp(A[0], B[0], (i + 1) / n), lerp(A[1], B[1], (i + 1) / n)]; Snd.play('hop');
        await tw(.24, (k, l) => { at(p, a, b, l); p.y = 1.5 * l * (1 - l) * (D.cap ? 2.4 : 1.5); squash(p, 1 + .22 * Math.sin(l * Math.PI)); p.m.rig.rotation.z = D.cap ? -6.283 * l : -.35 * Math.sin(l * 6.283); if (l > .8 && i === n - 1) hit(); }, E.lin);
        p.m.rig.rotation.z = 0; p.y = 0; ripple(b[0], b[1], .3, 1.6); puff(b[0], b[1], 6, 1.2); Snd.play('tap'); squash(p, .7);
      }
      settle(p, .7);
    },
    async knight(p, A, B, hit, D) { // crouch, huge leap, slam
      face(p, B[0] - A[0], B[1] - A[1], .16);
      await tw(.17, k => { squash(p, 1 - .36 * k); p.m.rig.rotation.z = .2 * k; }, E.out);
      Snd.play('whoosh'); puff(A[0], A[1], 9, 1.8); ripple(A[0], A[1], .5, 1.8); const H = 1.9 + D.len * .22, end = ribbon(p, vein(p), .1, .75, .22);
      await tw(.56, (k, l) => { at(p, A, B, l * l * (3 - 2 * l) * .35 + l * .65); const h = l < .55 ? E.out(l / .55) : 1 - E.in3((l - .55) / .45); p.y = H * h; squash(p, l < .2 ? .7 + 2.4 * l : 1.15); p.m.rig.rotation.z = D.cap ? .2 - 6.48 * E.io(clamp((l - .08) / .74, 0, 1)) : l < .5 ? .2 + .35 * Math.sin(l * Math.PI) : .55 - 1.0 * (l - .5); if (l > .93) hit(); }, E.lin);
      end(); p.y = 0; p.m.rig.rotation.z = 0; squash(p, .52); Snd.play('slam'); shake(.42); ripple(B[0], B[1], 1.5, 3.9); puff(B[0], B[1], 20, 3.6); burst(B[0], .1, B[1], 14, vein(p), { v: 4, flat: 1 }); settle(p, .52);
      await wait(.12);
    },
    async bishop(p, A, B, hit, D) { // pirouette along a weaving ribbon of light
      const dx = B[0] - A[0], dz = B[1] - A[1], L = Math.hypot(dx, dz) || 1, nx = -dz / L, nz = dx / L, end = ribbon(p, vein(p), .15, 1.05, .5); Snd.play('glide'); const y0 = p.m.root.rotation.y;
      await tw(.16, k => { p.y = .3 * k; squash(p, 1 + .12 * k); p.m.root.rotation.y = y0 + 1.2 * k * k; }, E.out);
      const dur = .34 + D.len * .055, amp = Math.min(.42, L * .12);
      await tw(dur, (k, l) => { const w = Math.sin(k * 6.283) * amp; p.holder.position.x = lerp(A[0], B[0], k) + nx * w; p.holder.position.z = lerp(A[1], B[1], k) + nz * w; p.m.root.rotation.y = y0 + 1.2 + k * 12.566; p.m.rig.rotation.x = .28 * Math.sin(l * Math.PI); if (Math.random() < .5) burst(p.holder.position.x, .5, p.holder.position.z, 1, vein(p), { v: .8, g: 1 }); if (L * (1 - k) < .55) hit(); }, E.io);
      p.m.rig.rotation.x = 0; await tw(.14, k => { p.y = .3 * (1 - k); squash(p, 1.12 - .24 * k); }, E.in); end();
      p.y = 0; ripple(B[0], B[1], .35, 2); Snd.play('tap'); settle(p, .88);
    },
    async rook(p, A, B, hit, D) { // leans back, then a freight train
      const dx = B[0] - A[0], dz = B[1] - A[1], L = Math.hypot(dx, dz) || 1; await face(p, dx, dz, .1); await tw(.16, k => { p.m.rig.rotation.z = .2 * k; p.holder.position.x = A[0] - dx / L * .13 * k; p.holder.position.z = A[1] - dz / L * .13 * k; }, E.out);
      Snd.play('grind'); let last = -1; const s = [A[0] - dx / L * .13, A[1] - dz / L * .13], e = [B[0] + dx / L * .14, B[1] + dz / L * .14];
      await tw(.2 + L * .052, k => { at(p, s, e, k); p.m.rig.rotation.z = .2 - .34 * k; const x = p.holder.position.x, z = p.holder.position.z, q = Math.floor(k * L * 1.8); if (q !== last) { last = q; ripple(x, z, .42, 1.3); shake(.09); } burst(x - dx / L * .3, .06, z - dz / L * .3, 2, '#ffd08a', { v: 2.2, dx: -dx / L * 2, dz: -dz / L * 2, life: .4 }); puff(x, z, 1, .6); if (L * (1 - k) < .62) hit(); }, E.in);
      Snd.play('thud'); shake(.3); ripple(B[0], B[1], .9, 2.8); puff(B[0], B[1], 10, 2.4); tw(.4, k => { at(p, e, B, k); p.m.rig.rotation.z = -.14 * (1 - k); }, E.elastic); await wait(.2);
    },
    async queen(p, A, B, hit, D) { // rises, vanishes into a streak, hangs in the air, drops
      const dx = B[0] - A[0], dz = B[1] - A[1], c = vein(p); Snd.play('royal'); const end = ribbon(p, c, -.05, 1.35, .42); 
      await tw(.24, k => { p.y = 1.05 * k; p.flash(.35 * k); squash(p, 1 + .14 * k); p.m.root.rotation.y += .1; }, E.out3); face(p, dx, dz, .1);
      await tw(.15 + D.len * .018, k => { at(p, A, B, k); p.m.rig.rotation.z = -.55 * Math.sin(k * Math.PI); burst(p.holder.position.x, p.y + .6, p.holder.position.z, 3, c, { v: 1.4, g: 2 }); }, E.io);
      await wait(.05); await tw(.13, k => { p.y = 1.05 * (1 - k); p.flash(.35 * (1 - k)); if (k > .75) hit(); }, E.in3); end();
      p.y = 0; p.flash(0); squash(p, .7); Snd.play('slam'); shake(.35); ripple(B[0], B[1], 1.05, 4.2); burst(B[0], .15, B[1], 26, c, { v: 5, flat: 1 }); flash(B[0], 1, B[1], c, 14, .4); settle(p, .7); await wait(.12);
    },
    async king(p, A, B, hit) { // unhurried, heavy, two steps
      const M = [lerp(A[0], B[0], .5), lerp(A[1], B[1], .5)]; face(p, B[0] - A[0], B[1] - A[1]);
      for (const [a, b, s] of [[A, M, 1], [M, B, -1]]) { await tw(.27, (k, l) => { at(p, a, b, k); p.y = .34 * Math.sin(l * Math.PI); p.m.rig.rotation.x = .17 * s * Math.sin(l * Math.PI); if (s < 0 && l > .7) hit(); }, E.io); p.y = 0; Snd.play('thud'); ripple(b[0], b[1], .6, 2.2); shake(.12); puff(b[0], b[1], 6, 1.4); }
      p.m.rig.rotation.x = 0; settle(p, .9);
    },
    async cannon(p, A, B, hit, D) {
      const dx = B[0] - A[0], dz = B[1] - A[1], L = Math.hypot(dx, dz) || 1; await face(p, dx, dz, .2);
      if (D.cap) {
        await tw(.18, k => { p.m.rig.rotation.z = .12 * k; }, E.out); Snd.play('cannon'); shake(.35); const mx = A[0] + dx / L * .45, mz = A[1] + dz / L * .45; flash(mx, 1, mz, '#ffb066', 40, .25); burst(mx, .85, mz, 24, '#ffb04d', { v: 4, dx: dx / L * 4, dz: dz / L * 4 }); puff(mx, mz, 8, 1.6);
        tw(.35, k => { p.m.rig.rotation.z = .4 * (1 - k); p.holder.position.x = A[0] - dx / L * .2 * (1 - k); p.holder.position.z = A[1] - dz / L * .2 * (1 - k); }, E.out3);
        const b = missile(.12, '#222222', .25);
        await tw(.22 + L * .04, k => { b.position.set(lerp(mx, B[0], k), .85 + 1.5 * 4 * k * (1 - k) * .6 - .4 * k, lerp(mz, B[1], k)); dust.add({ x: b.position.x, y: b.position.y, z: b.position.z, vx: 0, vy: .2, vz: 0, life: .5, s: .16, grow: 1.5, a: .4, c: col('#8a8078') }); }, E.lin);
        b.visible = false; explode(B[0], B[1], .9); hit(); await wait(.16);
      }
      Snd.play('grind'); await tw(.3 + L * .05, (k, l) => { at(p, A, B, k); p.y = .03 * Math.abs(Math.sin(l * L * 5)); p.m.rig.rotation.z = -.05 * Math.sin(l * 6.28); if (Math.random() < .4) puff(p.holder.position.x, p.holder.position.z, 1, .5); }, E.io); p.y = 0; ripple(B[0], B[1], .45, 2); Snd.play('tap');
    },
    async phantom(p, A, B, hit, D) { // melts through the floor
      Snd.play('blink'); await tw(.26, k => { p.y = -1.1 * k; p.dis(k * .85); p.m.root.rotation.y += .12; }, E.in); at(p, A, B, 1);
      for (let i = 0; i < 12; i++) { const k = i / 12; sparks.add({ x: lerp(A[0], B[0], k), y: .1, z: lerp(A[1], B[1], k), vx: 0, vy: rand(.4, 1.2), vz: 0, life: rand(.4, .9), s: .1, c: col(vein(p)) }); }
      hit(); await tw(.34, k => { p.y = -1.1 + 1.1 * k; p.dis(.85 * (1 - Math.min(1, k))); }, E.back); p.dis(0); ripple(B[0], B[1], .5, 2.2);
    },
    async golem(p, A, B, hit, D) { // rolls head over heels, square by square
      const n = Math.max(1, Math.round(Math.max(Math.abs(B[0] - A[0]), Math.abs(B[1] - A[1])))); await face(p, B[0] - A[0], B[1] - A[1], .14);
      for (let i = 0; i < n; i++) { const a = [lerp(A[0], B[0], i / n), lerp(A[1], B[1], i / n)], b = [lerp(A[0], B[0], (i + 1) / n), lerp(A[1], B[1], (i + 1) / n)]; await tw(.34, (k, l) => { at(p, a, b, l); p.m.rig.rotation.z = -6.283 * k; p.y = .28 * Math.abs(Math.sin(l * 6.283)); if (i === n - 1 && l > .7) hit(); }, E.io); p.m.rig.rotation.z = 0; p.y = 0; Snd.play('slam'); shake(.3); ripple(b[0], b[1], 1.1, 3); puff(b[0], b[1], 14, 2.6); }
      settle(p, .8);
    },
    async jester(p, A, B, hit, D) { // cartwheels, honking
      const n = 3; Snd.play('honk'); face(p, B[0] - A[0], B[1] - A[1]);
      for (let i = 0; i < n; i++) { const a = [lerp(A[0], B[0], i / n), lerp(A[1], B[1], i / n)], b = [lerp(A[0], B[0], (i + 1) / n), lerp(A[1], B[1], (i + 1) / n)]; await tw(.21, (k, l) => { at(p, a, b, l); p.y = (1.5 - i * .35) * 4 * l * (1 - l) * .7; p.m.rig.rotation.x = (i % 2 ? -1 : 1) * 6.283 * l; if (i === n - 1 && l > .8) hit(); }, E.lin); p.m.rig.rotation.x = 0; p.y = 0; squash(p, .6); ripple(b[0], b[1], .35, 1.7); Snd.play('hop'); for (let q = 0; q < 9; q++) burst(b[0], .3, b[1], 1, new T.Color().setHSL(Math.random(), .85, .6), { v: 4, s: 1.5 }); }
      settle(p, .6);
    },
    async drake(p, A, B, hit, D) { // takes off, circles in, dives
      face(p, B[0] - A[0], B[1] - A[1], .2); p.flap = 1; Snd.play('whoosh'); puff(A[0], A[1], 14, 3); await tw(.26, k => { p.y = 1.8 * k; p.m.rig.rotation.z = .45 * k; }, E.out); const end = ribbon(p, vein(p), .3, .6, .4);
      await tw(.32, k => { at(p, A, B, k * .8); p.y = 1.8 + .4 * Math.sin(k * 3.14); p.m.rig.rotation.x = .4 * Math.sin(k * 3.14); p.m.rig.rotation.z = lerp(.45, -.7, k); }, E.io); Snd.play('whoosh'); const M = [lerp(A[0], B[0], .8), lerp(A[1], B[1], .8)];
      await tw(.17, k => { at(p, M, B, k); p.y = 1.8 * (1 - k); p.m.rig.rotation.z = lerp(-.7, 0, k); if (k > .8) hit(); }, E.in); end(); p.flap = 0; p.y = 0; p.m.rig.rotation.set(0, 0, 0); Snd.play('thud'); shake(.28); ripple(B[0], B[1], .9, 3); if (D.cap) { fireball(B[0], .5, B[1], 1.1); burst(B[0], .4, B[1], 24, '#ff9a3d', { v: 5 }); } settle(p, .7);
    },
    async charge(p, A, B, hit, D) {
      const dx = B[0] - A[0], dz = B[1] - A[1], L = Math.hypot(dx, dz) || 1; await face(p, dx, dz, .1); await tw(.2, k => { p.m.rig.rotation.z = .35 * k; squash(p, 1 - .15 * k); }, E.out); const end = ribbon(p, '#ffd23f', .05, .8, .3); Snd.play('whoosh');
      await tw(.16 + L * .035, k => { at(p, A, B, k); p.m.rig.rotation.z = -.5; burst(p.holder.position.x, .1, p.holder.position.z, 3, '#ffd23f', { v: 2.5 }); ripple(p.holder.position.x, p.holder.position.z, .12, 1.2); if (L * (1 - k) < .6) hit(); }, E.in); end(); tw(.45, k => { p.m.rig.rotation.z = -.5 * (1 - k); }, E.elastic); Snd.play('thud'); shake(.3); ripple(B[0], B[1], .9, 2.8); puff(B[0], B[1], 10, 2.5); settle(p, .8);
    },
    async warp(p, A, B, hit) { // stepping off one edge and in through the other
      const s = B[0] > A[0] ? -1 : 1; Snd.play('blink'); await tw(.24, k => { p.holder.position.x = A[0] + s * 1.1 * k; p.dis(k); }, E.in); at(p, A, B, 1); await tw(.24, k => { p.holder.position.x = B[0] - s * 1.1 * (1 - k); p.dis(1 - k); if (k > .6) hit(); }, E.out); p.dis(0); ripple(B[0], B[1], .4, 2);
    },
  };
  const steps = (A, B) => Math.max(1, Math.round(Math.max(Math.abs(B[0] - A[0]), Math.abs(B[1] - A[1]))));
  const mix = (A, B, k) => [lerp(A[0], B[0], k), lerp(A[1], B[1], k)];
  Object.assign(MOVE, {
    async elephant(p, A, B, hit, D) { // rears up, leaps, and the whole table feels it
      const big = D.len > 1.3; await face(p, B[0] - A[0], B[1] - A[1], .18); await tw(.2, k => { p.m.rig.rotation.z = .3 * k; p.y = .12 * k; }, E.out); Snd.play('trumpet');
      await tw(big ? .46 : .3, (k, l) => { at(p, A, B, k); p.y = .12 * (1 - l) + (big ? 1.5 : .5) * 4 * l * (1 - l) * .8; p.m.rig.rotation.z = lerp(.3, -.16, k); if (l > .85) hit(); }, E.io);
      p.y = 0; p.m.rig.rotation.z = 0; Snd.play('slam'); Snd.play('boom'); shake(.6); ripple(B[0], B[1], 1.9, 4.6); puff(B[0], B[1], 26, 4.4); settle(p, .55); await wait(.08);
    },
    async frog(p, A, B, hit, D) { // deep squat, high arc, splat
      face(p, B[0] - A[0], B[1] - A[1]); await tw(.15, k => squash(p, 1 - .42 * k), E.out); Snd.play('croak'); const H = D.cap ? 1.9 : .6 + D.len * .45;
      await tw(.2 + D.len * .09, (k, l) => { at(p, A, B, l); p.y = 4 * H * l * (1 - l); squash(p, 1 + .35 * Math.sin(l * Math.PI)); p.m.rig.rotation.z = .5 - l; if (l > .5) hit(); }, E.lin);
      p.y = 0; p.m.rig.rotation.z = 0; squash(p, .42); Snd.play('splat'); ripple(B[0], B[1], .55, 2); puff(B[0], B[1], 9, 2); settle(p, .42);
    },
    async kangaroo(p, A, B, hit, D) { // builds up speed in short hops, then clears the piece in one bound
      const n = steps(A, B), run = Math.max(1, n - 2); face(p, B[0] - A[0], B[1] - A[1]);
      for (let i = 0; i < run; i++) { const a = mix(A, B, i / n), b = mix(A, B, (i + 1) / n); if (n < 3) break; Snd.play('hop'); await tw(.15, (k, l) => { at(p, a, b, l); p.y = 1.3 * l * (1 - l); p.m.rig.rotation.z = .25 - .5 * l; }, E.lin); ripple(b[0], b[1], .3, 1.4); puff(b[0], b[1], 3, 1); }
      const a = n < 3 ? A : mix(A, B, run / n); await tw(.09, k => squash(p, 1 - .35 * k), E.out); Snd.play('whoosh'); await tw(.42, (k, l) => { at(p, a, B, l); p.y = 4 * 1.9 * l * (1 - l); squash(p, 1.12); p.m.rig.rotation.z = .4 - .9 * l; if (l > .9) hit(); }, E.lin);
      p.y = 0; p.m.rig.rotation.z = 0; squash(p, .6); Snd.play('thud'); shake(.22); ripple(B[0], B[1], .9, 2.8); puff(B[0], B[1], 12, 2.6); settle(p, .6);
    },
    async archer(p, A, B, hit, D) {
      const dx = B[0] - A[0], dz = B[1] - A[1], L = Math.hypot(dx, dz) || 1;
      if (!D.shot) { await face(p, dx, dz, .12); Snd.play('hop'); await tw(.3, (k, l) => { at(p, A, B, k); p.y = .35 * Math.sin(l * Math.PI); p.m.rig.rotation.z = -.2 * Math.sin(l * 6.28); }, E.io); p.y = 0; p.m.rig.rotation.z = 0; ripple(B[0], B[1], .3, 1.6); Snd.play('tap'); return; }
      await face(p, dx, dz, .2); Snd.play('draw'); await tw(.34, k => { p.m.rig.rotation.z = .22 * k; p.m.root.scale.x = 1 - .12 * k; }, E.out); Snd.play('whoosh'); const a = missile(.05, '#6b4a26', 0); a.rotation.set(0, yawOf(dx, dz), 0); a.scale.set(.3, .028, .028);
      tw(.3, k => { p.m.rig.rotation.z = .22 * (1 - k) - .1 * Math.sin(k * 3.14); p.m.root.scale.x = .88 + .12 * k; }, E.elastic).then(() => { p.m.rig.rotation.z = 0; p.m.root.scale.x = 1; });
      await tw(.09 + L * .045, k => { a.position.set(lerp(A[0], B[0], k), .62 + .25 * Math.sin(k * 3.14), lerp(A[1], B[1], k)); sparks.add({ x: a.position.x, y: a.position.y, z: a.position.z, vx: 0, vy: 0, vz: 0, life: .25, s: .07, c: col(vein(p)) }); }, E.lin); a.visible = false; hit(); Snd.play('thud'); shake(.15); await wait(.2);
    },
    async lich(p, A, B, hit, D) { // drifts, half in this world
      const end = ribbon(p, vein(p), .1, .9, .6); face(p, B[0] - A[0], B[1] - A[1], .3); Snd.play('ghost'); await tw(.2, k => { p.y = .35 * k; p.dis(.35 * k); }, E.out);
      await tw(.42 + D.len * .05, (k, l) => { at(p, A, B, k); p.m.rig.rotation.x = .12 * Math.sin(l * 12); if (Math.random() < .7) dust.add({ x: p.holder.position.x + rand(-.2, .2), y: rand(.1, .9), z: p.holder.position.z + rand(-.2, .2), vx: 0, vy: .3, vz: 0, life: .7, s: .2, grow: 1.4, a: .3, c: col(set.side[p.c].b2) }); if (D.len * (1 - k) < .5) hit(); }, E.io);
      end(); await tw(.2, k => { p.y = .35 * (1 - k); p.dis(.35 * (1 - k)); }, E.in); p.dis(0); p.y = 0; p.m.rig.rotation.x = 0; ripple(B[0], B[1], .35, 2);
    },
    async magnet(p, A, B, hit, D) { // lurches forward as if yanked, then hums
      const dx = B[0] - A[0], dz = B[1] - A[1], L = Math.hypot(dx, dz) || 1; await face(p, dx, dz, .12); Snd.play('hum'); await tw(.22, k => { p.m.rig.rotation.z = -.32 * k; p.holder.position.x = A[0] + rand(-.02, .02); }, E.in);
      await tw(.13 + L * .035, k => { at(p, A, B, k); if (L * (1 - k) < .6) hit(); burst(p.holder.position.x, .9, p.holder.position.z, 1, '#cfe6ff', { v: 1.6, g: 0, life: .4 }); }, E.in3); Snd.play('clang'); shake(.28); ripple(B[0], B[1], .7, 2.4); tw(.45, k => { p.m.rig.rotation.z = -.32 * (1 - k); }, E.elastic);
      for (const [x, z] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) for (let i = 1; i < 9; i++) sparks.add({ x: B[0] + x * i * .35, y: .12, z: B[1] + z * i * .35, vx: -x * 2.4, vy: .2, vz: -z * 2.4, life: .4, s: .08, c: col('#cfe6ff') }); await wait(.12);
    },
    async serpent(p, A, B, hit, D) { // follows the actual zigzag
      const dx = B[0] - A[0], dz = B[1] - A[1], n = steps(A, B), alongX = Math.abs(dx) >= Math.abs(dz), sx = Math.sign(alongX ? dx : dz), side = alongX ? dz : dx; const w = n % 2 ? Math.sign(side) : (alongX ? A[1] : A[0]) > 2.9 ? -1 : 1;
      const pt = i => { const off = i % 2 ? w : 0; return alongX ? [A[0] + sx * i, A[1] + off] : [A[0] + off, A[1] + sx * i]; }; Snd.play('hiss');
      for (let i = 0; i < n; i++) { const a = pt(i), b = pt(i + 1); face(p, b[0] - a[0], b[1] - a[1], .1); await tw(.17, (k, l) => { at(p, a, b, l); p.m.rig.rotation.x = .2 * Math.sin(l * 6.28); p.m.rig.rotation.z = -.12; if (i === n - 1 && l > .55) hit(); }, E.lin); puff(b[0], b[1], 2, .8); }
      p.m.rig.rotation.set(0, 0, 0); if (D.cap) { Snd.play('chomp'); await tw(.12, k => { p.m.rig.rotation.z = -.5 * Math.sin(k * 3.14); }); p.m.rig.rotation.z = 0; } settle(p, .85); ripple(B[0], B[1], .3, 1.6);
    },
    async tank(p, A, B, hit, D) {
      const dx = B[0] - A[0], dz = B[1] - A[1], L = Math.hypot(dx, dz) || 1, ux = dx / L, uz = dz / L; await face(p, dx, dz, .25); Snd.play('engine');
      if (D.cap) { await wait(.12); Snd.play('cannon'); shake(.4); const mx = A[0] + ux * .6, mz = A[1] + uz * .6; flash(mx, .75, mz, '#ffb066', 30); burst(mx, .7, mz, 18, '#ffb04d', { v: 4, dx: ux * 5, dz: uz * 5 }); tw(.4, k => { p.holder.position.x = A[0] - ux * .22 * (1 - k); p.holder.position.z = A[1] - uz * .22 * (1 - k); p.m.rig.rotation.z = .13 * (1 - k); }, E.out3); const b = missile(.09, '#222', .4); await tw(.06 + L * .025, k => b.position.set(lerp(mx, B[0], k), .65, lerp(mz, B[1], k)), E.lin); b.visible = false; explode(B[0], B[1], .95); hit(); await wait(.32); }
      const from = [p.holder.position.x, p.holder.position.z]; await tw(.28 + L * .09, k => { at(p, from, B, k); p.y = .02 * Math.abs(Math.sin(time * 40)); p.m.rig.rotation.x = .02 * Math.sin(time * 33); if (Math.random() < .5) puff(p.holder.position.x - ux * .3, p.holder.position.z - uz * .3, 1, .7); ripple(p.holder.position.x, p.holder.position.z, .06, 1); }, E.io); p.y = 0; p.m.rig.rotation.set(0, 0, 0); hit(); tw(.35, k => { p.m.rig.rotation.z = -.09 * (1 - k); }, E.elastic); Snd.play('tap');
    },
    async unicorn(p, A, B, hit, D) { // one bound per leap, sparks all the way
      const gx = Math.round(Math.abs(B[0] - A[0])), gz = Math.round(Math.abs(B[1] - A[1])), g = (a, b) => b ? g(b, a % b) : a, n = Math.max(1, g(gx, gz)); await face(p, B[0] - A[0], B[1] - A[1], .14); const end = ribbon(p, vein(p), .5, 1.2, .5);
      for (let i = 0; i < n; i++) { const a = mix(A, B, i / n), b = mix(A, B, (i + 1) / n); Snd.play(i ? 'hop' : 'whoosh'); await tw(.33, (k, l) => { at(p, a, b, l); p.y = 4 * 1.25 * l * (1 - l); p.m.rig.rotation.z = .45 - .9 * l; burst(p.holder.position.x, p.y + .5, p.holder.position.z, 1, vein(p), { v: 1, g: 1 }); if (i === n - 1 && l > .85) hit(); }, E.lin); p.y = 0; Snd.play('tap'); ripple(b[0], b[1], .6, 2.1); puff(b[0], b[1], 7, 1.8); }
      end(); p.m.rig.rotation.z = 0; settle(p, .7); burst(B[0], .3, B[1], 16, vein(p), { v: 3.5 });
    },
    async bomber(p, A, B, hit, D) { // waddles with a lit fuse
      const n = steps(A, B) * 2; face(p, B[0] - A[0], B[1] - A[1]); Snd.play('fuse');
      for (let i = 0; i < n; i++) { const a = mix(A, B, i / n), b = mix(A, B, (i + 1) / n); await tw(.13, (k, l) => { at(p, a, b, l); p.y = .25 * Math.sin(l * Math.PI); p.m.rig.rotation.x = (i % 2 ? .28 : -.28) * Math.sin(l * Math.PI); burst(p.holder.position.x + .1, 1, p.holder.position.z, 1, '#ffb04d', { v: 1.6, life: .4 }); if (i === n - 1 && l > .6) hit(); }, E.lin); Snd.play('tap'); ripple(b[0], b[1], .25, 1.3); }
      p.y = 0; p.m.rig.rotation.x = 0; if (D.cap) await tw(.22, k => { p.flash(k); squash(p, 1 + .2 * k); }); else settle(p, .8); p.flash(0);
    },
    async wizard(p, A, B, hit, D) { // spins up, is suddenly somewhere else
      const c = vein(p); Snd.play('magic'); const y0 = p.m.root.rotation.y; const swirl = (X, up) => { for (let i = 0; i < 22; i++) { const a = i / 22 * 12.56; sparks.add({ x: X[0] + Math.cos(a) * .45, y: up ? i / 18 : 1.2 - i / 18, z: X[1] + Math.sin(a) * .45, vx: -Math.sin(a), vy: up ? 1.2 : -.4, vz: Math.cos(a), life: rand(.4, .8), s: .11, c: col(c) }); } };
      swirl(A, true); await tw(.26, k => { p.m.root.rotation.y = y0 + 9 * k; p.y = .5 * k; p.dis(k); p.m.root.scale.set(1 - .5 * k, 1 + .3 * k, 1 - .5 * k); }, E.in); at(p, A, B, 1); hit(); swirl(B, false); Snd.play('blink');
      await tw(.3, k => { p.m.root.rotation.y = y0 + 9 * (1 - k); p.y = .5 * (1 - k); p.dis(1 - Math.min(1, k)); p.m.root.scale.set(.5 + .5 * k, 1.3 - .3 * k, .5 + .5 * k); }, E.out); p.dis(0); p.y = 0; ripple(B[0], B[1], .55, 2.4); puff(B[0], B[1], 8, 1.8); settle(p, .85);
    },
    async reality(p, A, B, hit, D) { // skips like a broken film, then lands with the weight of the whole world
      Snd.play('royal'); await tw(.2, k => { p.y = .9 * k; p.m.root.rotation.y += .2; }, E.out); const n = 4;
      for (let i = 1; i <= n; i++) { const b = mix(A, B, i / n), j = i < n ? .35 : 0; p.dis(.55); await wait(.035); at(p, b, [b[0] + rand(-j, j), b[1] + rand(-j, j)], 1); p.y = .9 + rand(0, j * 2); p.m.root.scale.set(rand(.8, 1.2), rand(.8, 1.25), rand(.8, 1.2)); p.dis(.2); burst(p.holder.position.x, p.y + .7, p.holder.position.z, 9, vein(p), { v: 3, g: 0, life: .45 }); Snd.play('tick'); await wait(.05); }
      p.dis(0); p.m.root.scale.set(1, 1, 1); at(p, B, B, 1); await tw(.13, k => { p.y = .9 * (1 - k); if (k > .7) hit(); }, E.in3); p.y = 0; squash(p, .65); Snd.play('slam'); shake(.5); ripple(B[0], B[1], 1.4, 8); puff(B[0], B[1], 18, 3.4); settle(p, .65); await wait(.1);
    },
  });
  /* ---- third wave ---- */
  const hold = p => [p.holder.position.x, p.holder.position.z];
  const smoke = (X, n, c) => { for (let i = 0; i < n; i++) dust.add({ x: X[0] + rand(-.25, .25), y: rand(.1, 1.1), z: X[1] + rand(-.25, .25), vx: rand(-.9, .9), vy: rand(.1, .8), vz: rand(-.9, .9), life: rand(.45, .9), s: rand(.25, .45), grow: 1.6, a: .5, c: col(c || '#4a4650') }); };
  Object.assign(MOVE, {
    async ninja(p, A, B, hit, D) { // a cloud of smoke, a somersault out of it, a silent landing
      face(p, B[0] - A[0], B[1] - A[1], .1); await tw(.1, k => squash(p, 1 - .3 * k), E.out); Snd.play('poof'); smoke(A, 16); const end = ribbon(p, vein(p), .5, .75, .2);
      await tw(.3, (k, l) => { at(p, A, B, k); p.y = 4 * .95 * l * (1 - l); p.m.rig.rotation.z = -6.283 * l; squash(p, .8); if (l > .85) hit(); }, E.io); end(); p.y = 0; p.m.rig.rotation.z = 0; Snd.play('tap');
      if (D.cap) { Snd.play('draw'); beam(V3(B[0] - .55, .9, B[1] - .3), V3(B[0] + .55, .3, B[1] + .3), [[.012, '#ffffff', 1], [.04, '#dfe8ff', .5]], .22); } squash(p, .6); ripple(B[0], B[1], .2, 1.4); settle(p, .6);
    },
    async strike(p, A, B, hit) { // gone, a beat of nothing, three slashes
      face(p, B[0] - A[0], B[1] - A[1], .1); Snd.play('poof'); smoke(A, 26); await tw(.14, k => p.dis(k), E.out); at(p, A, B, 1); p.y = 1.3; await wait(.16);
      for (let i = 0; i < 3; i++) { const a = rand(0, 3.14), c = Math.cos(a) * .7, s = Math.sin(a) * .7; Snd.play('draw'); beam(V3(B[0] - c, .55 - s * .6, B[1] - c * .4), V3(B[0] + c, .55 + s * .6, B[1] + c * .4), [[.014, '#ffffff', 1], [.05, vein(p), .6]], .25); await wait(.07); }
      Snd.play('whoosh'); hit(); shake(.3); smoke(B, 12); await tw(.2, k => { p.dis(1 - k); p.y = 1.3 * (1 - k); p.m.root.rotation.y += .3; }, E.in); p.dis(0); p.y = 0; Snd.play('thud'); ripple(B[0], B[1], .6, 2.4); settle(p, .65);
    },
    async angel(p, A, B, hit, D) { // rises on a column of light, drifts over, touches down
      face(p, B[0] - A[0], B[1] - A[1], .3); p.flap = .5; Snd.play('choir'); beam(V3(A[0], 0, A[1]), V3(A[0], 7, A[1]), [[.1, '#fff6d8', .5], [.32, '#ffe9b0', .16]], .55); await tw(.26, k => { p.y = .95 * k; }, E.out); const end = ribbon(p, '#fff0c4', .2, .9, .7);
      await tw(.38 + D.len * .05, (k, l) => { at(p, A, B, k); p.y = .95 + .12 * Math.sin(l * 9); p.m.rig.rotation.z = -.22 * Math.sin(l * Math.PI); if (Math.random() < .4) dust.add({ x: p.holder.position.x + rand(-.3, .3), y: p.y + rand(.3, .9), z: p.holder.position.z + rand(-.3, .3), vx: rand(-.2, .2), vy: -.35, vz: rand(-.2, .2), life: 1.1, s: .09, grow: 1, a: .8, c: col('#ffffff') }); if (D.len * (1 - k) < .4) hit(); }, E.io);
      end(); await tw(.24, k => { p.y = .95 * (1 - k); }, E.io); p.y = 0; p.flap = 0; p.m.rig.rotation.z = 0; ripple(B[0], B[1], .35, 2.2); burst(B[0], .2, B[1], 14, '#fff0c4', { v: 2.4 }); settle(p, .92);
    },
    async goblin(p, A, B, hit, D) { // scurries in nervous zigzags, looking both ways
      const n = steps(A, B) * 3, dx = B[0] - A[0], dz = B[1] - A[1], L = Math.hypot(dx, dz) || 1; await face(p, dx, dz, .06); const y0 = p.m.root.rotation.y; await tw(.16, k => { p.m.root.rotation.y = y0 + Math.sin(k * 6.283) * .7; });
      for (let i = 0; i < n; i++) { const s = i % 2 ? 1 : -1, off = i < n - 1 ? .16 * s : 0, a = hold(p), b = mix(A, B, (i + 1) / n); b[0] -= dz / L * off; b[1] += dx / L * off; await tw(.085, (k, l) => { at(p, a, b, l); p.y = .16 * Math.sin(l * Math.PI); p.m.rig.rotation.x = .22 * s; p.m.rig.rotation.z = -.22; if (i === n - 1 && l > .4) hit(); }, E.lin); Snd.play('tick'); puff(b[0], b[1], 2, .8); }
      p.y = 0; p.m.rig.rotation.set(0, 0, 0); Snd.play('hop'); await tw(.2, (k, l) => { p.y = .9 * l * (1 - l); }, E.lin); p.y = 0; ripple(B[0], B[1], .25, 1.5); settle(p, .75);
    },
    async mason(p, A, B, hit, D) { // stomps along, a course of bricks popping up under every step
      const n = steps(A, B); await face(p, B[0] - A[0], B[1] - A[1], .15);
      for (let i = 0; i < n; i++) { const a = mix(A, B, i / n), b = mix(A, B, (i + 1) / n); await tw(.25, (k, l) => { at(p, a, b, k); p.y = .55 * Math.sin(l * Math.PI); p.m.rig.rotation.z = .16 * Math.sin(l * 6.283); if (i === n - 1 && l > .75) hit(); }, E.in); p.y = 0; Snd.play('grind'); Snd.play('thud'); shake(.2); ripple(b[0], b[1], .85, 2.4); puff(b[0], b[1], 8, 1.7); burst(b[0], .1, b[1], 5, set.dark, { v: 2.6 }); squash(p, .78); await tw(.09, k => squash(p, .78 + .22 * k), E.out); }
      p.m.rig.rotation.z = 0; if (D.cap) { Snd.play('clang'); await tw(.2, k => { p.m.rig.rotation.z = -.4 * Math.sin(k * Math.PI); }); p.m.rig.rotation.z = 0; } settle(p, .9);
    },
    async hound(p, A, B, hit, D) { // growl, two galloping bounds, all three heads at once
      const n = 2; await face(p, B[0] - A[0], B[1] - A[1], .12); Snd.play('growl'); await tw(.2, k => { p.m.rig.rotation.z = .14 * k; squash(p, 1 - .14 * k); p.m.rig.rotation.x = .03 * Math.sin(k * 60); }, E.out); p.m.rig.rotation.x = 0;
      for (let i = 0; i < n; i++) { const a = mix(A, B, i / n), b = mix(A, B, (i + 1) / n); Snd.play('whoosh'); await tw(.21, (k, l) => { at(p, a, b, l); p.y = 4 * .62 * l * (1 - l); p.m.rig.rotation.z = .38 - .8 * l; squash(p, 1.08); burst(p.holder.position.x, .12 + p.y, p.holder.position.z, 1, '#ff7a3a', { v: 1.2, life: .45 }); if (i === n - 1 && l > .75) hit(); }, E.lin); p.y = 0; Snd.play('thud'); ripple(b[0], b[1], .55, 2); puff(b[0], b[1], 7, 1.8); }
      p.m.rig.rotation.z = 0; Snd.play('bark'); if (D.cap) { Snd.play('chomp'); const y0 = p.m.root.rotation.y; await tw(.24, k => { p.m.root.rotation.y = y0 + Math.sin(k * 25) * .3 * (1 - k); }); } settle(p, .7);
    },
    async general(p, A, B, hit, D) { // a parade: quick march in place, then onward, stamp, salute
      const n = Math.max(2, steps(A, B) * 2); await face(p, B[0] - A[0], B[1] - A[1], .16); Snd.play('trumpet');
      for (let i = 0; i < n; i++) { const a = mix(A, B, i / n), b = mix(A, B, (i + 1) / n), s = i % 2 ? 1 : -1; await tw(.16, (k, l) => { at(p, a, b, l); p.y = (D.len > 2 ? .5 : .24) * Math.sin(l * Math.PI); p.m.rig.rotation.x = .09 * s * Math.sin(l * Math.PI); if (i === n - 1 && l > .6) hit(); }, E.io); p.y = 0; Snd.play('tap'); ripple(b[0], b[1], .35, 1.5); }
      p.m.rig.rotation.x = 0; Snd.play('thud'); shake(.18); ripple(B[0], B[1], .8, 2.8); puff(B[0], B[1], 7, 1.7); await tw(.18, k => { p.m.rig.rotation.z = .15 * Math.sin(k * Math.PI); }); p.m.rig.rotation.z = 0; settle(p, .88);
    },
    async pirate(p, A, B, hit, D) { // swings across on a rope that hangs from nowhere
      const dx = B[0] - A[0], dz = B[1] - A[1], L = Math.hypot(dx, dz) || 1, top = V3((A[0] + B[0]) / 2, 5.2, (A[1] + B[1]) / 2); await face(p, dx, dz, .12); Snd.play('whoosh'); await tw(.16, k => { p.y = 1.25 * k; p.m.rig.rotation.z = .4 * k; }, E.out); let last = 0;
      await tw(.42 + L * .03, (k, l) => { at(p, A, B, k); p.y = 1.25 - .85 * Math.sin(k * Math.PI) * Math.min(1, L / 2); p.m.rig.rotation.z = .4 - .95 * k; if (time - last > .03) { last = time; beam(V3(p.holder.position.x, p.y + 1.1, p.holder.position.z), top, [[.016, '#c9a26a', .9]], .06); } if (D.cap && L * (1 - k) < .7) hit(); }, E.io);
      Snd.play(D.cap ? 'clang' : 'hop'); await tw(.16, k => { p.y = 1.25 * (1 - k); p.m.rig.rotation.z = -.55 * (1 - k); if (k > .7) hit(); }, E.in); p.y = 0; p.m.rig.rotation.z = 0; Snd.play('thud'); shake(.16); ripple(B[0], B[1], .7, 2.3); puff(B[0], B[1], 8, 1.9); settle(p, .7);
    },
    async witch(p, A, B, hit, D) { // up, one loop-the-loop, down
      face(p, B[0] - A[0], B[1] - A[1], .14); Snd.play('cackle'); const end = ribbon(p, vein(p), .25, .5, .7), far = D.len > 1.6; await tw(.2, k => { p.y = .9 * k; p.m.rig.rotation.z = .3 * k; }, E.out);
      await tw(far ? .8 : .42, (k, l) => { at(p, A, B, l * l * (3 - 2 * l)); const w = far ? clamp((l - .2) / .6, 0, 1) : 0; p.y = .9 + (far ? .75 * (1 - Math.cos(w * 6.283)) : .2 * Math.sin(l * 3.14)); p.m.rig.rotation.z = .3 * (1 - l) + 6.283 * w; p.m.rig.rotation.x = far ? 0 : .3 * Math.sin(l * 6.283); burst(p.holder.position.x, p.y + .4, p.holder.position.z, 1, l % .2 < .1 ? '#b98cff' : vein(p), { v: .9, g: .6 }); if (l > .93) hit(); }, E.lin);
      end(); await tw(.17, k => { p.y = .9 * (1 - k); }, E.in); p.y = 0; p.m.rig.rotation.set(0, 0, 0); ripple(B[0], B[1], .45, 2.2); Snd.play('tap'); settle(p, .85);
    },
    async vampire(p, A, B, hit, D) { // bursts into bats, which put themselves back together
      const c = '#1a1016', bats = X => { for (let i = 0; i < 20; i++) { const a = i / 20 * 6.283; dust.add({ x: X[0] + Math.cos(a) * .15, y: rand(.3, 1.2), z: X[1] + Math.sin(a) * .15, vx: Math.cos(a) * rand(1, 2.6), vy: rand(.2, 1.8), vz: Math.sin(a) * rand(1, 2.6), life: rand(.35, .65), s: .13, grow: .8, a: .95, c: col(c) }); } };
      await tw(.14, k => { squash(p, 1 + .12 * k); p.y = .2 * k; }, E.out); Snd.play('bats'); bats(A); await tw(.13, k => p.dis(k), E.out); const nx = -(B[1] - A[1]) / D.len, nz = (B[0] - A[0]) / D.len;
      await tw(.34 + D.len * .03, (k, l) => { at(p, A, B, k); for (let i = 0; i < 3; i++) { const w = Math.sin(l * 13 + i * 2.1) * .42 * Math.sin(l * Math.PI + .2); dust.add({ x: p.holder.position.x + nx * w, y: .8 + .35 * Math.sin(l * 17 + i * 1.7), z: p.holder.position.z + nz * w, vx: rand(-.4, .4), vy: rand(-.2, .5), vz: rand(-.4, .4), life: .28, s: .17, grow: .7, a: .95, c: col(c) }); } if (l > .9) hit(); }, E.io);
      bats(B); await tw(.2, k => { p.dis(1 - k); p.y = .2 * (1 - k); squash(p, 1.12 - .12 * k); }, E.in); p.dis(0); p.y = 0; if (D.cap) { Snd.play('chomp'); burst(B[0], .8, B[1], 18, '#c2203a', { v: 3 }); } ripple(B[0], B[1], .4, 2); settle(p, .85);
    },
    async rhino(p, A, B, hit, D) { // paws the ground twice, then there is no stopping it
      const dx = B[0] - A[0], dz = B[1] - A[1], L = Math.hypot(dx, dz) || 1, ux = dx / L, uz = dz / L; await face(p, dx, dz, .14);
      if (L < 1.6 && !D.cap) { Snd.play('tap'); await tw(.3, (k, l) => { at(p, A, B, k); p.m.rig.rotation.x = .1 * Math.sin(l * 12); hit(); }, E.io); p.m.rig.rotation.x = 0; ripple(B[0], B[1], .4, 1.8); settle(p, .92); return; }
      for (let i = 0; i < 2; i++) { Snd.play('grind'); puff(A[0] - ux * .3, A[1] - uz * .3, 6, 1.8); await tw(.13, k => { p.m.rig.rotation.z = -.16 * Math.sin(k * Math.PI); p.holder.position.x = A[0] - ux * .1 * (i + k); p.holder.position.z = A[1] - uz * .1 * (i + k); }, E.io); }
      const a = hold(p), e = [B[0] + ux * .12, B[1] + uz * .12]; let last = -1; await tw(.2 + L * .055, (k, l) => { at(p, a, e, k); p.y = .07 * Math.abs(Math.sin(l * L * 4)); p.m.rig.rotation.z = -.2; const q = Math.floor(k * L * 2); if (q !== last) { last = q; Snd.play('tap'); shake(.13); ripple(p.holder.position.x, p.holder.position.z, .5, 1.6); } puff(p.holder.position.x - ux * .3, p.holder.position.z - uz * .3, 2, 1.1); if (L * (1 - k) < .6) hit(); }, E.in);
      p.y = 0; Snd.play('slam'); shake(.5); ripple(B[0], B[1], 1.3, 3.4); puff(B[0], B[1], 18, 3.2); tw(.4, k => { at(p, e, B, k); p.m.rig.rotation.z = -.2 * (1 - k); }, E.elastic); await wait(.22); p.m.rig.rotation.z = 0;
    },
    async spider(p, A, B, hit, D) { // up its own thread, along the ceiling, down on the target
      const thread = X => beam(V3(X[0], p.y + .7, X[1]), V3(X[0], 7, X[1]), [[.012, '#ffffff', .75]], .07); let last = 0; const spin = () => { if (time - last > .035) { last = time; thread(hold(p)); } };
      face(p, B[0] - A[0], B[1] - A[1], .2); Snd.play('hiss'); await tw(.26, k => { p.y = 2 * k; p.m.root.rotation.y += .08; spin(); }, E.io); await tw(.24, (k, l) => { at(p, A, B, k); p.y = 2 - .3 * Math.sin(l * Math.PI); p.m.rig.rotation.z = -.35 * Math.sin(l * 6.283); spin(); }, E.io);
      await tw(.2, k => { p.y = 2 * (1 - k); spin(); if (k > .8) hit(); }, E.in3); p.y = 0; p.m.rig.rotation.z = 0; Snd.play('thud'); if (D.cap) Snd.play('chomp'); shake(.16); ripple(B[0], B[1], .7, 2.6); puff(B[0], B[1], 6, 1.8); settle(p, .55);
    },
    async mimic(p, A, B, hit, D) { // a treasure chest hopping along, snapping its lid
      const n = 3; face(p, B[0] - A[0], B[1] - A[1], .14); for (let i = 0; i < n; i++) { const a = mix(A, B, i / n), b = mix(A, B, (i + 1) / n), big = i === n - 1; await tw(.06, k => squash(p, 1 - .3 * k), E.out); Snd.play('hop'); await tw(big ? .27 : .17, (k, l) => { at(p, a, b, l); p.y = 4 * (big ? 1.05 : .4) * l * (1 - l); squash(p, 1 + .2 * Math.sin(l * Math.PI)); p.m.rig.rotation.z = .25 - .5 * l; p.m.rig.rotation.x = (i % 2 ? .12 : -.12) * Math.sin(l * Math.PI); if (big && l > .85) hit(); }, E.lin); p.y = 0; Snd.play('chomp'); ripple(b[0], b[1], .35, 1.7); puff(b[0], b[1], 4, 1.2); }
      p.m.rig.rotation.set(0, 0, 0); if (D.cap) { for (let i = 0; i < 3; i++) { Snd.play('chomp'); await tw(.1, k => squash(p, 1 + .25 * Math.sin(k * Math.PI))); } burst(B[0], .6, B[1], 18, '#ffd23f', { v: 3 }); } settle(p, .65);
    },
    async slime(p, A, B, hit, D) { // pours itself forward, then the back half catches up
      const dx = B[0] - A[0], dz = B[1] - A[1]; await face(p, dx, dz, .12); Snd.play('squelch'); const M = mix(A, B, .5), R = p.m.root;
      await tw(.3, k => { at(p, A, M, k); R.scale.set(1 + .95 * k, 1 - .5 * k, 1 - .16 * k); if (k > .8) hit(); }, E.io); for (let i = 0; i < 5; i++) { const X = mix(A, B, rand(0, .5)); dust.add({ x: X[0], y: .1, z: X[1], vx: 0, vy: .1, vz: 0, life: .8, s: .22, grow: 1, a: .7, c: col(set.side[p.c].b2) }); }
      Snd.play('squelch'); await tw(.26, k => { at(p, M, B, k); R.scale.set(1.95 - .95 * k, .5 + .5 * k, .84 + .16 * k); }, E.in); Snd.play('splat'); ripple(B[0], B[1], .4, 1.6); tw(.7, k => { const w = .22 * Math.sin(k * 19) * (1 - k); R.scale.set(1 + w, 1 - w, 1 + w); }, E.lin).then(() => R.scale.set(1, 1, 1)); await wait(D.cap ? .3 : .16);
    },
    async hedgehog(p, A, B, hit, D) { // tucks in, becomes a wheel, unrolls
      const n = steps(A, B); await face(p, B[0] - A[0], B[1] - A[1], .1); await tw(.12, k => { squash(p, 1 - .18 * k); p.y = .12 * k; }, E.out); Snd.play('glide'); const end = ribbon(p, vein(p), .05, .6, .2);
      await tw(.26 + n * .1, (k, l) => { at(p, A, B, k); p.y = .12 + .5 * Math.sin(l * Math.PI); p.m.rig.rotation.z = -6.283 * (n + 1) * k; burst(p.holder.position.x, .05, p.holder.position.z, 1, '#ffd08a', { v: 1.6, life: .3 }); if (l > .85) hit(); }, E.io); end(); p.y = 0; p.m.rig.rotation.z = 0;
      for (let i = 0; i < 10; i++) { const a = i / 10 * 6.283; sparks.add({ x: B[0] + Math.cos(a) * .3, y: .5, z: B[1] + Math.sin(a) * .3, vx: Math.cos(a) * 2, vy: 1, vz: Math.sin(a) * 2, life: .25, s: .07, c: col(vein(p)) }); } Snd.play('tap'); ripple(B[0], B[1], .35, 1.8); settle(p, .7);
    },
    async gargoyle(p, A, B, hit, D) { // cracks loose, heaves itself through the air, lands as a boulder
      await face(p, B[0] - A[0], B[1] - A[1], .16); Snd.play('crack'); await tw(.2, k => { p.m.rig.rotation.x = .05 * Math.sin(k * 55); if (Math.random() < .5) puff(A[0], A[1], 1, .8); }, E.lin); p.m.rig.rotation.x = 0; p.flap = .8; Snd.play('whoosh'); puff(A[0], A[1], 10, 2.4);
      await tw(.34 + D.len * .06, (k, l) => { at(p, A, B, k); p.y = 1.5 * Math.pow(Math.sin(l * Math.PI), .8) + .1 * Math.sin(l * 22); p.m.rig.rotation.z = .25 - .5 * l; if (l > .88) hit(); }, E.io); p.flap = 0; p.y = 0; p.m.rig.rotation.z = 0; Snd.play('slam'); Snd.play('crack'); shake(.42); ripple(B[0], B[1], 1.2, 3); puff(B[0], B[1], 16, 2.8); burst(B[0], .15, B[1], 9, set.side[p.c].b2, { v: 3.2 }); settle(p, .7); await wait(.08);
    },
  });
  function styleOf(type, A, B) {
    const dx = Math.abs(A[0] - B[0]), dz = Math.abs(A[1] - B[1]), line = dx < .01 || dz < .01, diag = Math.abs(dx - dz) < .01;
    if (type === 'charge' || type === 'strike') return type; if (wrapOn && dx > 4.5) return 'warp';
    return { p: 'pawn', n: 'knight', b: diag ? 'bishop' : 'king', r: line ? 'rook' : 'king', q: 'queen', k: !line && !diag ? 'knight' : 'king', c: line ? 'rook' : 'knight', a: diag ? 'bishop' : 'knight', z: line || diag ? 'queen' : 'knight', x: 'cannon', g: 'phantom', o: 'golem', j: 'jester', d: 'drake', e: 'elephant', f: 'frog', h: 'kangaroo', i: 'archer', l: 'lich', m: 'magnet', s: 'serpent', t: 'tank', u: 'unicorn', v: 'bomber', w: 'wizard', y: 'reality' }[type] || type;
  }
  let wrapOn = false;

  async function kill(p, how, dir) {
    if (!p || p.dead) return; p.dead = true; pieces.delete(p.id); const x = p.holder.position.x, z = p.holder.position.z; const t = tiles[p.sq]; if (t && t.on === p) t.on = null;
    const gone = () => { board.remove(p.holder); p.m.mats.forEach(m => m.dispose()); p.ghosted = true; }; ghosts.push(p);
    if (how === 'fling') { // knocked clean off the table
      Snd.play('shatter'); shake(.2); burst(x, .6, z, 16, vein(p), { v: 5 }); shatter(p, dir, .7, 9); p.fly = true; const sp = rand(8, 11), h = rand(3, 4.4), w = rand(9, 15);
      await tw(1.05, (k, l) => { p.holder.position.x = x + dir[0] * sp * l; p.holder.position.z = z + dir[1] * sp * l; p.y = h * 4 * l * (1 - l) * .62 - 5 * l * l * l; p.m.rig.rotation.z = -w * l; p.m.rig.rotation.x = w * .4 * l; if (l > .75) p.dis((l - .75) * 4); }, E.lin); gone(); return;
    }
    if (how === 'dust') { Snd.play('poof'); await tw(rand(.7, 1.2), k => { p.dis(k); if (Math.random() < .6) dust.add({ x: x + rand(-.25, .25), y: rand(.1, p.m.h), z: z + rand(-.25, .25), vx: rand(.3, 1), vy: rand(.2, .8), vz: rand(-.4, .1), life: 1, s: .1, a: .6, c: col(set.side[p.c].base) }); }, E.lin); gone(); return; }
    if (how === 'fall') { p.fly = true; Snd.play('fall'); await tw(.7, k => { p.y = -3.4 * k; p.m.rig.rotation.z = 2.4 * k; p.m.rig.rotation.x = 1.2 * k; }, E.in); gone(); return; }
    if (how === 'wash') { p.fly = true; const w = rand(-1, 1); await tw(rand(.7, .95), (k, l) => { p.holder.position.z = z - 7.5 * k; p.holder.position.x = x + .4 * Math.sin(l * 7 + w); p.y = .3 * Math.sin(l * 9) - (l > .7 ? (l - .7) * 9 : 0); p.m.rig.rotation.x = -4 * k; p.m.rig.rotation.z = w * k * 2; if (l > .75) p.dis((l - .75) * 4); }, E.in); gone(); return; }
    if (how === 'beam') { p.fly = true; await tw(.75, k => { p.y = 4.4 * k; p.m.root.rotation.y += .22; p.m.root.scale.setScalar(1 - .75 * k); }, E.in); gone(); return; }
    if (how === 'sold') { Snd.play('coin'); await tw(.3, k => { p.y = .6 * k; p.m.root.scale.setScalar(1 - .95 * k); p.m.root.rotation.y += .3; }, E.in); burst(x, .8, z, 22, '#ffd23f', { v: 3.5, up: 2 }); gone(); return; }
    if (how === 'laser') { burst(x, .6, z, 40, '#ff5a3c', { v: 5 }); p.flash(1.5); shatter(p, dir, .6, 12); await tw(.32, k => { p.dis(k); p.y = .25 * k; }, E.in); gone(); return; }
    Snd.play('shatter'); shatter(p, dir, how === 'boom' ? 1.7 : how === 'meteor' ? 1.9 : 1, 32); burst(x, .5, z, 18, vein(p), { v: 4.5 }); gone();
  }
  const ghosts = [];
  const FLING = { rook: 1, charge: 1, golem: 1, elephant: 1, magnet: 1, rhino: 1 };

  async function actMove(f) {
    const p = pieces.get(f.id); if (!p) return; const A = [p.holder.position.x, p.holder.position.z], B = W(f.to), dx = B[0] - A[0], dz = B[1] - A[1], len = Math.hypot(dx, dz) || 1, dir = [dx / len, dz / len];
    const style = styleOf(f.type, A, B), victim = f.cap && pieces.get(f.cap.id); let done = false; const jobs = [];
    const hit = () => { if (done) return; done = true; if (victim) jobs.push(kill(victim, FLING[style] ? 'fling' : 'hit', dir)); }, shot = f.land === f.from;
    lift(p); await MOVE[style](p, A, B, hit, { len, cap: !!victim, shot }); hit(); land(p, f.land); at(p, A, shot ? A : B, 1); unface(p);  
    if (f.land !== f.to && !shot) { const L = W(f.land); Snd.play('blink'); await tw(.2, k => { p.m.root.scale.setScalar(1 - .95 * k); p.m.root.rotation.y += .3; }, E.in); at(p, B, L, 1); await tw(.34, k => { p.m.root.scale.setScalar(.05 + .95 * k); p.m.root.rotation.y += .1; }, E.back); ripple(L[0], L[1], .5, 2.2); }
  }
  function lift(p) { p.fly = true; p.liftGoal = 0; p.lift = 0; const t = tiles[p.sq]; if (t && t.on === p) t.on = null; }
  function land(p, sq) { p.sq = sq; p.fly = false; tiles[sq].on = p; }

  async function actSlide(f) {
    const p = pieces.get(f.id); if (!p) return; const A = [p.holder.position.x, p.holder.position.z], B = W(f.to); lift(p);
    if (f.how === 'castle') { Snd.play('whoosh'); await tw(.4, (k, l) => { at(p, A, B, k); p.y = 1.9 * Math.sin(l * Math.PI); p.m.rig.rotation.x = 6.283 * k; }, E.io); p.m.rig.rotation.x = 0; p.y = 0; Snd.play('thud'); ripple(B[0], B[1], .9, 2.8); shake(.2); settle(p, .7); }
    else if (f.how === 'blink') { Snd.play('blink'); await tw(.24, k => { p.dis(k); p.m.root.rotation.y += .25; }, E.in); at(p, A, B, 1); burst(B[0], .5, B[1], 26, vein(p), { v: 3.5, g: 0 }); await tw(.3, k => { p.dis(1 - k); p.m.root.rotation.y += .1; }, E.out); p.dis(0); ripple(B[0], B[1], .5, 2.2); unface(p); }
    else if (f.how === 'swap') { Snd.play('whoosh'); const s = f.from < f.to ? 1 : -1, nx = -(B[1] - A[1]) * .22 * s, nz = (B[0] - A[0]) * .22 * s, end = ribbon(p, vein(p), .2, .5, .35); await tw(.62, (k, l) => { at(p, A, B, k); const w = Math.sin(l * Math.PI); p.holder.position.x += nx * w * s; p.holder.position.z += nz * w * s; p.y = 1.5 * w; p.m.root.rotation.y += .12; }, E.io); end(); p.y = 0; Snd.play('tap'); ripple(B[0], B[1], .5, 2); unface(p); settle(p, .8); }
    else if (f.how === 'march') { await wait(Math.abs(B[0]) * .045); Snd.play('hop'); await tw(.26, (k, l) => { at(p, A, B, l); p.y = 1.6 * l * (1 - l); }, E.lin); p.y = 0; Snd.play('tap'); ripple(B[0], B[1], .4, 1.6); settle(p, .75); }
    else if (f.how === 'spin') { // carried off by the tornado
      Snd.play('wind'); const M = [(A[0] + B[0]) / 2, (A[1] + B[1]) / 2], a0 = rand(0, 6.28); await tw(1.15, (k, l) => { const r = 1.5 * Math.sin(l * Math.PI), a = a0 + l * 15; at(p, A, B, k); p.holder.position.x += Math.cos(a) * r; p.holder.position.z += Math.sin(a) * r; p.y = 3 * Math.sin(l * Math.PI); p.m.rig.rotation.z = Math.sin(l * 13) * .8 * Math.sin(l * Math.PI); p.m.root.rotation.y += .4; for (let i = 0; i < 2; i++) { const q = rand(0, 6.28), h = rand(0, 3), e = .3 + h * .4; dust.add({ x: M[0] + Math.cos(q) * e, y: h, z: M[1] + Math.sin(q) * e, vx: -Math.sin(q) * 4, vy: .8, vz: Math.cos(q) * 4, life: .5, s: .2, grow: 1.3, a: .3, c: col(set.light2) }); } }, E.io); p.y = 0; p.m.rig.rotation.z = 0; Snd.play('thud'); ripple(B[0], B[1], .9, 2.6); puff(B[0], B[1], 10, 2.4); settle(p, .6); }
    else if (f.how === 'fling') { Snd.play('spring'); await tw(.75, (k, l) => { at(p, A, B, l); p.y = 4 * 2.6 * l * (1 - l); p.m.rig.rotation.z = -12.566 * l; }, E.lin); p.y = 0; p.m.rig.rotation.z = 0; Snd.play('slam'); shake(.3); ripple(B[0], B[1], 1, 3); puff(B[0], B[1], 14, 2.8); settle(p, .5); }
    else if (f.how === 'belt') { await tw(.4, k => at(p, A, B, k), E.io); p.wvz += .5; }
    else if (f.how === 'mirror') { await wait((3.5 - Math.abs(A[0])) * .05 + rand(0, .1)); Snd.play('whoosh'); await tw(.7, (k, l) => { at(p, A, B, k); p.y = (.6 + Math.abs(A[0]) * .35) * Math.sin(l * Math.PI); p.m.rig.rotation.z = (A[0] < B[0] ? -1 : 1) * 6.283 * k; }, E.io); p.m.rig.rotation.z = 0; p.y = 0; ripple(B[0], B[1], .3, 1.4); }
    else if (f.how === 'tilt') { await wait(rand(0, .12)); await tw(.42, k => { at(p, A, B, k); p.wvz += (A[0] - B[0]) * 1.2; }, E.in); puff(B[0], B[1], 3, 1); if (Math.random() < .3) Snd.play('tap'); }
    else { await tw(.34, (k, l) => { at(p, A, B, k); p.y = .35 * Math.sin(l * Math.PI); }, E.out3); p.y = 0; p.wvz += (A[0] - B[0]) * 5; p.wvx += (B[1] - A[1]) * 5; puff(B[0], B[1], 4, 1); }
    land(p, f.to); at(p, A, B, 1); p.m.root.rotation.y = p.yaw;
  }

  async function actAbility(f) {
    const p = pieces.get(f.id), A = W(f.from), B = W(f.to); if (!p) return;
    const dx = B[0] - A[0], dz = B[1] - A[1], L = Math.hypot(dx, dz) || 1, dir = [dx / L, dz / L]; const top = p.m.h * .78;
    if (f.k === 'laser') {
      await face(p, dx, dz, .16); Snd.play('magic'); tw(.34, k => p.flash(.8 * k), E.in); await tw(.34, k => { p.m.rig.rotation.z = .3 * k; for (let i = 0; i < 2; i++) { const a = rand(0, 6.28); sparks.add({ x: A[0] + Math.cos(a) * .7, y: top + rand(-.4, .4), z: A[1] + Math.sin(a) * .7, vx: -Math.cos(a) * 3, vy: 0, vz: -Math.sin(a) * 3, life: .22, s: .09, c: col('#ff5a3c') }); } }, E.out);
      Snd.play('laser'); shake(.4); const h = top * .5 + .32; beam(V3(A[0] + dir[0] * .15, h, A[1] + dir[1] * .15), V3(B[0], h, B[1]), [[.035, '#ffffff', 1], [.09, '#ff6a3c', .7], [.2, '#ff3a1c', .28]], .42); flash(B[0], .9, B[1], '#ff5a3c', 40, .5); burst(B[0], .6, B[1], 30, '#ff8a5c', { v: 5, dx: dir[0] * 3, dz: dir[1] * 3 });
      tw(.4, k => { p.m.rig.rotation.z = .3 * (1 - k) - .1 * Math.sin(k * 3.1); p.flash(.8 * (1 - k)); }, E.out3).then(() => { p.m.rig.rotation.z = 0; p.flash(0); }); unface(p, .4); await wait(.12);
    } else if (f.k === 'shock') { await tw(.24, k => { p.y = .8 * k; squash(p, 1 + .15 * k); }, E.out); await tw(.1, k => { p.y = .8 * (1 - k); }, E.in); squash(p, .5); Snd.play('slam'); shake(.6); ripple(A[0], A[1], 1.9, 3.4); puff(A[0], A[1], 22, 4); settle(p, .5); }
    else if (f.k === 'freeze') { await face(p, dx, dz, .15); Snd.play('freeze'); for (let i = 0; i < 40; i++) { const k = i / 40; sparks.add({ x: lerp(A[0], B[0], k), y: .6 + rand(-.1, .1), z: lerp(A[1], B[1], k), vx: rand(-.3, .3), vy: rand(-.2, .5), vz: rand(-.3, .3), life: .3 + k * .5, s: .12, c: col('#9fe8ff') }); } flash(B[0], 1, B[1], '#9fe8ff', 20, .5); unface(p); await wait(.2); }
    else if (f.k === 'grenade') { face(p, dx, dz, .15); await tw(.16, k => { p.m.rig.rotation.z = .35 * k; }, E.out); Snd.play('whoosh'); tw(.2, k => { p.m.rig.rotation.z = .35 - .6 * k; }, E.out).then(() => tw(.3, k => { p.m.rig.rotation.z = -.25 * (1 - k); })); const b = missile(.12, '#2a2a2a', .5); await tw(.48, k => { b.position.set(lerp(A[0], B[0], k), top + 4 * 1.6 * k * (1 - k) - (top - .2) * k, lerp(A[1], B[1], k)); b.rotation.x += .3; burst(b.position.x, b.position.y, b.position.z, 1, '#ff9a3d', { v: .6 }); }, E.lin); b.visible = false; unface(p); }
    else if (f.k === 'convert') { Snd.play('magic'); for (let i = 0; i < 26; i++) { const k = i / 26; sparks.add({ x: lerp(A[0], B[0], k), y: .6 + Math.sin(k * 3.14) * .6, z: lerp(A[1], B[1], k), vx: 0, vy: rand(0, .6), vz: 0, life: .3 + k * .5, s: .13, c: col('#ff8fb8') }); } await wait(.3); }
    else if (f.k === 'shield') { Snd.play('shield'); await wait(.15); }
    else if (f.k === 'strike') { /* the move itself is the show */ }
    else if (f.k === 'revive') { face(p, dx, dz, .2); Snd.play('choir'); tw(.7, k => { p.y = .45 * Math.sin(k * Math.PI); }).then(() => { p.y = 0; }); await wait(.18); beam(V3(B[0], 0, B[1]), V3(B[0], 8, B[1]), [[.12, '#fffbe8', .7], [.4, '#ffe9b0', .22]], .8); flash(B[0], 1, B[1], '#ffe9b0', 24, .6); for (let i = 0; i < 24; i++) { const a = i / 24 * 12.56; sparks.add({ x: B[0] + Math.cos(a) * .4, y: i / 16, z: B[1] + Math.sin(a) * .4, vx: 0, vy: 1.3, vz: 0, life: rand(.5, .9), s: .1, c: col('#ffe9b0') }); } unface(p, .5); await wait(.32); }
    else if (f.k === 'mine') { await face(p, dx, dz, .14); Snd.play('hop'); tw(.3, k => { p.m.rig.rotation.z = -.35 * Math.sin(k * Math.PI); }); const b = missile(.12, '#2a2a2a', .3); await tw(.26, k => { b.position.set(lerp(A[0], B[0], k), .5 + 2.2 * k * (1 - k) - .4 * k, lerp(A[1], B[1], k)); }, E.lin); b.visible = false; Snd.play('tick'); puff(B[0], B[1], 4, 1); unface(p); }
    else if (f.k === 'build') { await face(p, dx, dz, .14); for (let i = 0; i < 3; i++) { Snd.play('clang'); await tw(.13, k => { p.m.rig.rotation.z = -.3 * Math.sin(k * Math.PI); }); burst(B[0], .1 + i * .25, B[1], 6, '#ffd08a', { v: 2 }); puff(B[0], B[1], 4, 1.2); } p.m.rig.rotation.z = 0; unface(p); }
    else if (f.k === 'flame') { await face(p, dx, dz, .16); Snd.play('growl'); await tw(.2, k => { p.m.rig.rotation.z = .3 * k; }, E.out); Snd.play('fire'); shake(.3); const ux = Math.round(dir[0]), uz = Math.round(dir[1]); flash(A[0] + ux, .8, A[1] + uz, '#ff8a3a', 40, .6);
      await tw(.42, k => { p.m.rig.rotation.z = .3 - .5 * Math.min(1, k * 3); for (let i = 0; i < 4; i++) sparks.add({ x: A[0] + ux * .4, y: .75, z: A[1] + uz * .4, vx: ux * rand(3, 6) + rand(-1, 1) * (uz ? 1 : .3), vy: rand(-1, .8), vz: uz * rand(3, 6) + rand(-1, 1) * (ux ? 1 : .3), life: rand(.25, .5), s: rand(.14, .3), c: col(['#ffd23f', '#ff8a3a', '#ff4a1c'][i % 3]) }); }, E.lin); fireball(A[0] + ux * 1.5, .5, A[1] + uz * 1.5, .9); tw(.25, k => { p.m.rig.rotation.z = -.2 * (1 - k); }).then(() => { p.m.rig.rotation.z = 0; }); unface(p, .4); }
    else if (f.k === 'rally') { Snd.play('trumpet'); await tw(.32, k => { p.y = .55 * Math.sin(k * Math.PI); squash(p, 1 + .1 * Math.sin(k * Math.PI)); }); p.y = 0; Snd.play('thud'); ripple(A[0], A[1], .9, 2.2); settle(p, .8); }
    else if (f.k === 'hook') { await face(p, dx, dz, .14); Snd.play('chain'); const a = V3(A[0], .6, A[1]), cs = [[.018, '#d8dde6', 1], [.05, '#8a93a3', .35]]; for (let i = 1; i <= 5; i++) { beam(a, V3(lerp(A[0], B[0], i / 5), .6, lerp(A[1], B[1], i / 5)), cs, i < 5 ? .06 : .4); await wait(.035); } Snd.play('clang'); burst(B[0], .6, B[1], 12, '#d8dde6', { v: 3 }); tw(.35, k => { p.m.rig.rotation.z = .3 * Math.sin(k * Math.PI); }).then(() => { p.m.rig.rotation.z = 0; }); await wait(.1); unface(p, .4); }
    else if (f.k === 'hex') { face(p, dx, dz, .15); Snd.play('cackle'); await tw(.2, k => { p.y = .4 * k; p.m.rig.rotation.z = .2 * k; }, E.out); for (let i = 0; i < 34; i++) { const k = i / 34, w = Math.sin(k * 19) * .18; sparks.add({ x: lerp(A[0], B[0], k) - dir[1] * w, y: .8 + Math.sin(k * 3.14) * .5, z: lerp(A[1], B[1], k) + dir[0] * w, vx: 0, vy: rand(-.1, .4), vz: 0, life: .25 + k * .5, s: .13, c: col(i % 2 ? '#8dff7a' : '#b98cff') }); } tw(.3, k => { p.y = .4 * (1 - k); p.m.rig.rotation.z = .2 - .5 * Math.sin(k * 3.14) * .6 - .2 * k; }).then(() => { p.y = 0; p.m.rig.rotation.z = 0; }); Snd.play('croak'); unface(p, .4); await wait(.2); }
    else { Snd.play('magic'); await wait(.1); }
  }

  async function actMorph(f) {
    const p = pieces.get(f.id); if (!p) return; const [x, z] = W(f.sq); Snd.play('magic'); const c = vein(p); flash(x, 1, z, c, 14, .6);
    for (let i = 0; i < 26; i++) { const a = i / 26 * 12.56; sparks.add({ x: x + Math.cos(a) * .5, y: i / 26 * 1.2, z: z + Math.sin(a) * .5, vx: -Math.sin(a) * 1.5, vy: 1.6, vz: Math.cos(a) * 1.5, life: rand(.4, .9), s: .1, c: col(c) }); }
    await tw(.3, k => { p.dis(k); p.y = .5 * k; p.m.root.rotation.y += .25; }, E.in); p.skin(f.piece.t, p.c); p.dis(1); p.update(f.piece);
    await tw(.38, k => { p.dis(1 - k); p.m.root.rotation.y = p.yaw + (1 - k) * 5; p.y = .5; }, E.out); p.dis(0); await tw(.1, k => { p.y = .5 * (1 - k); }, E.in); p.y = 0; ripple(x, z, .8, 2.8); puff(x, z, 9, 2); Snd.play('thud'); settle(p, .7);
  }
  async function actSpawn(f) {
    const p = new PV(f.piece, f.sq); pieces.set(p.id, p); const [x, z] = W(f.sq); p.fly = true; if (f.how === 'rise') { p.y = -1.5; Snd.play('grind'); for (let i = 0; i < 3; i++) puff(x, z, 6, 1.4 + i * .5, '#6b5a52'); await tw(.5, k => { p.y = -1.5 + 1.5 * k; p.m.rig.rotation.x = .12 * Math.sin(k * 25) * (1 - k); }, E.out); p.y = 0; p.m.rig.rotation.x = 0; land(p, f.sq); ripple(x, z, .5, 2); settle(p, .85); return; } p.dis(1); p.y = 5; await wait(rand(0, .14)); Snd.play('fall'); const end = ribbon(p, vein(p), 0, .8, .25);
    await tw(.42, k => { p.y = 5 * (1 - k); p.dis(Math.max(0, .9 - k * 1.4)); }, E.in); end(); p.dis(0); p.y = 0; land(p, f.sq); Snd.play('slam'); shake(.3); ripple(x, z, 1.1, 3.2); puff(x, z, 14, 3); settle(p, .5); await wait(.1);
  }
  async function actTurn(f) {
    const p = pieces.get(f.id); if (!p) return; const [x, z] = W(f.sq); p.fly = true; Snd.play('whoosh'); await tw(.3, k => { p.y = 1.3 * k; p.m.root.rotation.y += .35; p.flash(k); }, E.out); const r = p.m.root.rotation.y; p.skin(p.t, f.piece.c); p.m.root.rotation.y = r; p.update(f.piece); burst(x, 1.7, z, 26, vein(p), { v: 4 });
    await tw(.3, k => { p.y = 1.3 * (1 - k); p.m.root.rotation.y += .35 * (1 - k); p.flash(1 - k); }, E.in); p.flash(0); p.y = 0; land(p, f.sq); Snd.play('thud'); ripple(x, z, .8, 2.6); settle(p, .7); await unface(p, .2);
  }
  async function actBounce(f) {
    const p = pieces.get(f.id), v = pieces.get(f.vid); if (!p) return; const A = [p.holder.position.x, p.holder.position.z], B = W(f.to), C = [lerp(A[0], B[0], .82), lerp(A[1], B[1], .82)]; const sq = p.sq; lift(p); face(p, B[0] - A[0], B[1] - A[1]); Snd.play('whoosh');
    await tw(.26, k => { at(p, A, C, k); p.y = .4 * Math.sin(k * 3.14); p.m.rig.rotation.z = -.3 * k; }, E.in); Snd.play('clang'); shake(.35); burst(lerp(A[0], B[0], .9), .6, lerp(A[1], B[1], .9), 30, '#c9f6ff', { v: 5 }); if (v) { v.wvz += (A[0] - B[0]) * 3; v.wvx += (B[1] - A[1]) * 3; v.update(Object.assign({}, v.p, { sh: 0 })); }
    await tw(.45, (k, l) => { at(p, C, A, k); p.y = 1.1 * Math.sin(l * 3.14); p.m.rig.rotation.z = -.3 + 6.58 * k; }, E.out); p.m.rig.rotation.z = 0; p.y = 0; land(p, sq); ripple(A[0], A[1], .6, 2.2); Snd.play('thud'); settle(p, .7); unface(p);
  }

  // Runs of the same effect overlap in a quick cascade instead of queueing up.
  let run = 0;
  async function batch(list, st, hooks) {
    const my = run; for (let i = 0; i < list.length && my === run;) { let j = i; while (j < list.length && list[j].t === list[i].t && 'morph spawn stat turn'.includes(list[i].t)) j++; if (j === i) j = i + 1; const gap = Math.min(.13, 1.2 / (j - i)); await Promise.all(list.slice(i, j).map((g, n) => wait(n * gap + .001).then(() => act(g, st, hooks)))); i = j; }
  }
  async function act(f, st, hooks) {
    const my = run; switch (f.t) {
      case 'mv': return actMove(f);
      case 'slide': return actSlide(f);
      case 'seq': return Promise.all(f.list.map((x, i) => wait(i * .09).then(() => act(x, st, hooks))));
      case 'loot': { const [x, z] = W(f.sq); syncCrates(st); Snd.play('magic'); burst(x, .4, z, 26, '#ffcf6a', { v: 4, up: 2 }); puff(x, z, 10, 2); ripple(x, z, .5, 2); return wait(.1); }
      case 'bolt': { const [x, z] = W(f.sq); Snd.play('laser'); Snd.play('boom'); shake(.35); let a = V3(x + rand(-1, 1), 8, z + rand(-1, 1)); for (let i = 1; i <= 4; i++) { const b = i === 4 ? V3(x, .3, z) : V3(x + rand(-.7, .7), 8 - i * 2, z + rand(-.7, .7)); beam(a, b, [[.04, '#ffffff', 1], [.13, '#9fc4ff', .5]], .38); a = b; } flash(x, .6, z, '#cfe0ff', 20); burst(x, .4, z, 24, '#cfe0ff', { v: 5 }); ripple(x, z, 1, 2.8); return wait(.2); }
      case 'par': return Promise.all(f.list.map(x => act(x, st, hooks)));
      case 'bounce': return actBounce(f);
      case 'ab': return actAbility(f);
      case 'morph': return actMorph(f);
      case 'spawn': return actSpawn(f);
      case 'turn': return actTurn(f);
      case 'die': { const p = pieces.get(f.id); return kill(p, f.how); }
      case 'pop': { const p = pieces.get(f.id); if (p) { Snd.play('clang'); const h = p.holder.position; burst(h.x, .7, h.z, 22, '#c9f6ff', { v: 4 }); p.update(Object.assign({}, p.p, { sh: 0 })); } return; }
      case 'boom': { const [x, z] = W(f.sq); explode(x, z, 1.5); await Promise.all(f.list.map(x => act(x, st, hooks))); return wait(.25); }
      case 'stat': { const p = pieces.get(f.piece.id); if (!p) return; p.update(f.piece); if (f.piece.fz) Snd.play('freeze'); if (f.gift) { const h = p.holder.position; burst(h.x, .4, h.z, 16, '#ffd23f', { v: 3, up: 2, g: 3 }); Snd.play('shield'); await tw(.3, k => { p.y = .5 * Math.sin(k * 3.14); }, E.io); p.y = 0; ripple(h.x, h.z, .4, 1.8); } return; }
      case 'coins': { const [x, z] = W(f.sq); syncItems(st); Snd.play('coin'); burst(x, .7, z, 8 + f.n * 3, '#ffd23f', { v: 3, up: 2.5 }); return; }
      case 'item': {
        const [x, z] = W(f.sq); dropItem(f.sq); if (f.k === 'tramp') return; if (f.k === 'mine') { Snd.play('tick'); return wait(.15); }
        const c = { star: '#ffd23f', potion: '#c58bff', egg: '#f3e3c0', hatch: '#f3e3c0' }[f.k]; Snd.play(f.k === 'egg' ? 'splat' : f.k === 'hatch' ? 'crack' : 'magic'); burst(x, .4, z, 24, c, { v: 4, up: 1.5 }); puff(x, z, 9, 2); ripple(x, z, .5, 2); return wait(.1);
      }
      case 'wallfall': { if (hooks && hooks.wallfall) hooks.wallfall(); Snd.play('grind'); shake(.7); if (wall) { const m = wall; wall = null; for (let i = 0; i < 90; i++) { if (shardList.length >= SH) shardList.shift(); shardList.push({ p: V3(rand(-4, 4), rand(.05, .7), rand(-.06, .06)), v: V3(rand(-1.5, 1.5), rand(1, 5), rand(-5, 5)), q: new T.Quaternion().random(), ax: V3(rand(-1, 1), rand(-1, 1), rand(-1, 1)).normalize(), w: rand(5, 14), s: rand(.07, .17), t: 0, life: rand(1.3, 2.4), c: col(Math.random() < .5 ? set.light : set.frame) }); } Snd.play('boom'); for (let i = -4; i <= 4; i++) { puff(i, 0, 8, 3); ripple(i, 0, .8, 2.6); } board.remove(m); } return wait(.9); }
      case 'shot': { const p = pieces.get((tiles[f.from].on || {}).id), A = W(f.from), B = W(f.to), h = .75; for (let i = 0; i < 3; i++) { Snd.play('tick'); shake(.12); await wait(.24); } if (p) { face(p, B[0] - A[0], B[1] - A[1], .1).then(() => wait(.4)).then(() => unface(p)); } await wait(.12); Snd.play('laser'); beam(V3(A[0], h, A[1]), V3(B[0], h, B[1]), [[.025, '#ffffff', 1], [.07, '#ffd08a', .6]], .3); shake(.3); return wait(.05); }
      case 'holes': syncStones(st); Snd.play('boom'); shake(.5); return wait(.3);
      case 'flood': {
        const x = f.file - 3.5, m = borrow('wave', () => new T.Mesh(new T.CylinderGeometry(.62, .62, .98, 20, 1).rotateZ(Math.PI / 2), new T.MeshPhongMaterial({ color: '#4aa8c8', specular: '#ffffff', shininess: 120, transparent: true, opacity: .78, depthWrite: false }))); Snd.play('wave'); shake(.4);
        tw(1.1, k => { const z = 6.5 - 13 * k; m.position.set(x, .12, z); m.rotation.x -= .25; m.scale.set(1, 1 + .15 * Math.sin(k * 40), 1); for (let i = 0; i < 4; i++) sparks.add({ x: x + rand(-.5, .5), y: rand(.3, .8), z: z + rand(-.3, .5), vx: rand(-1, 1), vy: rand(1, 3), vz: rand(-1, 2), g: 8, life: .6, s: .08, c: col('#bfeaf5') }); ripple(x, z, .12, 1.3); }, E.lin).then(() => { m.visible = false; }); return wait(.35);
      }
      case 'web': { const A = W(f.from), B = W(f.sq); Snd.play('hiss'); for (let i = -1; i <= 1; i++) beam(V3(A[0], .4, A[1]), V3(B[0] + i * .22, .3 + Math.abs(i) * .35, B[1] - i * .22), [[.012, '#ffffff', .9]], .55); burst(B[0], .5, B[1], 14, '#ffffff', { v: 1.6, g: 2 }); return wait(.16); }
      case 'grid': { const x = f.file - 3.5, z = 3.5 - f.row; Snd.play('laser'); shake(.6); const cs = [[.04, '#ffffff', 1], [.12, '#ff6a3c', .7], [.3, '#ff3a1c', .25]]; beam(V3(x, .4, 4.6), V3(x, .4, -4.6), cs, .7); beam(V3(-4.6, .4, z), V3(4.6, .4, z), cs, .7); for (let i = 0; i < 8; i++) { burst(x, .3, i - 3.5, 4, '#ff8a5c', { v: 3 }); burst(i - 3.5, .3, z, 4, '#ff8a5c', { v: 3 }); } return wait(.12); }
      case 'erupt': { const [x, z] = W(f.sq); syncStones(st); tiles[f.sq].hole = true; Snd.play('boom'); shake(.8); fireball(x, .3, z, 1.6); for (let i = 0; i < 5; i++) { burst(x, .1, z, 22, '#ff8a3d', { v: 3, up: 8, s: 1.6, life: 1.3 }); await wait(.09); } return; }
      case 'ufo': {
        const [x, z] = W(f.sq), u = borrow('ufo', () => { const g = T.mergeGeometries([new T.SphereGeometry(.95, 28, 14).scale(1, .24, 1), new T.SphereGeometry(.42, 20, 12).translate(0, .2, 0)].concat(Array.from({ length: 8 }, (_, i) => new T.SphereGeometry(.07, 8, 6).translate(Math.cos(i * .785) * .8, -.09, Math.sin(i * .785) * .8)))); const q = new T.Mesh(g, new T.MeshStandardMaterial({ color: '#b9c4cc', roughness: .22, metalness: .5 })); q.castShadow = true; return q; });
        const c = borrow('cone', () => new T.Mesh(new T.CylinderGeometry(.3, .55, 1, 20, 1, true), new T.MeshBasicMaterial({ color: '#bff5d0', transparent: true, opacity: .25, blending: T.AdditiveBlending, depthWrite: false, side: T.DoubleSide }))); c.visible = false; Snd.play('ufo');
        await tw(.45, k => { u.position.set(x + 7 * (1 - k), 4.7 + 1.5 * (1 - k), z - 5 * (1 - k)); u.rotation.y += .15; u.rotation.z = .25 * (1 - k); }, E.out3); c.visible = true; c.position.set(x, 2.35, z); tw(.95, k => { u.rotation.y += .15; c.scale.set(1, 4.6, 1); c.material.opacity = .28 * Math.sin(k * 3.14); }, E.lin).then(() => { c.visible = false; return tw(.4, k => { u.position.set(x - 8 * k, 4.7 + 2 * k, z - 4 * k); u.rotation.z = .3 * k; }, E.in); }).then(() => { u.visible = false; }); return wait(.12);
      }
      case 'impact': {
        const [x, z] = W(f.sq);
        if (f.big) { Snd.play('fall'); const m = missile(1.3, '#2b1a14', .8); await tw(.75, k => { m.position.set(x + 5 * (1 - k), 13 * (1 - k) + .4, z - 4 * (1 - k)); m.rotation.x += .1; m.rotation.z += .06; burst(m.position.x, m.position.y, m.position.z, 5, '#ff8a3d', { v: 2.4, g: 0, life: .8, s: 2.4 }); }, E.in); m.visible = false; explode(x, z, 2.9); Snd.play('slam'); shake(1); ripple(x, z, 2.6, 8); await Promise.all(f.list.map(q => act(q, st, hooks))); syncStones(st); return wait(.3); }
        if (f.from !== undefined) { const [X, Z] = W(f.from), m = missile(.2, '#2b1a14', .9); Snd.play('whoosh'); await tw(.6, k => { m.position.set(lerp(X, x, k), .2 + 4 * 2.6 * k * (1 - k), lerp(Z, z, k)); m.rotation.x += .2; burst(m.position.x, m.position.y, m.position.z, 1, '#ff8a3d', { v: 1, g: 0, life: .5, s: 1.4 }); }, E.lin); m.visible = false; explode(x, z, .9); await Promise.all(f.list.map(q => act(q, st, hooks))); return; }
        Snd.play('fall'); const m = missile(.36, '#2b1a14', .8); await tw(.42, k => { m.position.set(x + 3.4 * (1 - k), 9 * (1 - k) + .2, z - 3 * (1 - k)); m.rotation.x += .2; burst(m.position.x, m.position.y, m.position.z, 2, '#ff8a3d', { v: 1.4, g: 0, life: .6, s: 1.6 }); }, E.in); m.visible = false;
        explode(x, z, 1.05); await Promise.all(f.list.map(q => act(q, st, hooks))); syncStones(st); const lo = tiles[f.sq].low; if (lo.material.uniforms.m.value === MARK.meteor) lo.visible = false; return wait(.08);
      }
      case 'tilt': { Snd.play('grind'); const a = board.rotation.z, b = -f.d * .2; if (f.d) { shake(.3); return tw(.4, k => { board.rotation.z = lerp(a, b, k); }, E.io); } Snd.play('thud'); shake(.35); return tw(.7, k => { board.rotation.z = lerp(a, 0, k); }, E.elastic); }
      case 'chaos': { shake(.5); if (hooks && hooks.chaos) await hooks.chaos(f); if (my !== run) return; if (!f.quick) for (const t of tiles) t.q.push({ at: rand(0, .3), v: rand(-2.4, -.6), rx: rand(-1.5, 1.5), rz: rand(-1.5, 1.5) }); if (!f.of || f.at === f.of - 1) syncEnv(st); else syncSoft(f, st); await batch(f.list, st, hooks); if (my !== run) return; if (hooks && hooks.chaosEnd) await hooks.chaosEnd(f); return; }
      default: if (hooks && hooks[f.t]) return hooks[f.t](f);
    }
  }
  async function play(fx, st, hooks) { const my = run; mark(null); for (const f of fx) { await act(f, st, hooks); if (my !== run) return; } sync(st); }
  // Jump straight to a position. Dropping the pending tweens freezes any animation in flight for good.
  function load(st) {
    run++; tweens.length = 0; ghosts.forEach(p => board.remove(p.holder)); ghosts.length = 0; for (const p of [...pieces.values()]) p.drop(); steppers.length = 0; for (const l of Object.values(pools)) for (const m of l) m.visible = false;
    for (const m of stones.values()) board.remove(m); stones.clear(); for (const m of crates.values()) board.remove(m); crates.clear(); for (const o of items.values()) board.remove(o.m); items.clear(); if (wall) { board.remove(wall); wall = null; } board.rotation.z = 0; mark(null); sync(st);
  }

  /* ---------- matching the 3D world to a game state ---------- */
  function syncStones(st) {
    const want = new Map(st.blocks.map(b => [b.sq, b]));
    for (const [sq, m] of stones) if (!want.has(sq) || want.get(sq).kind !== 1) { stones.delete(sq); tw(.4, k => { m.position.y = .42 - 1.2 * k; }, E.in).then(() => board.remove(m)); }
    for (let i = 0; i < 64; i++) { const b = want.get(i); tiles[i].hole = !!b && b.kind === 2; if (b && b.kind === 1 && !stones.has(i)) { const m = new T.Mesh(new T.RoundedBoxGeometry(.84, .84, .84, 3, .07), board.userData.frame); m.castShadow = m.receiveShadow = true; const [x, z] = W(i); m.position.set(x, 6, z); m.rotation.y = rand(-.12, .12); board.add(m); stones.set(i, m); const d = rand(0, .3); wait(d).then(() => tw(.35, k => { m.position.y = lerp(6, .42, k); }, E.in)).then(() => { Snd.play('thud'); shake(.25); ripple(x, z, 1, 2.6); puff(x, z, 12, 2.6); }); } }
  }
  const crates = new Map(); let crateMat = null;
  function syncCrates(st) {
    const want = new Set(st.crates || []);
    for (const [sq, m] of crates) if (!want.has(sq)) { crates.delete(sq); board.remove(m); }
    for (const sq of want) if (!crates.has(sq)) {
      if (!crateMat) { const cv = document.createElement('canvas'); cv.width = cv.height = 128; const x = cv.getContext('2d'); x.fillStyle = '#c98a3c'; x.fillRect(0, 0, 128, 128); x.strokeStyle = '#7d4d18'; x.lineWidth = 14; x.strokeRect(7, 7, 114, 114); x.fillStyle = '#fff3d6'; x.font = '800 78px Unbounded, sans-serif'; x.textAlign = 'center'; x.textBaseline = 'middle'; x.fillText('?', 64, 70); const t = new T.CanvasTexture(cv); t.colorSpace = T.SRGBColorSpace; crateMat = new T.MeshLambertMaterial({ map: t }); }
      const m = new T.Mesh(new T.BoxGeometry(.5, .5, .5), crateMat); m.castShadow = true; const [x, z] = W(sq); m.position.set(x, 5, z); m.rotation.y = rand(-.4, .4); board.add(m); crates.set(sq, m); wait(rand(0, .25)).then(() => tw(.4, k => { m.position.y = lerp(5, .25, k); }, E.in)).then(() => { Snd.play('tap'); ripple(x, z, .6, 2); puff(x, z, 8, 2); });
    }
  }
  /* Coins, stars, mines and other things to step on. */
  const items = new Map(), GEO = {}; let wall = null;
  const plainMat = (c, o) => new T.MeshStandardMaterial(Object.assign({ color: c, roughness: .35 }, o));
  function itemModel(it) {
    const g = new T.Group(), add = (key, make, mat, y) => { const m = new T.Mesh(GEO[key] = GEO[key] || make(), GEO[key + mat[0]] = GEO[key + mat[0]] || plainMat(...mat)); m.castShadow = true; m.position.y = y; g.add(m); return m; };
    if (it.k === 'coin') { for (let i = 0; i < it.v; i++) { const c = add('coin', () => new T.CylinderGeometry(.2, .2, .05, 24).rotateX(Math.PI / 2), ['#ffc42e', { roughness: .25, metalness: .4 }], .3); c.position.x = (i - (it.v - 1) / 2) * .16; c.position.y += i % 2 * .1; c.rotation.x = -.75; } }
    else if (it.k === 'star') add('star', () => Pieces.star(.27, .08), ['#ffcf3a', { roughness: .25, metalness: .3 }], .32).rotation.x = -1.05;
    else if (it.k === 'mine') { add('mine', () => new T.SphereGeometry(.17, 18, 12).scale(1, .7, 1), ['#2f3238', { roughness: .4 }], .1); add('horn', () => T.mergeGeometries(Array.from({ length: 6 }, (_, i) => new T.CylinderGeometry(.02, .028, .1, 6).rotateZ(-1).translate(.17, .07, 0).rotateY(i * 1.047)).concat(new T.SphereGeometry(.045, 10, 8).translate(0, .13, 0))), ['#e2402f', {}], .1); }
    else if (it.k === 'tramp') { add('rim', () => new T.TorusGeometry(.35, .05, 8, 28).rotateX(Math.PI / 2), ['#e8503f', {}], .13); add('mat', () => new T.CylinderGeometry(.33, .33, .02, 28), ['#2b3a55', { roughness: .8 }], .13); }
    else if (it.k === 'potion') { add('flask', () => new T.LatheGeometry([[0, 0], [.15, 0], [.18, .06], [.16, .16], [.06, .26], [.055, .36], [.08, .38], [0, .38]].map(p => new T.Vector2(...p)), 20), ['#a45be0', { roughness: .12 }], .04); add('cork', () => new T.CylinderGeometry(.05, .045, .08, 10), ['#a87844', { roughness: .9 }], .45); }
    else if (it.k === 'egg') { const m = add('egg', () => new T.LatheGeometry(Array.from({ length: 14 }, (_, i) => { const a = i / 13 * Math.PI; return new T.Vector2(Math.sin(a) * (.19 + .035 * Math.cos(a)), .27 - Math.cos(a) * .27); }), 22), [set.side[it.c].base, { roughness: .3 }], .02); m.rotation.z = .08; }
    return g;
  }
  function dropItem(sq) { const o = items.get(sq); if (o) { items.delete(sq); board.remove(o.m); } }
  function syncItems(st) {
    const want = new Map((st.items || []).map(i => [i.sq, i])); for (const [sq, o] of items) if (!want.has(sq) || want.get(sq).k !== o.k) dropItem(sq);
    for (const [sq, it] of want) if (!items.has(sq)) { const m = itemModel(it), [x, z] = W(sq), o = { m, k: it.k, spin: 'coin star potion'.includes(it.k) }; m.position.set(x, 4, z); board.add(m); items.set(sq, o); wait(rand(0, .3)).then(() => tw(.38, k => { m.position.y = 4 * (1 - k); }, E.in)).then(() => { m.position.y = 0; Snd.play('tap'); ripple(x, z, .35, 1.6); }); }
  }
  function syncWall(st) {
    if (!(st.wall > 0)) { if (wall) { board.remove(wall); wall = null; } return; } if (wall) return;
    const g = []; for (let r = 0; r < 3; r++) for (let i = 0; i < (r % 2 ? 9 : 8); i++) { const end = r % 2 && (i === 0 || i === 8), w = end ? .47 : .97; g.push(new T.RoundedBoxGeometry(w, .2, .2, 2, .03).translate(r % 2 ? i === 0 ? -3.76 : i === 8 ? 3.76 : i - 4 : i - 3.5, .11 + r * .215, 0)); }
    wall = new T.Mesh(T.mergeGeometries(g), board.userData.wallMat = board.userData.wallMat || plainMat('#fff', { roughness: .7 })); wall.material.color.set(set.light2).lerp(col(set.frame), .35); wall.castShadow = wall.receiveShadow = true; board.add(wall); const m = wall; m.position.y = 5; tw(.5, k => { m.position.y = 5 * (1 - k); }, E.in).then(() => { Snd.play('slam'); shake(.4); for (let i = -4; i <= 4; i += 2) ripple(i, 0, .6, 2.4); });
  }
  let disco = false, sway = 0, swayGoal = 0, beat = 0;
  function stepExtras(dt) {
    for (const o of items.values()) if (o.spin) { o.m.rotation.y += dt * 1.8; }
    sway += (swayGoal - sway) * Math.min(1, dt * 1.5);
    if (disco && (beat -= dt) <= 0) { beat = .42; const h = Math.random(); tiles.forEach((t, i) => tileMesh.setColorAt(i, new T.Color().setHSL((h + ((i * 7) % 5) * .2) % 1, .42, t.light ? .74 : .46))); tileMesh.instanceColor.needsUpdate = true; }
  }
  function setDisco(on) { if (disco === on) return; disco = on; beat = 0; if (!on) { tiles.forEach((t, i) => tileMesh.setColorAt(i, col(t.light ? set.light : set.dark))); tileMesh.instanceColor.needsUpdate = true; } }
  // During a rapid run of events the final state is not true yet, so only the parts that can be shown early are.
  function syncSoft(f, st) { if ('minefield eggs stars tramps potions crates walls'.split(' ').includes(f.id)) { syncItems(st); syncCrates(st); syncStones(st); } }
  let lowMarks = {};
  function syncEnv(st) {
    syncStones(st); syncCrates(st); syncItems(st); syncWall(st); setDisco(!!st.f.disco); swayGoal = st.f.dizzy ? 1 : 0; wrapOn = !!st.f.wrap; darkGoal = st.f.dark ? 1 : 0; bigGoal = st.f.big ? .55 : 0; lowMarks = {};
    if (st.last) { lowMarks[st.last.from] = [MARK.last, '#ffd23f']; lowMarks[st.last.to] = [MARK.last, '#ffd23f']; }
    const belt = st.rules.find(r => r.id === 'conveyor'); if (belt) for (let f = 0; f < 8; f++) lowMarks[belt.row * 8 + f] = [MARK.belt, '#ffe2a6'];
    if (st.f.hill) for (const s of Rules.HILL) lowMarks[s] = [MARK.hover, '#7dffcf'];
    for (const m of st.meteors) lowMarks[m.sq] = [MARK.meteor, '#ff2a10', 1 - (m.left - 1) / 3];
    if (st.portal) { lowMarks[st.portal.a] = [MARK.portal, '#8f7bff']; lowMarks[st.portal.b] = [MARK.portal, '#8f7bff']; }
    const danger = st.result ? st.result.reason === 'checkmate' ? 1 - st.result.winner : -1 : Rules.inCheck(st, st.turn) ? st.turn : -1; if (danger >= 0) lowMarks[Rules.kingSq(st, danger)] = [MARK.check, '#ff2f2f'];
    for (let i = 0; i < 64; i++) setMark(tiles[i].low, lowMarks[i]);
  }
  function setMark(mesh, m) { mesh.visible = !!m; if (m) { const u = mesh.material.uniforms; u.m.value = m[0]; u.c.value.set(m[1]); u.k.value = m[2] || 0; } }
  function sync(st) {
    const seen = new Set(); for (const t of tiles) t.on = null;
    for (let i = 0; i < 64; i++) { const q = st.b[i]; if (!q) continue; seen.add(q.id); let p = pieces.get(q.id); if (!p) { p = new PV(q, i); pieces.set(q.id, p); } if (p.t !== q.t || p.c !== q.c) p.skin(q.t, q.c); p.sq !== i || Math.abs(p.holder.position.x - W(i)[0]) + Math.abs(p.holder.position.z - W(i)[1]) > .001 ? p.place(i) : 0; p.y = 0; p.fly = false; p.dis(0); p.flash(0); tiles[i].on = p; p.update(q); }
    for (const p of [...pieces.values()]) if (!seen.has(p.id)) p.drop();
    board.rotation.z = 0; syncEnv(st);
  }
  function mark(m) { // m: { sel, list: [[sq, kind, color]], hover }
    for (const t of tiles) { t.raise = 0; setMark(t.top, null); } for (const p of pieces.values()) p.liftGoal = 0; if (!m) return;
    if (m.sel >= 0) { setMark(tiles[m.sel].top, [MARK.selected, m.color || '#ffd23f']); tiles[m.sel].raise = .1; if (tiles[m.sel].on && !m.still) tiles[m.sel].on.liftGoal = .14; }
    for (const [sq, kind, c] of m.list || []) { setMark(tiles[sq].top, [MARK[kind], c]); if (kind !== 'threat') tiles[sq].raise = .07; }
    if (m.hover >= 0 && !tiles[m.hover].top.visible) setMark(tiles[m.hover].top, [MARK.hover, '#ffffff']);
  }

  /* ---------- camera ---------- */
  const cam = { az: .5, el: .72, zoom: 1, azG: .5, elG: .72, zoomG: 1, azN: 0, trauma: 0, menu: true, side: 0, pad: { l: 0, r: 0, t: 0, b: 0 }, padC: { l: 0, r: 0, t: 0, b: 0 } };
  const shake = k => { cam.trauma = Math.min(1, cam.trauma + k * (shakeOn ? 1 : 0)); };
  let shakeOn = !matchMedia('(prefers-reduced-motion: reduce)').matches;
  function stepCamera(dt) {
    const s = Math.min(1, dt * 5); if (cam.menu) { cam.azG += dt * .07; }
    cam.az += (cam.azG - cam.az) * s; cam.el += (cam.elG - cam.el) * s; cam.zoom += (cam.zoomG - cam.zoom) * s; for (const k in cam.pad) cam.padC[k] += (cam.pad[k] - cam.padC[k]) * s;
    const w = innerWidth, h = innerHeight, p = cam.padC, fw = Math.max(200, w - p.l - p.r), fh = Math.max(200, h - p.t - p.b), tan = Math.tan(camera.fov * Math.PI / 360);
    // Distance that fits the board into whatever the panels leave free.
    const needH = (4.65 * Math.sin(cam.el) + .55) / (tan * fh / h) + 1.6 * Math.cos(cam.el), needW = 4.75 / (tan * fw / h) + 3.6 * Math.cos(cam.el), d = Math.max(needH, needW) * cam.zoom;
    cam.trauma = Math.max(0, cam.trauma - dt * 1.7); const q = cam.trauma * cam.trauma * .34, n = i => Math.sin(time * (31 + i * 7) + i * 13) * q;
    camera.position.set(Math.sin(cam.az) * Math.cos(cam.el) * d + n(1), Math.sin(cam.el) * d + n(2), Math.cos(cam.az) * Math.cos(cam.el) * d + n(3)); camera.lookAt(n(4) * .5, .1 + n(5) * .5, n(6) * .5); camera.rotateZ(n(7) * .06 + sway * .07 * Math.sin(time * .9)); cam.azN = cam.az;
    camera.aspect = w / h; camera.setViewOffset(w, h, (p.r - p.l) / 2, (p.b - p.t) / 2, w, h);
  }
  function setSide(c, menu) { cam.side = c; cam.menu = !!menu; if (menu) { cam.elG = .5; cam.azG = cam.az; cam.zoomG = .92; } else { cam.azG = near(cam.az, c ? Math.PI : 0); cam.elG = 1.0; cam.zoomG = 1; } }

  /* ---------- input ---------- */
  const ray = new T.Raycaster(), mouse = new T.Vector2(); let onDown, onUp, onHover, ownPiece = () => false;
  function hitTest(ev) {
    const r = canvas.getBoundingClientRect(); mouse.set((ev.clientX - r.left) / r.width * 2 - 1, -(ev.clientY - r.top) / r.height * 2 + 1); ray.setFromCamera(mouse, camera);
    let pc = -1, tl = -1; const a = ray.intersectObjects([...pieces.values()].map(p => p.hit), false)[0]; if (a) pc = a.object.userData.pv.sq; const b = ray.intersectObject(tileMesh, false)[0]; if (b) tl = b.instanceId; return { piece: pc, tile: tl };
  }
  function bindInput() {
    const pts = new Map(); let drag = null, pinch = 0;
    canvas.addEventListener('contextmenu', e => e.preventDefault());
    canvas.addEventListener('pointerdown', e => {
      canvas.setPointerCapture(e.pointerId); pts.set(e.pointerId, [e.clientX, e.clientY]); if (pts.size === 2) { const v = [...pts.values()]; pinch = Math.hypot(v[0][0] - v[1][0], v[0][1] - v[1][1]); drag = null; return; }
      if (cam.menu) return; const h = hitTest(e), own = e.button === 0 && ownPiece(h); drag = { x: e.clientX, y: e.clientY, moved: false, own, btn: e.button }; if (own) onDown && onDown(h);
    });
    canvas.addEventListener('pointermove', e => {
      if (pts.has(e.pointerId)) pts.set(e.pointerId, [e.clientX, e.clientY]);
      if (pts.size === 2 && pinch) { const v = [...pts.values()], d = Math.hypot(v[0][0] - v[1][0], v[0][1] - v[1][1]); cam.zoomG = clamp(cam.zoomG * pinch / d, .5, 1.5); pinch = d; return; }
      if (drag) { const dx = e.clientX - drag.x, dy = e.clientY - drag.y; if (!drag.moved && Math.hypot(dx, dy) > 7) drag.moved = true; if (drag.moved && !drag.own) { cam.azG -= dx * .006; cam.elG = clamp(cam.elG + dy * .005, .25, 1.5); drag.x = e.clientX; drag.y = e.clientY; return; } }
      if (!cam.menu && e.pointerType === 'mouse' || drag && drag.own) onHover && onHover(hitTest(e));
    });
    const up = e => { pts.delete(e.pointerId); if (pts.size < 2) pinch = 0; if (!drag) return; const d = drag; drag = null; if (e.type === 'pointercancel' || cam.menu || d.btn !== 0) return; const h = hitTest(e); if (d.own) { if (d.moved) onUp && onUp(h, true); } else if (!d.moved) onUp && onUp(h, false); };
    canvas.addEventListener('pointerup', up); canvas.addEventListener('pointercancel', up);
    canvas.addEventListener('wheel', e => { if (cam.menu) return; e.preventDefault(); cam.zoomG = clamp(cam.zoomG * Math.exp(e.deltaY * .0009), .5, 1.5); }, { passive: false });
  }

  /* ---------- scene ---------- */
  let dark = 0, darkGoal = 0, bigGoal = 0;
  function makeEnv() {
    const s = new T.Scene(), box = (c, i, x, y, z, w, h, d) => { const m = new T.Mesh(new T.BoxGeometry(w, h, d), new T.MeshBasicMaterial({ color: col(c).clone().multiplyScalar(i) })); m.position.set(x, y, z); s.add(m); };
    s.add(new T.Mesh(new T.SphereGeometry(30, 24, 16), new T.MeshBasicMaterial({ color: col(set.sky[1]).clone().multiplyScalar(.55), side: T.BackSide })));
    box('#ffffff', 9, 0, 13, 0, 9, .4, 5); box(set.key, 6, -12, 5, 6, .4, 8, 4); box(set.rim, 7, 12, 4, -7, .4, 7, 5); box(set.sky[2], 3.5, 0, 3, -14, 14, 3, .4); box('#ffffff', 4, 9, 6, 11, 3, 5, .4);
    const old = envTex; envTex = pmrem.fromScene(s, .03).texture; scene.environment = envTex; if (old) old.dispose();
  }
  function useSet(name) {
    set = Pieces.SETS[name] || Pieces.SETS.kiln; thumbs.clear(); todo.length = 0; for (const t of ['k', 'q', 'r', 'b', 'n', 'p'].concat(Rules.EXOTIC, 'y')) for (const c of [0, 1]) todo.push([t, c]); todo.push(['y', 2]);
    tiles.forEach((t, i) => tileMesh.setColorAt(i, col(t.light ? set.light : set.dark))); tileMesh.instanceColor.needsUpdate = true;
    const f = board.userData.frame.userData.u; f.uBase.value.set(set.frame); f.uB2.value.set(set.dark); coreMat.uniforms.c.value.set(set.core); for (const m of board.userData.meter) m.uniforms.c.value.set(set.core);
    const u = sky.material.uniforms; u.a.value.set(set.sky[0]); u.b.value.set(set.sky[1]); u.c.value.set(set.sky[2]); keyLight.color.set(set.key); rimLight.color.set(set.rim); hemi.color.set(set.sky[2]); hemi.groundColor.set(set.sky[0]);
    decor.forEach((d, i) => d.material.color.set(set.sky[1]).lerp(col(set.sky[0]), .1 + (i % 3) * .1)); drawLabels(); makeEnv();
    for (const p of pieces.values()) p.skin(p.t, p.c);
  }
  function init(cv, opts) {
    canvas = cv; quality = opts.quality || 'high'; renderer = new T.WebGLRenderer({ canvas, antialias: false, powerPreference: 'high-performance' }); renderer.debug.checkShaderErrors = false; renderer.shadowMap.enabled = true; renderer.shadowMap.autoUpdate = false; renderer.shadowMap.type = T.PCFShadowMap; renderer.toneMapping = T.ACESFilmicToneMapping; renderer.toneMappingExposure = 1.02;
    scene = new T.Scene(); camera = new T.PerspectiveCamera(30, 1, .5, 200); board = new T.Group(); board.add(fxg); scene.add(board); pmrem = new T.PMREMGenerator(renderer); Pieces.bake(renderer);
    hemi = new T.HemisphereLight('#fff', '#000', .55); scene.add(hemi); keyLight = new T.DirectionalLight('#fff', 2.3); keyLight.position.set(-7, 13, 6); keyLight.castShadow = true; const sc = keyLight.shadow.camera; sc.left = sc.bottom = -7.2; sc.right = sc.top = 7.2; sc.near = 2; sc.far = 32; keyLight.shadow.bias = -.0004; keyLight.shadow.normalBias = .025; scene.add(keyLight);
    rimLight = new T.DirectionalLight('#fff', 1.5); rimLight.position.set(8, 5, -9); scene.add(rimLight);
    sky = new T.Mesh(new T.SphereGeometry(90, 40, 24), new T.ShaderMaterial({ side: T.BackSide, depthWrite: false, uniforms: { a: { value: new T.Color() }, b: { value: new T.Color() }, c: { value: new T.Color() }, d: { value: 0 }, uTime: Pieces.shared.uTime, uN: Pieces.shared.uN }, vertexShader: 'varying vec3 p;void main(){p=normalize(position);gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.);}', fragmentShader: 'varying vec3 p;uniform vec3 a,b,c;uniform float d,uTime;' + Pieces.NOISE + 'void main(){float h=p.y;float n=fbm(p*2.2+uTime*.01);vec3 o=mix(b,a,smoothstep(-.1,-.95,h+n*.25));o=mix(o,c,smoothstep(-.35,.45,h+n*.3-.12)*.62);o=mix(o,a,smoothstep(.35,1.,h));o+=(h31(p*900.)-.5)*.012;gl_FragColor=vec4(o*(1.-d*.86),1.);}' })); sky.renderOrder = 9; scene.add(sky);
    'rqnkbpjd'.split('').forEach((t, i) => { const g = Pieces.geo(t), m = new T.Mesh(g.body, new T.MeshLambertMaterial()); const a = i / 8 * 6.283 + .3, r = 19 + (i * 7) % 12; m.position.set(Math.cos(a) * r, -20 - (i * 5) % 13, Math.sin(a) * r); m.scale.setScalar(6 + i % 3 * 2); m.rotation.set(rand(-.5, .5), rand(0, 6), rand(-.6, .6)); m.userData = { y: m.position.y, s: rand(.04, .1), p: rand(0, 6) }; m.renderOrder = 4; scene.add(m); decor.push(m); });
    buildBoard(); sparks = new Cloud(1400, true); dust = new Cloud(700, false); board.add(sparks.m, dust.m); initShards(); useSet(opts.set); setQuality(quality); bindInput(); addEventListener('resize', resize); resize();
    lastT = performance.now(); renderer.setAnimationLoop(frame); let hid = null; document.addEventListener('visibilitychange', () => { clearInterval(hid); if (document.hidden) { let l = performance.now(); hid = setInterval(() => { const n = performance.now(); stepTweens((n - l) / 1000); l = n; }, 100); } else lastT = performance.now(); });
    if (document.fonts) document.fonts.load('600 38px Unbounded').then(drawLabels).catch(() => {});
  }
  /* First use of a shader stalls the game while the driver compiles it. So on load, draw one of everything
     (far too small to see), and render the interface portraits a few at a time while the menu is up. */
  let warm = null, frames = 0; const todo = [];
  function warmUp() {
    const g = warm = new T.Group(); g.scale.setScalar(.0001); g.userData.n = 3; scene.add(g); const put = m => { m.frustumCulled = false; g.add(m); };
    put(new T.Mesh(SHIELD_GEO, SHIELD)); put(new T.Mesh(SHIELD_GEO, ICE)); put(new T.Mesh(SHIELD_GEO, plainMat('#fff'))); put(new T.Sprite(new T.SpriteMaterial({ map: iconTex('', '#fff', '#000', '1'), transparent: true, toneMapped: false })));
    fireball(0, -3, 0, .001); beam(V3(0, -3, 0), V3(.01, -3, 0), [[.001, '#fff', .1]], .1); ribbon({ holder: { position: V3(0, -3, 0) }, y: 0 }, '#000', 0, .001, .1)(); const m = missile(.001, '#000', 0); m.position.y = -3; wait(.3).then(() => { m.visible = false; }); sparks.add({ x: 0, y: -3, z: 0, vx: 0, vy: 0, vz: 0, life: .3, s: .001, c: col('#000') }); dust.add({ x: 0, y: -3, z: 0, vx: 0, vy: 0, vz: 0, life: .3, s: .001, c: col('#000') });
    shardList.push({ p: V3(0, -3, 0), v: V3(0, 0, 0), q: new T.Quaternion(), ax: V3(0, 1, 0), w: 0, s: .001, t: 0, life: .3, c: col('#000') });
    for (const t of tiles) t.top.visible = false; const k = new T.Mesh(markGeo, tiles[0].top.material); put(k);
  }
  function warmStep() { if (++frames === 4) warmUp(); if (frames < 5) return; if (warm && warm.userData.n-- <= 0) { scene.remove(warm); warm = null; } if (!warm && todo.length && !tweens.length) thumb(...todo.shift()); }
  let pr = 1, slow = 0;
  function setQuality(q) {
    quality = q; const s = q === 'high' ? 2048 : 1024; keyLight.shadow.mapSize.set(s, s); if (keyLight.shadow.map) { keyLight.shadow.map.dispose(); keyLight.shadow.map = null; } pr = q === 'high' ? Math.min(devicePixelRatio, 2) : Math.min(devicePixelRatio, .75); slow = 0; if (composer) { composer.dispose(); composer = null; }
    const full = q === 'high'; for (const d of decor) d.visible = full;
    composer = new T.EffectComposer(renderer, new T.WebGLRenderTarget(4, 4, { type: T.HalfFloatType, samples: full ? 4 : 2 })); composer.addPass(new T.RenderPass(scene, camera)); if (full) { bloomPass = new T.UnrealBloomPass(new T.Vector2(256, 256), .14, .4, 1.1); composer.addPass(bloomPass); } composer.addPass(new T.OutputPass()); resize();
  }
  function resize() { const w = innerWidth, h = innerHeight; renderer.setPixelRatio(pr); renderer.setSize(w, h, false); if (composer) { composer.setPixelRatio(pr); composer.setSize(w, h); } const s = h * pr / (2 * Math.tan(camera.fov * Math.PI / 360)); sparks.m.material.uniforms.uS.value = dust.m.material.uniforms.uS.value = s; }
  function frame(now) {
    const real = (now - lastT) / 1000; lastT = now; const dt = clamp(real, 0, .05); time += dt; Pieces.shared.uTime.value = time;
    // If the machine struggles, quietly trade resolution for smoothness.
    if (real < .5 && time > 4) { slow = real > .036 ? slow + 1 : Math.max(0, slow - 2); if (slow > 70 && pr > .75) { pr = Math.max(.75, pr * .8); slow = 0; resize(); } else if (slow > 160 && quality === 'high') setQuality('low'); }
    stepTweens(Math.min(real, .1)); for (let n = 0; n < 2; n++) stepTiles(dt / 2); for (const p of pieces.values()) p.step(dt); for (let i = ghosts.length - 1; i >= 0; i--) { if (ghosts[i].ghosted) ghosts.splice(i, 1); else ghosts[i].step(dt); } for (let i = steppers.length - 1; i >= 0; i--) if (steppers[i](dt)) steppers.splice(i, 1);
    stepExtras(dt); stepShards(dt); sparks.step(dt); dust.step(dt); jitterAmt += (jitterGoal - jitterAmt) * Math.min(1, dt * 3); meterNow += (meterGoal - meterNow) * Math.min(1, dt * 4); meter.value = meterNow;
    dark += (darkGoal - dark) * Math.min(1, dt * 2.5); const b = Pieces.shared.uBig; b.value += (bigGoal - b.value) * Math.min(1, dt * 4); keyLight.intensity = 2.3 * (1 - dark * .8); rimLight.intensity = 1.5 * (1 - dark * .6); hemi.intensity = .3 * (1 - dark * .75); scene.environmentIntensity = .72 * (1 - dark * .68); sky.material.uniforms.d.value = dark;
    for (const d of decor) { d.rotation.y += dt * d.userData.s; d.rotation.x += dt * d.userData.s * .4; d.position.y = d.userData.y + Math.sin(time * .2 + d.userData.p) * .8; }
    stepCamera(dt); if (tweens.length || shardList.length || stir) calm = 0; else calm++; stir = false; if (calm < 6 || calm % 30 === 0) renderer.shadowMap.needsUpdate = true;
    composer.render(dt); warmStep();
  }
  let meterNow = 0, meterGoal = 0;

  /* ---------- little portraits for the interface, rendered from the real models ---------- */
  const thumbs = new Map(); let studio = null;
  function thumb(t, c) {
    const key = t + c; if (thumbs.has(key)) return thumbs.get(key); const S = 160;
    if (!studio) { studio = { s: new T.Scene(), c: new T.PerspectiveCamera(24, 1, .1, 30), rt: new T.WebGLRenderTarget(S, S, { samples: 4 }) }; const k = new T.DirectionalLight('#fff', 2.6); k.position.set(-3, 5, 4); studio.keep = Pieces.build('p', set.side[c], 5); studio.keep.root.position.y = -90; studio.s.add(studio.keep.root); const r = new T.DirectionalLight('#dff', 2.4); r.position.set(4, 2, -4); studio.s.add(k, r); }
    const m = Pieces.build(t, set.side[c], 5); m.root.rotation.y = -.45; if (m.spin) m.spin.position.y = m.spinY - m.mid; studio.s.environment = envTex; studio.s.add(m.root); const d = Math.max(1.15, m.h) * 2.75; studio.c.position.set(0, m.h * .5 + d * .3, d); studio.c.lookAt(0, m.h * .49, 0);
    const old = renderer.getRenderTarget(), a = renderer.getClearAlpha(), u = Pieces.shared.uBig.value; Pieces.shared.uBig.value = 0; renderer.setRenderTarget(studio.rt); renderer.setClearAlpha(0); renderer.clear(); renderer.render(studio.s, studio.c); const px = new Uint8Array(S * S * 4); renderer.readRenderTargetPixels(studio.rt, 0, 0, S, S, px); renderer.setRenderTarget(old); renderer.setClearAlpha(a); Pieces.shared.uBig.value = u; studio.s.remove(m.root); m.mats.forEach(x => x.dispose());
    const cv = document.createElement('canvas'); cv.width = cv.height = S; const x = cv.getContext('2d'), im = x.createImageData(S, S); for (let y = 0; y < S; y++) for (let i = 0; i < S; i++) { const s = ((S - 1 - y) * S + i) * 4, o = (y * S + i) * 4, al = px[s + 3] / 255; for (let q = 0; q < 3; q++) im.data[o + q] = 255 * Math.pow(Math.min(1, px[s + q] / 255 / Math.max(al, .01)), 1 / 2.2); im.data[o + 3] = px[s + 3]; } x.putImageData(im, 0, 0); const url = cv.toDataURL(); thumbs.set(key, url); return url;
  }

  return {
    init, play, load, mark, wait, thumb, setSide, useSet, setQuality, ripple, shake,
    set input(o) { onDown = o.down; onUp = o.up; onHover = o.hover; ownPiece = o.own; },
    set pad(p) { Object.assign(cam.pad, p); },
    set meter(k) { meterGoal = k; },
    set jitter(k) { jitterGoal = k; },
    set speed(k) { speed = k; },
    get quality() { return quality; }, get stats() { return { tweens: tweens.length, pieces: pieces.size, calls: renderer.info.render.calls, pr, slow }; },
    wave(str) { ripple(0, 0, str, 7.5); }, confetti() { for (let i = 0; i < 9; i++) wait(i * .16).then(() => { const x = rand(-4, 4), z = rand(-4, 4); for (let q = 0; q < 26; q++) burst(x, 1.2, z, 1, new T.Color().setHSL(Math.random(), .85, .6), { v: 6, up: 3, s: 1.6, life: 1.3 }); }); },
    project(sq) { const [x, z] = W(sq), v = V3(x, .15, z).project(camera); return [(v.x + 1) / 2 * innerWidth, (1 - v.y) / 2 * innerHeight]; },
    resetCam() { setSide(cam.side, cam.menu); }, topCam() { cam.elG = cam.elG > 1.4 ? 1.0 : 1.5; cam.azG = near(cam.az, cam.side ? Math.PI : 0); },
  };
})();

/* Piece sets, procedural materials and procedural geometry. No image files: every
   surface is computed from 3D noise in the piece's own space, so there are no seams. */
const Pieces = (() => {
  const T = THREE;

  /* ---------- looks ---------- */
  // Every side is one colour family: `b2` is only a shade off `base`, and the trim stays in the same family,
  // so a glance is enough to tell the teams apart. pattern: 0 soft marble, 1 soft swirl.
  const SETS = {
    kiln: {
      name: 'Marble', note: 'Ivory against charcoal',
      side: [
        { base: '#f5ede0', b2: '#e2d2ba', pattern: 0, rough: .24, accent: '#cfae78', aMetal: .55, trail: '#ffe3b0' },
        { base: '#24272e', b2: '#383d48', pattern: 0, rough: .26, accent: '#7d6350', aMetal: .55, trail: '#d89a68' },
        { base: '#8f2a35', b2: '#a8434a', pattern: 1, rough: .2, accent: '#e0b354', aMetal: .6, trail: '#ff9a7a' },
      ],
      light: '#ecd2a4', light2: '#dcc299', dark: '#439a92', dark2: '#418b84', frame: '#22525a', core: '#ff7a3d',
      sky: ['#0d2a30', '#1f5a5e', '#e98d55'], key: '#ffe9cf', rim: '#5fd6d0',
    },
    sugar: {
      name: 'Candy', note: 'Strawberry cream against plum',
      side: [
        { base: '#fff4ee', b2: '#ffd3da', pattern: 1, rough: .18, accent: '#f0a3b4', aMetal: 0, trail: '#ffd0da' },
        { base: '#47203a', b2: '#642f51', pattern: 1, rough: .18, accent: '#97547b', aMetal: 0, trail: '#d88fbd' },
        { base: '#e2a72e', b2: '#edbd55', pattern: 1, rough: .18, accent: '#fff0c4', aMetal: 0, trail: '#ffe08a' },
      ],
      light: '#f4bb9f', light2: '#eab59d', dark: '#d9716a', dark2: '#d4706a', frame: '#7c2f45', core: '#ffd34d',
      sky: ['#a63f56', '#f0907c', '#ffe3a8'], key: '#fff3e0', rim: '#ffb3c4',
    },
    abyss: {
      name: 'Sea', note: 'Pale jade against deep navy',
      side: [
        { base: '#e4f3ea', b2: '#c0dfd0', pattern: 0, rough: .22, accent: '#8fbfa9', aMetal: .35, trail: '#c9ffe4' },
        { base: '#17213d', b2: '#2a3860', pattern: 0, rough: .24, accent: '#586e98', aMetal: .5, trail: '#8fb4f0' },
        { base: '#d2664a', b2: '#e08463', pattern: 1, rough: .2, accent: '#f6d79a', aMetal: .45, trail: '#ffb59a' },
      ],
      light: '#bccdd0', light2: '#b7c8ca', dark: '#5f8fba', dark2: '#608cb3', frame: '#14263c', core: '#49d3e8',
      sky: ['#0b1a2c', '#1b4668', '#8fd6c4'], key: '#eaf6ff', rim: '#7fe3ff',
    },
  };

  const shared = { uTime: { value: 0 }, uBig: { value: 0 }, uN: { value: null } };

  /* Noise is worked out once, on the GPU, into a tiling 128³ texture:
     r = value noise (16 cells), g = fbm (8 cells), b = nearest-cell distance, a = distance to cell edge (8 cells).
     Surfaces then only need a few texture reads per pixel, which keeps weak GPUs happy. */
  const BAKE = `
  varying vec2 vUv; uniform float z;
  float h31(vec3 p){p=fract(p*vec3(.1031,.1030,.0973));p+=dot(p,p.yxz+33.33);return fract((p.x+p.y)*p.z);}
  vec3 h33(vec3 p){p=fract(p*vec3(.1031,.1030,.0973));p+=dot(p,p.yxz+33.33);return fract((p.xxy+p.yxx)*p.zyx);}
  float vn(vec3 p,float m){vec3 i=floor(p),f=fract(p);f=f*f*(3.-2.*f);vec3 a=mod(i,m),b=mod(i+1.,m);
    return mix(mix(mix(h31(a),h31(vec3(b.x,a.y,a.z)),f.x),mix(h31(vec3(a.x,b.y,a.z)),h31(vec3(b.x,b.y,a.z)),f.x),f.y),
               mix(mix(h31(vec3(a.x,a.y,b.z)),h31(vec3(b.x,a.y,b.z)),f.x),mix(h31(vec3(a.x,b.y,b.z)),h31(b),f.x),f.y),f.z);}
  void main(){vec3 u=vec3(vUv,z);vec3 p=u*8.;vec3 i=floor(p),f=fract(p);float a=9.,b=9.;
    for(int x=-1;x<=1;x++)for(int y=-1;y<=1;y++)for(int k=-1;k<=1;k++){vec3 g=vec3(x,y,k);vec3 r=g+h33(mod(i+g,8.))-f;float d=dot(r,r);if(d<a){b=a;a=d;}else if(d<b)b=d;}
    a=sqrt(a);b=sqrt(b);gl_FragColor=vec4(vn(u*16.,16.),vn(p,8.)*.55+vn(p*2.+3.,16.)*.28+vn(p*4.+5.,32.)*.17,min(a,1.),min(b-a,1.));}`;
  function bake(renderer) {
    const N = 128, rt = new T.WebGL3DRenderTarget(N, N, N, { depthBuffer: false }), t = rt.texture;
    t.minFilter = t.magFilter = T.LinearFilter; t.wrapS = t.wrapT = t.wrapR = T.RepeatWrapping; t.generateMipmaps = false;
    const m = new T.ShaderMaterial({ uniforms: { z: { value: 0 } }, vertexShader: 'varying vec2 vUv;void main(){vUv=uv;gl_Position=vec4(position.xy,0.,1.);}', fragmentShader: BAKE, depthTest: false });
    const q = new T.Mesh(new T.PlaneGeometry(2, 2), m), s = new T.Scene(), c = new T.Camera(); q.frustumCulled = false; s.add(q);
    for (let i = 0; i < N; i++) { m.uniforms.z.value = (i + .5) / N; renderer.setRenderTarget(rt, i); renderer.render(s, c); }
    renderer.setRenderTarget(null); m.dispose(); shared.uN.value = t;
  }
  const NOISE = `
  uniform highp sampler3D uN;
  float h31(vec3 p){p=fract(p*vec3(.1031,.1030,.0973));p+=dot(p,p.yxz+33.33);return fract((p.x+p.y)*p.z);}
  float vn(vec3 p){return texture(uN,p/16.).r;}
  float fbm(vec3 p){return texture(uN,p/8.).g;}
  vec2 vor(vec3 p){vec2 v=texture(uN,p/8.).ba;return vec2(v.x,v.x+v.y);}`;

  const PATTERN = [
    'pC=mix(uBase,uB2,smoothstep(.36,.64,fbm(vOP*1.7+uSeed)));',
    'float a=atan(vOP.z,vOP.x); pC=mix(uBase,uB2,smoothstep(-.35,.35,sin(a*2.+vOP.y*8.+uSeed)));',
  ];

  const api = {};
  const C = h => new T.Color(h);

  /* Swaps the stock colour step of a built-in material for our own. `fancy` adds the dissolve and flash used by pieces. */
  function patch(mat, uniforms, body, key, fancy) {
    mat.onBeforeCompile = sh => {
      Object.assign(sh.uniforms, uniforms, shared);
      sh.vertexShader = sh.vertexShader
        .replace('#include <common>', '#include <common>\nvarying vec3 vOP; uniform float uBig;')
        .replace('#include <begin_vertex>', 'vec3 transformed = position; vOP = position;\n#ifdef USE_INSTANCING\nvOP.xz += instanceMatrix[3].xz;\n#endif\n' + (fancy ? 'transformed.xz *= 1. + uBig * smoothstep(.35, 1., position.y);' : ''));
      sh.fragmentShader = sh.fragmentShader
        .replace('#include <common>', '#include <common>\nvarying vec3 vOP; uniform float uSeed,uDis,uFlash; uniform vec3 uBase,uB2,uFlashC;' + NOISE)
        .replace('#include <color_fragment>', 'vec3 pC=uBase,pE=vec3(0.); { ' + body + ' }\n' + (fancy ? 'if(uDis>.001){ float dn=vn(vOP*9.+uSeed)*.7+vn(vOP*21.)*.3; if(dn<uDis*1.08-.04) discard; pE+=uFlashC*1.1*(1.-smoothstep(0.,.09,dn-uDis*1.08+.04)); }\n' : '') + 'diffuseColor.rgb=pC;')
        .replace('#include <emissivemap_fragment>', fancy ? 'totalEmissiveRadiance = pE + uFlashC*uFlash*.4;' : '');
    };
    mat.customProgramCacheKey = () => key;
    mat.userData.u = uniforms;
    return mat;
  }
  const uni = (a, b, seed, f) => ({ uSeed: { value: seed }, uDis: { value: 0 }, uFlash: { value: 0 }, uFlashC: { value: C(f) }, uBase: { value: C(a) }, uB2: { value: C(b) } });
  const bodyMaterial = (side, seed) => patch(new T.MeshStandardMaterial({ roughness: side.rough, metalness: 0 }), uni(side.base, side.b2, seed, side.trail), PATTERN[side.pattern], 'body' + side.pattern, true);
  const accentMaterial = (side, seed) => patch(new T.MeshStandardMaterial({ roughness: .32, metalness: side.aMetal }), uni(side.accent, side.accent, seed, side.trail), '', 'accent', true);

  /* ---------- geometry ---------- */
  function clean(g) { g = g.index ? g.toNonIndexed() : g; for (const n of Object.keys(g.attributes)) if (n !== "position" && n !== "normal") g.deleteAttribute(n); return g; }
  const merge = list => T.mergeVertices(T.mergeGeometries(list.map(clean)), 1e-4);
  const at = (g, x, y, z) => g.translate(x, y, z);
  const lathe = (pts, seg) => new T.LatheGeometry(pts.map(p => new T.Vector2(p[0], p[1])), seg || 32);
  // Soft profile: spline between hard corners. A point with a third value is a corner.
  function turned(pts, seg) {
    const out = []; let run = [];
    const flush = () => { if (run.length > 2) { const c = new T.SplineCurve(run.map(p => new T.Vector2(p[0], p[1]))); for (const p of c.getPoints(run.length * 3)) out.push([Math.max(0, p.x), p.y]); } else for (const p of run) out.push(p); };
    for (const p of pts) { run.push(p); if (p[2]) { flush(); run = [p]; } }
    flush(); return lathe(out, seg);
  }
  const torus = (r, t, y) => at(new T.TorusGeometry(r, t, 6, 28).rotateX(Math.PI / 2), 0, y, 0);
  const ball = (r, x, y, z, w) => at(new T.SphereGeometry(r, w || 18, (w || 18) * .6 | 0), x, y, z);
  const box = (w, h, d, x, y, z) => at(new T.RoundedBoxGeometry(w, h, d, 1, Math.min(w, h, d) * .22), x, y, z);
  const FOOT = [[0, 0], [.35, 0, 1], [.385, .03], [.385, .075], [.35, .105, 1], [.315, .115, 1], [.3, .155]];
  const foot = () => torus(.318, .02, .128);

  function horse(scale, y) {
    const s = new T.Shape();
    s.moveTo(-.21, .12); s.bezierCurveTo(-.27, .36, -.25, .62, -.12, .84);
    s.lineTo(-.03, 1.04); s.lineTo(.045, .9); s.quadraticCurveTo(.15, .87, .2, .79); s.lineTo(.365, .62);
    s.quadraticCurveTo(.40, .55, .35, .49); s.quadraticCurveTo(.29, .45, .235, .5); s.quadraticCurveTo(.15, .56, .08, .5);
    s.bezierCurveTo(.08, .40, .2, .32, .21, .12); s.closePath();
    const g = new T.ExtrudeGeometry(s, { depth: .15, bevelEnabled: true, bevelThickness: .055, bevelSize: .04, bevelSegments: 3, curveSegments: 8 });
    g.translate(0, 0, -.075);
    const pinch = (geo) => {
      const p = geo.attributes.position;
      for (let i = 0; i < p.count; i++) { const x = p.getX(i), yy = p.getY(i); const nose = Math.max(0, Math.min(1, (x - .08) / .28)) * (yy > .42 ? 1 : 0); const low = Math.max(0, 1 - (yy - .1) / .5); p.setZ(i, p.getZ(i) * (1 - nose * .38 + low * .55)); }
      geo.computeVertexNormals(); return geo;
    };
    pinch(g);
    const m = new T.Shape(); // mane: a saw-toothed fin down the neck
    m.moveTo(-.05, 1.0); const pts = [[-.17, .97], [-.13, .86], [-.27, .83], [-.2, .72], [-.33, .66], [-.24, .56], [-.35, .48], [-.25, .4], [-.33, .3], [-.2, .24]];
    for (const p of pts) m.lineTo(p[0], p[1]); m.lineTo(-.12, .5); m.closePath();
    const mane = at(new T.ExtrudeGeometry(m, { depth: .05, bevelEnabled: true, bevelThickness: .015, bevelSize: .01, bevelSegments: 1 }), 0, 0, -.025);
    const eyes = [ball(.032, .13, .755, .105, 12), ball(.032, .13, .755, -.105, 12)];
    const all = [g, mane].concat(eyes); const k = scale || 1;
    for (const q of all) q.scale(k, k, k).translate(0, y || 0, 0);
    return { body: g, accent: [mane].concat(eyes) };
  }
  function merlons(r0, r1, y, h, n) {
    const out = [];
    for (let i = 0; i < n; i++) {
      const a = i / n * Math.PI * 2, w = Math.PI / n * .62, s = new T.Shape();
      s.absarc(0, 0, r1, a - w, a + w, false); s.absarc(0, 0, r0, a + w, a - w, true); s.closePath();
      out.push(at(new T.ExtrudeGeometry(s, { depth: h, bevelEnabled: true, bevelThickness: .012, bevelSize: .012, bevelSegments: 2, curveSegments: 8 }).rotateX(-Math.PI / 2), 0, y, 0));
    }
    return out;
  }
  const around = (n, r, fn) => { const o = []; for (let i = 0; i < n; i++) { const a = i / n * Math.PI * 2; o.push(fn(Math.cos(a) * r, Math.sin(a) * r, a)); } return o; };

  const BUILD = {
    p: () => ({
      h: .92, body: [turned(FOOT.concat([[.27, .19], [.165, .32], [.135, .46], [.2, .52, 1], [.2, .55, 1], [.1, .57]])), ball(.175, 0, .69, 0)],
      accent: [foot(), torus(.195, .024, .535), at(new T.OctahedronGeometry(.055).scale(1, 1.5, 1), 0, .925, 0), torus(.172, .014, .69)],
    }),
    n: () => { const h = horse(1.05, .02); return { h: 1.12, body: [turned(FOOT.concat([[.29, .17], [.25, .2, 1], [0, .22]])), h.body], accent: [foot()].concat(h.accent) }; },
    b: () => ({
      h: 1.25, body: [turned(FOOT.concat([[.26, .19], [.155, .36], [.115, .6], [.2, .67, 1], [.2, .7, 1], [.115, .72], [.175, .8], [.19, .89], [.145, 1.02], [.06, 1.13], [0, 1.16]]))],
      accent: [foot(), torus(.198, .022, .685), ball(.05, 0, 1.2, 0, 16), at(new T.TorusGeometry(.178, .016, 8, 40).rotateX(Math.PI / 2 - .6), 0, .92, 0)],
    }),
    r: () => ({
      h: 1, body: [turned(FOOT.concat([[.28, .19], [.225, .32], [.215, .58], [.3, .7, 1], [.3, .83, 1], [.21, .83, 1], [.21, .74, 1], [0, .74]]))].concat(merlons(.205, .3, .82, .12, 5)),
      accent: [foot(), torus(.3, .02, .72), at(new T.CylinderGeometry(.19, .19, .03, 32), 0, .765, 0)].concat(around(4, .222, (x, z, a) => at(new T.BoxGeometry(.02, .15, .045).rotateY(-a), x, .45, z))),
      spin: [at(new T.OctahedronGeometry(.075), 0, 0, 0)], spinY: .93,
    }),
    q: () => ({
      h: 1.5, body: [turned(FOOT.concat([[.28, .19], [.175, .38], [.12, .7], [.115, .83], [.225, .89, 1], [.225, .92, 1], [.125, .95], [.16, 1.05], [.255, 1.2, 1], [.21, 1.2, 1], [0, 1.1]]))].concat(around(8, .235, (x, z, a) => at(new T.ConeGeometry(.045, .17, 10).rotateZ(-.25).rotateY(-a), x * 1.05, 1.26, z * 1.05))),
      accent: [foot(), torus(.224, .022, .905), torus(.172, .014, 1.06)].concat(around(8, .278, (x, z) => ball(.026, x, 1.36, z, 10))),
      spin: [new T.OctahedronGeometry(.1).scale(1, 1.4, 1)], spinY: 1.4,
    }),
    k: () => ({
      h: 1.68, body: [turned(FOOT.concat([[.3, .19], [.2, .38], [.15, .75], [.145, .89], [.255, .96, 1], [.255, 1, 1], [.15, 1.02], [.17, 1.1], [.245, 1.27, 1], [.2, 1.34], [.09, 1.39], [0, 1.4]]))],
      accent: [foot(), torus(.254, .024, .98), torus(.243, .018, 1.27)].concat(around(6, .205, (x, z, a) => at(new T.BoxGeometry(.018, .16, .03).rotateZ(-.42).rotateY(-a), x, 1.18, z))),
      spin: [new T.RoundedBoxGeometry(.07, .28, .055, 2, .015), at(new T.RoundedBoxGeometry(.2, .07, .055, 2, .015), 0, .035, 0)], spinY: 1.58,
    }),
    c: () => {
      const h = horse(.82, .62);
      return { h: 1.5, body: [turned(FOOT.concat([[.28, .19], [.235, .32], [.225, .52], [.31, .63, 1], [.31, .73, 1], [.22, .73, 1], [.22, .7, 1], [0, .7]])), h.body].concat(merlons(.23, .31, .72, .1, 6)), accent: [foot(), torus(.31, .02, .65)].concat(around(4, .234, (x, z, a) => at(new T.BoxGeometry(.02, .14, .045).rotateY(-a), x, .41, z)), h.accent) };
    },
    a: () => {
      const h = horse(.78, .56);
      return { h: 1.42, body: [turned(FOOT.concat([[.26, .19], [.155, .36], [.125, .54], [.23, .63, 1], [.23, .67, 1], [0, .68]])), h.body], accent: [foot(), torus(.23, .022, .65)].concat(h.accent) };
    },
    z: () => {
      const h = horse(.84, .74);
      return { h: 1.68, body: [turned(FOOT.concat([[.29, .19], [.18, .38], [.135, .66], [.25, .8, 1], [.25, .84, 1], [0, .85]])), h.body].concat(around(8, .235, (x, z, a) => at(new T.ConeGeometry(.04, .16, 10).rotateZ(-.3).rotateY(-a), x * 1.08, .9, z * 1.08))), accent: [foot(), torus(.25, .022, .82)].concat(around(8, .285, (x, z) => ball(.022, x, .99, z, 10)), h.accent), spin: [new T.OctahedronGeometry(.075).scale(1, 1.4, 1)], spinY: 1.74 };
    },
    x: () => {
      const tube = lathe([[0, -.34], [.09, -.34], [.16, -.27], [.165, 0], [.125, .3], [.155, .36], [.155, .42], [.095, .42], [.095, .2], [0, .2]], 32).rotateZ(-Math.PI / 2 + .42).translate(.03, .56, 0);
      const wheel = z => [at(new T.TorusGeometry(.2, .042, 10, 32), -.03, .36, z)];
      const spokes = z => around(6, 0, (x, y, a) => at(new T.BoxGeometry(.34, .025, .025).rotateZ(a / 2), -.03, .36, z)).slice(0, 3);
      const band = d => new T.TorusGeometry(d > .2 ? .15 : .165, .016, 8, 32).rotateY(Math.PI / 2).translate(d, 0, 0).rotateZ(.42).translate(.03, .56, 0);
      return { h: .98, body: [turned(FOOT.concat([[.28, .17, 1], [0, .18]])), tube, box(.44, .1, .2, -.05, .33, 0)].concat(wheel(.22), wheel(-.22)), accent: [foot(), band(-.18), band(.06), band(.39), ball(.05, -.03, .36, .25, 12), ball(.05, -.03, .36, -.25, 12)].concat(spokes(.22), spokes(-.22)) };
    },
    g: () => {
      const g = turned([[0, 1.08], [.12, 1.05], [.2, .92], [.2, .74], [.17, .66], [.23, .5], [.31, .3], [.36, .16, 1], [.3, .2, 1], [.0, .55]], 60), p = g.attributes.position;
      for (let i = 0; i < p.count; i++) { const y = p.getY(i), x = p.getX(i), z = p.getZ(i), a = Math.atan2(z, x), k = Math.max(0, (.62 - y) / .46); if (y < .62) { const w = 1 + .13 * k * Math.sin(a * 6); p.setX(i, x * w); p.setZ(i, z * w); p.setY(i, y + .07 * k * Math.sin(a * 6 + 1.6)); } }
      g.computeVertexNormals();
      const arm = s => new T.ConeGeometry(.055, .3, 12).rotateZ(-2.1).translate(.2, .58, s * .15);
      return { h: 1.12, float: true, body: [g, arm(1), arm(-1)], accent: [ball(.042, .175, .86, .075, 14), ball(.042, .175, .86, -.075, 14), at(new T.SphereGeometry(.03, 12, 8).scale(1, 1.6, 1), .19, .76, 0), torus(.24, .012, .04)] };
    },
    o: () => {
      const rock = (r, x, y, z, sx, sy, sz, ry) => new T.IcosahedronGeometry(r, 0).scale(sx || 1, sy || 1, sz || 1).rotateY(ry || 0).rotateX((ry || 0) * .4).translate(x, y, z);
      return { h: 1.02, body: [rock(.17, 0, .15, .16, 1.15, .95, 1, .4), rock(.17, 0, .15, -.16, 1.15, .95, 1, 1.7), rock(.31, 0, .5, 0, .95, .95, 1.12, .8), rock(.16, .02, .62, .34, 1, 1.05, 1, 1.1), rock(.16, .02, .62, -.34, 1, 1.05, 1, 2.3), rock(.12, .08, .38, .39, 1, 1.2, 1, .3), rock(.12, .08, .38, -.39, 1, 1.2, 1, 2.9), rock(.16, .06, .87, 0, 1, .9, 1.1, .5)], accent: [ball(.1, .235, .53, 0, 16), ball(.034, .2, .89, .06, 10), ball(.034, .2, .89, -.06, 10)] };
    },
    j: () => {
      const horn = (a, up) => { const c = new T.CatmullRomCurve3([new T.Vector3(0, .8, 0), new T.Vector3(Math.cos(a) * .13, .98 + up, Math.sin(a) * .13), new T.Vector3(Math.cos(a) * .29, 1 + up, Math.sin(a) * .29), new T.Vector3(Math.cos(a) * .35, .87 + up, Math.sin(a) * .35)]); const g = new T.TubeGeometry(c, 18, .085, 12), p = g.attributes.position; for (let i = 0; i <= 18; i++) { const m = c.getPointAt(i / 18), k = 1 - i / 18 * .75; for (let q = 0; q <= 12; q++) { const n = i * 13 + q; p.setXYZ(n, m.x + (p.getX(n) - m.x) * k, m.y + (p.getY(n) - m.y) * k, m.z + (p.getZ(n) - m.z) * k); } } g.computeVertexNormals(); return g; };
      const A = [.5, 2.6, 4.7];
      return { h: 1.15, body: [turned(FOOT.concat([[.26, .19], [.15, .34], [.13, .48], [.17, .56]])), ball(.165, 0, .72, 0)].concat(A.map((a, i) => horn(a, i * .04))), accent: [foot(), ball(.035, .158, .73, .06, 10), ball(.035, .158, .73, -.06, 10), new T.TorusGeometry(.07, .014, 8, 20, Math.PI).rotateZ(Math.PI).rotateY(Math.PI / 2).translate(.145, .68, 0)].concat(A.map((a, i) => ball(.055, Math.cos(a) * .36, .83 + i * .04, Math.sin(a) * .36, 14)), around(9, .2, (x, z, a) => new T.ConeGeometry(.055, .14, 8).rotateZ(-1.9).rotateY(-a).translate(x, .55, z))) };
    },
    d: () => {
      const c = new T.CatmullRomCurve3([[-.02, .14, 0], [-.12, .36, 0], [-.05, .6, 0], [.02, .8, 0], [.08, .95, 0]].map(p => new T.Vector3(...p)));
      const neck = new T.TubeGeometry(c, 24, .15, 16), p = neck.attributes.position;
      for (let i = 0; i <= 24; i++) { const m = c.getPointAt(i / 24), k = 1.35 - i / 24 * .7; for (let q = 0; q <= 16; q++) { const n = i * 17 + q; p.setXYZ(n, m.x + (p.getX(n) - m.x) * k, m.y + (p.getY(n) - m.y) * k, m.z + (p.getZ(n) - m.z) * k); } }
      neck.computeVertexNormals();
      const head = [ball(.13, .1, .99, 0, 20), new T.ConeGeometry(.105, .3, 14).rotateZ(-Math.PI / 2 - .18).scale(1, .8, 1).translate(.27, 1.12, 0)];
      const hornG = z => new T.ConeGeometry(.032, .24, 8).rotateZ(1.05).translate(-.06, 1.11, z);
      const spikes = [.2, .4, .6, .8].map(t => { const m = c.getPointAt(t); return new T.ConeGeometry(.035, .13, 6).rotateZ(1.3).translate(m.x - .17 + t * .06, m.y + .03, 0); });
      const w = new T.Shape(); w.moveTo(0, 0); w.quadraticCurveTo(.2, .34, .56, .36); w.quadraticCurveTo(.46, .2, .5, .06); w.quadraticCurveTo(.36, .1, .32, -.06); w.quadraticCurveTo(.2, .02, .14, -.12); w.closePath();
      return { h: 1.3, body: [turned(FOOT.concat([[.27, .18, 1], [0, .2]])), neck].concat(head), accent: [foot(), ball(.03, .19, 1.04, .085, 10), ball(.03, .19, 1.04, -.085, 10), hornG(.07), hornG(-.07)].concat(spikes), wing: new T.ExtrudeGeometry(w, { depth: .018, bevelEnabled: true, bevelThickness: .008, bevelSize: .008, bevelSegments: 1, curveSegments: 10 }) };
    },
  };

  /* ---- second wave of models. Forward is +x. ---- */
  const STAND = FOOT.concat([[.28, .17, 1], [0, .19]]), stand = () => turned(STAND);
  const egg = (r, x, y, z, sx, sy, sz, tilt) => new T.SphereGeometry(r, 18, 12).scale(sx, sy, sz).rotateZ(tilt || 0).translate(x, y, z);
  const tube = (pts, r, n, seg) => new T.TubeGeometry(new T.CatmullRomCurve3(pts.map(p => new T.Vector3(...p))), n || 16, r, seg || 10);
  // A tube that gets thinner (or thicker) along its length.
  function taper(pts, r0, r1, n) {
    n = n || 20; const c = new T.CatmullRomCurve3(pts.map(p => new T.Vector3(...p))), g = new T.TubeGeometry(c, n, 1, 12), p = g.attributes.position;
    for (let i = 0; i <= n; i++) { const m = c.getPointAt(i / n), k = r0 + (r1 - r0) * i / n; for (let q = 0; q <= 12; q++) { const j = i * 13 + q; p.setXYZ(j, m.x + (p.getX(j) - m.x) * k, m.y + (p.getY(j) - m.y) * k, m.z + (p.getZ(j) - m.z) * k); } }
    g.computeVertexNormals(); return g;
  }
  const cyl = (r0, r1, h, x, y, z, n) => at(new T.CylinderGeometry(r0, r1, h, n || 16), x, y, z);
  const cone = (r, h, n) => new T.ConeGeometry(r, h, n || 14);
  const both = fn => [fn(1), fn(-1)];
  const star = (r, d) => { const q = new T.Shape(); for (let i = 0; i < 10; i++) { const a = i / 10 * Math.PI * 2 + Math.PI / 2, k = i % 2 ? r * .45 : r; q[i ? 'lineTo' : 'moveTo'](Math.cos(a) * k, Math.sin(a) * k); } q.closePath(); return new T.ExtrudeGeometry(q, { depth: d, bevelEnabled: true, bevelThickness: .012, bevelSize: .012, bevelSegments: 1 }).translate(0, 0, -d / 2); };

  Object.assign(BUILD, {
    e: () => ({ // elephant
      h: 1.02, body: [stand(), egg(.29, -.05, .58, 0, 1.12, .92, .92), egg(.18, .26, .74, 0, 1, 1.05, .98), taper([[.38, .72, 0], [.5, .58, 0], [.5, .38, 0], [.58, .28, 0], [.66, .34, 0]], .085, .04)]
        .concat([[.13, .15], [.13, -.15], [-.22, .15], [-.22, -.15]].map(p => cyl(.085, .095, .3, p[0], .3, p[1]))).concat(both(z => egg(.17, .17, .76, z * .21, .95, 1.1, .22).rotateY(z * -.18))),
      accent: [foot(), taper([[-.36, .62, 0], [-.43, .5, 0], [-.42, .38, 0]], .022, .012)].concat(both(z => taper([[.37, .64, z * .09], [.48, .55, z * .11], [.58, .56, z * .11]], .03, .008)), both(z => ball(.026, .4, .82, z * .1, 10)), [egg(.2, -.06, .8, 0, 1, .32, .95)]),
    }),
    f: () => ({ // frog
      h: .74, body: [stand(), egg(.26, -.02, .38, 0, 1.1, .82, 1, .3), egg(.19, .16, .5, 0, 1.05, .74, 1.1, .1)].concat(both(z => egg(.16, -.13, .29, z * .25, 1.2, .82, .66, .5)), both(z => taper([[.14, .38, z * .16], [.24, .28, z * .23], [.28, .19, z * .22]], .055, .045)), both(z => egg(.08, .3, .2, z * .22, 1.3, .3, 1)), both(z => ball(.085, .16, .64, z * .11, 14))),
      accent: [foot(), egg(.17, .13, .41, 0, 1.12, .62, .95, .2)].concat(both(z => ball(.045, .212, .665, z * .125, 12)), [[-.2, .55, .1], [-.13, .6, -.06], [-.26, .47, -.12]].map(p => egg(.045, ...p, 1, .5, 1, .5))),
    }),
    h: () => ({ // kangaroo
      h: 1.2, body: [stand(), egg(.23, -.05, .46, 0, .95, 1.25, .9, -.12), egg(.14, .05, .76, 0, .9, 1.3, .85, -.2), egg(.1, .13, .98, 0, 1.15, .95, .85), egg(.065, .235, .955, 0, 1.3, .8, .8), taper([[-.16, .4, 0], [-.32, .26, 0], [-.4, .22, 0], [-.52, .3, 0]], .1, .03)].concat(both(z => egg(.11, -.02, .33, z * .18, 1.25, .95, .6, .4)), both(z => egg(.06, .12, .205, z * .17, 2.3, .55, .85)), both(z => egg(.05, .08, 1.13, z * .055, .55, 1.9, .5, .2)), both(z => taper([[.1, .78, z * .11], [.2, .7, z * .12], [.26, .74, z * .09]], .036, .026))),
      accent: [foot(), egg(.13, .12, .47, 0, .7, .85, .95, -.1), torus(.105, .016, 0).rotateZ(-.2).scale(1, 1, 1.05).translate(.115, .575, 0), ball(.022, .31, .97, 0, 8)].concat(both(z => ball(.022, .19, 1.015, z * .075, 8)), both(z => egg(.03, .1, 1.14, z * .055, .5, 2, .5, .2))),
    }),
    i: () => ({ // archer
      h: 1.12, body: [turned(FOOT.concat([[.27, .19], [.2, .34], [.15, .54], [.17, .66], [.09, .74]])), ball(.125, .01, .83, 0), turned([[.185, .74, 1], [.17, .86], [.1, 1.02], [0, 1.14]]).rotateZ(.16).translate(.09, .005, 0)].concat(both(z => taper([[.04, .66, z * .14], [.18, .62, z * .14], [.29, .64, z * .05]], .05, .038))),
      accent: [foot(), new T.TorusGeometry(.33, .022, 8, 26, Math.PI * .92).rotateZ(-Math.PI * .46).translate(.1, .62, 0), cyl(.005, .005, .655, .145, .62, 0, 6), new T.CylinderGeometry(.013, .013, .56, 8).rotateZ(Math.PI / 2).translate(.27, .62, 0), cone(.034, .09, 8).rotateZ(-Math.PI / 2).translate(.585, .62, 0), cyl(.055, .045, .34, -.19, .64, 0, 12), torus(.182, .016, .5)].concat(both(z => ball(.02, .125, .85, z * .045, 8)), [0, 1, 2].map(i => at(new T.BoxGeometry(.012, .12, .05), -.215 + i * .025, .84, (i - 1) * .025))),
    }),
    l: () => { // lich
      const robe = turned([[0, .5], [.3, .12, 1], [.36, .06, 1], [.26, .32], [.2, .58], [.24, .78, 1], [.19, .84], [.1, .88]], 44), p = robe.attributes.position;
      for (let i = 0; i < p.count; i++) { const y = p.getY(i), a = Math.atan2(p.getZ(i), p.getX(i)), k = Math.max(0, .55 - y) * .32; p.setX(i, p.getX(i) * (1 + k * Math.sin(a * 9))); p.setZ(i, p.getZ(i) * (1 + k * Math.sin(a * 9))); } robe.computeVertexNormals();
      return { h: 1.3, float: true, body: [robe, new T.SphereGeometry(.17, 20, 14).scale(1, 1.18, 1).translate(-.035, 1, 0), cone(.1, .22, 14).rotateZ(.75).translate(-.13, 1.17, 0)].concat(both(z => taper([[0, .78, z * .19], [.14, .68, z * .27], [.26, .72, z * .27]], .075, .055))),
        accent: [egg(.115, .068, .99, 0, .95, 1.12, .86), at(new T.BoxGeometry(.1, .06, .1), .1, .885, 0), cyl(.018, .018, 1.12, .29, .66, .27, 8), torus(.246, .016, .785)].concat(around(3, .055, (x, z, a) => cone(.02, .13, 6).rotateZ(-.4).rotateY(-a).translate(.29 + x, 1.25, .27 + z)), [new T.OctahedronGeometry(.062).scale(1, 1.4, 1).translate(.29, 1.3, .27)]), dots: 1 };
    },
    m: () => { // magnet
      const arc = new T.TorusGeometry(.25, .104, 14, 30, Math.PI).rotateZ(Math.PI).translate(0, .66, 0);
      return { h: .98, body: [turned(FOOT.concat([[.27, .19], [.13, .27], [.11, .36], [0, .38]])), arc.rotateY(Math.PI / 2)].concat(both(z => cyl(.104, .104, .14, 0, .72, z * .25, 18))), accent: [foot(), torus(.125, .022, .3)].concat(both(z => cyl(.108, .108, .17, 0, .86, z * .25, 18)), [star(.09, .03).rotateY(Math.PI / 2).translate(.1, .42, 0)]) };
    },
    s: () => { // serpent, coiled up
      const pts = []; for (let i = 0; i <= 26; i++) { const k = i / 26, a = k * 13, r = .27 - .13 * k; pts.push([Math.cos(a) * r, .2 + k * .3, Math.sin(a) * r]); } pts.push([-.04, .62, 0], [-.1, .8, 0], [0, .97, 0], [.12, 1.02, 0]);
      const c = taper(pts, .07, .082, 90);
      return { h: 1.12, body: [stand(), c, egg(.115, .19, 1.03, 0, 1.3, .68, 1), egg(.16, -.06, .84, 0, .34, 1.05, 1.05, .15)],
        accent: [foot(), cyl(.006, .006, .12, .4, 1.01, 0, 6).rotateZ(0)].slice(0, 1).concat([taper([[.32, 1.01, 0], [.42, 1.0, 0], [.48, 1.03, 0]], .014, .006)], both(z => ball(.026, .24, 1.075, z * .075, 10)), [0, 1, 2, 3].map(i => egg(.075, -.012 + i * .008, .7 + i * .085, 0, .35, .4, .8, .15)), [taper([[.27, .19, .02], [.33, .2, .1], [.31, .24, .19]], .05, .008)]) };
    },
    t: () => ({ // tank
      h: .86, body: [at(new T.RoundedBoxGeometry(.64, .2, .36, 2, .06), 0, .36, 0), cyl(.19, .23, .17, -.04, .54, 0, 24), egg(.185, -.04, .62, 0, 1, .5, 1), new T.CylinderGeometry(.045, .055, .46, 14).rotateZ(-Math.PI / 2 + .1).translate(.34, .6, 0)].concat(both(z => at(new T.RoundedBoxGeometry(.76, .25, .15, 3, .11), 0, .24, z * .255)), [turned([[0, .02], [.37, .02, 1], [.385, .05], [.36, .1, 1], [0, .11]])]),
      accent: [torus(.372, .02, .065), new T.CylinderGeometry(.07, .07, .1, 14).rotateZ(-Math.PI / 2 + .1).translate(.56, .622, 0), cyl(.07, .075, .06, -.1, .72, .03, 14), cyl(.007, .007, .26, -.18, .78, -.1, 6)].concat([-.25, -.085, .085, .25].flatMap(x => both(z => new T.CylinderGeometry(.062, .062, .02, 14).rotateX(Math.PI / 2).translate(x, .23, z * .335)))),
    }),
    u: () => { // unicorn
      const h = horse(1, .14), g = cone(.042, .44, 12), p = g.attributes.position; for (let i = 0; i < p.count; i++) { const y = p.getY(i), a = Math.atan2(p.getZ(i), p.getX(i)); const k = 1 + .16 * Math.sin(a * 2 + y * 38); p.setX(i, p.getX(i) * k); p.setZ(i, p.getZ(i) * k); } g.computeVertexNormals();
      return { h: 1.4, body: [turned(FOOT.concat([[.29, .18], [.19, .24], [.26, .3, 1], [.26, .33, 1], [0, .34]])), h.body], accent: [foot(), torus(.258, .02, .315), g.rotateZ(-.72).translate(.24, 1.19, 0)].concat(h.accent, around(5, .225, (x, z, a) => star(.05, .012).rotateY(Math.PI / 2 - a).translate(x, .235, z))) };
    },
    v: () => ({ // bomber
      h: .98, body: [stand(), ball(.29, 0, .5, 0, 26), cyl(.095, .11, .1, .04, .79, 0, 18)].concat(both(z => egg(.085, .06, .2, z * .13, 1.5, .7, 1))),
      accent: [foot(), torus(.292, .02, .5), taper([[.04, .83, 0], [.05, .92, 0], [.13, .97, 0], [.2, .93, 0]], .02, .016), new T.IcosahedronGeometry(.05, 0).translate(.215, .925, 0)].concat(both(z => egg(.045, .25, .57, z * .1, .5, 1, 1)), both(z => at(new T.BoxGeometry(.03, .025, .12).rotateX(z * .5), .255, .645, z * .1))),
    }),
    w: () => ({ // wizard
      h: 1.36, body: [turned(FOOT.concat([[.27, .19], [.22, .36], [.15, .6], [.17, .68], [.08, .74]])), ball(.12, 0, .8, 0), turned([[.3, .85, 1], [.3, .875, 1], [.17, .89, 1], [.13, 1], [.075, 1.14], [0, 1.24]]), taper([[-.005, 1.13, 0], [-.05, 1.24, 0], [-.14, 1.29, 0]], .062, .02)].concat(both(z => taper([[.02, .66, z * .13], [.13, .56, z * .2], [.24, .6, z * .22]], .055, .045))),
      accent: [foot(), torus(.158, .022, .905), cone(.085, .26, 10).rotateX(Math.PI).scale(.7, 1, 1).translate(.1, .66, 0), cyl(.016, .016, 1, .26, .6, .23, 8), star(.085, .03).rotateY(Math.PI / 2).translate(.26, 1.17, .23)].concat(both(z => ball(.02, .11, .83, z * .045, 8)), [[.19, 1.0], [.1, 1.12]].map(p => star(.03, .01).rotateY(Math.PI / 2).translate(p[0] - .04, p[1], .02))),
    }),
    y: () => ({ // the Reality King
      h: 1.86, body: [turned(FOOT.concat([[.33, .19], [.23, .36], [.16, .7], [.15, .86], [.27, .94, 1], [.27, 1, 1], [.16, 1.02], [.18, 1.1], [.27, 1.24, 1], [.22, 1.24, 1], [0, 1.16]]))].concat(around(6, .245, (x, z, a) => cone(.055, .26, 4).rotateZ(-.2).rotateY(-a).translate(x, 1.34, z))),
      accent: [foot(), torus(.268, .026, .97), torus(.255, .02, 1.215), torus(.165, .018, .68)].concat(around(6, .29, (x, z) => ball(.032, x, 1.48, z, 10)), around(3, .37, (x, z, a) => new T.OctahedronGeometry(.055).scale(.7, 1.7, .7).rotateY(a).translate(x, 1.12 + .05 * Math.sin(a * 2), z))),
      spin: [new T.OctahedronGeometry(.13).scale(1, 1.5, 1), new T.RoundedBoxGeometry(.27, .045, .045, 1, .012), new T.RoundedBoxGeometry(.045, .045, .27, 1, .012)], spinY: 1.62,
    }),
  });

  const cache = {};
  function geo(t) {
    if (cache[t]) return cache[t];
    const d = BUILD[t]();
    return cache[t] = { h: d.h, float: !!d.float, body: merge(d.body), accent: merge(d.accent), spin: d.spin ? merge(d.spin) : null, spinY: d.spinY || 0, wing: d.wing ? clean(d.wing) : null };
  }

  /* One drawable piece. `root` stands on the square, `rig` pivots around the middle so pieces can tumble. */
  function build(t, side, seed) {
    const g = geo(t), root = new T.Group(), rig = new T.Group(), mid = g.h / 2;
    const mats = [bodyMaterial(side, seed), accentMaterial(side, seed)];
    const add = (geom, m) => { const x = new T.Mesh(geom, m); x.castShadow = true; x.receiveShadow = true; rig.add(x); return x; };
    add(g.body, mats[0]).position.y = -mid; add(g.accent, mats[1]).position.y = -mid;
    let spin = null, wings = null;
    if (g.spin) { spin = add(g.spin, mats[1]); spin.position.y = g.spinY - mid; spin.receiveShadow = false; }
    if (g.wing) {
      wings = [1, -1].map(s => { const piv = new T.Group(); piv.position.set(-.08, .62 - mid, s * .08); const m = new T.Mesh(g.wing, mats[1]); m.castShadow = true; m.rotation.y = -Math.PI / 2 * s; piv.add(m); rig.add(piv); piv.userData.s = s; return piv; });
    }
    rig.position.y = mid; root.add(rig);
    return { root, rig, mid, h: g.h, mats, spin, wings, float: g.float, spinY: g.spinY };
  }

  return Object.assign(api, { star, SETS, bake, build, geo, shared, NOISE, C, patch, uni });
})();

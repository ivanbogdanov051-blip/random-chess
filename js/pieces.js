/* Piece sets, procedural materials and procedural geometry. No image files: every
   surface is computed from 3D noise in the piece's own space, so there are no seams. */
const Pieces = (() => {
  const T = THREE;

  /* ---------- looks ---------- */
  // pattern: 0 cracked porcelain, 1 magma veins, 2 candy swirl, 3 marbled jade, 4 oil slick
  const SETS = {
    kiln: {
      name: 'Kiln', note: 'Porcelain and gold against molten obsidian',
      side: [
        { base: '#f6efe2', b2: '#e4d8c4', vein: '#d8942a', glow: 0, pattern: 0, rough: .2, metal: 0, accent: '#eab04a', aMetal: .85, aRough: .25, aGlow: .26, shard: ['#f6efe2', '#e0a33a'] },
        { base: '#1b1f27', b2: '#353a47', vein: '#ff5a1f', glow: 3.6, pattern: 1, rough: .2, metal: .1, accent: '#ff6a2b', aMetal: .2, aRough: .35, aGlow: .85, shard: ['#20242d', '#ff6a2b'] },
      ],
      light: '#c9a877', light2: '#dcc299', dark: '#1f5f5f', dark2: '#357f7b', frame: '#173b41', core: '#ff7a3d',
      sky: ['#0d2a30', '#1f5a5e', '#e98d55'], key: '#ffe9cf', rim: '#5fd6d0',
    },
    sugar: {
      name: 'Sugar', note: 'Swirled candy against mint liquorice',
      side: [
        { base: '#fff3ee', b2: '#ff7f9f', vein: '#ffffff', glow: 0, pattern: 2, rough: .12, metal: 0, accent: '#ffc83d', aMetal: .1, aRough: .2, aGlow: .15, shard: ['#fff3ee', '#ff7f9f'] },
        { base: '#241a26', b2: '#1fae96', vein: '#1fae96', glow: 0, pattern: 2, rough: .12, metal: 0, accent: '#48f0c8', aMetal: .1, aRough: .2, aGlow: .7, shard: ['#241a26', '#1fae96'] },
      ],
      light: '#dd9a80', light2: '#f0b79d', dark: '#c4504f', dark2: '#d96f69', frame: '#7c2f45', core: '#ffd34d',
      sky: ['#a63f56', '#f0907c', '#ffe3a8'], key: '#fff3e0', rim: '#ffb3c4',
    },
    abyss: {
      name: 'Abyss', note: 'Sea jade against oil-slick chrome',
      side: [
        { base: '#d9f2df', b2: '#6fc7a4', vein: '#f7e7a6', glow: 0, pattern: 3, rough: .18, metal: 0, accent: '#f3dc8c', aMetal: .85, aRough: .25, aGlow: .24, shard: ['#bfe8d0', '#f3dc8c'] },
        { base: '#141a2e', b2: '#26345e', vein: '#4fc3ff', glow: .25, pattern: 4, rough: .16, metal: .75, accent: '#59d8ff', aMetal: .2, aRough: .3, aGlow: 1.2, shard: ['#1c2440', '#59d8ff'] },
      ],
      light: '#8fa6ab', light2: '#b3c6c8', dark: '#2a4a72', dark2: '#416a96', frame: '#14263c', core: '#49d3e8',
      sky: ['#0b1a2c', '#1b4668', '#8fd6c4'], key: '#eaf6ff', rim: '#7fe3ff',
    },
  };

  const shared = { uTime: { value: 0 }, uBig: { value: 0 }, uGlowK: { value: 1 }, uN: { value: null } };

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
    `vec3 q=vOP*3.1+uSeed; q+=.5*vec3(vn(q*1.7),vn(q*1.7+9.),vn(q*1.7+21.)); vec2 v=vor(q); float e=v.y-v.x;
     float mask=smoothstep(.40,.52,fbm(vOP*2.2+uSeed*1.3)); float ln=(1.-smoothstep(.045,.085,e))*mask;
     pC=mix(mix(uBase,uB2,fbm(vOP*5.+uSeed)*.45),uVein,ln); pE=uVein*ln*.42; pM=ln*.75; pR=mix(uRough,.25,ln);`,
    `vec3 q=vOP*2.6+uSeed; float n=fbm(q+vec3(0.,-uTime*.05,0.)+.6*vn(q*1.4)); float r=1.-abs(2.*n-1.); float ln=smoothstep(.93,.995,r);
     float halo=smoothstep(.8,1.,r); pC=mix(uBase,uB2,fbm(q*2.2)*.8); pC*=1.-ln*.8;
     pE=uVein*(ln+halo*.06)*uGlow*(.75+.25*sin(uTime*1.7+q.y*3.+q.x*2.)); pR=mix(uRough,.6,ln);`,
    `float a=atan(vOP.z,vOP.x); float s=sin(a*3.+vOP.y*13.+uSeed+vn(vOP*4.+uSeed)*.7); float w=fwidth(s)+.04; float ln=smoothstep(-w,w,s-.12);
     pC=mix(uBase,uB2,ln); pC*=.94+.06*vn(vOP*30.);`,
    `vec3 q=vOP*2.4+uSeed; float n=fbm(q+1.6*fbm(q*1.3)); pC=mix(uBase,uB2,smoothstep(.3,.72,n)); float r=1.-abs(2.*fbm(q*1.6+4.)-1.);
     float ln=smoothstep(.95,.99,r); pC=mix(pC,uVein,ln); pM=ln; pR=mix(uRough,.3,ln);`,
    `vec3 q=vOP*1.9+uSeed; float n=fbm(q+1.3*fbm(q*1.5+uTime*.03)); vec3 ir=.5+.5*cos(6.2831*(n*1.9+vOP.y*.4+vec3(.0,.33,.62)));
     pC=mix(uBase,ir*vec3(.55,.75,1.),.55*smoothstep(.25,.75,n)); float ln=smoothstep(.94,.99,1.-abs(2.*n-1.)); pE=uVein*ln*uGlow;`,
  ];

  const api = { gloss: true };
  const C = h => new T.Color(h);

  function patch(mat, uniforms, body, key) {
    mat.onBeforeCompile = sh => {
      Object.assign(sh.uniforms, uniforms, shared);
      sh.vertexShader = sh.vertexShader
        .replace('#include <common>', '#include <common>\nvarying vec3 vOP; uniform float uBig;')
        .replace('#include <begin_vertex>', 'vec3 transformed = position; vOP = position; transformed.xz *= 1. + uBig * smoothstep(.35, 1., position.y);');
      sh.fragmentShader = sh.fragmentShader
        .replace('#include <common>', '#include <common>\nvarying vec3 vOP; uniform float uTime,uSeed,uDis,uFlash,uGlow,uRough,uGlowK; uniform vec3 uBase,uB2,uVein,uFlashC;' + NOISE)
        .replace('#include <color_fragment>', `#include <color_fragment>
          vec3 pC=uBase,pE=vec3(0.); float pM=metalness,pR=uRough;
          { ${body} }
          float dn=0.; if(uDis>.001){ dn=vn(vOP*9.+uSeed)*.7+vn(vOP*21.)*.3; if(dn<uDis*1.08-.04) discard; pE+=uFlashC*4.*(1.-smoothstep(0.,.09,dn-uDis*1.08+.04)); }
          diffuseColor.rgb=pC;`)
        .replace('#include <roughnessmap_fragment>', 'float roughnessFactor = pR;')
        .replace('#include <metalnessmap_fragment>', 'float metalnessFactor = pM;')
        .replace('#include <emissivemap_fragment>', 'totalEmissiveRadiance = pE*uGlowK + uFlashC*uFlash;');
    };
    mat.customProgramCacheKey = () => key;
    mat.userData.u = uniforms;
    return mat;
  }

  function bodyMaterial(side, seed) {
    const m = new T.MeshPhysicalMaterial({ roughness: side.rough, metalness: side.metal, clearcoat: api.gloss ? 1 : 0, clearcoatRoughness: .12, envMapIntensity: 1.1 });
    return patch(m, {
      uSeed: { value: seed }, uDis: { value: 0 }, uFlash: { value: 0 }, uFlashC: { value: C(side.accent) }, uGlow: { value: side.glow }, uRough: { value: side.rough },
      uBase: { value: C(side.base) }, uB2: { value: C(side.b2) }, uVein: { value: C(side.vein) },
    }, PATTERN[side.pattern], 'body' + side.pattern + api.gloss);
  }
  function accentMaterial(side, seed) {
    const m = new T.MeshStandardMaterial({ roughness: side.aRough, metalness: side.aMetal, envMapIntensity: 1.3 });
    return patch(m, {
      uSeed: { value: seed }, uDis: { value: 0 }, uFlash: { value: 0 }, uFlashC: { value: C(side.accent) }, uGlow: { value: side.aGlow }, uRough: { value: side.aRough },
      uBase: { value: C(side.accent) }, uB2: { value: C(side.accent) }, uVein: { value: C(side.accent) },
    }, 'pE=uVein*uGlow*(.85+.15*sin(uTime*2.+uSeed));', 'accent');
  }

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
      spin: [at(new T.TorusGeometry(.27, .011, 5, 36).rotateX(Math.PI / 2 + .35), 0, 0, 0), ball(.034, .27, 0, 0, 12)], spinY: .95,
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
      return { h: 1.42, body: [turned(FOOT.concat([[.26, .19], [.155, .36], [.125, .54], [.23, .63, 1], [.23, .67, 1], [0, .68]])), h.body], accent: [foot(), torus(.23, .022, .65)].concat(h.accent), spin: [at(new T.TorusGeometry(.34, .012, 5, 36).rotateX(Math.PI / 2 + .3), 0, 0, 0), ball(.036, .34, 0, 0, 12), ball(.036, -.34, 0, 0, 12)], spinY: .95 };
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
      wings = [1, -1].map(s => { const piv = new T.Group(); piv.position.set(-.08, .62 - mid, s * .08); const m = new T.Mesh(g.wing, mats[1]); m.castShadow = true; m.rotation.y = -Math.PI / 2 * s; mats[1].side = T.DoubleSide; piv.add(m); rig.add(piv); piv.userData.s = s; return piv; });
    }
    rig.position.y = mid; root.add(rig);
    return { root, rig, mid, h: g.h, mats, spin, wings, float: g.float, spinY: g.spinY };
  }

  return Object.assign(api, { SETS, bake, build, geo, shared, NOISE, C, patch });
})();

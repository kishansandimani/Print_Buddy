/* PrintReady detailed 3D printer model (Creality Ender style) for the Printer Simulator.
   Builds a bed-slinger FDM printer from primitives: aluminium V-slot frame, rails and wheels, lead screw, textured magnetic build plate,
   Bowden extruder, hotend with heatsink and cooling fans, PTFE tube and a filament spool. Needs Three.js r128. Units are millimetres.
   Exposes window.PRModel = { getKit, tools, makeTube, models, ender, env, table }.  PRModel.models is the registry of printer models (this file adds 'ender';
   printer-models.js adds 'i3', 'corexy' and 'tower'). The simulator falls back to its simple model if anything here throws. */
(function () {
'use strict';
const PRModel = {};
window.PRModel = PRModel;
const TAU = Math.PI * 2;
const rng = seed => () => { seed |= 0; seed = seed + 0x6D2B79F5 | 0; let t = Math.imul(seed ^ seed >>> 15, 1 | seed); t = t + Math.imul(t ^ t >>> 7, 61 | t) ^ t; return ((t ^ t >>> 14) >>> 0) / 4294967296; };

/* ---------- shared resources (geometry, materials, textures are built once and reused for every printer) ---------- */
PRModel.getKit = function (T, renderer) {
  if (T.__prKit) return T.__prKit;
  const kit = { cache: {}, mats: {}, texs: {} };
  kit.keep = o => { o.userData = o.userData || {}; o.userData.keep = true; return o; };
  kit.g = (type, a, b, c, d, e) => {
    const k = [type, a, b, c, d, e].join('|');
    if (kit.cache[k]) return kit.cache[k];
    let g;
    if (type === 'box') g = new T.BoxGeometry(a, b, c);
    else if (type === 'cyl') { g = new T.CylinderGeometry(a, b, c, d || 24); if (e === 'x') g.rotateZ(Math.PI / 2); else if (e === 'z') g.rotateX(Math.PI / 2); }
    else if (type === 'sph') g = new T.SphereGeometry(a, b || 12, c || 10);
    else throw new Error('unknown geometry ' + type);
    return (kit.cache[k] = kit.keep(g));
  };
  kit.m = (color, metal, rough, extra, name) => {
    const k = [color, metal, rough, name || ''].join('|');
    if (kit.mats[k]) return kit.mats[k];
    return (kit.mats[k] = kit.keep(new T.MeshStandardMaterial(Object.assign({ color, metalness: metal, roughness: rough, envMapIntensity: 0.8 }, extra || {}))));
  };
  kit.basic = (color, name) => {
    const k = 'basic|' + color + '|' + (name || '');
    return kit.mats[k] || (kit.mats[k] = kit.keep(new T.MeshBasicMaterial({ color })));
  };
  const canvasTex = (w, h, draw) => {
    const cv = document.createElement('canvas'); cv.width = w; cv.height = h;
    draw(cv.getContext('2d'), w, h);
    const t = new T.CanvasTexture(cv);
    t.wrapS = T.RepeatWrapping; t.wrapT = T.RepeatWrapping;
    t.anisotropy = renderer ? Math.min(8, renderer.capabilities.getMaxAnisotropy()) : 4;
    return kit.keep(t);
  };
  kit.tex = name => {
    if (kit.texs[name]) return kit.texs[name];
    let t;
    if (name === 'pei') {            // textured powder-coated magnetic spring-steel plate
      t = canvasTex(512, 512, (g, w, h) => {
        const r = rng(7);
        g.fillStyle = '#2b2d33'; g.fillRect(0, 0, w, h);
        for (let i = 0; i < 9000; i++) { g.fillStyle = r() > 0.5 ? 'rgba(255,255,255,' + (0.03 + 0.12 * r()) + ')' : 'rgba(0,0,0,' + (0.1 + 0.25 * r()) + ')'; g.fillRect(r() * w, r() * h, 1 + (r() > 0.8 ? 1 : 0), 1 + (r() > 0.8 ? 1 : 0)); }
        g.strokeStyle = 'rgba(255,255,255,0.045)'; g.lineWidth = 1;
        for (let i = 0; i <= w; i += 4) { g.beginPath(); g.moveTo(i, 0); g.lineTo(i, h); g.stroke(); g.beginPath(); g.moveTo(0, i); g.lineTo(w, i); g.stroke(); }
        const gr = g.createLinearGradient(0, 0, w, h); gr.addColorStop(0, 'rgba(255,255,255,0.0)'); gr.addColorStop(0.5, 'rgba(255,255,255,0.07)'); gr.addColorStop(1, 'rgba(255,255,255,0.0)');
        g.fillStyle = gr; g.fillRect(0, 0, w, h);
      });
    } else if (name === 'screw') {   // T8 lead screw thread
      t = canvasTex(64, 128, (g, w, h) => {
        g.fillStyle = '#9aa0a8'; g.fillRect(0, 0, w, h); g.strokeStyle = '#4a4f58'; g.lineWidth = 5;
        for (let y = -w; y < h + w; y += 16) { g.beginPath(); g.moveTo(0, y + w * 0.5); g.lineTo(w, y); g.stroke(); }
      });
    } else if (name === 'winding') { // wound filament: rings along the spool
      t = canvasTex(64, 64, (g, w, h) => {
        const r = rng(3); g.fillStyle = '#ffffff'; g.fillRect(0, 0, w, h);
        for (let y = 0; y < h; y += 2) { g.fillStyle = 'rgba(0,0,0,' + (0.12 + 0.2 * r()) + ')'; g.fillRect(0, y, w, 1); }
      });
    } else if (name === 'wood') {    // workbench top
      t = canvasTex(512, 512, (g, w, h) => {
        const r = rng(11); const gr = g.createLinearGradient(0, 0, 0, h); gr.addColorStop(0, '#5a3f2b'); gr.addColorStop(1, '#6f4e35'); g.fillStyle = gr; g.fillRect(0, 0, w, h);
        for (let i = 0; i < 260; i++) { g.strokeStyle = 'rgba(' + (r() > 0.5 ? '20,10,0' : '255,220,170') + ',' + (0.05 + 0.1 * r()) + ')'; g.lineWidth = 0.6 + r() * 1.6; const y = r() * h; g.beginPath(); g.moveTo(0, y); g.bezierCurveTo(w * 0.3, y + (r() - 0.5) * 8, w * 0.6, y + (r() - 0.5) * 8, w, y + (r() - 0.5) * 6); g.stroke(); }
      });
    } else throw new Error('unknown texture ' + name);
    return (kit.texs[name] = t);
  };
  /* small LCD panel with text (static, drawn once) */
  kit.screen = (a, b) => {
    const k = 'screen|' + a + '|' + b;
    if (kit.mats[k]) return kit.mats[k];
    const t = canvasTex(256, 128, (g, w, h) => {
      g.fillStyle = '#0b3a52'; g.fillRect(0, 0, w, h);
      g.strokeStyle = '#7fe3ff'; g.lineWidth = 3; g.strokeRect(3, 3, w - 6, h - 6);
      g.textBaseline = 'top'; g.fillStyle = '#7fe3ff'; g.font = 'bold 24px sans-serif'; g.fillText(a, 14, 16);
      g.fillStyle = '#bfefff'; g.font = '17px sans-serif'; g.fillText(b, 14, 56);
      g.fillStyle = '#ffd27a'; g.fillText('Ready', 14, 90);
    });
    t.wrapS = T.ClampToEdgeWrapping; t.wrapT = T.ClampToEdgeWrapping;
    return (kit.mats[k] = kit.keep(new T.MeshBasicMaterial({ map: t })));
  };
  /* 2020 / 2040 V-slot aluminium extrusion: real T-slot outline with centre bores, depth 1 (scaled to the beam length). Cross-section in local XY, length along Z. */
  kit.prof = (wu, hu) => {
    const key = 'prof|' + wu + 'x' + hu;
    if (kit.cache[key]) return kit.cache[key];
    const w = 20 * wu, h = 20 * hu, x0 = -w / 2, y0 = -h / 2, x1 = w / 2, y1 = h / 2;
    const slot = [[6.9, 0], [6.9, 1.8], [4.6, 1.8], [4.6, 3.6], [7.0, 6.2], [13.0, 6.2], [15.4, 3.6], [15.4, 1.8], [13.1, 1.8], [13.1, 0]];
    const pts = [[x0 + 1.2, y0]];
    for (let k = 0; k < wu; k++) { slot.forEach(s => pts.push([x0 + 20 * k + s[0], y0 + s[1]])); }
    pts.push([x1 - 1.2, y0], [x1, y0 + 1.2]);
    for (let k = 0; k < hu; k++) { slot.forEach(s => pts.push([x1 - s[1], y0 + 20 * k + s[0]])); }
    pts.push([x1, y1 - 1.2], [x1 - 1.2, y1]);
    for (let k = 0; k < wu; k++) { slot.forEach(s => pts.push([x1 - 20 * k - s[0], y1 - s[1]])); }
    pts.push([x0 + 1.2, y1], [x0, y1 - 1.2]);
    for (let k = 0; k < hu; k++) { slot.forEach(s => pts.push([x0 + s[1], y1 - 20 * k - s[0]])); }
    pts.push([x0, y0 + 1.2]);
    const shape = new T.Shape(); shape.moveTo(pts[0][0], pts[0][1]); for (let i = 1; i < pts.length; i++) shape.lineTo(pts[i][0], pts[i][1]); shape.closePath();
    for (let i = 0; i < wu; i++) for (let j = 0; j < hu; j++) { const hole = new T.Path(); hole.absarc(x0 + 10 + 20 * i, y0 + 10 + 20 * j, 2.1, 0, TAU, true); shape.holes.push(hole); }
    const g = new T.ExtrudeGeometry(shape, { depth: 1, bevelEnabled: false }); g.translate(0, 0, -0.5);
    return (kit.cache[key] = kit.keep(g));
  };
  T.__prKit = kit;
  return kit;
};

/* ---------- studio lighting for reflections: a small room with soft boxes, converted to an environment map ---------- */
PRModel.env = function (T, renderer) {
  if (!renderer || !T.PMREMGenerator) return null;
  if (renderer.__prEnv) return renderer.__prEnv;
  const sc = new T.Scene();
  const room = new T.Mesh(new T.BoxGeometry(80, 50, 80), new T.MeshBasicMaterial({ color: 0x2a2540, side: T.BackSide })); sc.add(room);
  const panel = (w, h, x, y, z, rx, ry, color, k) => { const m = new T.Mesh(new T.PlaneGeometry(w, h), new T.MeshBasicMaterial({ color: new T.Color(color).multiplyScalar(k), side: T.DoubleSide })); m.position.set(x, y, z); m.rotation.set(rx, ry, 0); sc.add(m); };
  panel(36, 26, 0, 24, 0, Math.PI / 2, 0, 0xffffff, 5);            // big soft box overhead
  panel(22, 30, -38, 8, 8, 0, Math.PI / 2, 0xffd9b0, 3.2);          // warm key light
  panel(22, 30, 38, 8, -8, 0, Math.PI / 2, 0xbcd8ff, 2.6);          // cool fill
  panel(40, 14, 0, 6, -38, 0, 0, 0xe0d0ff, 1.8);                    // back strip
  const pm = new T.PMREMGenerator(renderer);
  const rt = pm.fromScene(sc, 0.04); pm.dispose();
  return (renderer.__prEnv = rt.texture);
};

/* ---------- workbench the printer stands on ---------- */
PRModel.table = function (T, kit, p, topY) {
  const g = new T.Group();
  const wood = kit.m(0xffffff, 0.05, 0.75, { map: kit.tex('wood') }, 'wood');
  const top = new T.Mesh(kit.g('box', p.W + 560, 28, p.D + 460), wood); top.position.set(0, topY - 14, 0); top.receiveShadow = true; g.add(top);
  const edge = new T.Mesh(kit.g('box', p.W + 566, 4, p.D + 466), kit.m(0x2a1d14, 0, 0.8)); edge.position.set(0, topY - 26, 0); g.add(edge);
  return g;
};

/* ---------- a tube whose shape follows four control points (updated in place, no new geometry per frame) ---------- */
function makeTube(T, radius, mat, N, R) {
  const geo = new T.BufferGeometry(), pos = new Float32Array((N + 1) * R * 3), nor = new Float32Array((N + 1) * R * 3), idx = [];
  for (let i = 0; i < N; i++) for (let j = 0; j < R; j++) { const a = i * R + j, b = i * R + (j + 1) % R, c = (i + 1) * R + j, d = (i + 1) * R + (j + 1) % R; idx.push(a, c, b, b, c, d); }
  geo.setIndex(idx); geo.setAttribute('position', new T.BufferAttribute(pos, 3)); geo.setAttribute('normal', new T.BufferAttribute(nor, 3));
  const mesh = new T.Mesh(geo, mat); mesh.frustumCulled = false;
  const P = new Array(N + 1);
  mesh.userData.update = (p0, p1, p2, p3) => {
    for (let i = 0; i <= N; i++) { const t = i / N, u = 1 - t, a = u * u * u, b = 3 * u * u * t, c = 3 * u * t * t, d = t * t * t;
      P[i] = [a * p0[0] + b * p1[0] + c * p2[0] + d * p3[0], a * p0[1] + b * p1[1] + c * p2[1] + d * p3[1], a * p0[2] + b * p1[2] + c * p2[2] + d * p3[2]]; }
    for (let i = 0; i <= N; i++) {
      const A = P[Math.max(0, i - 1)], B = P[Math.min(N, i + 1)];
      let tx = B[0] - A[0], ty = B[1] - A[1], tz = B[2] - A[2]; const tl = Math.hypot(tx, ty, tz) || 1; tx /= tl; ty /= tl; tz /= tl;
      let ux = 0, uy = 1, uz = 0; if (Math.abs(ty) > 0.9) { ux = 1; uy = 0; }
      let n1x = ty * uz - tz * uy, n1y = tz * ux - tx * uz, n1z = tx * uy - ty * ux; const l1 = Math.hypot(n1x, n1y, n1z) || 1; n1x /= l1; n1y /= l1; n1z /= l1;
      const n2x = ty * n1z - tz * n1y, n2y = tz * n1x - tx * n1z, n2z = tx * n1y - ty * n1x;
      for (let j = 0; j < R; j++) { const a = j / R * TAU, c = Math.cos(a), s = Math.sin(a), k = (i * R + j) * 3;
        const nx = c * n1x + s * n2x, ny = c * n1y + s * n2y, nz = c * n1z + s * n2z;
        nor[k] = nx; nor[k + 1] = ny; nor[k + 2] = nz; pos[k] = P[i][0] + nx * radius; pos[k + 1] = P[i][1] + ny * radius; pos[k + 2] = P[i][2] + nz * radius; }
    }
    geo.attributes.position.needsUpdate = true; geo.attributes.normal.needsUpdate = true;
  };
  return mesh;
}

/* ---------- shared building blocks for the other printer models (printer-models.js) ---------- */
PRModel.makeTube = makeTube;
PRModel.tools = function (T, kit, root) {
  const M = kit.m;
  const mats = { al: M(0xc9ced6, 0.92, 0.3), steel: M(0x9aa0a8, 0.95, 0.25), dark: M(0x15171c, 0.3, 0.6), plast: M(0x20232a, 0.15, 0.55), brass: M(0xcfa24a, 0.92, 0.26),
    white: M(0xeceef2, 0.1, 0.5), rubber: M(0x111214, 0, 0.9), motor: M(0x2b2f38, 0.6, 0.4), bedAl: M(0x2a2e35, 0.7, 0.45), blade: M(0x0e0f12, 0.2, 0.5),
    flange: M(0xdfe3ea, 0.05, 0.6), rod: M(0xdfe4ea, 1, 0.12), sock: M(0xe8a317, 0, 0.85), mag: M(0x6a4a2c, 0.2, 0.7),
    glass: M(0x9fb4c8, 0.1, 0.1, { transparent: true, opacity: 0.16, depthWrite: false, side: T.DoubleSide }, 'glass'),
    cable: M(0x1a1c20, 0, 0.7, { side: T.DoubleSide }, 'cable'), ptfe: M(0xf2f4f6, 0.05, 0.45, { side: T.DoubleSide }, 'ptfe') };
  const t = { M, mats };
  t.mesh = (geo, mat, x, y, z, par) => { const o = new T.Mesh(geo, mat); o.position.set(x, y, z); (par || root).add(o); return o; };
  t.box = (w, h, d, mat, x, y, z, par) => t.mesh(kit.g('box', w, h, d), mat, x, y, z, par);
  t.cyl = (rt, rb, h, mat, x, y, z, par, ax, seg) => t.mesh(kit.g('cyl', rt, rb, h, seg || 24, ax), mat, x, y, z, par);
  /* aluminium extrusion wu x hu units (20 mm each), len along dir ('x' | 'y' | 'z') */
  t.beam = (wu, hu, len, mat, x, y, z, dir, par) => { const o = new T.Mesh(kit.prof(wu, hu), mat); o.scale.set(1, 1, len); if (dir === 'y') o.rotation.x = -Math.PI / 2; else if (dir === 'x') o.rotation.y = Math.PI / 2; o.position.set(x, y, z); (par || root).add(o); return o; };
  t.bolt = (x, y, z, ax, par, r) => { r = r || 3.3; t.cyl(r, r, 2.8, mats.steel, x, y, z, par, ax, 12); t.cyl(r * 0.5, r * 0.5, 3.2, mats.dark, x, y, z, par, ax, 6); };
  t.wheel = (x, y, z, r, w, ax, par) => { const g = new T.Group(); g.position.set(x, y, z); (par || root).add(g); t.cyl(r, r, w, mats.plast, 0, 0, 0, g, ax, 28); t.cyl(r * 0.45, r * 0.45, w + 1.2, mats.steel, 0, 0, 0, g, ax, 16); t.cyl(r * 0.2, r * 0.2, w + 1.6, mats.dark, 0, 0, 0, g, ax, 8); return g; };
  /* smooth rod along x / y / z */
  t.rod = (r, len, ax, x, y, z, par) => t.cyl(r, r, len, mats.rod, x, y, z, par, ax === 'y' ? undefined : ax, 16);
  /* square fan with spinning blades. ax = direction the fan faces ('x' | 'y' | 'z'). Returns the blade group: spin it with .rotation.z */
  t.fan = (par, x, y, z, size, th, ax, hubMat) => {
    const g = new T.Group(); g.position.set(x, y, z); (par || root).add(g);
    const og = new T.Group(); if (ax === 'x') og.rotation.y = Math.PI / 2; else if (ax === 'y') og.rotation.x = -Math.PI / 2; g.add(og);
    t.box(size, size, th, mats.plast, 0, 0, 0, og); t.cyl(size * 0.46, size * 0.46, th + 0.4, mats.dark, 0, 0, 0, og, 'z', 28);
    for (const sx of [-1, 1]) for (const sy of [-1, 1]) t.bolt(sx * size * 0.4, sy * size * 0.4, th / 2, 'z', og, 2.2);
    const bl = new T.Group(); bl.position.z = th / 2 + 0.2; og.add(bl);
    for (let k = 0; k < 7; k++) { const a = k / 7 * TAU, b = new T.Mesh(kit.g('box', size * 0.34, size * 0.13, 0.8), mats.blade); b.position.set(Math.cos(a) * size * 0.2, Math.sin(a) * size * 0.2, 0); b.rotation.z = a + 0.5; bl.add(b); }
    t.cyl(size * 0.12, size * 0.12, 1.6, hubMat || mats.steel, 0, 0, th / 2 + 0.4, og, 'z', 16);
    return bl;
  };
  /* hotend with its tip at the origin of `head`: nozzle, heater block with silicone sock, heat break, finned heatsink. Returns the glow sphere */
  t.hotend = (head, o) => {
    o = o || {}; const fins = o.fins || 9;
    t.cyl(3.2, 0.5, 3, mats.brass, 0, 1.5, 0, head, undefined, 16); t.cyl(3.7, 3.7, 5, mats.brass, 0, 5.5, 0, head, undefined, 6);
    t.box(16, 11, 20, mats.brass, 0, 13.5, 0, head); t.box(18, 12.4, 22, o.sock || mats.sock, 0, 13.5, 0, head);
    t.cyl(3, 3, 10, mats.steel, 0, 24, 0, head, undefined, 14);
    t.cyl(4.6, 4.6, 26, mats.al, 0, 41, 0, head, undefined, 16); for (let i = 0; i < fins; i++) t.cyl(12.5, 12.5, 1.4, mats.al, 0, 30 + i * 2.9, 0, head, undefined, 28);
    t.cyl(5, 5, 9, mats.steel, 0, 59, 0, head, undefined, 14);
    const glow = new T.Mesh(new T.SphereGeometry(1.5, 12, 10), new T.MeshBasicMaterial({ color: 0xffa94d })); glow.position.y = 0.6; glow.visible = false; head.add(glow);
    return glow;
  };
  /* filament spool lying on an x-axis holder: flanges, spokes, wound filament. Spin it with .rotation.x */
  t.spool = (par, x, y, z, R, width, color) => {
    const g = new T.Group(); g.position.set(x, y, z); (par || root).add(g);
    const wind = M(0xffffff, 0.05, 0.55, { map: kit.tex('winding'), color }, 'fil' + color);
    for (const s of [-1, 1]) { t.cyl(R, R, 3, mats.flange, s * (width / 2 + 1.5), 0, 0, g, 'x', 48); for (let k = 0; k < 6; k++) { const a = k / 6 * TAU; t.cyl(R * 0.17, R * 0.17, 3.4, mats.dark, s * (width / 2 + 1.5), R * 0.58 * Math.cos(a), R * 0.58 * Math.sin(a), g, 'x', 20); } }
    t.cyl(R * 0.8, R * 0.8, width, wind, 0, 0, 0, g, 'x', 48); t.cyl(R * 0.26, R * 0.26, width + 5.4, mats.dark, 0, 0, 0, g, 'x', 24); t.cyl(R * 0.4, R * 0.4, width + 0.4, mats.white, 0, 0, 0, g, 'x', 24);
    return g;
  };
  /* build plate: y = 0 is the printing surface. Returns the textured top */
  t.bedPlate = (par, w, d, o) => {
    o = o || {};
    const pei = M(o.tint || 0xdcdcdc, 0.55, 0.62, { map: kit.tex('pei'), bumpMap: kit.tex('pei'), bumpScale: 0.6 }, o.name || 'pei');
    kit.tex('pei').repeat.set(4, 4);
    t.box(w + 15, 1.2, d + 15, mats.al, 0, -0.6, 0, par);
    const top = t.mesh(new T.PlaneGeometry(w + 14, d + 14), pei, 0, 0.03, 0, par); top.rotation.x = -Math.PI / 2;
    t.box(w + 15, 0.8, d + 15, mats.mag, 0, -1.6, 0, par); t.box(w + 15, 4, d + 15, mats.bedAl, 0, -4, 0, par);
    return top;
  };
  return t;
};
PRModel.models = {};

/* ===================================================== the printer ===================================================== */
PRModel.ender = PRModel.models.ender = function (T, p, kit) {
  const { W, D, H } = p;
  const root = new T.Group();
  const M = kit.m, xU = W / 2 + 62, BY = 102, yTop = BY + H + 124;
  const mFrame = M(p.body, 0.8, 0.38), mAl = M(0xc9ced6, 0.92, 0.3), mSteel = M(0x9aa0a8, 0.95, 0.25), mDark = M(0x15171c, 0.3, 0.6), mPlast = M(0x20232a, 0.15, 0.55),
    mAcc = M(p.accent, 0.2, 0.45), mBrass = M(0xcfa24a, 0.92, 0.26), mSock = M(0xe8a317, 0, 0.85), mWhite = M(0xeceef2, 0.1, 0.5), mRubber = M(0x111214, 0, 0.9),
    mMotor = M(0x2b2f38, 0.6, 0.4), mBedAl = M(0x2a2e35, 0.7, 0.45), mMag = M(0x6a4a2c, 0.2, 0.7), mBlade = M(0x0e0f12, 0.2, 0.5), mFlange = M(0xdfe3ea, 0.05, 0.6),
    mFil = M(0xffffff, 0.05, 0.55, { map: kit.tex('winding'), color: 0xec4899 }, 'fil'), mFilLine = M(0xec4899, 0, 0.5, { side: T.DoubleSide }, 'filline'), mPtfe = M(0xf2f4f6, 0.05, 0.45, { side: T.DoubleSide }, 'ptfe'),
    mCable = M(0x1a1c20, 0, 0.7, { side: T.DoubleSide }, 'cable'), mScreen = kit.screen('PrintReady AI', String(p.name || 'Ender-3 style').slice(0, 24)), mGlow = new T.MeshBasicMaterial({ color: 0xffa94d });
  const mesh = (geo, mat, x, y, z, par) => { const o = new T.Mesh(geo, mat); o.position.set(x, y, z); (par || root).add(o); return o; };
  const box = (w, h, d, mat, x, y, z, par) => mesh(kit.g('box', w, h, d), mat, x, y, z, par);
  const cyl = (rt, rb, h, mat, x, y, z, par, ax, seg) => mesh(kit.g('cyl', rt, rb, h, seg || 24, ax), mat, x, y, z, par);
  const beam = (wu, hu, len, mat, x, y, z, dir) => { const o = new T.Mesh(kit.prof(wu, hu), mat); o.scale.set(1, 1, len); if (dir === 'y') o.rotation.x = -Math.PI / 2; else if (dir === 'x') o.rotation.y = Math.PI / 2; o.position.set(x, y, z); root.add(o); return o; };
  const bolt = (x, y, z, ax, par, r) => { r = r || 3.3; cyl(r, r, 2.8, mSteel, x, y, z, par, ax, 12); cyl(r * 0.5, r * 0.5, 3.2, mDark, x, y, z, par, ax, 6); };
  const wheel = (x, y, z, r, w, ax, par) => { const g = new T.Group(); g.position.set(x, y, z); (par || root).add(g); cyl(r, r, w, mPlast, 0, 0, 0, g, ax, 28); cyl(r * 0.45, r * 0.45, w + 1.2, mSteel, 0, 0, 0, g, ax, 16); cyl(r * 0.2, r * 0.2, w + 1.6, mDark, 0, 0, 0, g, ax, 8); return g; };

  /* ---------- base: cross beam, Y rail, feet ---------- */
  beam(2, 1, 2 * xU + 60, mFrame, 0, 18, 0, 'x');                       // cross beam (left-right)
  beam(2, 1, D + 230, mFrame, 0, 38, 0, 'z');                           // Y rail the bed rides on (front-back)
  for (const s of [-1, 1]) {
    box(40, 20, 40, mFrame, 0, 18, s * (D / 2 + 95)); cyl(13, 13, 8, mRubber, 0, 4, s * (D / 2 + 95));   // rail end blocks + feet
    cyl(13, 13, 8, mRubber, s * (xU + 12), 4, 0);                                                      // cross beam feet
    box(38, 18, 2.4, mDark, 0, 38, s * (D / 2 + 115 + 1.2)); box(2.4, 18, 38, mDark, s * (xU + 30 + 1.2), 18, 0);   // plastic end caps
    bolt(s * 10, 38, s * (D / 2 + 117), 'z'); bolt(s * (xU + 32), 18, 0, 'x');
  }
  /* ---------- uprights, top brace, brackets ---------- */
  const upLen = yTop - 20 - 28;
  for (const s of [-1, 1]) {
    beam(1, 2, upLen, mFrame, s * xU, 28 + upLen / 2, 0, 'y');
    for (const f of [-1, 1]) { box(26, 40, 3, mAl, s * xU, 50, f * 21.5); bolt(s * xU - 6, 42, f * 23.6, 'z'); bolt(s * xU + 6, 58, f * 23.6, 'z');
      box(26, 30, 3, mAl, s * xU, yTop - 40, f * 21.5); bolt(s * xU - 6, yTop - 46, f * 23.6, 'z'); bolt(s * xU + 6, yTop - 34, f * 23.6, 'z'); }
  }
  beam(2, 1, 2 * xU + 20, mFrame, 0, yTop - 10, 0, 'x');                // top brace
  for (const s of [-1, 1]) { box(3, 18, 38, mDark, s * (xU + 11.4), yTop - 10, 0); bolt(s * (xU + 13.5), yTop - 10, 0, 'x'); }

  /* ---------- Z axis: stepper, coupler, lead screw (the screw turns as the gantry moves) ---------- */
  const zx = -xU, zz = 45;
  box(44, 50, 4, mAl, zx, 57, 22); box(42, 40, 42, mMotor, zx, 54, zz); box(42.4, 3, 42.4, mSteel, zx, 75.5, zz); cyl(7, 7, 14, mAl, zx, 84, zz, root, undefined, 16);
  for (const sx of [-1, 1]) for (const sz of [-1, 1]) bolt(zx + sx * 15.5, 77.4, zz + sz * 15.5, undefined, root, 2.4);
  const screwTop = yTop - 50, screwLen = screwTop - 91, screwTex = kit.tex('screw');
  screwTex.repeat.set(1, screwLen / 16);
  const screw = cyl(4, 4, screwLen, M(0xffffff, 0.8, 0.4, { map: screwTex }, 'screw'), zx, 91 + screwLen / 2, zz, root, undefined, 16);
  box(44, 30, 4, mAl, zx, yTop - 38, 22); box(24, 22, 34, mFrame, zx, yTop - 50, 41);

  /* ---------- electronics box with LCD and knob (front right, under the bed) ---------- */
  box(100, 50, 140, mFrame, 84, 33, 130); box(96, 3, 136, mPlast, 84, 58.5, 130);   // low enough that the bed's levelling knobs clear it
  for (let i = 0; i < 6; i++) box(80, 1.6, 2.2, mDark, 84, 22 + i * 5, 200.4);
  box(64, 40, 6, mPlast, 84, 33, 202); box(54, 30, 1.2, mScreen, 84, 34, 205.4);
  cyl(9, 9, 8, mAcc, 120, 30, 203, root, 'z'); cyl(11, 11, 3, mDark, 120, 30, 200, root, 'z');

  /* ---------- spool holder on the right upright, with a spool of filament ---------- */
  const sy = yTop - 60, xs = xU + 55;
  box(6, 56, 34, mAl, xU + 13, sy, 0); for (const dz of [-10, 10]) for (const dy of [-18, 18]) bolt(xU + 16.4, sy + dy, dz, 'x', root, 2.6);
  cyl(7, 7, 108, mSteel, xU + 70, sy, 0, root, 'x', 20); cyl(14, 14, 10, mAcc, xU + 129, sy, 0, root, 'x', 24);
  const spool = new T.Group(); spool.position.set(xs, sy, 0); root.add(spool);
  for (const s of [-1, 1]) {
    cyl(100, 100, 3, mFlange, s * 30.5, 0, 0, spool, 'x', 48);
    for (let k = 0; k < 6; k++) { const a = k / 6 * TAU; cyl(17, 17, 3.4, mDark, s * 30.5, 58 * Math.cos(a), 58 * Math.sin(a), spool, 'x', 20); }
  }
  cyl(80, 80, 58, mFil, 0, 0, 0, spool, 'x', 48); cyl(26, 26, 63.4, mDark, 0, 0, 0, spool, 'x', 24); cyl(40, 40, 58.4, mWhite, 0, 0, 0, spool, 'x', 24);

  /* ---------- bed: the whole assembly slides front-to-back on the Y rail ---------- */
  const bed = new T.Group(); bed.position.y = BY; root.add(bed);
  const peiMat = M(0xdcdcdc, 0.55, 0.62, { map: kit.tex('pei'), bumpMap: kit.tex('pei'), bumpScale: 0.6 }, 'pei');
  kit.tex('pei').repeat.set(4, 4);
  box(W + 15, 1.2, D + 15, mAl, 0, -0.6, 0, bed);
  const top = mesh(new T.PlaneGeometry(W + 14, D + 14), peiMat, 0, 0.03, 0, bed); top.rotation.x = -Math.PI / 2;
  box(W + 15, 0.8, D + 15, mMag, 0, -1.6, 0, bed); box(W + 15, 4, D + 15, mBedAl, 0, -4, 0, bed);
  box(W + 6, 4, D + 6, mAl, 0, -28, 0, bed);                                        // carriage plate
  for (const sx of [-1, 1]) for (const sz of [-1, 1]) {
    const cx = sx * (W / 2 - 4), cz = sz * (D / 2 - 4);
    cyl(5.5, 5.5, 20, mSteel, cx, -16, cz, bed, undefined, 14); for (let k = 0; k < 6; k++) cyl(6.2, 6.2, 0.9, mSteel, cx, -8 - k * 3.2, cz, bed, undefined, 14);   // spring
    cyl(2, 2, 40, mDark, cx, -22, cz, bed, undefined, 8); cyl(11, 11, 8, mAcc, cx, -34, cz, bed, undefined, 24);                                           // screw + knob
  }
  const bedWheels = [];
  for (const sz of [-1, 1, 0]) for (const sx of [-1, 1]) bedWheels.push(wheel(sx * 12, -42, sz * (D / 2 - 30), 12, 9, 'x', bed));
  box(36, 12, 26, mDark, 0, -34, 0, bed);                                           // belt clamp
  for (const sx of [-1, 1]) { box(10, 14, 24, mDark, sx * (W / 2 + 7.5), 6, 0, bed); box(10, 3, 24, mSteel, sx * (W / 2 + 7.5), 14.5, 0, bed); }          // binder clips

  /* ---------- gantry: X beam, wheels, belt, X motor, Bowden extruder (moves up and down with Z) ---------- */
  const gan = new T.Group(); gan.position.y = BY; root.add(gan);
  const bw = 2 * xU - 21;
  const gb = beam(1, 2, bw, mFrame, 0, 46, -28, 'x'); gan.add(gb); root.remove(gb);
  const ganWheels = [];
  for (const s of [-1, 1]) {
    box(6, 64, 62, mAl, s * (xU - 19), 46, -13, gan);
    for (const wy of [-24, 24]) for (const wz of [-8, 8]) ganWheels.push(wheel(s * (xU - 12.5), 46 + wy, wz, 7.5, 7, 'x', gan));
    for (const dy of [-20, 20]) bolt(s * (xU - 22.4), 46 + dy, -26, 'x', gan, 3);
  }
  box(34, 22, 40, mAl, -xU + 3, 34, 41, gan); bolt(-xU - 8, 36, 56, 'z', gan, 3);                      // Z nut arm
  box(2 * xU - 70, 6, 1.4, mDark, 0, 56, -17.3, gan); box(2 * xU - 70, 6, 1.4, mDark, 0, 36, -17.3, gan);   // X belt
  cyl(9, 9, 8, mAl, -xU + 38, 46, -13, gan, 'z', 24); cyl(8, 8, 9, mAl, xU - 46, 46, -13, gan, 'z', 24);   // idler + motor pulley
  box(42, 42, 40, mMotor, xU - 46, 46, -78, gan); cyl(2.5, 2.5, 49, mSteel, xU - 46, 46, -33.5, gan, 'z', 10);
  // Bowden extruder at the right end
  const ex = new T.Group(); ex.position.set(xU - 34, 83, -28); gan.add(ex);
  box(36, 34, 16, mAl, 0, 0, 0, ex); box(42, 42, 23, mMotor, 0, 0, -19.5, ex); cyl(13, 13, 5, mDark, 0, 0, 10.5, ex, 'z', 24); box(10, 6, 26, mAcc, 6, 20, 2, ex);
  cyl(4, 4, 10, mSteel, -6, 22, -2, ex, undefined, 12); cyl(4, 4, 10, mSteel, -23, 0, 5, ex, 'x', 12);
  const exInlet = [xU - 40, 110, -26], exOutlet = [xU - 62, 83, -23];       // anchors in gantry space

  /* ---------- hotend carriage (slides along the X beam) ---------- */
  const head = new T.Group(); gan.add(head);
  const headWheels = [];
  box(54, 70, 6, mAl, 0, 46, -15, head);
  for (const wx of [-15, 15]) headWheels.push(wheel(wx, 75.5, -22, 9.5, 7, 'z', head)); headWheels.push(wheel(0, 16.5, -22, 9.5, 7, 'z', head));
  for (const wx of [-20, 20]) for (const wy of [28, 64]) bolt(wx, wy, -11.4, 'z', head, 2.6);
  box(32, 46, 6, mPlast, 0, 30, -9, head);                                       // hotend mounting plate
  // nozzle, heater block with silicone sock, heat break, finned heatsink
  cyl(3.2, 0.5, 3, mBrass, 0, 1.5, 0, head, undefined, 16); cyl(3.7, 3.7, 5, mBrass, 0, 5.5, 0, head, undefined, 6);
  box(16, 11, 20, mBrass, 0, 13.5, 0, head); box(18, 12.4, 22, mSock, 0, 13.5, 0, head);
  cyl(3, 3, 10, mSteel, 0, 24, 0, head, undefined, 14);
  cyl(4.6, 4.6, 26, mAl, 0, 41, 0, head, undefined, 16); for (let i = 0; i < 9; i++) cyl(12.5, 12.5, 1.4, mAl, 0, 30 + i * 2.9, 0, head, undefined, 28);
  cyl(5, 5, 9, mSteel, 0, 59, 0, head, undefined, 14); cyl(6, 6, 3, mAcc, 0, 63, 0, head, undefined, 14);   // PTFE coupler
  // heatsink fan: shroud, frame, spinning blades
  box(22, 34, 8, mPlast, 0, 41, 14, head); box(40, 40, 10, mPlast, 0, 41, 23, head);
  cyl(18, 18, 10.4, mDark, 0, 41, 23, head, 'z', 28);
  for (const sx of [-1, 1]) for (const sy2 of [-1, 1]) bolt(sx * 16, 41 + sy2 * 16, 28.4, 'z', head, 2.2);
  const fanH = new T.Group(); fanH.position.set(0, 41, 27.8); head.add(fanH);
  for (let k = 0; k < 7; k++) { const b = new T.Mesh(kit.g('box', 14, 5, 0.8), mBlade); b.position.set(Math.cos(k / 7 * TAU) * 8.5, Math.sin(k / 7 * TAU) * 8.5, 0); b.rotation.z = k / 7 * TAU + 0.5; fanH.add(b); }
  cyl(5, 5, 1.6, mAcc, 0, 41, 28.2, head, 'z', 16);
  // part-cooling blower and duct
  box(22, 42, 38, mPlast, 34, 38, 8, head); cyl(15, 15, 22.4, mDark, 34, 38, 8, head, 'x', 24); const fanP = new T.Group(); fanP.position.set(45.4, 38, 8); head.add(fanP);
  for (let k = 0; k < 9; k++) { const b = new T.Mesh(kit.g('box', 0.8, 5, 12), mBlade); b.position.set(0, Math.cos(k / 9 * TAU) * 7, Math.sin(k / 9 * TAU) * 7); b.rotation.x = -(k / 9 * TAU) + 0.5; fanP.add(b); }
  box(30, 6, 10, mPlast, 19, 11, 17, head); box(18, 4, 7, mPlast, 3, 7, 17, head); box(12, 2.4, 3, mDark, 0, 5.6, 19.4, head);
  const glow = new T.Mesh(new T.SphereGeometry(1.5, 12, 10), mGlow); glow.position.y = 0.6; glow.visible = false; head.add(glow);

  /* ---------- filament path: spool -> extruder (world) and PTFE tube extruder -> hotend (gantry) ---------- */
  const filament = makeTube(T, 1.1, mFilLine, 28, 6); root.add(filament);
  const ptfe = makeTube(T, 2.4, mPtfe, 32, 8); gan.add(ptfe);
  const spoolExit = [xs - 20, sy + 66, -46];
  const cableH = makeTube(T, 3, mCable, 26, 6); root.add(cableH);      // hotend + fan cable: right upright -> back of the hotend
  const cableB = makeTube(T, 3.2, mCable, 22, 6); root.add(cableB);    // heated-bed cable: electronics box -> underside of the bed
  box(42, 42, 40, mMotor, 0, 38, -(D / 2 + 137)); cyl(8, 8, 9, mAl, 0, 38, -(D / 2 + 112), root, 'z', 20);     // Y stepper at the rear end of the rail
  box(8, 1.4, D + 190, mDark, 0, 54, -12);                                                                   // Y belt

  /* ---------- shadows ---------- */
  root.traverse(o => { if (o.geometry && o !== top && !(o.userData && o.userData.update)) { o.castShadow = true; o.receiveShadow = true; } });
  top.receiveShadow = true;

  /* ---------- motion: called by the simulator for every pose. m = [x, z, zFront] in printer space (mm) ---------- */
  const out = { root, head, bed, glow, gantry: gan, kin: 'slinger', BY, floorY: 0, topY: yTop + 40, fitR: Math.max(yTop + 90, (xU + 150) * 1.6) * 1.25, fitY: (yTop + 20) * 0.46, detailed: true };
  let spin = 0, fanOn = false, partOn = false, lastZ = -1, lastX = 1e9, lastB = 1e9;
  out.nozzleAt = (m, z) => [m[0], BY + z, 0];
  out.pose = (m, z, info) => {
    const hx = m[0], bz = -m[2];
    head.position.x = hx; gan.position.y = BY + z; bed.position.z = bz;
    bedWheels.forEach(w => { w.rotation.x = -bz / 12; });
    headWheels.forEach(w => { w.rotation.z = -hx / 9.5; });
    ganWheels.forEach(w => { w.rotation.x = -z / 7.5; });
    screw.rotation.y = z / 8 * TAU;
    spool.rotation.x = (info && info.used || 0) / 80;
    fanOn = !!(info && info.hot > 0); partOn = !!(info && info.fan > 0);
    if (Math.abs(hx - lastX) > 0.05 || z !== lastZ || bz !== lastB) {
      ptfe.userData.update([exOutlet[0], exOutlet[1], exOutlet[2]], [exOutlet[0] - 55, exOutlet[1] + 50, exOutlet[2] + 10], [hx + 60, 125, 14], [hx, 66, 0]);
      const inW = [exInlet[0], BY + z + exInlet[1], exInlet[2]];
      filament.userData.update(spoolExit, [spoolExit[0] - 30, spoolExit[1] + 40, spoolExit[2] + 10], [inW[0] + 35, inW[1] + 50, inW[2] - 5], inW);
      const hp = [hx, BY + z + 66, -26], fp = [xU - 14, yTop - 120, -8];
      cableH.userData.update(fp, [fp[0] - 26, fp[1] - 6, fp[2] - 34], [hp[0] + 30, hp[1] + 26, hp[2] - 22], hp);
      cableB.userData.update([62, 72, 128], [38, 34, 162], [-30, Math.max(8, BY - 60), bz + 96], [-26, BY - 34, bz + 40]);
      lastX = hx; lastZ = z; lastB = bz;
    }
  };
  /* fans spin while the hotend is on / the part fan runs; returns true while something is animating so the view keeps drawing */
  out.tick = dt => {
    if (!fanOn && !partOn) return false;
    spin += dt * 40;
    if (fanOn) fanH.rotation.z = spin; if (partOn) fanP.rotation.x = spin * 1.3;
    return true;
  };
  return out;
};
})();

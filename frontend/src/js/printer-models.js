/* PrintReady extra printer models for the Printer Simulator (needs printer-model.js first, and Three.js r128). Units are millimetres.
   Adds to the registry PRModel.models:
     i3      bed-slinger with side plates, smooth rods and two lead screws, direct-drive hotend  (profile prusa250, "i3 style")
     corexy  enclosed CoreXY: glass panels, moving gantry, bed lifted by lead screws, belts and pulleys, umbilical cable  (profile corexy256)
     tower   compact "tower" printer: one rear tower, a cantilever X arm, bed on the Y rail  (profile mini180)
   Every model returns the same object as PRModel.ender: { root, head, bed, glow, gantry, kin, floorY, topY, fitR, fitY, detailed, nozzleAt, pose, tick }.
   Rule for all of them: the nozzle tip is the origin of `head`, the printing surface is y = 0 of `bed`, and pose() puts them so the printed point sits under the nozzle. */
(function () {
'use strict';
const PRM = window.PRModel;
if (!PRM || !PRM.tools || !PRM.models) return;
const TAU = Math.PI * 2;

/* ===================================================== i3 style bed-slinger ===================================================== */
PRM.models.i3 = function (T, p, kit) {
  const { W, D, H } = p, root = new T.Group();
  const t = PRM.tools(T, kit, root), { M, mats, box, cyl, beam, bolt, wheel, rod, fan, hotend, spool, bedPlate } = t;
  const mBody = M(p.body, 0.55, 0.42), mAcc = M(p.accent, 0.2, 0.45), mFrame = M(0x1a1c22, 0.8, 0.38), mFilLine = M(0xec4899, 0, 0.5, { side: T.DoubleSide }, 'filline');
  const xz = W / 2 + 48, BY = 96, yTop = BY + H + 120;
  const mScreen = kit.screen('PrintReady AI', String(p.name || 'i3 style').slice(0, 24));

  /* base frame: two long extrusions, two cross extrusions, feet, Y smooth rods on printed holders */
  for (const s of [-1, 1]) { beam(2, 1, D + 170, mFrame, s * (xz - 12), 28, 0, 'z'); beam(2, 1, 2 * xz + 40, mFrame, 0, 28, s * (D / 2 + 70), 'x'); }
  for (const sx of [-1, 1]) for (const sz of [-1, 1]) cyl(12, 12, 8, mats.rubber, sx * (xz + 4), 4, sz * (D / 2 + 70));
  for (const sx of [-1, 1]) for (const sz of [-1, 1]) box(26, 26, 30, mAcc, sx * 58, 51, sz * (D / 2 + 70));
  for (const sx of [-1, 1]) rod(4, D + 140, 'z', sx * 58, 52, 0);
  box(42, 42, 40, mats.motor, 58, 41, -(D / 2 + 105)); cyl(8, 8, 9, mats.al, 58, 41, -(D / 2 + 80), root, 'z', 20);   // Y stepper
  box(8, 1.4, D + 170, mats.dark, 58, 41, -8);                                                                      // Y belt
  /* power supply and electronics box on the right, LCD on the front */
  box(34, 74, 130, mats.plast, xz - 4, 56, -112); for (let i = 0; i < 5; i++) box(1.6, 3, 110, mats.dark, xz + 13.4, 40 + i * 9, -112);
  const lcd = box(74, 50, 26, mats.plast, xz - 30, 50, D / 2 + 78); lcd.rotation.x = -0.45;
  const scr = box(60, 30, 1.2, mScreen, 0, 3, 13.4, lcd); cyl(8, 8, 8, mAcc, 22, -17, 13, lcd, 'z');

  /* side plates (aluminium sheet) with Z smooth rod + lead screw at each side; top cross bar; spool holder */
  const plateLen = 150, screws = [];
  for (const s of [-1, 1]) {
    box(6, yTop + 10, plateLen, mBody, s * (xz + 26), (yTop + 10) / 2, -34);
    for (const k of [0.15, 0.45, 0.8]) box(2, 22, 22, mats.dark, s * (xz + 29.5), yTop * k, -34);
    rod(4, yTop - 70, 'y', s * xz, 70 + (yTop - 70) / 2, -62);
    const sc = cyl(4, 4, yTop - 112, M(0xffffff, 0.8, 0.4, { map: kit.tex('screw') }, 'screw'), s * xz, 90 + (yTop - 112) / 2, -20, root, undefined, 16); screws.push(sc);
    box(42, 42, 40, mats.motor, s * xz, 56, -20); cyl(7, 7, 14, mats.al, s * xz, 84, -20, root, undefined, 16);        // Z steppers + couplers
    box(30, 22, 46, mAcc, s * xz, yTop - 20, -40);                                                                 // top rod holders
  }
  kit.tex('screw').repeat.set(1, (yTop - 112) / 16);
  beam(1, 1, 2 * xz, mats.al, 0, yTop - 6, -50, 'x');
  const sy = yTop - 8, spZ = -170, spR = 92;
  box(16, 16, 112, mBody, 0, sy, -106); cyl(7, 7, 100, mats.steel, 0, sy, spZ, root, 'x', 20); cyl(14, 14, 10, mAcc, 54, sy, spZ, root, 'x', 24);
  const spl = spool(root, 0, sy, spZ, spR, 58, 0xec4899);

  /* bed: the whole assembly slides front-to-back on the Y rods */
  const bed = new T.Group(); bed.position.y = BY; root.add(bed);
  const top = bedPlate(bed, W, D, { tint: 0xd9cfae, name: 'pei-gold' });
  box(W + 6, 4, D + 6, mats.al, 0, -9, 0, bed);                                       // heater PCB
  box(150, 5, 130, mats.al, 0, -26, 0, bed);                                          // carriage plate
  for (const sx of [-1, 1]) for (const sz of [-1, 1]) { cyl(4, 4, 18, mats.steel, sx * 55, -16, sz * 48, bed, undefined, 10); cyl(9, 9, 24, mats.dark, sx * 58, -44, sz * 40, bed, 'z', 16); box(14, 10, 26, mats.dark, sx * 58, -31, sz * 40, bed); }
  box(12, 9, 24, mats.dark, 58, -34, 0, bed);
  for (const sx of [-1, 1]) { box(10, 14, 24, mats.dark, sx * (W / 2 + 7.5), 6, 0, bed); box(10, 3, 24, mats.steel, sx * (W / 2 + 7.5), 14.5, 0, bed); }   // binder clips

  /* gantry: X-end blocks, two smooth X rods, belt, X motor (all rise with Z) */
  const gan = new T.Group(); gan.position.y = BY; root.add(gan);
  for (const s of [-1, 1]) { box(28, 70, 70, mAcc, s * xz, 48, -30, gan); for (const dy of [-18, 18]) bolt(s * xz, 48 + dy, 5.4, 'z', gan, 3); }
  rod(4, 2 * xz, 'x', 0, 36, -34, gan); rod(4, 2 * xz, 'x', 0, 66, -34, gan);
  box(42, 42, 40, mats.motor, -xz, 50, 30, gan); cyl(7, 7, 9, mats.al, -xz + 14, 50, 12, gan, 'z', 20);                 // X stepper + pulley
  box(2 * xz - 60, 6, 1.4, mats.dark, 0, 51, -28, gan);                                                                 // X belt

  /* print head: direct-drive extruder on the X carriage */
  const head = new T.Group(); gan.add(head);
  const headWheels = [];
  for (const wx of [-14, 14]) for (const wy of [36, 66]) cyl(8.5, 8.5, 24, mats.steel, wx, wy, -34, head, 'x', 18);   // linear bearings on the rods
  box(58, 54, 8, mAcc, 0, 51, -24, head);                                                                              // carriage
  box(40, 40, 24, mats.motor, 0, 52, -50, head); box(26, 30, 16, mAcc, 0, 72, -36, head); cyl(6, 6, 9, mats.al, 0, 90, -36, head, undefined, 14);   // extruder motor + gear housing
  const glow = hotend(head, { sock: M(0xe0a020, 0, 0.85, undefined, 'sock2') });
  const fanH = fan(head, 0, 43, 22, 40, 14, 'z', mAcc);                                                               // heatsink fan
  box(26, 38, 28, mats.plast, 34, 36, 4, head); const fanP = fan(head, 48.5, 36, 4, 32, 5, 'x', mAcc);                 // part-cooling blower
  box(34, 6, 12, mats.plast, 17, 10, 14, head); box(14, 4, 7, mats.plast, 0, 7, 15, head);
  cyl(5, 5, 26, mats.steel, -24, 24, 14, head, undefined, 12); box(8, 5, 8, mAcc, -24, 38, 14, head);                  // probe
  const pCable = PRM.makeTube(T, 3, mats.cable, 26, 6), pBed = PRM.makeTube(T, 3.2, mats.cable, 22, 6), pFil = PRM.makeTube(T, 1.1, mFilLine, 30, 6); root.add(pCable); root.add(pBed); root.add(pFil);

  root.traverse(o => { if (o.geometry && o !== top && !(o.userData && o.userData.update)) { o.castShadow = true; o.receiveShadow = true; } });
  top.receiveShadow = true;

  const out = { root, head, bed, glow, gantry: gan, kin: 'slinger', BY, floorY: 0, topY: yTop + 90, fitR: Math.max(yTop + 120, (xz + 170) * 1.6) * 1.25, fitY: (yTop + 20) * 0.46, detailed: true };
  out.nozzleAt = (m, z) => [m[0], BY + z, 0];
  let spin = 0, fanOn = false, partOn = false, lastX = 1e9, lastZ = -1, lastB = 1e9;
  out.pose = (m, z, info) => {
    const hx = m[0], bz = -m[2];
    head.position.x = hx; gan.position.y = BY + z; bed.position.z = bz;
    screws.forEach(s => { s.rotation.y = z / 8 * TAU; });
    spl.rotation.x = (info && info.used || 0) / 80;
    fanOn = !!(info && info.hot > 0); partOn = !!(info && info.fan > 0);
    if (Math.abs(hx - lastX) > 0.05 || z !== lastZ || bz !== lastB) {
      const hy = BY + z;
      pCable.userData.update([xz + 10, yTop - 60, -50], [xz - 30, yTop - 70, -70], [hx + 36, hy + 120, -64], [hx, hy + 56, -54]);
      pFil.userData.update([0, sy + 70, spZ + 70], [0, sy + 60, spZ + 160], [hx * 0.6, hy + 150, -60], [hx, hy + 94, -36]);
      pBed.userData.update([xz - 20, 70, -40], [xz - 60, 40, -10], [60, Math.max(8, BY - 70), bz - 40], [50, BY - 36, bz - 30]);
      lastX = hx; lastZ = z; lastB = bz;
    }
  };
  out.tick = dt => {
    if (!fanOn && !partOn) return false;
    spin += dt * 40;
    if (fanOn) fanH.rotation.z = spin; if (partOn) fanP.rotation.z = spin * 1.3;
    return true;
  };
  return out;
};

/* ===================================================== enclosed CoreXY ===================================================== */
PRM.models.corexy = function (T, p, kit) {
  const { W, D, H } = p, root = new T.Group();
  const t = PRM.tools(T, kit, root), { M, mats, box, cyl, beam, bolt, wheel, rod, fan, hotend, spool, bedPlate } = t;
  const mBody = M(p.body, 0.5, 0.45), mAcc = M(p.accent, 0.2, 0.45), mFrame = M(0x101217, 0.8, 0.4), mFilLine = M(p.accent, 0, 0.5, { side: T.DoubleSide }, 'filline-' + p.accent);
  const mLed = new T.MeshBasicMaterial({ color: 0xff4fa3 });
  const fw = W + 150, fd = D + 150, Hn = H + 120, fh = Hn + 120, hx0 = fw / 2 - 10, hz0 = fd / 2 - 10, rx = W / 2 + 42;
  const mScreen = kit.screen('PrintReady AI', String(p.name || 'CoreXY').slice(0, 24));
  const glassPanels = [];

  /* frame: four posts, top and bottom rails; electronics bay with display; feet */
  for (const sx of [-1, 1]) for (const sz of [-1, 1]) { beam(1, 1, fh, mFrame, sx * hx0, fh / 2, sz * hz0, 'y'); cyl(14, 14, 8, mats.rubber, sx * (hx0 - 6), 4, sz * (hz0 - 6)); }
  for (const s of [-1, 1]) for (const y of [fh - 10, 78]) { beam(1, 1, fw - 20, mFrame, 0, y, s * hz0, 'x'); beam(1, 1, fd - 20, mFrame, s * hx0, y, 0, 'z'); }
  box(fw - 2, 66, fd - 2, mBody, 0, 38, 0); for (let i = 0; i < 6; i++) box(fw * 0.5, 1.6, 2.2, mats.dark, 0, 18 + i * 6, fd / 2 + 0.2);
  box(70, 40, 6, mats.plast, -fw * 0.25, 40, fd / 2 + 3); box(58, 28, 1.2, mScreen, -fw * 0.25, 40, fd / 2 + 6.6); cyl(8, 8, 8, mAcc, -fw * 0.25 + 52, 36, fd / 2 + 4, root, 'z');
  /* glass panels (front door, two sides, lid) and a solid back panel */
  const glass = (w, h, d, x, y, z) => { const g = box(w, h, d, mats.glass, x, y, z); g.userData.glass = true; glassPanels.push(g); return g; };
  const pyC = (78 + fh) / 2, pyH = fh - 78 - 20;
  glass(fw - 22, pyH, 3, 0, pyC, fd / 2 - 1); glass(3, pyH, fd - 22, -fw / 2 + 1, pyC, 0); glass(3, pyH, fd - 22, fw / 2 - 1, pyC, 0); glass(fw - 22, 3, fd - 22, 0, fh + 1, 0);
  box(fw - 22, pyH, 4, mBody, 0, pyC, -fd / 2 + 2);
  box(8, 70, 10, mats.dark, fw * 0.5 - 40, pyC, fd / 2 + 6); box(fw - 20, 3, 5, mAcc, 0, fh + 3, fd / 2 - 8);

  /* Y rails (fixed, along z) and rail mounts; the gantry slides on them */
  for (const s of [-1, 1]) {
    rod(5, fd - 40, 'z', s * rx, Hn + 58, 0);
    for (const q of [-1, 1]) box(14, 42, 24, mats.dark, s * (rx + 6), Hn + 79, q * (hz0 - 14));
  }
  /* motors A and B on the rear corners, belts around the frame (belts are static) */
  const pulleys = [];
  for (const s of [-1, 1]) {
    box(42, 42, 40, mats.motor, s * (hx0 - 24), fh + 22, -(hz0 - 24)); cyl(2.5, 2.5, 30, mats.steel, s * (hx0 - 24), fh - 4, -(hz0 - 24), root, undefined, 10);
    pulleys.push(cyl(9, 9, 9, mats.al, s * (hx0 - 24), fh - 12, -(hz0 - 24), root, undefined, 24));
    cyl(8, 8, 9, mats.plast, s * (hx0 - 24), fh - 12, hz0 - 24, root, undefined, 24);   // idlers at the front corners
  }
  box(fw - 70, 1.4, 6, mats.dark, 0, fh - 6, -(hz0 - 24)); box(fw - 70, 1.4, 6, mats.dark, 0, fh - 6, hz0 - 24);
  for (const s of [-1, 1]) box(6, 1.4, fd - 70, mats.dark, s * (hx0 - 24), fh - 18, 0);

  /* gantry (moves in z): two Y carriages and the X beam */
  const gan = new T.Group(); root.add(gan);
  for (const s of [-1, 1]) { box(26, 22, 34, mAcc, s * rx, Hn + 58, 0, gan); box(20, 30, 28, mats.dark, s * rx, Hn + 76, 0, gan); }
  beam(1, 1, 2 * rx, mats.al, 0, Hn + 70, -30, 'x', gan); box(2 * rx, 3, 8, mats.steel, 0, Hn + 60, -18, gan);
  /* toolhead: tip at the origin of `head` (moves in x on the gantry) */
  const head = new T.Group(); head.position.y = Hn; gan.add(head);
  const headWheels = [];
  for (const wx of [-16, 16]) headWheels.push(wheel(wx, 82, -30, 7.5, 7, 'z', head));
  box(56, 52, 6, mAcc, 0, 54, -17, head);
  const glow = hotend(head, { sock: M(0xf26c3c, 0, 0.85, undefined, 'sock3') });
  box(34, 30, 24, mAcc, 0, 40, 8, head); box(22, 3, 1.4, mLed, 0, 52, 20.8, head);
  const fanH = fan(head, 0, 38, 27, 30, 8, 'z', mAcc);
  const fanL = fan(head, -26, 26, 6, 26, 10, 'x', mAcc), fanR = fan(head, 26, 26, 6, 26, 10, 'x', mAcc);
  fanL.parent.rotation.y = -Math.PI / 2;   // the left blower faces left, the right one faces right
  box(40, 40, 24, mats.motor, 0, 94, -2, head); box(24, 26, 14, mAcc, 0, 70, 4, head);
  const umb = PRM.makeTube(T, 5, mats.cable, 30, 8), ptfe = PRM.makeTube(T, 2.3, mats.ptfe, 34, 8); root.add(umb); root.add(ptfe);

  /* bed on a lift: moves down as z grows; three lead screws turn */
  const bed = new T.Group(); bed.position.y = Hn; root.add(bed);
  const top = bedPlate(bed, W, D, { tint: 0xe4d9b8, name: 'pei-cx' });
  box(W + 8, 4, D + 8, mats.al, 0, -10, 0, bed); box(W + 50, 6, D + 50, mats.bedAl, 0, -22, 0, bed);
  const lift = [[-hx0 + 30, hz0 - 30], [hx0 - 30, hz0 - 30], [0, -(hz0 - 30)]], screws = [], screwTex = kit.tex('screw');
  screwTex.repeat.set(1, 20);
  for (const [lx, lz] of lift) {
    screws.push(cyl(4, 4, Hn - 84, M(0xffffff, 0.8, 0.4, { map: screwTex }, 'screw'), lx, 78 + (Hn - 84) / 2, lz, root, undefined, 16));
    box(34, 12, 34, mats.al, lx, -22, lz, bed); cyl(9, 9, 14, mAcc, lx, -22, lz, bed, undefined, 16);
  }
  for (const [lx, lz] of lift) box(20, 8, 20, mats.dark, lx, 74, lz);      // screw bearings on the bottom plate

  /* spool holder on the back, filament runs over the top to the toolhead */
  const spZ = -(fd / 2 + 60), spY = fh - 60, spl = spool(root, 0, spY, spZ, 90, 58, p.accent);
  cyl(7, 7, 100, mats.steel, 0, spY, spZ, root, 'x', 20); box(14, 16, 70, mBody, 0, spY, -(fd / 2 + 30));

  root.traverse(o => { if (o.geometry && o !== top && !(o.userData && o.userData.update) && !o.userData.glass) { o.castShadow = true; o.receiveShadow = true; } });
  top.receiveShadow = true;

  const out = { root, head, bed, glow, gantry: gan, kin: 'corexy', Hn, BY: Hn, viewBedY: Hn - 70, floorY: 0, topY: fh + 70, fitR: Math.max(fh + 120, (fw / 2 + 160) * 1.6) * 1.25, fitY: fh * 0.46, detailed: true };
  out.nozzleAt = (m, z) => [m[0], Hn, m[2]];
  let spin = 0, fanOn = false, partOn = false, lastX = 1e9, lastY = 1e9;
  out.pose = (m, z, info) => {
    const hx = m[0], gz = m[2];
    head.position.x = hx; gan.position.z = gz; bed.position.y = Hn - z;
    headWheels.forEach(w => { w.rotation.z = -hx / 7.5; });
    pulleys[0].rotation.y = (hx + gz) / 9; pulleys[1].rotation.y = (hx - gz) / 9;        // CoreXY: motor A turns with x+y, motor B with x-y
    screws.forEach(s => { s.rotation.y = -z / 8 * TAU; });
    spl.rotation.x = (info && info.used || 0) / 80;
    fanOn = !!(info && info.hot > 0); partOn = !!(info && info.fan > 0);
    if (Math.abs(hx - lastX) > 0.05 || gz !== lastY) {
      const top0 = [0, fh - 16, -(hz0 - 20)], hp = [hx, Hn + 94, gz - 8];
      umb.userData.update(top0, [hx * 0.3, fh - 20, top0[2] + (hp[2] - top0[2]) * 0.4], [hp[0], Math.min(hp[1] + 40, fh - 14), hp[2] - 24], hp);
      ptfe.userData.update([0, spY + 80, spZ + 60], [0, fh + 40, spZ + 220], [hx * 0.7, fh - 6, hp[2] - 60], [hx, Hn + 112, gz - 6]);
      lastX = hx; lastY = gz;
    }
  };
  out.tick = dt => {
    if (!fanOn && !partOn) return false;
    spin += dt * 40;
    if (fanOn) fanH.rotation.z = spin; if (partOn) { fanL.rotation.z = spin * 1.3; fanR.rotation.z = spin * 1.3; }
    return true;
  };
  return out;
};

/* ===================================================== compact tower-style ===================================================== */
PRM.models.tower = function (T, p, kit) {
  const { W, D, H } = p, root = new T.Group();
  const t = PRM.tools(T, kit, root), { M, mats, box, cyl, beam, bolt, wheel, rod, fan, hotend, spool, bedPlate } = t;
  const mBody = M(p.body, 0.5, 0.45), mAcc = M(p.accent, 0.2, 0.45), mFrame = M(0x14161b, 0.8, 0.4), mFilLine = M(p.accent, 0, 0.5, { side: T.DoubleSide }, 'filline-' + p.accent);
  const BY = 60, xt = W / 2 + 48, yT = BY + H + 110, tz = -40;
  const mScreen = kit.screen('PrintReady AI', String(p.name || 'Compact').slice(0, 24));

  /* base with two Y rods, feet, stepper, LCD */
  box(W + 100, 26, D + 150, mFrame, 0, 13, 0); box(W + 102, 4, D + 152, mBody, 0, 28, 0);
  box(110, 26, 90, mFrame, xt + 20, 13, tz); box(112, 4, 92, mBody, xt + 20, 28, tz);          // foot under the tower
  for (const sx of [-1, 1]) for (const sz of [-1, 1]) cyl(12, 12, 8, mats.rubber, sx * (W / 2 + 30), 4, sz * (D / 2 + 40));
  for (const sx of [-1, 1]) { rod(4, D + 150, 'z', sx * 45, 38, 0); for (const sz of [-1, 1]) box(22, 20, 24, mAcc, sx * 45, 38, sz * (D / 2 + 62)); }
  box(42, 42, 40, mats.motor, -124, 51, -60); cyl(8, 8, 9, mats.al, -124, 51, -34, root, 'z', 20);       // Y stepper at the side of the base
  const lcd = box(64, 30, 14, mats.plast, -60, 20, D / 2 + 82);                                        // display on the front of the base
  box(44, 22, 1.2, mScreen, -6, 0, 7.6, lcd); cyl(5, 5, 6, mAcc, 24, 0, 7, lcd, 'z');

  /* the tower: extrusion with a Z lead screw, stepper and smooth rod beside it */
  const towerLen = yT - 28;
  beam(2, 1, towerLen, mBody, xt, 28 + towerLen / 2, tz, 'y'); box(60, 6, 40, mAcc, xt, 31, tz);
  const zx = xt + 38, screw = cyl(4, 4, yT - 120, M(0xffffff, 0.8, 0.4, { map: kit.tex('screw') }, 'screw'), zx, 72 + (yT - 120) / 2, tz, root, undefined, 16);
  kit.tex('screw').repeat.set(1, (yT - 120) / 16);
  box(42, 42, 40, mats.motor, zx, 50, tz); cyl(7, 7, 12, mats.al, zx, 70, tz, root, undefined, 16);
  rod(4, yT - 90, 'y', xt - 38, 60 + (yT - 90) / 2, tz); box(22, 12, 22, mAcc, xt - 38, yT - 26, tz); box(22, 12, 22, mAcc, zx, yT - 36, tz);
  box(54, 8, 26, mats.dark, xt, yT + 2, tz);
  /* spool holder behind the tower */
  const sy = yT - 24, spZ = tz - 135, spR = 88;
  box(16, 16, 96, mBody, xt, sy, tz - 58); cyl(7, 7, 100, mats.steel, xt, sy, spZ, root, 'x', 20); cyl(14, 14, 10, mAcc, xt + 54, sy, spZ, root, 'x', 24);
  const spl = spool(root, xt, sy, spZ, spR, 58, p.accent);

  /* bed on the Y rods */
  const bed = new T.Group(); bed.position.y = BY; root.add(bed);
  const top = bedPlate(bed, W, D, { tint: 0xe9e1c6, name: 'pei-tw' });
  box(W + 6, 4, D + 6, mats.al, 0, -9, 0, bed); box(100, 5, 100, mats.al, 0, -13.5, 0, bed);
  for (const sx of [-1, 1]) for (const sz of [-1, 1]) cyl(8, 8, 22, mats.dark, sx * 45, -22, sz * 36, bed, 'z', 14);        // linear bearings on the Y rods
  for (const sx of [-1, 1]) { box(10, 14, 24, mats.dark, sx * (W / 2 + 7.5), 6, 0, bed); box(10, 3, 24, mats.steel, sx * (W / 2 + 7.5), 14.5, 0, bed); }

  /* Z carriage on the tower + cantilever X arm (rises with z) */
  const gan = new T.Group(); gan.position.y = BY; root.add(gan);
  box(52, 55, 6, mAcc, xt, 43.5, tz + 13, gan); for (const s of [-1, 1]) box(6, 55, 30, mAcc, xt + s * 26, 43.5, tz, gan);
  box(26, 12, 22, mats.al, xt + 26 + 9, 22, tz, gan); for (const dy of [-14, 14]) bolt(xt, 43.5 + dy, tz + 16.4, 'z', gan, 3);
  const L = xt + W / 2 + 36;
  beam(1, 1, L, mats.al, xt + 12 - L / 2, 62, -28, 'x', gan);                                  // the arm: fixed on the tower side only
  box(L - 40, 6, 1.4, mats.dark, xt + 12 - L / 2, 62, -17.3, gan);                              // belt
  box(10, 14, 40, mAcc, -(W / 2 + 36) + 5, 62, -28, gan);                                       // arm end cap
  /* toolhead */
  const head = new T.Group(); gan.add(head);
  const headWheels = [];
  for (const wx of [-14, 14]) headWheels.push(wheel(wx, 76, -28, 6.5, 7, 'z', head));
  box(46, 40, 8, mAcc, 0, 60, -14, head);
  const glow = hotend(head, { fins: 7, sock: M(0x3ad07a, 0, 0.85, undefined, 'sock4') });
  const fanH = fan(head, 0, 42, 22, 32, 12, 'z', mAcc);
  const fanP = fan(head, 30, 28, 4, 26, 12, 'x', mAcc); box(18, 6, 10, mats.plast, 12, 10, 12, head);
  box(36, 34, 20, mats.motor, 0, 92, -6, head); box(22, 26, 12, mAcc, 0, 70, -2, head);
  const pFil = PRM.makeTube(T, 1.1, mFilLine, 30, 6), pCable = PRM.makeTube(T, 3, mats.cable, 24, 6); root.add(pFil); root.add(pCable);

  root.traverse(o => { if (o.geometry && o !== top && !(o.userData && o.userData.update)) { o.castShadow = true; o.receiveShadow = true; } });
  top.receiveShadow = true;

  const out = { root, head, bed, glow, gantry: gan, kin: 'slinger', BY, floorY: 0, topY: yT + 80, fitR: Math.max(yT + 100, (xt + 150) * 1.6) * 1.25, fitY: (yT + 20) * 0.46, detailed: true };
  out.nozzleAt = (m, z) => [m[0], BY + z, 0];
  let spin = 0, fanOn = false, partOn = false, lastX = 1e9, lastZ = -1;
  out.pose = (m, z, info) => {
    const hx = m[0], bz = -m[2];
    head.position.x = hx; gan.position.y = BY + z; bed.position.z = bz;
    headWheels.forEach(w => { w.rotation.z = -hx / 6.5; });
    screw.rotation.y = z / 8 * TAU;
    spl.rotation.x = (info && info.used || 0) / 80;
    fanOn = !!(info && info.hot > 0); partOn = !!(info && info.fan > 0);
    if (Math.abs(hx - lastX) > 0.05 || z !== lastZ) {
      const hy = BY + z;
      pFil.userData.update([xt - 14, sy + 66, spZ + 60], [xt - 14, sy + 60, spZ + 130], [hx + 20, hy + 150, -50], [hx, hy + 112, -6]);
      pCable.userData.update([xt + 4, hy + 40, tz - 26], [xt - 40, hy + 70, tz - 36], [hx + 40, hy + 96, -40], [hx + 10, hy + 100, -14]);
      lastX = hx; lastZ = z;
    }
  };
  out.tick = dt => {
    if (!fanOn && !partOn) return false;
    spin += dt * 40;
    if (fanOn) fanH.rotation.z = spin; if (partOn) fanP.rotation.z = spin * 1.3;
    return true;
  };
  return out;
};
})();

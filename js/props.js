// Everything that stands around in the city: trees, lamps, traffic lights, the beach, boats
// at their moorings, the port, the big wheel and the elevated trains.

import * as THREE from 'three';
import { objectMaterial, U, NOISE } from './glsl.js';
import { Fleet, Scatter } from './instances.js';
import * as S from './shapes.js';
import { VEHICLES, COLOURS } from './garage.js';
import { WATER, ROAD, LOT, WALK, SAND, GREEN, YARD, KIND, CURB } from './world.js';
import { PORT, WHEEL } from './miami.js';
import { clamp, lerp, hypot, hash, rng, Grid, TAU } from './util.js';

const rgb = (h) => [0, 2, 4].map((i) => parseInt(h.slice(i, i + 2), 16) / 255);
const BRIGHT = ['ff5a8a', '30c8e8', 'ffd23f', 'ff8a3c', '7be0b0', 'b48cff', 'f4f4f0'].map(rgb);

export async function buildProps(w, view, tick, solid) {
  const leafy = objectMaterial({ sway: true });
  const P = { solid, leafy, scatters: [], lamps: [], lampGrid: new Grid(80) };
  const hit = {};
  const free = (x, z, r) => !w.collide(x, z, r, w.heightAt(x, z), hit);
  const dry = (x, z, gap = 0.35) => w.classAt(x, z) !== WATER && w.kerb(x, z) > gap;
  const ground = (x, z) => w.heightAt(x, z) + (w.classAt(x, z) === SAND || w.classAt(x, z) === LOT || w.kerb(x, z) < 0 ? 0 : CURB);

  // ---------------------------------------------------------------- trees
  await tick('Planting the palms', 0.1);
  const kinds = [[], [], [], [], []], taken = new Grid(12);        // three palms, two broad-leaved
  const plant = (x, z, palmy, R) => {
    if (!w.inside(x, z, 6)) return;
    let near = false; taken.near(x, z, 3.4, (t) => { if (hypot(t[0] - x, t[1] - z) < 3.4) near = true; });
    if (near || !free(x, z, 1.1)) return;
    const k = R() < palmy ? (R() < 0.5 ? 0 : R() < 0.55 ? 1 : 2) : R() < 0.75 ? 3 : 4, s = (k > 2 ? 0.75 : 0.82) + R() * 0.45;
    kinds[k].push({ x, y: ground(x, z) - 0.05, z, yaw: R() * TAU, s, sy: s * (0.9 + R() * 0.25), tilt: (R() - 0.5) * 0.06 }); taken.add(x, z, [x, z]);
  };
  const R = rng(2025), t = w.d.trees;
  const palmy = (x, z) => (x > 2300 ? 0.86 : w.urban.at(x, z) > 0.35 ? 0.74 : 0.36);
  for (let i = 0; i < t.length; i += 2) { const x = t[i] / 10, z = -t[i + 1] / 10; if (dry(x, z, 0.2)) plant(x, z, palmy(x, z), R); }
  for (const e of w.edges) {
    if (e.cls < 3 || e.cls > 6 || e.len < 24 || e.raised) continue;
    const grand = /Biscayne|Collins|Ocean|Brickell|Washington|Alton|Lincoln|Flagler|MacArthur|Venetian|5th|Meridian/.test(w.streetNames[e.name]);
    for (const side of [-1, 1]) {
      const gap = grand ? 13 : e.cls === 6 ? 19 : 17;
      for (let s = 9 + R() * 6; s < e.len - 9; s += gap * (0.8 + R() * 0.5)) {
        const q = spot(e, s, side * (e.w / 2 + (e.cls === 6 ? 2.2 + R() * 1.6 : 1.55)));
        if (R() < (grand ? 0.9 : 0.62) && dry(q.x, q.z, 0.9)) plant(q.x, q.z, grand ? 0.95 : palmy(q.x, q.z), R);
      }
    }
  }
  for (let j = 0; j < w.rnz; j += 3) for (let i = 0; i < w.rnx; i += 3) {
    const c = w.R[j * w.rnx + i], x = -w.hx + (i + R() * 3) * w.rcell, z = -w.hz + (j + R() * 3) * w.rcell;
    if (c === GREEN && R() < 0.34 && w.classAt(x, z) === GREEN && dry(x, z, 1)) plant(x, z, palmy(x, z), R);
    else if (c === YARD && R() < 0.055 && w.urban.at(x, z) < 0.3 && w.classAt(x, z) === YARD && dry(x, z, 1)) plant(x, z, palmy(x, z), R);
  }
  const Q = view.q.trees, near = 95, far = 1250 * Q;
  const shapes = [(f) => S.palm(0, f), (f) => S.palm(1, f), (f) => S.palm(2, f), (f) => S.tree(0, f), (f) => S.tree(1, f)];
  kinds.forEach((items, k) => {
    P.scatters.push(new Scatter(view, shapes[k](false), leafy, items, { far: near, max: 420 }));
    P.scatters.push(new Scatter(view, shapes[k](true), leafy, items, { near, far, max: 5200, mirror: k < 3 }));
  });
  P.trees = kinds.reduce((a, b) => a + b.length, 0);
  const bushes = [];
  for (const b of w.buildings) if (b.kind === KIND.HOUSE && hash(b.id, 8) < 0.62) for (let q = 0; q < 3; q++) {
    const i = Math.floor(hash(b.id, 20 + q) * b.n), j = (i + 1) % b.n, u = hash(b.id, 30 + q), x0 = lerp(b.p[i * 2], b.p[j * 2], u), z0 = lerp(b.p[i * 2 + 1], b.p[j * 2 + 1], u), dx = b.p[j * 2] - b.p[i * 2], dz = b.p[j * 2 + 1] - b.p[i * 2 + 1], l = hypot(dx, dz) || 1;
    const x = x0 - dz / l * 0.8, z = z0 + dx / l * 0.8; if (w.classAt(x, z) === YARD || w.classAt(x, z) === 8) bushes.push({ x, y: w.heightAt(x, z) + CURB, z, yaw: u * 6, s: 0.8 + u * 0.7 });
  }
  P.scatters.push(new Scatter(view, S.bush(), leafy, bushes, { far: 90 * Q, max: 500, cast: false, mirror: false }));

  // ---------------------------------------------------------------- lamps and furniture
  await tick('Switching on the street lights', 0.4);
  const lamps = [], bins = [], hydrants = [], benches = [], stops = [];
  const addLamp = (x, z, yaw, y = null) => { const it = { x, y: y ?? ground(x, z), z, yaw, paint: hash(lamps.length, 3) < 0.8 ? [1, 0.84, 0.62] : [1, 0.95, 0.86] }; it.lx = x + Math.cos(yaw) * 2.35; it.lz = z - Math.sin(yaw) * 2.35; lamps.push(it); P.lampGrid.add(it.lx, it.lz, it); };
  const lampNear = (x, z, r) => { let n = false; P.lampGrid.near(x, z, r, (l) => { if (hypot(l.x - x, l.z - z) < r) n = true; }); return n; };
  for (let i = 0; i < w.d.lamps.length; i += 2) {
    const x = w.d.lamps[i] / 10, z = -w.d.lamps[i + 1] / 10, r = w.nearestRoad(x, z, 25);
    if (!dry(x, z, 0.1)) continue;
    addLamp(x, z, r ? Math.atan2(-(r.z - z), r.x - x) : hash(i) * TAU);
  }
  for (const e of w.edges) {
    if (e.cls === 7 || e.len < 14) continue;
    const gap = e.cls <= 3 ? 30 : e.cls === 6 ? 46 : 33;
    let side = hash(e.id, 4) < 0.5 ? -1 : 1;
    for (let s = Math.min(gap * 0.5, e.len / 2); s < e.len - 5; s += gap) {
      if (e.cls !== 6) side = -side;
      const q = spot(e, s, side * (e.w / 2 + 0.55)), up = q.el > 0.35;
      if (!up && (!dry(q.x, q.z, 0.3) || !free(q.x, q.z, 0.5))) continue;
      if (up && e.w < 6) continue;
      if (lampNear(q.x, q.z, 18)) continue;
      const rx = -q.hz * side, rz = q.hx * side;                    // out from the street; the arm points back in
      addLamp(q.x, q.z, Math.atan2(rz, -rx), up ? q.y : null);
    }
    if (e.cls >= 3 && e.cls <= 5 && !e.raised && e.len > 40) {
      const h = hash(e.id, 6), q = spot(e, e.len * (0.25 + h * 0.5), (h < 0.5 ? -1 : 1) * (e.w / 2 + 0.75));
      if (dry(q.x, q.z, 0.5) && free(q.x, q.z, 0.5)) (h < 0.36 ? hydrants : bins).push({ x: q.x, y: ground(q.x, q.z), z: q.z, yaw: h * 9, paint: [0.2, 0.42, 0.45] });
      const b = spot(e, e.len * (0.2 + h * 0.6), (h < 0.5 ? 1 : -1) * (e.w / 2 + 2.1));
      if (h > 0.55 && dry(b.x, b.z, 1.2) && free(b.x, b.z, 0.9)) benches.push({ x: b.x, y: ground(b.x, b.z), z: b.z, yaw: Math.atan2(b.hz * (h < 0.5 ? 1 : -1), -b.hx * (h < 0.5 ? 1 : -1)) + Math.PI / 2 });
    }
  }
  for (let i = 0; i < w.d.busStops.length; i += 2) {
    const x = w.d.busStops[i] / 10, z = -w.d.busStops[i + 1] / 10, r = w.nearestRoad(x, z, 14, (e) => e.cls < 7);
    if (!r) continue;
    const s = r.side, q = spot(r.e, r.s, s * (r.e.w / 2 + 1.75));
    if (!dry(q.x, q.z, 1) || !free(q.x, q.z, 1.2)) continue;
    stops.push({ x: q.x, y: ground(q.x, q.z), z: q.z, yaw: Math.atan2(q.hz * s, -q.hx * s) });
    P.lampGrid.add(q.x, q.z, { lx: q.x, lz: q.z, x: q.x, z: q.z, paint: [0.8, 0.95, 1], weak: 0.5 });
  }
  P.lamps = lamps;
  const near3 = 330 * Q;
  P.scatters.push(new Scatter(view, S.lamp(), solid, lamps, { far: near3, max: 900 }), new Scatter(view, S.bin(), solid, bins, { far: 110, max: 200, mirror: false }), new Scatter(view, S.hydrant(), solid, hydrants, { far: 90, max: 120, mirror: false }),
    new Scatter(view, S.bench(), solid, benches, { far: 120, max: 200, mirror: false }), new Scatter(view, S.busStop(), solid, stops, { far: 220, max: 120 }));

  // What a car can run into. `soft` is the speed (m/s) at which the thing gives way.
  P.posts = new Grid(20);
  const posts = (sets, o) => { for (const f of sets) for (const it of f.items) { if (it.post) continue; it.post = true; Object.assign(it, o, { owner: f }); P.posts.add(it.x, it.z, it); } };
  posts(P.scatters.slice(0, 10), { hard: 0.24, tree: true });
  posts([P.scatters[P.scatters.length - 5]], { hard: 0.16, soft: 7.5, keep: 0.84, what: 'lamp' }); posts([P.scatters[P.scatters.length - 4]], { hard: 0.3, soft: 2, keep: 0.97, what: 'bin' });
  posts([P.scatters[P.scatters.length - 3]], { hard: 0.2, soft: 4, keep: 0.9, what: 'hydrant' }); posts([P.scatters[P.scatters.length - 2]], { hard: 0.5, soft: 4, keep: 0.9, what: 'bench' }); posts([P.scatters[P.scatters.length - 1]], { hard: 1.1, soft: 9, keep: 0.75, what: 'stop' });

  // ---------------------------------------------------------------- traffic lights
  w.groupSignals();
  P.signals = [];
  for (const g of w.signalGroups) for (const n of g.nodes) for (const e of w.touch[n.id]) {
    if (e.cls === 7 || e.len < 9 || (e.one && e.b !== n.id)) continue;
    if (g.ids.has(e.a === n.id ? e.b : e.a)) continue;
    const end = e.a === n.id ? 0 : e.n - 1, prev = end ? end - 1 : 1, dx0 = e.p[end * 3] - e.p[prev * 3], dz0 = e.p[end * 3 + 2] - e.p[prev * 3 + 2], l = hypot(dx0, dz0) || 1, dx = dx0 / l, dz = dz0 / l;
    let reach = 5; for (const m of g.nodes) reach = Math.max(reach, (m.x - n.x) * dx + (m.z - n.z) * dz + 6);
    for (const o of w.touch[n.id]) if (o !== e) reach = Math.max(reach, o.w / 2 + 1.4);
    const x = n.x + dx * reach - dz * (e.w / 2 + 1.0), z = n.z + dz * reach + dx * (e.w / 2 + 1.0);
    P.signals.push({ x, y: Math.max(ground(x, z), n.el > 0.35 ? n.y : -9), z, yaw: Math.atan2(-dx, -dz), state: [0, 0, 0, 0], node: n, dx, dz, sx: 1 });
  }
  P.signalSet = new Scatter(view, S.signal(), solid, P.signals, { far: 240, max: 260 });

  // ---------------------------------------------------------------- the beach
  const towers = [], shade = [], beds = [];
  for (let i = 0; i < w.d.towers.length; i += 2) { const x = w.d.towers[i] / 10, z = -w.d.towers[i + 1] / 10; towers.push({ x, y: w.heightAt(x, z), z, yaw: Math.PI / 2, paint: BRIGHT[(i / 2) % 6] }); }
  P.towers = towers;
  for (let z = -2600; z < 1250; z += 5.2) {
    let x = 4700; while (x > 3000 && w.classAt(x, z) !== SAND) x -= 5;
    if (x <= 3000 || hash(Math.floor(z / 60), 5) < 0.28) continue;
    for (let row = 0; row < 3; row++) { const X = x - 24 - row * 6.5 + hash(z * 7, row) * 1.4; if (hash(z * 3, row + 9) < 0.22 || w.classAt(X, z) !== SAND || towers.some((o) => hypot(o.x - X, o.z - z) < 7)) continue; const c = BRIGHT[Math.floor(hash(Math.floor(z / 60), 2) * BRIGHT.length)], y = w.heightAt(X, z); shade.push({ x: X, y, z, yaw: hash(z, row) * 6, paint: c }); for (const o of [-0.8, 0.8]) beds.push({ x: X + 0.3, y, z: z + o, yaw: Math.PI / 2, paint: c }); }
  }
  P.beds = beds;
  P.scatters.push(new Scatter(view, S.lifeguard(0), solid, towers.filter((_, i) => i % 2 === 0), { far: 900 }), new Scatter(view, S.lifeguard(1), solid, towers.filter((_, i) => i % 2), { far: 900 }),
    new Scatter(view, S.umbrella(), solid, shade, { far: 420 * Q, max: 700 }), new Scatter(view, S.lounger(), solid, beds, { far: 190, max: 500, mirror: false }));
  posts([P.scatters[P.scatters.length - 2]], { hard: 0.1, soft: 1, keep: 0.98, what: 'umbrella' }); posts([P.scatters[P.scatters.length - 1]], { hard: 0.4, soft: 1, keep: 0.97, what: 'lounger' });

  // ---------------------------------------------------------------- boats at rest, for looks and for taking
  P.moored = [];
  for (const [n, p] of w.d.piers.entries()) {
    const m = p.length / 2; let best = 0, bi = 0;
    for (let i = 0; i < m; i++) { const j = (i + 1) % m, L = hypot(p[j * 2] - p[i * 2], p[j * 2 + 1] - p[i * 2 + 1]); if (L > best) { best = L; bi = i; } }
    const j = (bi + 1) % m, ax = p[bi * 2] / 10, az = -p[bi * 2 + 1] / 10, bx = p[j * 2] / 10, bz = -p[j * 2 + 1] / 10, L = hypot(bx - ax, bz - az);
    if (L < 9) continue;
    const ux = (bx - ax) / L, uz = (bz - az) / L;
    for (const s of [-1, 1]) for (let q = 6; q < L - 4; q += 11) {
      const x = ax + ux * q - uz * s * 2.1, z = az + uz * q + ux * s * 2.1;
      if (hash(n, q + s) < 0.5 || w.classAt(x, z) !== WATER || w.pierAt(x, z) > -1e8 || w.bedAt(x, z) > -1.5) continue;
      P.moored.push({ x, z, yaw: Math.atan2(ux, uz) + (hash(n, q) < 0.5 ? Math.PI : 0), id: hash(n, q * 3) < 0.25 ? 'jetski' : 'speedboat', paint: COLOURS[Math.floor(hash(n, q + 5) * COLOURS.length)] }); break;
    }
  }
  const sails = [], sail = sailboat();
  for (let i = 0; i < 90; i++) { const x = -1000 + hash(i, 61) * 4200, z = -2600 + hash(i, 62) * 5000; let ok = true; for (let a = 0; a < 6; a++) if (w.classAt(x + Math.cos(a) * 60, z + Math.sin(a) * 60) !== WATER) ok = false; if (ok && !w.nearestRoad(x, z, 40)) sails.push({ x, y: 0, z, yaw: hash(i, 63) * TAU, s: 0.85 + hash(i, 64) * 0.5, paint: BRIGHT[i % 7] }); }
  P.sails = new Fleet(view, sail, solid, sails.length || 1); P.sailItems = sails;

  // ---------------------------------------------------------------- the port and the wheel
  const D = PORT.dir, N = [D[1], -D[0]], big = [];
  const quay = (x, z, s, half) => { let far = -400; for (let a = -half; a <= half; a += 15) for (let o = 160; o > -160; o -= 4) if (w.classAt(x + D[0] * a + N[0] * o * s, z + D[1] * a + N[1] * o * s) !== WATER) { far = Math.max(far, o); break; } return far; };
  for (const [i, [x, z]] of PORT.ships.entries()) { const o = quay(x, z, 1, 130) + 21; big.push({ x: x + N[0] * o, y: 0, z: z + N[1] * o, yaw: Math.atan2(D[0], D[1]) + (i % 2 ? Math.PI : 0) }); }
  P.ships = new Fleet(view, S.cruiseShip(), solid, 4); P.shipItems = big;
  const cranes = []; for (const [x, z] of PORT.cranes) { const o = quay(x, z, -1, 12) - 12; cranes.push({ x: x - N[0] * o, y: 1.2, z: z - N[1] * o, yaw: Math.atan2(-N[0], -N[1]) }); }
  P.scatters.push(new Scatter(view, S.crane(), solid, cranes, { far: 6000, grid: 1000 }));
  const boxes = [], [x0, x1, z0, z1] = PORT.yard, yaw = Math.atan2(D[0], D[1]);
  for (let a = 0; a < 2200; a += 13.2) for (let b = -60; b < 520; b += (Math.round((b + 60) / 2.7) % 6 === 5 ? 16.5 : 2.7)) {
    const x = x0 + D[0] * a - N[0] * b, z = z0 + D[1] * a - N[1] * b;
    if (x > x1 || z > z1 || z < z0 || (Math.floor(a / 13.2) % 7 === 6)) continue;
    if (hash(Math.floor(a / 40), Math.floor(b / 17)) < 0.35) continue;
    const c = w.classAt(x, z); if (c !== YARD && c !== LOT) continue;
    let ok = true; for (const [i, j] of [[-6, 0], [6, 0], [0, 6], [0, -6]]) { const q = w.classAt(x + i, z + j); if (q === WATER || q === ROAD || q === WALK || q === 8) ok = false; }
    if (!ok || !free(x, z, 4)) continue;
    const n = 1 + Math.floor(hash(a * 3, b * 3) * 4); for (let k = 0; k < n; k++) boxes.push({ x, y: w.heightAt(x, z) + k * 2.62, z, yaw, paint: ['8c2f2a', '2a5f8c', 'c96f2e', '3f7a5a', 'b9b4a8', '7a2f4f', 'd9a441', '274b6b'].map(rgb)[Math.floor(hash(a + k * 7, b) * 8)] });
    const h = { b: { top: w.heightAt(x, z) + n * 2.62, bottom: -2 } }, c1 = [[-1.22, -6.1], [1.22, -6.1], [1.22, 6.1], [-1.22, 6.1]].map(([i, j]) => [x - D[1] * i + D[0] * j, z + D[0] * i + D[1] * j]);
    for (let i = 0; i < 4; i++) { const p = c1[i], q = c1[(i + 1) % 4]; w.walls.addBox(p[0], p[1], q[0], q[1], { ...h, ax: p[0], az: p[1], bx: q[0], bz: q[1] }); }
  }
  P.containers = boxes.length;
  P.scatters.push(new Scatter(view, S.container(), solid, boxes, { far: 110, max: 260, mirror: false }), new Scatter(view, S.container(true), solid, boxes, { near: 110, far: 1800 * Q, max: 2700, grid: 200, mirror: false }));
  P.wheelAt = { x: WHEEL.x, z: WHEEL.z, y: w.heightAt(WHEEL.x, WHEEL.z) + 0.1 };
  P.wheel = new Fleet(view, S.wheel(), solid, 1); P.wheelStand = new Fleet(view, S.wheelStand(), solid, 1); P.cabins = new Fleet(view, S.cabin(), solid, 28);
  P.train = new Fleet(view, S.trainCar(), solid, 40);

  // ---------------------------------------------------------------- lights seen from afar
  P.far = farLights(w, lamps, view);

  // ---------------------------------------------------------------- each frame
  const M = new THREE.Matrix4(), M2 = new THREE.Matrix4(), HC = [];
  P.update = (cam, fx, fz, time, dt, level, lim) => {
    for (const s of P.scatters) s.update(cam.x, cam.z, fx, fz, false, lim);
    if (!P.lit || Math.floor(time * 5) !== P.lit) { P.lit = Math.floor(time * 5); for (const s of P.signals) if (Math.abs(s.x - cam.x) < 260 && Math.abs(s.z - cam.z) < 260) s.state[0] = 2 - w.signalFor(s.node, s.dx, s.dz, time); P.signalSet.update(cam.x, cam.z, fx, fz, true, lim); }
    const sea = level; P.ships.begin(); for (const s of big) P.ships.put(s.x, sea, s.z, s.yaw, 1, [1, 1, 1], 0, 1); P.ships.end();
    P.sails.begin(); for (const [i, s] of sails.entries()) if (hypot(s.x - cam.x, s.z - cam.z) < 2600) { M.makeRotationY(s.yaw + Math.sin(time * 0.05 + i) * 0.2).multiply(M2.makeRotationZ(Math.sin(time * 0.8 + i) * 0.035)).multiply(M2.makeScale(s.s, s.s, s.s)); M.setPosition(s.x, sea + Math.sin(time * 0.9 + i) * 0.05, s.z); P.sails.add(M, s.paint, 0, 1); } P.sails.end();
    // the wheel turns once in about four minutes
    const a = time * 0.026, W = P.wheelAt, cy = W.y + 30; P.wheelStand.begin(); P.wheelStand.put(W.x, W.y, W.z, 0.35, 1, [1, 1, 1]); P.wheelStand.end();
    HC[0] = 0.55 + 0.45 * Math.sin(time * 0.6); HC[1] = 0.45 + 0.4 * Math.sin(time * 0.6 + 2.1); HC[2] = 0.65 + 0.35 * Math.sin(time * 0.6 + 4.2);
    P.wheel.begin(); M.makeRotationY(0.35).multiply(M2.makeRotationZ(a)); M.setPosition(W.x, cy, W.z); P.wheel.add(M, HC); P.wheel.end();
    P.cabins.begin(); for (let i = 0; i < 28; i++) { const b = a + i / 28 * TAU, r = 28.6, lx = Math.cos(b) * r, ly = Math.sin(b) * r; P.cabins.put(W.x + lx * Math.cos(0.35), cy + ly, W.z - lx * Math.sin(0.35), 0.35, 1, [1, 1, 1]); } P.cabins.end();
    P.train.begin();
    for (const [i, l] of w.railLines.entries()) {
      if (l.len < 260) continue;
      const span = l.len - 44, tt = (time * 11 + i * 137) % (span * 2 + 500), head = 40 + clamp(tt < span + 250 ? tt : span * 2 + 250 - tt + 250, 0, span);
      for (let k = 0; k < 2; k++) { const p = along(l, head - k * 12.6), q = along(l, head - k * 12.6 - 6); M.lookAt(HP.set(p.x, p.y, p.z), HQ.set(q.x, q.y, q.z), UP); M.setPosition((p.x + q.x) / 2, (p.y + q.y) / 2 + 0.02, (p.z + q.z) / 2); P.train.add(M, i % 2 ? [0.1, 0.45, 0.75] : [0.95, 0.45, 0.2]); }
    }
    P.train.end();
    P.far.visible = U.uNight.value > 0.05;
    void dt;
  };
  // pour the light of nearby lamps onto the ground map
  P.shine = (x, z) => {
    P.lampGrid.near(x, z, 250, (l) => { const k = (l.weak || 1) * 1.02, c = l.paint; view.light(l.lx, l.lz, 22, 22, 1, 0, 0, c[0] * c[0] * k, c[1] * c[1] * k * 0.92, c[2] * c[2] * k * 0.8); });
    if (!P.shops) { P.shops = new Grid(80); for (const s of w.shopfronts) P.shops.add(s.x, s.z, s); P.neon = new Grid(80); for (const s of w.neon) P.neon.add(s.x, s.z, s); }
    P.shops.near(x, z, 220, (s) => view.light(s.x, s.z, s.L / 2, 5.5, -s.uz, s.ux, 2, 0.75, 0.58, 0.38));
    P.neon.near(x, z, 220, (s) => view.light(s.x, s.z, s.L / 2 + 3, 9, -s.uz, s.ux, 2, (s.c[0] / 255) ** 2 * 0.85, (s.c[1] / 255) ** 2 * 0.85, (s.c[2] / 255) ** 2 * 0.85));
  };
  return P;
}

const HP = new THREE.Vector3(), HQ = new THREE.Vector3(), UP = new THREE.Vector3(0, 1, 0);
function along(l, s) {
  s = clamp(s, 0, l.len - 0.01); let i = 0, j = l.at.length - 1;
  while (j - i > 1) { const m = (i + j) >> 1; if (l.at[m] <= s) i = m; else j = m; }
  const t = (s - l.at[i]) / (l.at[i + 1] - l.at[i] || 1); return { x: lerp(l.pts[i][0], l.pts[i + 1][0], t), y: lerp(l.y[i], l.y[i + 1], t), z: lerp(l.pts[i][1], l.pts[i + 1][1], t) };
}

// A point beside a street: s metres along, o metres to the right.
export function spot(e, s, o) {
  let i = 0; while (i < e.n - 2 && e.at[i + 1] < s) i++;
  const L = e.at[i + 1] - e.at[i] || 1, t = clamp((s - e.at[i]) / L, 0, 1), k = i * 3, p = e.p, hx = (p[k + 3] - p[k]) / L, hz = (p[k + 5] - p[k + 2]) / L;
  return { x: lerp(p[k], p[k + 3], t) - hz * o, z: lerp(p[k + 2], p[k + 5], t) + hx * o, y: lerp(p[k + 1], p[k + 4], t), el: e.up[i] ? lerp(e.el(i), e.el(i + 1), t) + 0.36 : 0, hx, hz };
}

function sailboat() {
  const m = new S.Model(), rows = []; for (let i = 0; i <= 10; i++) { const t = i / 10, z = -5 + 10 * t, w = 1.5 * Math.pow(1 - Math.pow(t, 2.6), 0.6) + 0.02; rows.push([[-w, 1.0 + t * 0.3, z], [-w * 0.8, 0.1, z], [0, -0.5 + t * 0.6, z], [w * 0.8, 0.1, z], [w, 1.0 + t * 0.3, z], [0, 1.1 + t * 0.3, z], [-w, 1.0 + t * 0.3, z]]); }
  m.skin(rows, (i, j) => (j > 3 ? [[222, 206, 176], 0] : [S.WHITE, 0]), (i) => [0, 0.6, -5 + 10 * (i + 0.5) / 10]);
  m.save().move(0, 1.3, -0.6).box(1.5, 0.7, 3.4, S.WHITE, 0, [0.8, 0.85]).back().save().move(0, 1.2, 0.9).tube(0.07, 0.04, 12.5, 6, S.STEEL, 3).back().save().move(0, 2.3, -1.4).box(0.16, 0.24, 4.4, [255, 255, 255], 11).back().save().move(0, 13.7, 0.9).ball(0.1, 0.1, 0.1, 5, 4, [255, 250, 230], 12).back();
  return m.build();
}

// Street lights and headlights too far away to be modelled, drawn as points.
function farLights(w, lamps, view) {
  const pos = [], to = [], info = [];
  for (const l of lamps) { pos.push(l.lx, l.y + 8.2, l.lz); to.push(l.lx, l.y + 8.2, l.lz); info.push(0, hash(pos.length, 1), 0); }
  for (const e of w.edges) if (e.cls <= 4 && e.len > 30) for (let i = 0; i < e.n - 1; i++) { const L = e.at[i + 1] - e.at[i], n = Math.min(3, Math.floor(L / 45 + hash(e.id, i))); for (let k = 0; k < n; k++) { const h = hash(e.id * 5 + k, i), rev = !e.one && h < 0.5, a = (rev ? i + 1 : i) * 3, b = (rev ? i : i + 1) * 3, o = e.w * 0.25, hx = (e.p[b] - e.p[a]) / L, hz = (e.p[b + 2] - e.p[a + 2]) / L; pos.push(e.p[a] - hz * o, e.p[a + 1] + 0.8, e.p[a + 2] + hx * o); to.push(e.p[b] - hz * o, e.p[b + 1] + 0.8, e.p[b + 2] + hx * o); info.push(1, h, 11 / L); } }
  for (const m of w.masts) { pos.push(m.x, m.y, m.z); to.push(m.x, m.y, m.z); info.push(2, hash(m.x | 0, 3), 0); }
  const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.BufferAttribute(new Float32Array(pos), 3)); g.setAttribute('aTo', new THREE.BufferAttribute(new Float32Array(to), 3)); g.setAttribute('aI', new THREE.BufferAttribute(new Float32Array(info), 3));
  const m = new THREE.ShaderMaterial({
    glslVersion: THREE.GLSL3, transparent: true, depthWrite: false, blending: THREE.CustomBlending, blendSrc: THREE.OneFactor, blendDst: THREE.OneFactor, uniforms: { uTime: U.uTime, uNight: U.uNight, uFog: U.uFog },
    vertexShader: `in vec3 aTo,aI;uniform float uTime,uNight;uniform vec2 uFog;out vec3 c;
      void main(){float k=aI.x;vec3 p=k>.5&&k<1.5?mix(position,aTo,fract(uTime*aI.z+aI.y)):position;vec4 v=viewMatrix*vec4(p,1.);float d=length(v.xyz);
       float a=smoothstep(.15,.6,uNight);c=vec3(1.,.66,.34)*2.6;float s=700.;
       if(k>.5&&k<1.5){vec3 h=normalize(aTo-position+1e-4);bool to=dot(h,normalize(cameraPosition-p))>0.;c=to?vec3(1.,.92,.78)*3.6:vec3(1.,.05,.03)*2.4;a*=smoothstep(200.,330.,d)*step(aI.y,.62);s=520.;}
       else if(k<.5)a*=smoothstep(170.,330.,d);
       else{c=vec3(1.,.04,.03)*9.*pow(.5+.5*sin(uTime*2.2+aI.y*6.),6.);s=1400.;a=max(a,.25);}
       a*=exp(-pow(d*uFog.x,1.35));gl_PointSize=clamp(s/d,1.25,5.);c*=a*clamp(s/d/1.25,.35,1.);
       gl_Position=a<.004?vec4(2.,2.,2.,1.):projectionMatrix*v;}`,
    fragmentShader: `precision highp float;in vec3 c;layout(location=0) out highp vec4 o;void main(){vec2 q=gl_PointCoord-.5;o=vec4(c*smoothstep(.5,.1,length(q)),1.);}`,
  });
  const p = new THREE.Points(g, m); p.frustumCulled = false; p.renderOrder = 70; p.matrixAutoUpdate = false; view.scene.add(p); void NOISE; return p;
}
export { VEHICLES };

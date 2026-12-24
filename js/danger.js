// What flood water does to cars and to people. The numbers come from tests, not from taste:
//
//   cars    Smith, Modra, Tucker and Cox (2017), Vehicle Stability Testing for Flood Flows, UNSW Water
//           Research Laboratory, technical report 2017/07: a small car and a big 4WD, at full size
//           Shand, Cox, Blacka and Smith (2011), Australian Rainfall and Runoff, project 10, stage 2: the limits
//   people  Cox, Shand and Blacka (2010), the same project, stage 1
//
// Nothing here knows about the game's world, so tests/game.test.js can hold it against the measurements.
// Lengths are in metres, speeds in m/s, forces in newtons. `floor` is the height of a car's cabin floor above the road.

import { sat, hypot, clamp } from './util.js';

const G = 9.81;
const TAIL = 0.42, WHOLE = 0.44;      // water this far above the cabin floor lifts the rear wheels, and then the whole car
const HEAVY = 0.53;                   // the share of its weight a car carries over the end with the engine
const RUBBER = 0.3;                   // friction of tyres in a flood: 0.75 was measured on clean wet concrete, 0.3 is what the limits assume
const DRAG = 1.2, WHEELS = 0.35;      // fitted to 48 measured forces; below the floor the wheels stop about a third of the water
const SOLID = 0.25;                   // what is left of the lift once the car is full of water: steel, glass and seats

// The share of its weight that still presses on the front and on the rear wheels: [front, rear], 1 on dry ground.
// The light end goes first. `inside` is how full of water the cabin is, from 0 to 1: that water lifts nothing.
export function grip(s, depth, inside = 0) {
  const d = depth > s.floor ? s.floor + (depth - s.floor) * (1 - inside) : depth, x = d / (s.floor + TAIL), steel = 1 - SOLID * inside * sat(depth / s.H);
  const light = (1 - Math.pow(sat(x), 2.8)) * steel, heavy = (1 - 0.25 * sat(2 * x)) * sat((s.floor + WHOLE - d) / (WHOLE - TAIL)) * steel;
  return s.behind ? [light, heavy] : [heavy, light];
}

// How deep a car lies in the water when it floats. Anything shallower and its wheels touch the ground.
export const draft = (s, inside = 0) => s.floor + WHOLE / Math.max(0.05, 1 - inside);
// Water this deep reaches the engine's air intake. Off-roaders need a snorkel above about 0.75 m.
export const intake = (s) => 0.42 + 0.75 * s.floor;

// The push of water running at `speed` against a side or an end of the car that is `wide` metres long.
export function push(s, depth, wide, speed) {
  const d = Math.min(depth, s.H); return 500 * DRAG * wide * (Math.max(0, d - s.floor) + WHEELS * Math.min(d, s.floor)) * speed * speed;
}

// What the tyres of each axle can hold against a sideways push: [front, rear], in newtons.
const hold = (s, g) => { const w = s.mass * G * RUBBER; return s.behind ? [w * (1 - HEAVY) * g[0], w * HEAVY * g[1]] : [w * HEAVY * g[0], w * (1 - HEAVY) * g[1]]; };

// Is the water stronger than the tyres? It runs at `along` the car and `across` it.
export function beaten(s, g, depth, along, across) { const half = push(s, depth, s.L / 2, 1) * Math.abs(across) * hypot(along, across), [f, r] = hold(s, g); return half > f || half > r; }

// Does a car that stands across the current keep its place?
export function holds(s, depth, speed, inside = 0) { const g = grip(s, depth, inside); return g[0] + g[1] > 0 && !beaten(s, g, depth, 0, speed); }

// The limits recommended for drivers: how deep in still water, and how much depth times speed.
export function limits(s) { return s.mass > 2000 && s.L > 4.5 && s.floor > 0.22 ? { still: 0.5, dv: 0.6 } : s.mass > 1250 && s.L > 4.3 ? { still: 0.4, dv: 0.45 } : { still: 0.3, dv: 0.3 }; }
export function safe(s, depth, speed) { const m = limits(s); return depth <= m.still && depth * speed <= m.dv && speed <= 3; }

// One step of a car the water is stronger than. The current pushes on the front half and on the rear half; each axle holds
// what it can. So the light end swings round first and the nose ends up in the flow. The water runs at (wx, wz).
// `aim` is how fast the front wheels want to go sideways, because they are steered, and `drive` is the engine's pull in m/s2.
// Returns true while something slips. `c` needs yaw, vx, vz and wy.
export function drift(s, c, g, depth, wx, wz, dt, aim = 0, drive = 0) {
  const sy = Math.sin(c.yaw), cy = Math.cos(c.yaw), I = (s.L * s.L + s.W * s.W) / 12, [af, ar] = s.axles, cap = hold(s, g).map((f) => f / s.mass * dt);
  let u = c.vx * sy + c.vz * cy, v = -c.vx * cy + c.vz * sy, w = c.wy; const cu = wx * sy + wz * cy, cv = -wx * cy + wz * sy;       // along the car, across it, turning
  const side = push(s, depth, s.L / 2, 1) / s.mass, end = push(s, depth, s.W, 1) / s.mass;
  for (const a of [s.L / 4, -s.L / 4]) {
    const m = 1 / (1 + a * a / I), rel = cv - (v - a * w), J = rel * m * (1 - Math.exp(-side * hypot(rel, cu - u) / m * dt)); v += J; w -= a * J / I;
  }
  u += (cu - u) * (1 - Math.exp(-end * hypot(cu - u, cv - v) * dt)); if (drive) { const most = RUBBER * G * HEAVY * (s.behind ? g[1] : g[0]); u += clamp(drive, -most, most) * dt; }
  const had = [0, 0];
  for (let k = 0; k < 6; k++) for (const [i, a] of [[0, af], [1, ar]]) { const J = clamp(had[i] - (v - a * w - (i ? 0 : aim)) / (1 + a * a / I), -cap[i], cap[i]), d = J - had[i]; had[i] = J; v += d; w -= a * d / I; }
  const slips = Math.max(Math.abs(v - af * w - aim), Math.abs(v - ar * w)) > 0.02;
  // rolling along the wheels costs little, but it is what keeps a car from creeping away in slow water
  const roll = 0.09 * G * (g[0] + g[1]) / 2 * dt; u -= clamp(u, -roll, roll);
  c.vx = sy * u - cy * v; c.vz = cy * u + sy * v; c.wy = w * Math.exp(-0.25 * dt); return slips;
}

// How many seconds a grown-up stays on their feet where the water is this deep and this fast. Depth times speed decides:
// up to 0.6 most people walk, above 1.2 nobody does. In between the time is the game's own guess.
export function footing(depth, speed) { const dv = depth * speed; return speed > 3 && depth > 0.1 || dv >= 1.2 ? 0 : dv < 0.6 ? Infinity : 9 * (1.2 - dv) / 0.6; }

// Someone in moving water. `a.lose` runs from 0 to 1 while the current pulls at the legs. At 1 the water has them, and
// `a.swept` stays true until it is shallow and slow enough to stand up again.
export function carried(a, depth, speed, dt) {
  const t = footing(depth, speed);
  if (a.swept) { if (depth < 1.2 && depth * speed < 0.4) { a.swept = false; a.lose = 0; } }
  else if (t === Infinity) a.lose = Math.max(0, (a.lose || 0) - dt / 2);
  else if ((a.lose = (a.lose || 0) + dt / Math.max(t, 0.25)) >= 1) a.swept = true;
  return !!a.swept;
}

// What the screen says about the water: [0 fine, 1 risky or 2 dangerous, in words]. `s` is the car, or null for somebody on foot.
export function warn(s, depth, speed, inside = 0) {
  const dv = depth * speed;
  if (s) return depth > draft(s, inside) ? [2, 'the car is afloat'] : !holds(s, depth, speed, inside) ? [2, 'stronger than your tyres'] : safe(s, depth, speed) ? [0, 'fine for this car'] : [1, 'too much for this car'];
  return dv >= 0.6 || (speed > 3 && depth > 0.1) ? [2, 'it can sweep you away'] : depth > 1.2 ? [1, 'too deep to stand'] : dv >= 0.4 ? [1, 'hard to stand'] : [0, 'you can stand'];
}

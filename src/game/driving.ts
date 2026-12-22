import { tireContact, vehicle, roads, isInPlaza, onIsland, spawn, type Breakable, type Footprint } from './layout';

export interface DriveInput {
  throttle: number;
  steering: number;
  brake: boolean;
  boost: boolean;
  jump: boolean;
}

const emptyInput: DriveInput = { throttle: 0, steering: 0, brake: false, boost: false, jump: false };

const tick = 1 / 120;
const surfaces = {
  paved: { grip: 12, drag: 4 },
  grass: { grip: 6, drag: 7 },
  sand: { grip: 3, drag: 10 },
};

function surface(x: number, z: number) {
  if (
    isInPlaza(x, z) ||
    roads.some(({ points, width }) => points.some((p) => (p.x - x) ** 2 + (p.z - z) ** 2 <= width ** 2 / 4))
  )
    return surfaces.paved;
  return onIsland(x, z, 2.8) ? surfaces.grass : surfaces.sand;
}

export function createDriving(buildings: readonly Footprint[], props: readonly Breakable[]) {
  const initial = { speed: 0, lateral: 0, steer: 0, height: 0, braking: false, boosting: false, compression: 0, pitch: 0, roll: 0 };
  const state = { ...spawn, ...initial };
  let vertical = 0,
    spring = 0,
    pending = 0;
  let jumpHeld = false;

  // Minimum translation along either rectangle's axes gives the contact normal.
  function contact(item: Footprint, sin: number, cos: number) {
    const dx = state.x - item.x,
      dz = state.z - item.z;
    if (Math.abs(dx) + Math.abs(dz) > 1.42 * (vehicle.halfZ + vehicle.halfX + item.halfX + item.halfZ)) return;
    const s = Math.sin(item.angle ?? 0),
      c = Math.cos(item.angle ?? 0);
    let depth = Infinity,
      nx = 0,
      nz = 0;
    for (const [x, z] of [
      [c, -s],
      [s, c],
      [cos, -sin],
      [sin, cos],
    ]) {
      const d = dx * x + dz * z;
      const overlap =
        vehicle.halfX * Math.abs(cos * x - sin * z) +
        vehicle.halfZ * Math.abs(sin * x + cos * z) +
        item.halfX * Math.abs(c * x - s * z) +
        item.halfZ * Math.abs(s * x + c * z) -
        Math.abs(d);
      if (overlap <= 0) return;
      if (overlap < depth) {
        depth = overlap;
        nx = d < 0 ? -x : x;
        nz = d < 0 ? -z : z;
      }
    }
    return { depth, nx, nz };
  }

  function integrate({ throttle, steering, brake, boost, jump }: DriveInput) {
    const { grip, drag } = surface(state.x, state.z);
    const before = state.speed;
    state.braking = brake || throttle * before < -0.2;
    state.boosting = boost && !state.braking && throttle >= 0;
    state.steer += (steering - state.steer) * 0.085;
    if (jump && !jumpHeld && !state.height) vertical = 6.8;
    jumpHeld = jump;
    const grounded = !state.height && !vertical;
    let turn = 0;
    if (grounded) {
      if (state.braking || !throttle) {
        state.speed = Math.sign(before) * Math.max(0, Math.abs(before) - (state.braking ? 29 : drag) * tick);
      } else {
        const limit = (throttle < 0 ? 8 : boost ? 25 : 17) * (1 - (drag - 4) * 0.055);
        const accel = (throttle < 0 ? 11 : boost ? 23 : 16) * (1 - (0.4 * Math.abs(before)) / limit);
        state.speed =
          throttle * Math.min(Math.max(limit, throttle * before - tick * drag), throttle * before + accel * tick);
      }
      turn = (state.steer * state.speed * tick * 0.26) / (1 + Math.abs(state.speed) * 0.072);
      state.heading += turn;
      state.lateral = (state.lateral - turn * state.speed) * Math.exp(-grip * tick);
      if (Math.abs(state.lateral) < 0.001) state.lateral = 0;
    } else {
      vertical -= 19 * tick;
      state.height = Math.max(0, state.height + vertical * tick);
      if (!state.height) {
        spring = -vertical * 0.42;
        vertical = 0;
      }
    }
    spring -= (240 * state.compression + 18 * spring) * tick;
    state.compression += spring * tick;
    const sin = Math.sin(state.heading),
      cos = Math.cos(state.heading);
    let vx = sin * state.speed + cos * state.lateral;
    let vz = cos * state.speed - sin * state.lateral;
    state.x += vx * tick;
    state.z += vz * tick;
    function resolve({ depth, nx, nz }: { depth: number; nx: number; nz: number }) {
      state.x += nx * depth;
      state.z += nz * depth;
      const inward = Math.min(0, vx * nx + vz * nz);
      vx -= inward * nx;
      vz -= inward * nz;
    }
    if (!onIsland(state.x, state.z, vehicle.halfZ)) {
      const length = Math.hypot(state.x, state.z);
      resolve({ nx: -state.x / length, nz: -state.z / length, depth: 0.01 + Math.hypot(vx, vz) * tick });
    }
    for (const item of buildings) {
      const hit = contact(item, sin, cos);
      if (hit) resolve(hit);
    }
    for (const prop of props) {
      if (prop.broken) continue;
      prop.slide?.(tick);
      if (state.height >= prop.height) continue;
      if (prop.soft && !tireContact(prop.x - state.x, prop.z - state.z, sin, cos)) continue;
      const hit = contact(prop, sin, cos);
      if (!hit) continue;
      const speed = Math.hypot(vx, vz);
      if (speed < (prop.resistance ?? 0)) resolve(hit);
      else if (speed > 0.01) prop.smash({ directionX: vx / speed, directionZ: vz / speed, speed });
    }
    state.speed = vx * sin + vz * cos;
    state.lateral = vx * cos - vz * sin;
    if (Math.abs(state.speed) < 0.0001) state.speed = 0;
    if (Math.abs(state.lateral) < 0.0001) state.lateral = 0;
    state.pitch += (Math.max(-0.065, Math.min(0.065, (before - state.speed) * 0.26)) - state.pitch) * 0.09;
    state.roll += (state.lateral * -0.019 - state.roll) * 0.09;
  }

  function step(dt: number, input = emptyInput) {
    pending += dt;
    while (pending >= tick) {
      integrate(input);
      pending -= tick;
    }
  }

  function place(pose = spawn) {
    Object.assign(state, pose, initial);
    vertical = spring = pending = 0;
    jumpHeld = false;
  }
  return { state, step, place };
}

export type VehiclePose = ReturnType<typeof createDriving>['state'];

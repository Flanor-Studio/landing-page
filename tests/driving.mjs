import assert from 'node:assert/strict';
import { createServer } from 'vite';
import { Group, Mesh, Scene, BoxGeometry } from 'three';

const vite = await createServer({
  optimizeDeps: { noDiscovery: true },
  server: { middlewareMode: true, hmr: false },
  appType: 'custom',
});
try {
  const { createDriving } = await vite.ssrLoadModule('/src/game/driving.ts');
  const { stations, visitRadius, vehicle } = await vite.ssrLoadModule('/src/game/layout.ts');
  const { createBreakables } = await vite.ssrLoadModule('/src/game/breakables.ts');

  const { addLettering } = await vite.ssrLoadModule('/src/game/plaza.ts');
  const { monument, plazaPoint } = await vite.ssrLoadModule('/src/game/layout.ts');
  const sign = createBreakables(new Scene());
  addLettering(new Group(), sign);
  const car = createDriving([], sign.props);
  car.place({ ...plazaPoint(0, 4), heading: monument.angle + Math.PI });
  for (let i = 0; i < 60; i++) car.step(1 / 60, { throttle: 1, steering: 0 });
  assert(sign.active && sign.props.some(part => part.broken));
  assert(sign.props.some(part => !part.broken));
  sign.reset();
  assert(!sign.active && sign.props.every(part => !part.broken));

  function simulate(fps) {
    const drive = createDriving([], []);
    const samples = [];
    function run(seconds, input) {
      for (let frame = 0; frame < fps * seconds; frame++) {
        drive.step(1 / fps, { throttle: 1, steering: 0, ...input });
      }
      samples.push({ ...drive.state });
    }
    run(1);
    assert(drive.state.speed > 10 && !drive.state.boosting);
    run(0.2, { steering: 1, boost: true });
    assert(Math.abs(drive.state.lateral) > 1 && drive.state.boosting);
    run(0.4, { jump: true });
    assert(drive.state.height > 1);
    run(0.4);
    assert(drive.state.compression > 0 && drive.state.height === 0);
    run(1, { brake: true });
    assert(Math.abs(drive.state.speed) < 0.01);
    run(0.5, { throttle: -1 });
    assert(drive.state.speed < -4);

    for (const heading of [0, 0.45]) {
      const wall = createDriving([{ x: 0, z: 6, halfX: 20, halfZ: 0.5 }], []);
      wall.place({ x: 0, z: 0, heading });
      for (let i = 0; i < fps; i++) wall.step(1 / fps, { throttle: 1, steering: 0, boost: true });
      assert(wall.state.z <= 5.5 - vehicle.halfZ + 0.001);
      assert(heading ? wall.state.x > 2 : wall.state.speed === 0);
      samples.push(wall.state);
    }
    for (const { x, z, heading } of stations) {
      drive.place({ x: x - 9 * Math.sin(heading), z: z - 9 * Math.cos(heading), heading });
      run(1);
      assert(Math.hypot(drive.state.x - x, drive.state.z - z) < visitRadius && drive.state.speed > 0);
    }
    return samples;
  }

  const baseline = simulate(120);
  for (const fps of [30, 60]) assert.deepEqual(simulate(fps), baseline);
  const scene = new Scene();
  const objects = createBreakables(scene);
  for (const kind of ['fragile', 'tip', 'tree']) {
    const part = new Mesh(new BoxGeometry());
    const group = new Group();
    group.add(part);
    scene.add(group);
    const item = objects.add({ x: 0, z: 0, halfX: 0.5, halfZ: 0.5 }, 1, [part], kind);
    const hit = { directionX: 1, directionZ: 0, speed: 3 };
    if (kind === 'fragile') {
      item.smash(hit);
      item.slide(1 / 120);
      assert(item.x > 0 && !item.broken);
    }
    item.smash({ ...hit, speed: 15 });
    for (let i = 0; i < 180; i++) objects.update(1 / 60, false);
    assert(kind === 'fragile' ? !part.visible : Math.abs(part.parent.rotation.z) > 1.5);
    objects.reset();
    assert(!item.broken && item.x === 0 && part.visible && part.parent.rotation.z === 0);
  }
} finally {
  await vite.close();
}

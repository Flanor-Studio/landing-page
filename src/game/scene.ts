import * as THREE from 'three';
import { stations } from './stations';
import type { VehiclePose } from './driving';
import { createPars } from './pars';
import { createWorld } from './world';
import { createDust, createNitroTrail } from './scenery';
import { sunPosition } from './materials';

export function createScene(canvas: HTMLCanvasElement, props: THREE.Group | undefined) {
  const renderer = new THREE.WebGLRenderer({ canvas, antialias: true, powerPreference: 'high-performance' });
  renderer.outputColorSpace = THREE.SRGBColorSpace;
  renderer.toneMapping = THREE.ACESFilmicToneMapping;
  renderer.toneMappingExposure = 1.13;
  renderer.shadowMap.enabled = true;
  renderer.shadowMap.type = THREE.PCFShadowMap;
  renderer.shadowMap.autoUpdate = false;
  renderer.shadowMap.needsUpdate = true;

  const scene = new THREE.Scene();
  scene.background = new THREE.Color('#234856');
  scene.add(new THREE.HemisphereLight('#ddeeff', '#8094b0', 1.85));
  const sun = new THREE.DirectionalLight('#ffcea1', 2.6);
  sun.position.copy(sunPosition);
  sun.castShadow = true;
  const shadowSize = matchMedia('(pointer: coarse)').matches ? 1024 : 2048;
  sun.shadow.mapSize.set(shadowSize, shadowSize);
  sun.shadow.camera.left = sun.shadow.camera.bottom = -52;
  sun.shadow.camera.right = sun.shadow.camera.top = 52;
  sun.shadow.camera.far = 130;
  sun.shadow.normalBias = .045;
  sun.shadow.bias = -.00016;
  sun.shadow.radius = 2;
  scene.add(sun);

  const camera = new THREE.OrthographicCamera(-1, 1, 1, -1, .1, 230);
  const look = new THREE.Vector3();
  const target = new THREE.Vector3();
  const cameraOffset = new THREE.Vector3(26, 37, 52);
  const label = new THREE.Vector3();
  const world = createWorld(scene, props);
  const car = createPars();
  scene.add(car.root);
  const dust = createDust(scene);
  const nitro = createNitroTrail(scene);

  let aspect = 1;
  let viewHeight = 52;
  let width = 0;
  let height = 0;
  let zoom = 1;

  function setProjection() {
    const half = viewHeight / 2;
    const portraitInset = aspect < .84 ? THREE.MathUtils.clamp((760 - height) / 120, 0, 1) * viewHeight * .065 : 0;
    camera.left = -half * aspect;
    camera.right = half * aspect;
    camera.top = half + portraitInset;
    camera.bottom = -half + portraitInset;
    camera.updateProjectionMatrix();
  }

  function resize(nextWidth: number, nextHeight: number) {
    nextWidth = Math.max(1, nextWidth);
    nextHeight = Math.max(1, nextHeight);
    const pixelRatio = Math.min(devicePixelRatio || 1, 1.5, Math.sqrt(3_000_000 / (nextWidth * nextHeight)));
    if (width === nextWidth && height === nextHeight && renderer.getPixelRatio() === pixelRatio) return;
    width = nextWidth;
    height = nextHeight;
    aspect = width / height;
    renderer.setPixelRatio(pixelRatio);
    renderer.setSize(width, height, false);
    setProjection();
  }

  function draw(dt: number, time: number, pose: VehiclePose, nearest: number, reduceMotion: boolean, snap = false, updateShadows = true) {
    const lead = reduceMotion ? 0 : pose.speed * .13;
    target.set(pose.x + Math.sin(pose.heading) * lead, 0, pose.z + Math.cos(pose.heading) * lead);
    target.x -= .86;
    target.z -= 1.72;

    if (aspect < .84) {
      for (const stop of stations) {
        const distance = Math.hypot(stop.x-pose.x, stop.z-pose.z);
        const weight = THREE.MathUtils.smoothstep(11-distance,0,11) * .44;
        target.x += (stop.buildingX-pose.x) * weight;
        target.z += (stop.buildingZ-pose.z) * weight;
      }
    }
    const response = snap || reduceMotion ? 1 : 1 - Math.exp(-dt * 4.4);
    look.lerp(target, response);
    const desiredHeight = (aspect < .84 ? Math.max(30, 18 / aspect) : 32) * zoom * (reduceMotion ? 1 : 1 + Math.abs(pose.speed) * .009);
    if (Math.abs(viewHeight - desiredHeight) > .01) {
      viewHeight = THREE.MathUtils.lerp(viewHeight, desiredHeight, response);
      setProjection();
    }
    camera.position.copy(look).add(cameraOffset);
    camera.lookAt(look);

    car.root.position.set(pose.x, .025 + pose.height, pose.z);
    car.root.rotation.y = pose.heading;
    car.update(dt, pose, reduceMotion);
    world.breakables.update(dt, reduceMotion);
    world.update(reduceMotion ? 0 : time, nearest, pose, cameraOffset);
    dust.update(dt, pose, !reduceMotion);
    nitro.update(dt, pose, !reduceMotion);
    if (updateShadows) renderer.shadowMap.needsUpdate = true;
    renderer.render(scene, camera);
  }

  function project(x: number, y: number, z: number) {
    label.set(x, y, z).project(camera);
    return { x: (label.x + 1) * width / 2, y: (1 - label.y) * height / 2 };
  }

  function zoomBy(amount: number) {
    zoom = THREE.MathUtils.clamp(zoom + amount, .79, 1.28);
  }

  return {
    resize, draw, project, zoomBy,
    prepare: () => renderer.compileAsync(scene, camera),
    buildings: world.buildings,
    props: world.breakables.props,
    resetEffects: () => {
      dust.reset();
      nitro.reset();
    },
    restoreScenery: world.reset,
    shadowsDirty: () => world.breakables.active,
    dispose: () => renderer.dispose(),
  };
}

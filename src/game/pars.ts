import * as THREE from 'three';
import { batch, box, clay, cylinder, gloss, mesh } from './models';
import { vehicle } from './layout';
import type { VehiclePose } from './driving';

export function createPars() {
  const root = new THREE.Group(),
    body = new THREE.Group();
  root.add(body);
  const { halfX: w, halfZ: l, axle, track, tire } = vehicle;
  const white = gloss('#edf2f6', 84),
    trim = clay('#17232d'),
    seam = clay('#74868f');
  const chrome = gloss('#abbac4'),
    glass = gloss('#234256', 22);
  glass.transparent = true;
  glass.opacity = 0.76;
  glass.specular.set('#3b5269');
  const brake = gloss('#ab1021'),
    lamp = gloss('#7b9ab2');
  brake.reflectivity = 0.012;
  glass.reflectivity = 0.17;
  const rubber = clay('#22252b');
  const panel = (m: THREE.Material, a: number, b: number, c: number, x: number, y: number, z: number, r = 0.008) =>
    box(body, m, a, b, c, x, y, z, r);

  // Side profile in longitudinal/vertical coordinates, with open wheel wells.
  const profile = new THREE.Shape();
  profile.moveTo(-l + 0.06, 0.22);
  for (const z of [-axle, axle]) {
    profile.lineTo(z - 0.383, 0.31);
    profile.absarc(z, 0.31, 0.383, Math.PI, 0, true);
  }
  for (const [z, y] of [
    [l - 0.09, 0.22],
    [l - 0.055, 0.64],
    [l - 0.13, 0.77],
    [0.83, 0.91],
    [-1.54, 0.94],
    [-l + 0.09, 0.91],
    [-l + 0.04, 0.51],
  ])
    profile.lineTo(z, y);
  profile.closePath();
  const shell = new THREE.ExtrudeGeometry(profile, {
    depth: 2 * w - 0.08,
    bevelThickness: 0.037,
    bevelSize: 0.036,
    bevelSegments: 2,
    curveSegments: 8,
  });
  mesh(body, shell.rotateY(-Math.PI / 2), white, w - 0.04, 0, 0);
  panel(trim, 1.21, 0.32, 3.54, 0, 0.42, 0);
  panel(trim, 1.48, 0.04, 2.38, 0, 0.95, -0.35);
  panel(white, 1.392, 0.085, 1.34, 0, 1.39, -0.34, 0.04);

  for (const end of [-1, 1]) {
    const z = end * l;
    panel(white, 1.78, 0.29, 0.42, 0, 0.35, z - end * 0.21, 0.09);
    panel(trim, 1.792, 0.106, 0.44, 0, 0.48, z - end * 0.215, 0.045);
    panel(chrome, 1.73, 0.018, 0.05, 0, 0.545, z - end * 0.03);
    const plateY = end > 0 ? 0.34 : 0.69;
    panel(trim, 0.57, 0.145, 0.032, 0, plateY, z - end * 0.008);
    const canvas = document.createElement('canvas');
    canvas.width = 384;
    canvas.height = 80;
    const ctx = canvas.getContext('2d')!;
    ctx.fillStyle = '#fff';
    ctx.fillRect(0, 0, 384, 80);
    ctx.fillStyle = '#164da3';
    ctx.fillRect(0, 0, 38, 80);
    ctx.fillStyle = '#111';
    ctx.font = 'bold 54px sans-serif';
    ctx.fillText('۲۱ ب ۷۸۵', 56, 60);
    ctx.fillRect(300, 0, 4, 80);
    ctx.font = 'bold 24px sans-serif';
    ctx.fillText('ایران', 316, 26);
    ctx.font = 'bold 42px sans-serif';
    ctx.fillText('۱۱', 315, 70);
    const plate = mesh(
      body,
      new THREE.PlaneGeometry(0.54, 0.122),
      new THREE.MeshBasicMaterial({ map: new THREE.CanvasTexture(canvas) }),
      0,
      plateY,
      z + end * 0.011,
    );
    plate.rotation.y = end > 0 ? 0 : Math.PI;
    panel(trim, 0.125, 0.127, 0.04, 0, end > 0 ? 0.652 : 0.826, z - end * 0.012);
    panel(chrome, 0.064, 0.072, 0.02, 0, end > 0 ? 0.652 : 0.826, z + end * 0.015).rotation.z = 0.45;
  }
  panel(trim, 0.86, 0.117, 0.042, 0, 0.655, l - 0.026);
  for (const y of [0.63, 0.68]) panel(white, 0.87, 0.027, 0.05, 0, y, l - 0.021);
  panel(trim, 0.89, 0.065, 0.04, 0, 0.238, l - 0.016);
  panel(trim, 0.64, 0.033, 0.042, 0, 0.782, -l + 0.037);
  for (const side of [-1, 1]) {
    const x = side * w;
    panel(trim, 0.454, 0.18, 0.12, side * 0.635, 0.65, l - 0.06, 0.024);
    panel(lamp, 0.42, 0.142, 0.13, side * 0.635, 0.655, l - 0.055, 0.018);
    for (const offset of [-0.1, 0.08]) panel(chrome, 0.022, 0.13, 0.02, side * (0.63 + offset), 0.65, l + 0.006);
    panel(lamp, 0.247, 0.068, 0.046, side * 0.66, 0.322, l - 0.018, 0.022);
    panel(brake, 0.414, 0.181, 0.157, side * 0.654, 0.653, -l + 0.081, 0.025);
    panel(brake, 0.05, 0.166, 0.22, x * 0.984, 0.65, -l + 0.18);
    panel(trim, 0.412, 0.021, 0.017, side * 0.653, 0.65, -l + 0.001);
    panel(lamp, 0.106, 0.043, 0.02, side * 0.523, 0.689, -l + 0.004);
    panel(chrome, 0.217, 0.028, 0.03, side * 0.61, 0.814, -l + 0.013);
    panel(white, 0.032, 0.026, 1.29, side * 0.505, 0.884, 1.49).rotation.x = 0.108;
    panel(trim, 0.035, 0.077, 1.91, x, 0.503, 0);
    for (const z of [-0.926, -0.19, 0.842]) panel(seam, 0.012, 0.647, 0.012, x, 0.57, z, 0);
    for (const z of [-0.784, -0.058]) panel(trim, 0.025, 0.051, 0.178, x, 0.78, z);
    panel(trim, 0.21, 0.105, 0.143, side * 0.941, 0.966, 0.638, 0.04);
    panel(white, 0.204, 0.089, 0.11, side * 0.949, 0.985, 0.669, 0.04);
    for (const z of [-0.97, -0.16]) panel(trim, 0.42, 0.255, 0.168, side * 0.39, 1.058, z, 0.05);
  }

  // Taper each pane to the roof and set pillars along its edges.
  const corner = (side: number, front: number, top: number) =>
    new THREE.Vector3(
      side * (top ? 0.669 : 0.838),
      top ? 1.383 : 0.91,
      front > 0 ? (top ? 0.299 : 0.934) : top ? -0.99 : -1.637,
    );
  const axis = new THREE.Vector3(0, 1, 0);
  function pillar(a: THREE.Vector3, b: THREE.Vector3, width: number, material: THREE.Material) {
    const mid = a.clone().lerp(b, 0.5),
      delta = b.clone().sub(a);
    panel(material, 0.072, delta.length(), width, mid.x, mid.y, mid.z).quaternion.setFromUnitVectors(
      axis,
      delta.normalize(),
    );
  }
  for (const side of [-1, 1]) {
    const a = corner(side, side, 0),
      b = corner(-side, side, 0),
      c = corner(side, -side, 0);
    const d = corner(side, side, 1),
      e = corner(-side, side, 1),
      f = corner(side, -side, 1);
    for (const vertices of [
      [a, b, d, b, e, d],
      [c, a, f, a, d, f],
    ]) {
      const pane = new THREE.BufferGeometry().setFromPoints(vertices);
      pane.setAttribute('uv', new THREE.Float32BufferAttribute(new Float32Array(12), 2));
      pane.computeVertexNormals();
      mesh(body, pane, glass, 0, 0, 0);
    }
    pillar(a, d, side > 0 ? 0.078 : 0.14, white);
    pillar(c, f, side < 0 ? 0.078 : 0.14, white);
    pillar(new THREE.Vector3(side * 0.835, 0.91, -0.203), new THREE.Vector3(side * 0.67, 1.38, -0.268), 0.091, trim);
    pillar(a, c, 0.034, trim);
  }
  glass.side = THREE.DoubleSide;
  batch(body);
  const contact = new THREE.Mesh(
    new THREE.CircleGeometry(1, 32),
    new THREE.MeshBasicMaterial({
      color: '#172035',
      transparent: true,
      opacity: 0.32,
      depthWrite: false,
    }),
  );
  contact.scale.set(w * 1.18, l * 1.12, 1);
  contact.rotation.x = -Math.PI / 2;
  root.add(contact);
  const wheels: { pivot: THREE.Group; wheel: THREE.Group; end: number }[] = [];
  for (const side of [-1, 1])
    for (const end of [-1, 1]) {
      const pivot = new THREE.Group(),
        wheel = new THREE.Group();
      root.add(pivot);
      pivot.add(wheel);
      pivot.position.set(side * track, tire, end * axle);
      cylinder(wheel, rubber, tire, 0.225, 0, 0, 0, tire, 32).rotation.z = Math.PI / 2;
      cylinder(wheel, chrome, 0.204, 0.235, 0, 0, 0, 0.204, 24).rotation.z = Math.PI / 2;
      for (let i = 0; i < 8; i++)
        cylinder(
          wheel,
          trim,
          0.035,
          0.012,
          side * 0.119,
          0.145 * Math.sin((i * Math.PI) / 4),
          0.145 * Math.cos((i * Math.PI) / 4),
          0.035,
          8,
        ).rotation.z = Math.PI / 2;
      cylinder(wheel, white, 0.085, 0.029, side * 0.126, 0, 0).rotation.z = Math.PI / 2;
      batch(wheel);
      wheels.push({ pivot, wheel, end });
    }
  return {
    root,
    update(dt: number, pose: VehiclePose, reduced: boolean) {
      contact.position.y = 0.017 - pose.height;
      contact.material.opacity = 0.32 / (1 + pose.height * 2);
      body.position.y = reduced ? 0 : -pose.compression;
      body.rotation.set(reduced ? 0 : pose.pitch, 0, reduced ? 0 : pose.roll);
      brake.emissive.setHex(pose.braking ? 0xff1322 : 0x270002);
      for (const { pivot, wheel, end } of wheels) {
        pivot.rotation.y = end > 0 ? pose.steer * 0.48 : 0;
        wheel.rotation.x += (dt * pose.speed) / tire;
      }
    },
  };
}

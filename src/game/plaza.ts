import * as THREE from 'three';
import outlines from './flanor-lettering.json';
import { monument, randomGenerator } from './layout';
import { batch, box, clay, mesh } from './models';

type OutlineCommand = ['M' | 'L', number, number] | ['Q', number, number, number, number] | ['Z'];

function extrudeLettering(contours: (string | number)[][][]) {
  const path = new THREE.ShapePath();
  for (const contour of contours as OutlineCommand[][]) {
    for (const [op, a, b, c, d] of contour) {
      switch (op) {
        case 'M':
          path.moveTo(a, b);
          break;
        case 'L':
          path.lineTo(a, b);
          break;
        case 'Q':
          path.quadraticCurveTo(a, b, c, d);
          break;
        case 'Z':
          path.currentPath?.closePath();
          break;
      }
    }
  }

  return new THREE.ExtrudeGeometry(path.toShapes(), {
    depth: 0.11,
    bevelThickness: 0.008,
    bevelSize: 0.005,
    bevelSegments: 2,
    curveSegments: 6,
  });
}

export function addHillside(island: THREE.Group) {
  const hill = new THREE.Group();
  hill.position.set(monument.x, 0, monument.z);
  hill.rotation.y = monument.angle;
  island.add(hill);
  const random = randomGenerator(41);
  const rock = new THREE.DodecahedronGeometry(1, 0);
  const palette = ['#605a58', '#827267', '#a08b73', '#54734c', '#739156', '#345f49'].map(clay);
  for (let i = -4; i <= 4; i++) {
    const peak = 2.65 + (4 - Math.abs(i)) * 0.83 + random() * 1.45;
    for (let layer = 0; layer < 3; layer++) {
      const height = peak * (1 - layer * 0.28);
      const x = i * 1.53 + random() * 0.35,
        z = -1.75 + layer * 1.12;
      const crag = mesh(hill, rock, palette[layer], x, 0, z);
      crag.scale.set(1.79, height, 1.91);
      crag.rotation.y = random() * 3;
      mesh(hill, rock, palette[3 + (layer % 2)], x, height * 0.91, z).scale.set(1.29, height * 0.12, 1.31);
    }
  }
  for (let i = 0; i < 65; i++) {
    const x = (random() - 0.5) * 15,
      z = 2 + random() * 1.4;
    const size = 0.22 + random() * 0.54;
    mesh(hill, rock, palette[2 + (i % 4)], x, 0.18, z).scale.set(size, size * 0.83, size * 0.86);
  }
  const post = clay('#374945'),
    white = clay('#ffffff');
  white.emissive.setHex(0x69768c);
  for (let i = -6; i <= 6; i++) box(hill, post, 0.054, 2.38, 0.07, i, 0.99, 2.03, 0);
  for (const [word, offset] of [
    [outlines.flanor, -2.78],
    [outlines.studio, -0.36],
  ] as const) {
    const letters = mesh(hill, extrudeLettering(word), white, offset * 2.48, 1.98, 2.18);
    letters.scale.setScalar(2.48);
    letters.rotation.x = -0.22;
  }
  batch(hill);
  let faded = false;
  return (x: number, z: number) => {
    const dx = x - monument.x,
      dz = z - monument.z;
    const behind = dx * 0.447 + dz * 0.894;
    const obscure = Math.abs(dx * 0.894 - dz * 0.447) < 9 && behind < 0 && behind > -11;
    if (obscure === faded) return;
    faded = obscure;
    for (const material of [...palette, post, white]) {
      material.transparent = faded;
      material.opacity = faded ? 0.18 : 1;
      material.depthWrite = !faded;
      material.needsUpdate = true;
    }
  };
}

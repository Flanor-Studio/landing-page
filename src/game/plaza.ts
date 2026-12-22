import * as THREE from 'three';
import outlines from './flanor-lettering.json';
import { monument, plazaPoint } from './layout';
import type { createBreakables } from './breakables';
import { clay, mesh } from './models';

type OutlineCommand = ['M' | 'L', number, number] | ['Q', number, number, number, number] | ['Z'];

function letterShapes(contours: (string | number)[][][]) {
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

  return path.toShapes();
}

export function addLettering(island: THREE.Group, breakables: ReturnType<typeof createBreakables>) {
  const face = clay('#ffffff');
  const edge = clay('#236966');
  const scale = 2.48;
  const point = plazaPoint(0, .95);
  const { flanor, studio } = outlines;
  // Contour boundaries keep connected strokes, counters and dots together on impact.
  for (const [word, offset, cuts] of [
    [flanor, -2.78, [0, 1, 5, 9]],
    [studio, -0.36, [0, 6, 7, 14, 15]],
  ] as const) {
    for (let i = 1; i < cuts.length; i++) {
      const bounds = new THREE.Box3();
      const pieces = letterShapes(word.slice(cuts[i - 1], cuts[i])).map(shape => {
        const geometry = new THREE.ExtrudeGeometry(shape, {
          depth: .32, bevelThickness: .012, bevelSize: .006, bevelSegments: 2, curveSegments: 6,
        });
        geometry.translate(offset, .33, -.16);
        geometry.scale(scale, scale, scale);
        geometry.rotateX(-.28);
        geometry.computeBoundingBox();
        bounds.union(geometry.boundingBox!);
        const piece = mesh(island, geometry, [face, edge], point.x, 0, point.z);
        piece.rotation.y = monument.angle;
        return piece;
      });
      const center = bounds.getCenter(new THREE.Vector3());
      const size = bounds.getSize(new THREE.Vector3());
      breakables.add({
        ...plazaPoint(center.x, .95 + center.z), angle: monument.angle,
        halfX: size.x / 2, halfZ: size.z / 2,
      }, bounds.max.y, pieces, 'fixedFragile');
    }
  }
}

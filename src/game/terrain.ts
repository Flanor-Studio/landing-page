import * as THREE from 'three';
import { nearStation, tireContact, islandRadius, roads, paths, plazaWalk, onIsland, randomGenerator, type Footprint, type Point } from './layout';
import { IslandMaterial } from './materials';

export function terrain(base: string, flecks: string[], paved = false) {
  const canvas = document.createElement('canvas');
  canvas.width = canvas.height = 256;
  const context = canvas.getContext('2d')!;
  const random = randomGenerator(921);
  context.fillStyle = base;
  context.fillRect(0, 0, 256, 256);

  if (paved) {
    const grout = '#9a412931';
    for (let row = 0; row < 5; row += 1) {
      for (let column = -1; column < 5; column += 1) {
        const size = 256 / 5;
        const x = column * size + (row % 2) * size * .5;
        const y = row * size;
        context.beginPath();
        context.roundRect(x + 1, y + 1, size - 2, size - 2, 4);
        context.fillStyle = flecks[Math.floor(random() * flecks.length)];
        context.fill();
        context.strokeStyle = grout;
        context.stroke();
      }
    }
  }

  const details = paved ? 95 : 2800;
  for (let index = 0; index < details; index += 1) {
    const size = paved ? 1 + random() * 6 : .45 + random() * 2.1;
    context.fillStyle = paved ? (index % 4 ? '#a6462942' : '#ffd69977') : flecks[index % flecks.length];
    if (paved) {
      context.save();
      context.translate(random() * 256, random() * 256);
      context.rotate(random() * Math.PI);
      context.fillRect(0, 0, size, size * .64);
      context.restore();
    } else {
      context.fillRect(random() * 256, random() * 256, size, size * .64);
    }
  }

  const texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = THREE.SRGBColorSpace;
  texture.wrapS = texture.wrapT = THREE.RepeatWrapping;
  texture.anisotropy = 8;
  return new IslandMaterial({ map: texture, side: THREE.DoubleSide });
}

export function addGrass(parent: THREE.Group, obstacles: readonly Footprint[], openingClear: (x: number, z: number) => boolean) {
  const random = randomGenerator(127);
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', new THREE.Float32BufferAttribute([
    -.11, 0, 0, .085, 0, 0, -.04, .54, .026,
    .085, 0, 0, .078, .56, .018, -.04, .54, .026,
    -.04, .54, .026, .078, .56, .018, .12, 1, .082,
  ], 3));
  geometry.computeVertexNormals();
  const attempts = 36000;
  const banks = [[-10.4, 5.6], [-10.8, -9.5], [-4.7, 13.1], [10.9, 15.7], [11.3, 8.7], [10.8, -5.5]];
  const trackSize = 256;
  const trackSpan = islandRadius.x * 2;
  const cellSize = trackSpan / trackSize;
  const wear = new Uint8Array(trackSize * trackSize);
  const tracks = new THREE.DataTexture(wear, trackSize, trackSize, THREE.RedFormat);
  tracks.needsUpdate = true;
  const wind = { value: 0 };
  const material = new IslandMaterial({ side: THREE.DoubleSide }, { wind, tracks: { value: tracks }, span: { value: trackSpan } });
  const blades = new THREE.InstancedMesh(geometry, material, attempts);
  blades.receiveShadow = true;
  const colors = ['#a4ac60', '#558346', '#c4b771', '#9ca752', '#467744'].map(value => new THREE.Color(value));
  const transform = new THREE.Object3D();
  const tint = new THREE.Color();
  // Spatial grid avoids O(samples * (roadPoints + obstacles)) during startup.
  const gridCell = 4;
  const gridMinX = -islandRadius.x - 4;
  const gridMinZ = -islandRadius.z - 4;
  const gridCols = Math.ceil((islandRadius.x * 2 + 8) / gridCell);
  const gridRows = Math.ceil((islandRadius.z * 2 + 8) / gridCell);
  const roadBuckets: Point[][] = Array.from({ length: gridCols * gridRows }, () => []);
  const obstacleBuckets: Footprint[][] = Array.from({ length: gridCols * gridRows }, () => []);
  const cellIndex = (x: number, z: number) => {
    const col = Math.floor((x - gridMinX) / gridCell);
    const row = Math.floor((z - gridMinZ) / gridCell);
    return col >= 0 && col < gridCols && row >= 0 && row < gridRows ? row * gridCols + col : -1;
  };
  for (const route of [...roads.map(r => r.points), plazaWalk, ...paths]) {
    for (const pt of route) {
      const idx = cellIndex(pt.x, pt.z);
      if (idx >= 0) roadBuckets[idx].push(pt);
    }
  }
  for (const item of obstacles) {
    const c0 = Math.max(0, Math.floor((item.x - item.halfX - .28 - gridMinX) / gridCell));
    const c1 = Math.min(gridCols - 1, Math.floor((item.x + item.halfX + .28 - gridMinX) / gridCell));
    const r0 = Math.max(0, Math.floor((item.z - item.halfZ - .28 - gridMinZ) / gridCell));
    const r1 = Math.min(gridRows - 1, Math.floor((item.z + item.halfZ + .28 - gridMinZ) / gridCell));
    for (let r = r0; r <= r1; r += 1) {
      for (let c = c0; c <= c1; c += 1) obstacleBuckets[r * gridCols + c].push(item);
    }
  }
  function nearRoadFast(x: number, z: number, distance: number) {
    const sq = distance * distance;
    const col = Math.floor((x - gridMinX) / gridCell);
    const row = Math.floor((z - gridMinZ) / gridCell);
    const r0 = Math.max(0, row - 1), r1 = Math.min(gridRows - 1, row + 1);
    const c0 = Math.max(0, col - 1), c1 = Math.min(gridCols - 1, col + 1);
    for (let r = r0; r <= r1; r += 1) {
      for (let c = c0; c <= c1; c += 1) {
        const bucket = roadBuckets[r * gridCols + c];
        for (let i = 0; i < bucket.length; i += 1) {
          const p = bucket[i];
          if ((p.x - x) ** 2 + (p.z - z) ** 2 < sq) return true;
        }
      }
    }
    return false;
  }
  function hitsObstacle(x: number, z: number) {
    const idx = cellIndex(x, z);
    if (idx < 0) return false;
    const bucket = obstacleBuckets[idx];
    for (let i = 0; i < bucket.length; i += 1) {
      const item = bucket[i];
      if (Math.abs(x - item.x) < item.halfX + .28 && Math.abs(z - item.z) < item.halfZ + .28) return true;
    }
    return false;
  }
  let count = 0;

  for (let sample = 0; sample < attempts; sample += 1) {
    const bank = sample % 5 === 0 ? banks[Math.floor(sample / 5) % banks.length] : null;
    const x = bank ? bank[0] + (random() - .5) * 5.6 : (random() - .5) * islandRadius.x * 2;
    const z = bank ? bank[1] + (random() - .5) * 4.7 : (random() - .5) * islandRadius.z * 2;
    const field = .5 + .25 * Math.sin(x * .65 + z * .31) + .25 * Math.sin(z * .62 - x * .14);
    const roadEdge = 2.66 + field * .65;
    if (nearStation(x,z,.25) || field < .16 || !onIsland(x, z, 4.4) || nearRoadFast(x, z, roadEdge) || openingClear(x, z)) continue;
    if (hitsObstacle(x, z)) continue;
    const height = (.25 + random() * .47) * (.76 + field * .46);
    transform.position.set(x, -.024, z);
    transform.rotation.set(0, random() * Math.PI * 2, (random() - .5) * .25);
    transform.scale.set(.87 + random() * .78, height, 1);
    transform.updateMatrix();
    tint.copy(colors[Math.floor(random() * colors.length)]).multiplyScalar(.88 + field * .18);
    blades.setMatrixAt(count, transform.matrix);
    blades.setColorAt(count++, tint);
  }

  blades.count = count;
  parent.add(blades);

  return {
    update(time: number, car: Point & { heading: number; height: number }) {
      wind.value = time;
      if (car.height > .35) return;
      const centerX = (car.x + trackSpan / 2) / cellSize;
      const centerZ = (car.z + trackSpan / 2) / cellSize;
      const sine = Math.sin(car.heading);
      const cosine = Math.cos(car.heading);
      let changed = false;
      for (let row = Math.max(0, Math.floor(centerZ - 7)); row < Math.min(trackSize, Math.ceil(centerZ + 7)); row += 1) {
        const dz = (row + .5 - centerZ) * cellSize;
        for (let column = Math.max(0, Math.floor(centerX - 7)); column < Math.min(trackSize, Math.ceil(centerX + 7)); column += 1) {
          const index = row * trackSize + column;
          if (wear[index]) continue;
          const dx = (column + .5 - centerX) * cellSize;
          if (!tireContact(dx,dz,sine,cosine)) continue;
          wear[index] = 255;
          changed = true;
        }
      }
      if (changed) tracks.needsUpdate = true;
    },
    reset() {
      wear.fill(0);
      tracks.needsUpdate = true;
    },
  };
}

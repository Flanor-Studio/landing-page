import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import * as THREE from 'three';
import { RoundedBoxGeometry } from 'three/addons/geometries/RoundedBoxGeometry.js';
import { IslandMaterial } from './materials';

export const clay = (color: THREE.ColorRepresentation) => new IslandMaterial({ color });

const boxes = new Map<string, THREE.BufferGeometry>();

export function box(
  parent: THREE.Object3D, material: THREE.Material, width: number, height: number, depth: number,
  x: number, y: number, z: number, radius = .07,
) {
  const key = [width, height, depth, radius].join(':');
  let geometry = boxes.get(key);
  if (!geometry) {
    geometry = radius ? new RoundedBoxGeometry(width, height, depth, 2, radius) : new THREE.BoxGeometry(width, height, depth);
    boxes.set(key, geometry);
  }
  return mesh(parent, geometry, material, x, y, z);
}

export function mesh<T extends THREE.BufferGeometry, M extends THREE.Material | THREE.Material[]>(
  parent: THREE.Object3D, geometry: T, material: M, x: number, y: number, z: number,
) {
  const model = new THREE.Mesh(geometry, material);
  model.position.set(x, y, z);
  model.castShadow = true;
  model.receiveShadow = true;
  parent.add(model);
  return model;
}

export function cylinder(
  parent: THREE.Object3D, material: THREE.Material, radius: number, height: number,
  x: number, y: number, z: number, top = radius, sides = 16,
) {
  return mesh(parent, new THREE.CylinderGeometry(top, radius, height, sides), material, x, y, z);
}

const sky = new THREE.DataTexture(new Uint8Array([
  [44,65,48,255], [66,87,69,255], [140,128,94,255], [255,244,219,255],
  [185,219,252,255], [123,181,217,255], [93,146,197,255], [70,118,171,255],
].flatMap(row => Array(128).fill(row).flat())), 128, 8);
sky.mapping = THREE.EquirectangularReflectionMapping;
sky.magFilter = THREE.LinearFilter;
sky.needsUpdate = true;

export const gloss = (color: string, shininess = 55) =>
  new THREE.MeshPhongMaterial({ color, specular: '#778793', shininess, envMap: sky, reflectivity: .085, combine: THREE.MixOperation });

// Bake rigid parts in local space, keeping animated children independent.
export function batch(group: THREE.Group) {
  const batches = new Map<THREE.Material, THREE.BufferGeometry[]>();
  for (const part of [...group.children]) {
    if (!(part instanceof THREE.Mesh) || Array.isArray(part.material)) continue;
    part.updateMatrix();
    const geometry = part.geometry.index ? part.geometry.toNonIndexed() : part.geometry.clone();
    geometry.applyMatrix4(part.matrix);
    if (!batches.has(part.material)) batches.set(part.material, []);
    batches.get(part.material)!.push(geometry);
    group.remove(part);
  }
  for (const [material, geometries] of batches) mesh(group, mergeGeometries(geometries), material, 0, 0, 0);
}

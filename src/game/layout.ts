import { CatmullRomCurve3, Vector3 } from 'three';
import { stations } from './stations';
export { spawn, stations, type Station } from './stations';

export const islandRadius = { x: 48, z: 46 };

export interface Point {
  x: number;
  z: number;
}

export interface Footprint extends Point {
  halfX: number;
  halfZ: number;
  angle?: number;
}

export interface Impact {
  directionX: number;
  directionZ: number;
  speed: number;
}

export interface Breakable extends Footprint {
  height: number;
  broken: boolean;
  soft?: boolean;
  resistance?: number;
  slide?(dt: number): void;
  smash(impact: Impact): void;
}

export const coast = Array.from({ length: 96 }, (_, index) => {
  const angle = index / 96 * Math.PI * 2;
  const shape = 1 + .056 * Math.sin(angle * 3 + .5) + .022 * Math.cos(angle * 7);
  return { x: Math.cos(angle) * islandRadius.x * shape, z: Math.sin(angle) * islandRadius.z * shape };
});

export function ribbon(points: readonly (readonly [number, number])[], closed = false, segments = 70) {
  return new CatmullRomCurve3(points.map(([x, z]) => new Vector3(x, 0, z)), closed).getSpacedPoints(segments);
}

export const loop = ribbon([
  [-25, 7], [-26, -5], [-19, -18], [-8, -24], [4, -26],
  [17, -20], [25, -4], [24, 7], [18, 17], [8, 23],
  [-3, 24], [-14, 21], [-20, 16],
], true, 200);

export const coastalRoad = ribbon([[8, 23], [13, 30], [7, 36], [-4, 37], [-14, 32], [-14, 21]], false, 80);
export const mainStreet = ribbon([[-3, 24], [0, 12.8], [1, 6.9], [3.85, -.5], [4.35, -7], [2.5, -14], [4, -26]], false, 100);
export const roads = [
  { points: loop, width: 4.95 },
  { points: mainStreet, width: 4.64 },
  { points: coastalRoad, width: 4.4 },
];
export const visitRadius = 4.5;
export const vehicle = { halfX: .89, halfZ: 2.25, axle: 1.335, track: .74, tire: .31 };
export function tireContact(dx: number, dz: number, sine: number, cosine: number) {
  return Math.abs(Math.abs(dx * cosine - dz * sine) - vehicle.track) <= vehicle.tire
    && Math.abs(Math.abs(dx * sine + dz * cosine) - vehicle.axle) <= vehicle.tire;
}

export const nearStation = (x: number, z: number, margin = 0) =>
  stations.some(s => Math.hypot(x - s.x, z - s.z) <= visitRadius + margin);

export const paths = stations.map(({ x, z, buildingX, buildingZ }) =>
  ribbon([[x, z], [(x + buildingX) / 2, (z + buildingZ) / 2], [buildingX, buildingZ]], false, 14));

export const monument = { x: -6.4, z: -4.9, angle: Math.atan(.5) };
export const pond = { x: 9.1, z: 4.7, radiusX: 3.65, radiusZ: 2.85 };

const plazaHalfWidth = 7.45;
const plazaHalfDepth = 4.45;
const plazaCornerRadius = 1.75;
const plazaCenterZ = 1.75;
const plazaCos = Math.cos(monument.angle);
const plazaSin = Math.sin(monument.angle);

export function plazaPoint(x: number, z: number): Point {
  return {
    x: monument.x + x * plazaCos + z * plazaSin,
    z: monument.z - x * plazaSin + z * plazaCos,
  };
}

export function plazaOutline(inset = 0) {
  return [0, 1, 2, 3].flatMap(corner => {
    const x = (corner === 0 || corner === 3 ? 1 : -1) * (plazaHalfWidth - plazaCornerRadius);
    const z = plazaCenterZ + (corner < 2 ? 1 : -1) * (plazaHalfDepth - plazaCornerRadius);
    return Array.from({ length: 11 }, (_, step) => {
      const angle = (corner + step / 10) * Math.PI / 2;
      return plazaPoint(x + Math.cos(angle) * (plazaCornerRadius - inset), z + Math.sin(angle) * (plazaCornerRadius - inset));
    });
  });
}

const forecourtEnd = plazaPoint(1.9, 5.45);
export const plazaWalk = ribbon([
  [forecourtEnd.x, forecourtEnd.z], [-.05, 2.9], [2.55, 3.2],
], false, 18);

export function isInPlaza(x: number, z: number) {
  const dx = x - monument.x;
  const dz = z - monument.z;
  const side = Math.abs(dx * plazaCos - dz * plazaSin) - (plazaHalfWidth - plazaCornerRadius);
  const front = Math.abs(dx * plazaSin + dz * plazaCos - plazaCenterZ) - (plazaHalfDepth - plazaCornerRadius);
  return Math.hypot(Math.max(0, side), Math.max(0, front)) < plazaCornerRadius + .12;
}

export function onIsland(x: number, z: number, margin = 0): boolean {
  const radialX = x / islandRadius.x;
  const radialZ = z / islandRadius.z;
  const angle = Math.atan2(radialZ, radialX);
  const shape = 1 + .056 * Math.sin(angle * 3 + .5) + .022 * Math.cos(angle * 7);
  return Math.hypot(radialX, radialZ) < shape - .04 - margin / islandRadius.z;
}

export function nearRoad(x: number, z: number, distance: number) {
  const squared = distance * distance;
  return [loop, mainStreet, coastalRoad, plazaWalk, ...paths].some(road => road.some(point => (point.x - x) ** 2 + (point.z - z) ** 2 < squared));
}

export function randomGenerator(seed: number) {
  return () => {
    seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
    return seed / 4294967296;
  };
}

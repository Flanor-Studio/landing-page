import { community, projects } from '../projects';

export const spawn = { x: .85, z: 7.4, heading: 2.87 };

export const stations = [
  { destination: projects[0], x: -25, z: 7, buildingX: -33, buildingZ: 7, labelY: 6.8, heading: Math.PI },
  { destination: projects[1], x: 4, z: -26, buildingX: 4, buildingZ: -34, labelY: 7.1, heading: Math.PI / 2 },
  { destination: projects[2], x: 25, z: -4, buildingX: 34, buildingZ: -7, labelY: 7.5, heading: Math.PI },
  { destination: community, x: -19, z: -18, buildingX: -24, buildingZ: -26, labelY: 10.3, heading: 2.25 },
] as const;

export type Station = (typeof stations)[number];

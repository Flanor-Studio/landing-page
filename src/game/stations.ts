import { community, projects } from '../projects';

export const spawn = { x: .85, z: 7.4, heading: 2.87 };

export const stations = [
  { destination: projects[0], x: -21, z: 7, buildingX: -28, buildingZ: 7, labelY: 6.8, heading: Math.PI },
  { destination: projects[1], x: 4, z: -22, buildingX: 4, buildingZ: -29, labelY: 7.1, heading: Math.PI / 2 },
  { destination: projects[2], x: 21, z: -4, buildingX: 28, buildingZ: -6, labelY: 7.5, heading: Math.PI },
  { destination: community, x: -16, z: -15, buildingX: -20, buildingZ: -22, labelY: 10.3, heading: 2.25 },
] as const;

export type Station = (typeof stations)[number];

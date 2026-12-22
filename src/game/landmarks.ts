import * as THREE from 'three';
import { terrain } from './terrain';
import { stations } from './layout';
import { batch, box, clay, gloss, cylinder, mesh } from './models';

// Precomputed outer contour of src/assets/discord.svg (avoids bundling 32KB SVGLoader).
const discordOutline: readonly (readonly [number, number])[] = [
  [20.32,4.37],[19.93,4.2],[19.53,4.03],[19.14,3.87],[18.73,3.72],[18.33,3.58],[17.92,3.45],[17.51,3.33],
  [17.1,3.22],[16.69,3.11],[16.27,3.02],[15.85,2.93],[15.43,2.85],[15.25,3.09],[15.14,3.3],[15.03,3.51],
  [14.93,3.73],[14.83,3.94],[14.75,4.14],[13.82,4.03],[12.9,3.96],[11.99,3.93],[11.07,3.96],[10.16,4.03],
  [9.26,4.14],[9.17,3.94],[9.07,3.73],[8.97,3.51],[8.86,3.3],[8.75,3.09],[8.64,2.89],[8.14,2.93],
  [7.72,3.02],[7.31,3.11],[6.89,3.22],[6.48,3.33],[6.07,3.45],[5.66,3.58],[5.26,3.72],[4.86,3.87],
  [4.46,4.03],[4.07,4.2],[3.68,4.37],[2.27,6.71],[1.25,9.01],[0.55,11.29],[0.14,13.56],[0,15.81],
  [0.1,18.06],[1.15,18.82],[2.16,19.43],[3.16,19.97],[4.16,20.42],[5.14,20.81],[6.12,21.14],[6.43,20.8],
  [6.65,20.47],[6.86,20.14],[7.06,19.81],[7.25,19.47],[7.43,19.12],[7.07,18.89],[6.75,18.75],[6.44,18.61],
  [6.13,18.45],[5.82,18.29],[5.52,18.12],[5.57,17.95],[5.7,17.85],[5.82,17.75],[5.95,17.69],[7.95,18.44],
  [9.97,18.89],[12.01,19.04],[14.04,18.89],[16.05,18.44],[18.02,17.69],[18.16,17.75],[18.29,17.85],[18.41,17.95],
  [18.5,18.06],[18.32,18.21],[18.17,18.29],[18.01,18.38],[17.86,18.46],[17.71,18.53],[17.55,18.61],[17.39,18.68],
  [17.24,18.75],[17.08,18.82],[16.92,18.89],[16.76,18.95],[16.59,19.01],[16.74,19.47],[16.93,19.81],[17.13,20.14],
  [17.34,20.47],[17.56,20.8],[17.78,21.11],[18.85,20.81],[19.83,20.42],[20.83,19.97],[21.83,19.43],[22.84,18.82],
  [23.87,18.11],[24,15.53],[23.8,13.1],[23.33,10.78],[22.58,8.56],[21.59,6.43],
];

export function createLandmarks(parent: THREE.Group) {
  const cream = clay('#fff0cd');
  const stone = clay('#b98c66');
  const glass = gloss('#325957');
  const dark = clay('#273f40');
  const peach = terrain('#f2ad70',['#eaa97888','#fff7d433']);
  const gold = gloss('#f2b74d');
  const coral = terrain('#dc6655',['#aa463544','#fff2cd22']);
  const rust = clay('#a64e40');
  const green = terrain('#528d74',['#3c715599','#adc79155']);
  green.map!.repeat.set(2, .24);
  const teal = gloss('#079f9c', 28);
  const blue = clay('#388991');
  const cobalt = clay('#37628b');
  const lilac = clay('#8b80ac');

  function storefront(parent: THREE.Group, wall: THREE.Material, trim: THREE.Material) {
  box(parent, stone, 7.7, .25, 5.8, 0, .093, -.2, .13);
  box(parent, wall, 6.7, 3.7, 4.8, 0, 1.98, -.34, .15);
  box(parent, trim, 7.13, .37, 5.15, 0, 3.9, -.34, .12);
  box(parent, cream, 1.55, 2.48, .16, 0, 1.34, 2.07, .07);
  box(parent, glass, 1.27, 2.2, .13, 0, 1.25, 2.16, .04);
  box(parent, trim, .085, 2.18, .05, 0, 1.21, 2.24, .016);
  for (const x of [-2.13, 2.13]) {
    box(parent, cream, 1.67, 1.53, .15, x, 1.77, 2.069, .053);
    box(parent, glass, 1.44, 1.25, .09, x, 1.78, 2.158, .038);
    box(parent, trim, .075, 1.24, .041, x, 1.78, 2.22, .012);
    box(parent, trim, 1.73, .15, .3, x, .986, 2.19, .027);
    box(parent, glass, .125, 1.33, 1.72, Math.sign(x) * 3.342, 1.88, -.58, .056);
    box(parent, cream, .145, .13, 1.84, Math.sign(x) * 3.364, 1.14, -.58, .033);
  }
}

function puzzle(parent: THREE.Group) {
  storefront(parent, peach, teal);
  box(parent, green, 6.84, .35, 1.17, 0, 3.08, 2.31, .09);
  for (let index = -4; index <= 4; index += 1) {
    box(parent, index % 2 ? cream : teal, .73, .18, 1.12, index * .725, 3.26, 2.34, .016);
  }
  const blocks = new THREE.Group();
  blocks.position.set(-.25, 4.64, -.37);
  blocks.rotation.y = -.25;
  parent.add(blocks);
  for (const [x, y, z, color] of [
    [-1.07, 0, 0, coral], [0, 0, 0, gold], [1.07, 0, 0, teal],
    [-1.07, 1.07, 0, gold], [0, 1.07, 0, lilac], [0, 0, 1.07, cream],
  ] as const) {
    box(blocks, color, 1.02, 1.02, 1.02, x, y, z, .106);
    box(blocks, cream, .47, .47, .045, x, y, z + .5, .056).rotation.z = Math.PI / 4;
  }
}

function bag(parent: THREE.Group) {
  storefront(parent, coral, rust);
  box(parent, cream, 6.85, .205, 1.34, 0, 3.16, 2.64, .062).rotation.x = .19;
  for (let index = -5; index <= 5; index += 1) {
    box(parent, index % 2 ? cream : coral, .62, .21, 1.35, index * .617, 3.175, 2.645, .046).rotation.x = .19;
  }
  const display = new THREE.Group();
  display.position.set(.04, 0, -.26);
  display.rotation.y = -.18;
  parent.add(display);
  box(display, rust, .92, .73, .34, 0, 6.32, -.21, .16);
  box(display, coral, .53, .43, .35, 0, 6.39, -.18, .11);
  box(display, dark, 2.18, 2.17, .7, -.04, 5.06, -.48, .33);
  box(display, gold, 2.24, 2.34, 1.32, 0, 5.13, 0, .37);
  box(display, peach, 1.77, 1.18, .48, 0, 4.76, .66, .2);
  box(display, rust, 1.36, .085, .053, 0, 5.056, .898, .026);
  box(display, cream, .13, .15, .042, .47, 4.997, .929, .022);
  box(display, cream, .39, .42, .048, 0, 5.75, .667, .067).rotation.z = .24;
}

function tile(parent: THREE.Group) {
  const arch = new THREE.Shape();
  arch.moveTo(-3.38, 0);
  arch.lineTo(-3.38, 3.3);
  arch.lineTo(3.38, 3.3);
  arch.lineTo(3.38, 0);
  arch.lineTo(1.36, 0);
  arch.lineTo(1.36, 1.65);
  arch.absarc(0, 1.65, 1.36, 0, Math.PI, false);
  arch.lineTo(-1.36, 0);
  arch.closePath();
  const front = new THREE.ExtrudeGeometry(arch, { depth: .48, bevelThickness: .11, bevelSize: .1, bevelSegments: 2, curveSegments: 12 });
  mesh(parent, front, blue, 0, .26, 1.66);
  box(parent, stone, 7.35, .27, 6.04, 0, .09, -.12, .11);
  box(parent, cobalt, 6.61, 3.08, .35, 0, 1.78, -2.58);
  for (const side of [-1, 1]) {
    box(parent, blue, .31, 3.18, 4.55, side * 3.2, 1.83, -.27, .1);
    box(parent, cream, .22, .25, 4.65, side * 3.32, .34, -.28, .03);
  }
  box(parent, cobalt, 6.94, .36, 5.22, 0, 3.62, -.32, .12);
  for (const side of [-1,1]) {
    for (let i=0;i<7;i++) {
      box(parent,cream,.06,.47,.47,side*3.37,2.89,i*.63-2.14,0).rotation.x = Math.PI/4;
      box(parent,cobalt,.08,.36,.36,side*3.37,2.89,i*.63-2.14,0);
    }
  }
  const domeProfile = [[0, 0], [2.3, 0], [2.34, .37], [2.2, .82], [1.84, 1.27], [1.3, 1.75], [.63, 2.18], [0, 2.44]];
  mesh(parent, new THREE.LatheGeometry(domeProfile.map(([x, y]) => new THREE.Vector2(x, y)), 24), teal, 0, 3.79, -.35);
  cylinder(parent, cream, 2.28, .15, 0, 3.9, -.35, 2.3, 24);
  cylinder(parent, gold, .17, .59, 0, 6.35, -.35, .038, 10);
  const archTrim = new THREE.TubeGeometry(
    new THREE.CatmullRomCurve3([
      new THREE.Vector3(-1.51, .27, 2.26), new THREE.Vector3(-1.51, 1.63, 2.26),
      ...Array.from({ length: 11 }, (_, index) => {
        const angle = Math.PI - index * Math.PI / 10;
        return new THREE.Vector3(Math.cos(angle) * 1.51, 1.91 + Math.sin(angle) * 1.19, 2.26);
      }),
      new THREE.Vector3(1.51, 1.63, 2.26), new THREE.Vector3(1.51, .27, 2.26),
    ]), 30, .075, 6, false,
  );
  mesh(parent, archTrim, cream, 0, 0, 0);
  for (const row of [0, 1, 2, 3]) {
    for (const x of [-2.82, -2.15, 2.15, 2.82]) {
      const diamond = box(parent, row % 2 ? cobalt : cream, .32, .32, .075, x, .76 + row * .66, 2.22, .008);
      diamond.rotation.z = Math.PI / 4;
      box(parent, teal, .3, .3, .075, x, .76 + row * .66, 2.23, 0);
      box(parent, gold, .14, .14, .04, x, .76 + row * .66, 2.28, 0).rotation.z = Math.PI/4;
    }
  }
}

  function discord(parent: THREE.Group) {
    const blurple = clay('#5865f2');
    const indigo = clay('#363569');
    const trim = clay('#aaaaff');
    const window = gloss('#395681');
    const light = new THREE.MeshBasicMaterial({ color: '#eefaff', toneMapped: false });
    const bushGeo = new THREE.IcosahedronGeometry(.51, 1);
    box(parent, indigo, 8.6, .36, 6.4, 0, .16, 0, .17);
    box(parent, trim, 8.35, .16, 6.15, 0, .38, 0, .08);
    box(parent, indigo, 7.1, 2.45, 4.65, 0, 1.64, -.28, .34);
    box(parent, window, 6.85, 1.76, .22, 0, 1.55, 2.03, .1);
    box(parent, blurple, 7.85, .38, 5.45, 0, 2.94, -.12, .18);
    box(parent, light, 7.58, .09, 5.22, 0, 2.73, -.12, .04);
    box(parent, trim, 2.45, 2.28, .44, 0, 1.55, 2.17, .18);
    box(parent, indigo, 2.08, 2.13, .26, 0, 1.49, 2.35, .1);
    box(parent, cream, 3, .2, 1.27, 0, .31, 3, .08);
    box(parent, stone, 3.55, .17, 1.36, 0, .1, 3.36, .08);
    for (const side of [-1, 1]) {
      box(parent, window, .9, 1.87, .1, side * .49, 1.42, 2.47, .04);
      box(parent, gold, .075, .55, .12, side * .17, 1.38, 2.55, .03);
      for (const offset of [1.41, 2.38, 3.32]) {
        box(parent, trim, .1, 1.95, .21, side * offset, 1.54, 2.13, .04);
      }
      box(parent, window, .16, 1.64, 3.65, side * 3.54, 1.55, -.25, .08);
      cylinder(parent, cream, .39, .56, side * 3.18, .71, 2.57, .48);
      mesh(parent, bushGeo, green, side * 3.18, 1.28, 2.57);
    }

    const shape = new THREE.Shape(discordOutline.map(([x, y]) => new THREE.Vector2(x, y)));
    for (const cx of [8.02, 15.99]) {
      shape.holes.push(new THREE.Path().absellipse(cx, 12.91, 2.16, 2.42, 0, Math.PI * 2, true, 0));
    }
    const facade = new THREE.ExtrudeGeometry(shape, {
      depth: 2.9, bevelThickness: .12, bevelSize: .26, bevelSegments: 3, curveSegments: 8,
    });
    facade.translate(-12, -12, 0).scale(.33, -.33, -1);
    const sign = new THREE.Group();
    sign.position.set(0, 5.58, 1.59);
    sign.rotation.x = -.42;
    parent.add(sign);
    mesh(sign, facade, [blurple, indigo], 0, 0, 0);
    for (const side of [-1, 1]) {
      const eye = cylinder(sign, light, .73, .24, side * 1.32, -.3, -.08, .73, 32);
      eye.rotation.x = Math.PI / 2;
      eye.scale.z = 1.12;
    }
  }

  const landmarks = {
    pazelit: { build: puzzle, rotation: Math.PI / 2, halfX: 2.85, halfZ: 3.5 },
    'kif-koochooloo': { build: bag, rotation: 0, halfX: 3.5, halfZ: 2.85 },
    lajvardineh: { build: tile, rotation: -.29, angle: -.29, halfX: 3.56, halfZ: 3.55 },
    discord: { build: discord, rotation: .52, halfX: 4.3, halfZ: 3.2, angle: .52 },
  };
  return stations.map(station => {
    const group = new THREE.Group();
    const { build, rotation, ...footprint } = landmarks[station.destination.id];
    group.rotation.y = rotation;
    group.position.set(station.buildingX, .016, station.buildingZ);
    parent.add(group);
    build(group);
    batch(group);
    return {
      x: station.buildingX,
      z: station.buildingZ,
      ...footprint,
    };
  });
}

import * as THREE from 'three';
import { addCrates, createBreakables } from './breakables';
import {
  coast, islandRadius, isInPlaza, roads, visitRadius, nearStation, monument, nearRoad, onIsland, paths, plazaOutline, plazaPoint, plazaWalk,
  pond, randomGenerator, stations, type Footprint, type Point,
} from './layout';
import { createLandmarks } from './landmarks';
import { placeIslandProp } from './island-props';
import { batch, box, clay, gloss, cylinder, mesh } from './models';
import { addLettering } from './plaza';
import { addGrass, terrain } from './terrain';

function planarUV(geometry: THREE.BufferGeometry) {
  const positions = geometry.getAttribute('position');
  const uv = new Float32Array(positions.count * 2);
  for (let index = 0; index < positions.count; index += 1) {
    uv[index * 2] = positions.getX(index) / 7;
    uv[index * 2 + 1] = positions.getZ(index) / 7;
  }
  geometry.setAttribute('uv', new THREE.BufferAttribute(uv, 2));
}

function ground(parent: THREE.Group, points: readonly Point[], scale: number, y: number, material: THREE.Material) {
  const shape = new THREE.Shape(points.map(point => new THREE.Vector2(point.x * scale, -point.z * scale)));
  const geometry = new THREE.ShapeGeometry(shape).rotateX(-Math.PI / 2);
  planarUV(geometry);
  mesh(parent, geometry, material, 0, y, 0).castShadow = false;
}

function band(
  parent: THREE.Group, points: readonly Point[], inside: number, outside: number,
  innerY: number, outerY: number, material: THREE.Material,
) {
  const xyz: number[] = [];
  const indices: number[] = [];
  const circle = [...points, points[0]];
  for (const [index, point] of circle.entries()) {
    xyz.push(point.x * inside, innerY, point.z * inside, point.x * outside, outerY, point.z * outside);
    const pair = index * 2;
    if (index < points.length) indices.push(pair, pair + 2, pair + 1, pair + 1, pair + 2, pair + 3);
  }
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', new THREE.Float32BufferAttribute(xyz, 3));
  geometry.setIndex(indices);
  geometry.computeVertexNormals();
  planarUV(geometry);
  mesh(parent, geometry, material, 0, 0, 0).castShadow = false;
}

function stripe(parent: THREE.Group, points: readonly Point[], width: number, y: number, material: THREE.Material, offset = 0, closed = false) {
  const positions: number[] = [];
  const faces: number[] = [];
  for (const [index, point] of points.entries()) {
    const previous = points[index - 1] ?? (closed ? points.at(-2)! : point);
    const next = points[index + 1] ?? (closed ? points[1] : point);
    const dx = next.x - previous.x;
    const dz = next.z - previous.z;
    const length = Math.hypot(dx, dz);
    const a = offset - width / 2;
    const b = offset + width / 2;
    positions.push(point.x - dz / length * a, y, point.z + dx / length * a);
    positions.push(point.x - dz / length * b, y, point.z + dx / length * b);
    const pair = index * 2;
    if (index + 1 < points.length) faces.push(pair, pair + 1, pair + 2, pair + 1, pair + 3, pair + 2);
  }
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  geometry.setIndex(faces);
  geometry.computeVertexNormals();
  planarUV(geometry);
  mesh(parent, geometry, material, 0, 0, 0).castShadow = false;
}

function ocean() {
  const material = new THREE.ShaderMaterial({
    uniforms: { time: { value: 0 } },
    vertexShader: `
      varying vec2 world;
      void main() {
        world = position.xy * vec2(1., -1.);
        gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.);
      }
    `,
    fragmentShader: `
      uniform float time;
      varying vec2 world;

      void main() {
        vec2 radial = world / vec2(${islandRadius.x}.0, ${islandRadius.z}.0);
        float angle = atan(radial.y, radial.x);
        float shore = length(radial) - 1. - .056 * sin(angle * 3. + .5) - .022 * cos(angle * 7.);
        float aqua = 1. - smoothstep(-.07, .59, shore);
        vec3 deep = vec3(.12, .25, .34);
        vec3 shallow = vec3(.29, .56, .56);
        float ripple = sin(world.x * .84 + world.y * .47 + sin(world.y * .34) * 1.1 + time * .63);
        float crossWave = sin(world.x * .52 - world.y * .86 - time * .37);
        float glints = smoothstep(.66, 1., ripple) * smoothstep(.46, 1., crossWave);
        float tide = sin(shore * 169. - time * 1.16 + sin(angle * 27.) * .65);
        float coastFoam = smoothstep(.72, 1., tide) * (1. - smoothstep(.008, .105, abs(shore + .007)));
        vec3 color = mix(deep, shallow, aqua) + ripple * .011 + glints * .046;
        color = mix(color, vec3(.77, .88, .79), coastFoam * .56);
        gl_FragColor = vec4(color, 1.);
      }
    `,
  });
  const water = new THREE.Mesh(new THREE.PlaneGeometry(450, 450), material);
  water.rotation.x = -Math.PI / 2;
  water.position.y = -.76;
  return { water, material };
}

function decorate(
  parent: THREE.Group, buildings: Footprint[], breakables: ReturnType<typeof createBreakables>,
  imported: THREE.Group | undefined,
) {
  const random = randomGenerator(17);
  const flora = new THREE.Group();
  parent.add(flora);
  const pale = clay('#c3ae91');
  const wood = terrain('#804e37',['#552f20aa','#d89a6888']);
  wood.map!.repeat.set(.55, 3);
  const rocks = terrain('#90847b',['#c4bab180','#50494090']);
  const rockGeometry = new THREE.IcosahedronGeometry(1, 0);
  const crowns = ['#588f78', '#80a35e', '#4e8c85', '#bcad61', '#d99683'];
  const crownColors = crowns.map(color => new THREE.Color(color));
  const solidCrowns = crowns.map(clay);
  const fadedCrowns = crowns.map(color => {
    const material = clay(color);
    material.transparent = true;
    material.opacity = .31;
    material.depthWrite = false;
    return material;
  });
  const crownGeometry = new THREE.IcosahedronGeometry(1, 1);
  const trunkGeometry = new THREE.CylinderGeometry(.13, .17, 1, 7);
  const treePositions = [
    [-8, -11.9], [-12.9, -7.5, -.4], [-11.45, 8.9], [-9, 11.7], [-3.9, -10.2],
    [8.1, -12.2], [9.7, -8.9], [12.25, -9.9], [24.2, 4.4], [23.2, 8.2], [29, -14], [33, 1], [30, 11],
    [12, -26], [-7, -28], [-26, -17], [-27, -10], [-14, -26], [-30, -2], [-29, 14], [-25, 18],
    [-19, 21], [-16, 26], [-4.8, 23.25], [2.4, 23.8], [16, 24], [22, 18], [15, 9], [-16, 1], [-13, -10],
    [-34,13],[-37,10],[-30,-6],[-33,-9],[-21,-32],[-17,-32],[-6,-36],[11,-33],
    [17,-29],[31,16],[26,21],[21,26],[17,30],[5,30],[-7,29],[-19,29],[-23,25],
    [7.9, -.45], [12.7, 1.65, 2.7], [11, 10], [-7.4, 13.1],
  ] as const;
  const maxTrees = treePositions.length;
  const trunkInstances = new THREE.InstancedMesh(trunkGeometry, wood, maxTrees);
  trunkInstances.castShadow = trunkInstances.receiveShadow = true;
  trunkInstances.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
  const crownInstances = new THREE.InstancedMesh(crownGeometry, clay('#ffffff'), maxTrees * 3);
  crownInstances.castShadow = crownInstances.receiveShadow = true;
  crownInstances.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
  const zeroMatrix = new THREE.Matrix4().makeScale(0, 0, 0);
  const treeTransform = new THREE.Object3D();
  let trunkCount = 0;
  let crownCount = 0;
  const trees: {
    x: number; z: number; crownY: number; radius: number;
    prop: { broken: boolean };
    setFaded(obscures: boolean): void;
  }[] = [];

  for (const [index, [x, z, cherryAngle]] of treePositions.entries()) {
    if (!onIsland(x,z,4) || nearStation(x,z,2) || nearRoad(x,z,3) || isInPlaza(x,z)) continue;
    const height = 1.1 + random() * .96;
    const radius = 1.05 + random() * .47;
    const stretch = 1.08 + random() * .28;
    const rotation = [random(), random(), random() * .17] as const;
    if (cherryAngle !== undefined) {
      const cherry = placeIslandProp(imported, 'cherry', flora, breakables, { x, z }, cherryAngle);
      if (cherry) {
        let faded = false;
        trees.push({
          x, z, crownY: cherry.crownY, radius: cherry.radius, prop: cherry.prop,
          setFaded(obscures) {
            if (faded === obscures) return;
            faded = obscures;
            for (const crown of cherry.crowns) {
              crown.material.transparent = obscures;
              crown.material.opacity = obscures ? .31 : 1;
              crown.material.depthWrite = !obscures;
            }
          },
        });
        continue;
      }
    }
    const tone = index % crowns.length;
    const altTone = (tone + 1) % crowns.length;
    const tIdx = trunkCount++;
    const cIdx = crownCount;
    crownCount += 3;

    treeTransform.position.set(x, height * .5, z);
    treeTransform.rotation.set(0, 0, 0);
    treeTransform.scale.set(1, height, 1);
    treeTransform.updateMatrix();
    const trunkMatrix = treeTransform.matrix.clone();
    trunkInstances.setMatrixAt(tIdx, trunkMatrix);

    const crownSpecs = [
      { ox: 0, oy: height + .7, oz: 0, sx: radius, sy: radius * stretch, sz: radius * .91, rot: rotation, tone },
      { ox: radius * .6, oy: height + .17, oz: radius * .28, sx: radius * .61, sy: radius * .61, sz: radius * .61, rot: [0, 0, 0] as const, tone: altTone },
      { ox: -radius * .52, oy: height + .96, oz: -radius * .26, sx: radius * .59, sy: radius * .84, sz: radius * .64, rot: [0, 0, 0] as const, tone },
    ];
    const crownMatrices = crownSpecs.map((spec, offset) => {
      treeTransform.position.set(x + spec.ox, spec.oy, z + spec.oz);
      treeTransform.rotation.set(...spec.rot);
      treeTransform.scale.set(spec.sx, spec.sy, spec.sz);
      treeTransform.updateMatrix();
      const matrix = treeTransform.matrix.clone();
      crownInstances.setMatrixAt(cIdx + offset, matrix);
      crownInstances.setColorAt(cIdx + offset, crownColors[spec.tone]);
      return matrix;
    });

    let dynamic: { body: THREE.Group; trunk: THREE.Mesh; crowns: THREE.Mesh[] } | undefined;
    let faded = false;
    function ensureDynamic() {
      if (dynamic) return dynamic;
      const body = new THREE.Group();
      body.position.set(x, 0, z);
      flora.add(body);
      const trunk = mesh(body, trunkGeometry, wood, 0, height * .5, 0);
      trunk.scale.set(1, height, 1);
      trunk.visible = false;
      const parts = crownSpecs.map(spec => {
        const part = mesh(body, crownGeometry, solidCrowns[spec.tone], spec.ox, spec.oy, spec.oz);
        part.scale.set(spec.sx, spec.sy, spec.sz);
        part.rotation.set(...spec.rot);
        part.visible = false;
        return part;
      });
      return (dynamic = { body, trunk, crowns: parts });
    }

    const prop = breakables.register(
      { x, z, halfX: .24, halfZ: .24 },
      height + radius,
      impact => {
        faded = false;
        trunkInstances.setMatrixAt(tIdx, zeroMatrix);
        trunkInstances.instanceMatrix.needsUpdate = true;
        for (let offset = 0; offset < 3; offset += 1) crownInstances.setMatrixAt(cIdx + offset, zeroMatrix);
        crownInstances.instanceMatrix.needsUpdate = true;
        const d = ensureDynamic();
        d.body.quaternion.identity();
        d.trunk.visible = true;
        d.crowns.forEach((part, offset) => {
          part.material = solidCrowns[crownSpecs[offset].tone];
          part.visible = true;
        });
        breakables.tip(d.body, impact);
      },
      () => {
        faded = false;
        if (dynamic) {
          dynamic.body.quaternion.identity();
          dynamic.trunk.visible = false;
          for (const part of dynamic.crowns) part.visible = false;
        }
        trunkInstances.setMatrixAt(tIdx, trunkMatrix);
        trunkInstances.instanceMatrix.needsUpdate = true;
        for (let offset = 0; offset < 3; offset += 1) crownInstances.setMatrixAt(cIdx + offset, crownMatrices[offset]);
        crownInstances.instanceMatrix.needsUpdate = true;
      },
    );
    prop.resistance = 11;
    trees.push({
      x, z, crownY: height + .7, radius, prop,
      setFaded(obscures) {
        if (faded === obscures) return;
        faded = obscures;
        if (obscures) {
          const d = ensureDynamic();
          for (let offset = 0; offset < 3; offset += 1) {
            crownInstances.setMatrixAt(cIdx + offset, zeroMatrix);
            d.crowns[offset].material = fadedCrowns[crownSpecs[offset].tone];
            d.crowns[offset].visible = true;
          }
          crownInstances.instanceMatrix.needsUpdate = true;
        } else {
          if (dynamic) for (const part of dynamic.crowns) part.visible = false;
          if (!prop.broken) {
            for (let offset = 0; offset < 3; offset += 1) crownInstances.setMatrixAt(cIdx + offset, crownMatrices[offset]);
            crownInstances.instanceMatrix.needsUpdate = true;
          }
        }
      },
    });
  }
  trunkInstances.count = trunkCount;
  crownInstances.count = crownCount;
  flora.add(trunkInstances, crownInstances);

  const rockGroup = new THREE.Group();
  flora.add(rockGroup);
  for (let count = 0; count < 145; count += 1) {
    const randomX = (random() - .5) * islandRadius.x * 2.14;
    const randomZ = (random() - .5) * islandRadius.z * 2.14;
    if (!onIsland(randomX, randomZ) || onIsland(randomX, randomZ, 3.7)) continue;
    const scale = .19 + random() * 1.21;
    const material = count % 3 ? rocks : pale;
    const rock = mesh(rockGroup, rockGeometry, material, randomX, scale * .27 - .25, randomZ);
    rock.scale.set(scale, scale * .58, scale * .87);
    rock.rotation.set(random(), random() * 6.3, random());
    buildings.push({ x: randomX, z: randomZ, halfX: scale*.8, halfZ: scale*.78 });
  }
  batch(rockGroup);

  const patches = 142;
  const petals = new THREE.InstancedMesh(new THREE.IcosahedronGeometry(.12, 0), clay('#ffffff'), patches * 5);
  petals.receiveShadow = true;
  petals.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
  const transform = new THREE.Object3D();
  const flat = new THREE.Matrix4().makeScale(1, .10, 1);
  const crushed = new THREE.Matrix4();
  const flowerColors = ['#ffe299', '#f5c388', '#f29284', '#ebdfb3', '#c1a3b4'].map(color => new THREE.Color(color));
  let flowerIndex = 0;

  const scenery = [...buildings, ...breakables.props];
  for (let index = 0; index < patches; index += 1) {
    const x = (random() - .5) * islandRadius.x * 2;
    const z = (random() - .5) * islandRadius.x * 2;
    if (nearStation(x,z,1.5) || !onIsland(x, z, 2) || nearRoad(x, z, 3.5) || isInPlaza(x, z) || scenery.some(item => Math.hypot(x - item.x, z - item.z) < 3.3)) continue;
    const color = flowerColors[index % flowerColors.length];
    for (let petal = 0; petal < 5; petal += 1) {
      transform.position.set(x + (random() - .5) * 1.85, .33 + random() * .17, z + (random() - .5) * 1.85);
      transform.rotation.set(random() * .42, random() * 6.28, random() * .42);
      transform.scale.setScalar(.48 + random() * .55);
      transform.updateMatrix();
      const matrix = transform.matrix.clone();
      const instance = flowerIndex;
      function setCrushed(damaged: boolean) {
        petals.setMatrixAt(instance, damaged ? crushed.multiplyMatrices(flat, matrix) : matrix);
        petals.instanceMatrix.needsUpdate = true;
      }
      const flower = breakables.register({ x: transform.position.x, z: transform.position.z, halfX: .12, halfZ: .12 },
        .18, () => setCrushed(true), () => setCrushed(false));
      flower.soft = true;
      petals.setMatrixAt(flowerIndex, transform.matrix);
      petals.setColorAt(flowerIndex++, color);
    }
  }
  petals.count = flowerIndex;
  parent.add(petals);
  return trees;
}

function addPark(parent: THREE.Group, breakables: ReturnType<typeof createBreakables>, imported: THREE.Group | undefined) {
  const stone = clay('#dbc4a1');
  const clayRed = gloss('#c76e50');
  const cream = clay('#fff2ce');
  const wood = clay('#966f57');
  const metal = gloss('#3f5d57');

  const pondGroup = new THREE.Group();
  pondGroup.position.set(pond.x, .035, pond.z);
  parent.add(pondGroup);
  const basin = cylinder(pondGroup, stone, pond.radiusX, .18, 0, .025, 0, pond.radiusX, 40);
  basin.scale.z = pond.radiusZ / pond.radiusX;
  const pool = cylinder(pondGroup, gloss('#45a4ab'), pond.radiusX - .27, .055, 0, .132, 0, pond.radiusX - .27, 40);
  pool.scale.z = (pond.radiusZ - .27) / (pond.radiusX - .27);
  const phase = { value: 0 };
  pool.material.onBeforeCompile = shader => {
    shader.uniforms.phase = phase;
    shader.vertexShader = 'varying vec2 basin;\n' + shader.vertexShader.replace('#include <begin_vertex>',
      '#include <begin_vertex>\n basin = position.xz / 3.38;');
    shader.fragmentShader = 'uniform float phase; varying vec2 basin;\n' + shader.fragmentShader.replace('#include <color_fragment>', `
      #include <color_fragment>
      float r = length(basin);
      float wave = sin(r*43. - phase*1.8 + sin(basin.x*12.));
      diffuseColor.rgb *= .56 + .58*r + .07*wave;
      diffuseColor.rgb += .42*smoothstep(.91,1.,r+.024*wave);
    `);
  };
  const padMat = clay('#7a9f6d');
  const lotusMat = clay('#e8a898');
  const lotusGeo = new THREE.IcosahedronGeometry(.156, 0);
  for (const [x, z] of [[-.7, .9], [1, 1.1], [1.9, -.6], [-1.8, -.8]]) {
    const pad = cylinder(pondGroup, padMat, .45, .035, x, .17, z, .45, 10);
    pad.scale.z = .75;
    mesh(pondGroup, lotusGeo, lotusMat, x, .27, z);
  }
  for (const [x, z, angle] of [[8.35, 8.35, .1], [-12.9, 2.1, .9], [3.5, 27.5, -.37]]) {
    if (nearStation(x,z,1.3)) continue;
    if (placeIslandProp(imported, 'bench', parent, breakables, { x, z }, angle)) continue;
    const bench = new THREE.Group();
    bench.position.set(x, 0, z);
    bench.rotation.y = angle;
    parent.add(bench);
    const legs = [-1, 1].flatMap(side => [
      box(bench, metal, .14, .62, .66, side * .83, .29, 0, .065),
      box(bench, metal, .11, .81, .1, side * .83, .74, -.28, .035),
    ]);
    breakables.add({ x, z, halfX: 1.05, halfZ: .35, angle }, 1.22, [
      ...legs,
      box(bench, wood, 2.1, .13, .65, 0, .64, 0),
      box(bench, wood, 2.1, .35, .12, 0, 1.05, -.29),
    ]);
  }

  for (const [x, z] of [[-13.4, 3.7], [8.25, -4.15], [14.4, -1.8], [17, 23], [-7.7, 19.1], [-20.4, -12.6], [-12, -21.6]]) {
    if (nearStation(x,z,1.3)) continue;
    if (placeIslandProp(imported, 'streetlight', parent, breakables, { x, z })) continue;
    breakables.add({ x, z, halfX: .21, halfZ: .21 }, 2.57, [
      cylinder(parent, metal, .095, 2.3, x, 1.15, z, .075, 8),
      cylinder(parent, metal, .21, .15, x, .09, z, .19, 10),
      box(parent, metal, .43, .14, .43, x, 2.5, z, .06),
      box(parent, cream, .26, .26, .26, x, 2.31, z, .045),
    ]);
  }

  for (const side of [-1, 1]) {
    const point = plazaPoint(side * 6.2, 4.2);
    placeIslandProp(imported, 'lantern', parent, breakables, point, monument.angle);
  }

  const plantMat = clay('#6c9f70');
  const plantGeo = new THREE.IcosahedronGeometry(.42, 1);
  for (const { x, z } of [
    plazaPoint(-5.4, 5.1), plazaPoint(5.4, 5.1),
    { x: 10.7, z: 8.1 }, { x: -25, z: 10.3 }, { x: 26, z: -1.4 }, { x: .4, z: -26.9 },
  ]) {
    if (nearStation(x,z,.6)) continue;
    const plant = mesh(parent, plantGeo, plantMat, x, .67, z);
    plant.scale.y = 1.3;
    breakables.add({ x, z, halfX: .5, halfZ: .5 }, 1.2, [
      cylinder(parent, clayRed, .4, .44, x, .24, z, .51, 10),
      cylinder(parent, stone, .5, .08, x, .46, z, .51, 10),
      plant,
    ], 'fragile');
  }
  return phase;
}

export function createWorld(scene: THREE.Scene, imported: THREE.Group | undefined) {
  const island = new THREE.Group();
  const { water, material: waterMaterial } = ocean();
  scene.add(water, island);

  const meadow = terrain('#719855', ['#a2ad6b82', '#657d564d', '#c0ae645c']);
  const beach = terrain('#dec194', ['#f4d3a189', '#b99c7b6b', '#fae4bc56']);
  const edge = terrain('#927c72', ['#bd937877', '#685d6757', '#d1a18055']);
  const street = terrain('#987e72', ['#ad9483', '#af9685', '#b29988', '#b09786', '#ad9280'], true);
  const shoulder = terrain('#d5b08a', ['#f1ceaa80', '#ad87654a', '#e6bb9062']);
  const plazaTiles = terrain('#deccaa', ['#e1cfae', '#dccaab', '#e7d5b6', '#d7c4a4', '#e1cfb1'], true);
  const plazaTrim = clay('#75948a');

  band(island, coast, .91, .995, -.43, -.78, edge);
  band(island, coast, .955, 1.024, -.218, -.76, beach);
  band(island, coast, .898, .955, -.065, -.218, beach);
  band(island, coast, .872, .9, -.025, -.07, meadow);
  ground(island, coast, .875, -.025, meadow);

  paths.forEach((path, index) => stripe(island, path, 1.85, .006 + .0004 * index, shoulder));
  roads.forEach(({points,width},index) => {
    stripe(island, points, width+.84, .009+index*.001, shoulder, 0, index===0);
    stripe(island, points, width, .013+index*.001, street, 0, index===0);
  });
  stripe(island, plazaWalk, 2.8, .016, plazaTiles);
  ground(island, plazaOutline(), 1, .023, plazaTiles);
  const border = plazaOutline(.26);
  stripe(island, [...border, border[0]], .16, .026, plazaTrim, 0, true);
  const mosaic = plazaPoint(-1.35, 3.65);
  const mosaicOutline = Array.from({ length: 9 }, (_, index) => {
    const angle = index * Math.PI / 4 + Math.PI / 8;
    return { x: mosaic.x + Math.cos(angle) * 1.17, z: mosaic.z + Math.sin(angle) * 1.17 };
  });
  stripe(island, mosaicOutline, .075, .028, plazaTrim, 0, true);
  ground(island, Array.from({ length: 8 }, (_, index) => {
    const angle = index * Math.PI / 4;
    const radius = index % 2 ? .3 : .96;
    return { x: mosaic.x + Math.cos(angle) * radius, z: mosaic.z + Math.sin(angle) * radius };
  }), 1, .028, plazaTrim);

  const breakables = createBreakables(scene);
  const buildings: Footprint[] = createLandmarks(island);
  addLettering(island, breakables);
  buildings.push({ x: pond.x, z: pond.z, halfX: pond.radiusX, halfZ: pond.radiusZ });
  addCrates(island, breakables);
  const phase = addPark(island, breakables, imported);
  const trees = decorate(island, buildings, breakables, imported);
  const grass = addGrass(island, [...buildings, ...breakables.props], isInPlaza);

  const rings = stations.map(({ x, z, destination }) => {
    const material = new THREE.MeshBasicMaterial({ color: destination.color, toneMapped: false, transparent: true, opacity: .68, side: THREE.DoubleSide, depthWrite: false });
    const marker = new THREE.Mesh(new THREE.RingGeometry(visitRadius-.19, visitRadius, 80), material);
    const rim = new THREE.Mesh(new THREE.RingGeometry(visitRadius-.26,visitRadius-.19,80),
      new THREE.MeshBasicMaterial({color:'#fff9d7',toneMapped:false}));
    marker.add(rim);
    marker.rotation.x = -Math.PI / 2;
    marker.position.set(x, .037, z);
    const fill = new THREE.Mesh(new THREE.CircleGeometry(visitRadius-.26,80),material.clone());
    marker.add(fill);
    island.add(marker);
    return {marker,fill};
  });

  return {
    buildings,
    breakables,
    reset() {
      breakables.reset();
      grass.reset();
    },
    update(time: number, nearest: number, car: Point & { height: number; heading: number }, cameraOffset: THREE.Vector3) {
      phase.value = waterMaterial.uniforms.time.value = time;
      grass.update(time, car);
      const distance = Math.hypot(cameraOffset.x, cameraOffset.z);
      const slope = cameraOffset.y / distance;
      for (const { x, z, crownY, radius, prop, setFaded } of trees) {
        const dx = x - car.x;
        const dz = z - car.z;
        const forward = (dx * cameraOffset.x + dz * cameraOffset.z) / distance;
        const side = (dx * cameraOffset.z - dz * cameraOffset.x) / distance;
        const rayHeight = .86 + car.height + forward * slope;
        const obscuresCar = !prop.broken && forward > 0 && Math.abs(side) < radius + 1.45 && Math.abs(rayHeight - crownY) < radius * 1.65;
        setFaded(obscuresCar);
      }
      rings.forEach(({marker,fill}, index) => {
        const distance = Math.hypot(car.x-marker.position.x, car.z-marker.position.z);
        const approach = THREE.MathUtils.clamp((12-distance)/(12-visitRadius),0,1);
        marker.material.opacity = .86 + .14*approach;
        fill.material.opacity = .13 + approach*(.09 + .04*Math.sin(time*4)) + (nearest===index ? .09 : 0);
      });
    },
  };
}

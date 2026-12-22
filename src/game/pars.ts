import * as THREE from 'three';
import { batch, box, clay, cylinder, gloss, mesh } from './models';
import { vehicle } from './layout';
import type { VehiclePose } from './driving';

type Vec3 = readonly [number, number, number];

// Build an indexed smooth-shaded lofted surface from ordered rings of 3D points.
function loft(rings: readonly (readonly Vec3[])[], closed = false, capStart = false, capEnd = false) {
  const cols = rings[0].length;
  const rows = rings.length;
  const positions: number[] = [];
  const uvs: number[] = [];
  const indices: number[] = [];

  for (let r = 0; r < rows; r++) {
    const v = rows > 1 ? r / (rows - 1) : 0;
    for (let c = 0; c < cols; c++) {
      const [x, y, z] = rings[r][c];
      positions.push(x, y, z);
      uvs.push(cols > 1 ? c / (cols - 1) : 0, v);
    }
  }

  const segs = closed ? cols : cols - 1;
  for (let r = 0; r < rows - 1; r++) {
    for (let c = 0; c < segs; c++) {
      const cNext = (c + 1) % cols;
      const a = r * cols + c;
      const b = r * cols + cNext;
      const d = (r + 1) * cols + c;
      const e = (r + 1) * cols + cNext;
      indices.push(a, d, b, b, d, e);
    }
  }

  const addCap = (ringIndex: number, flip: boolean) => {
    const ring = rings[ringIndex];
    let cx = 0,
      cy = 0,
      cz = 0;
    for (const [x, y, z] of ring) {
      cx += x;
      cy += y;
      cz += z;
    }
    const centerIndex = positions.length / 3;
    positions.push(cx / cols, cy / cols, cz / cols);
    uvs.push(0.5, 0.5);
    const start = positions.length / 3;
    for (const [x, y, z] of ring) {
      positions.push(x, y, z);
      uvs.push(0.5, 0.5);
    }
    for (let c = 0; c < cols; c++) {
      const a = start + c;
      const b = start + ((c + 1) % cols);
      if (flip) indices.push(centerIndex, b, a);
      else indices.push(centerIndex, a, b);
    }
  };

  if (capStart) addCap(0, true);
  if (capEnd) addCap(rows - 1, false);

  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  geometry.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
  geometry.setIndex(indices);
  geometry.computeVertexNormals();
  return geometry;
}

// Build a strip between two equal-length curves with UV v=1 on top curve and v=0 on bottom curve.
// Winding: looking at the front face with topRow above botRow, columns go LEFT -> RIGHT.
function quadStrip(topRow: readonly Vec3[], botRow: readonly Vec3[], reverseCols = false) {
  const top = reverseCols ? [...topRow].reverse() : topRow;
  const bot = reverseCols ? [...botRow].reverse() : botRow;
  const cols = top.length;
  const positions: number[] = [];
  const uvs: number[] = [];
  const indices: number[] = [];

  for (let c = 0; c < cols; c++) {
    const u = cols > 1 ? c / (cols - 1) : 0;
    positions.push(...top[c]);
    uvs.push(u, 1);
  }
  for (let c = 0; c < cols; c++) {
    const u = cols > 1 ? c / (cols - 1) : 0;
    positions.push(...bot[c]);
    uvs.push(u, 0);
  }
  for (let c = 0; c < cols - 1; c++) {
    const t0 = c;
    const t1 = c + 1;
    const b0 = cols + c;
    const b1 = cols + c + 1;
    indices.push(t0, b0, t1, t1, b0, b1);
  }

  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  geometry.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
  geometry.setIndex(indices);
  geometry.computeVertexNormals();
  return geometry;
}

// Sweep a 2D profile (outward offset, height) along a curved horizontal path in XZ.
function sweepXZ(
  path: readonly (readonly [number, number])[],
  profile: readonly (readonly [number, number])[],
  closedProfile = true,
) {
  const rings: Vec3[][] = [];
  for (let i = 0; i < path.length; i++) {
    const prev = path[Math.max(0, i - 1)];
    const next = path[Math.min(path.length - 1, i + 1)];
    let tx = next[0] - prev[0];
    let tz = next[1] - prev[1];
    const len = Math.hypot(tx, tz) || 1;
    tx /= len;
    tz /= len;
    const nx = -tz;
    const nz = tx;
    const [px, pz] = path[i];
    rings.push(profile.map(([out, y]) => [px + nx * out, y, pz + nz * out] as const));
  }
  return loft(rings, closedProfile, closedProfile, closedProfile);
}

// Half-width of the Pars body along Z (smooth plan-view taper at nose and tail).
function bodyHalfWidth(z: number) {
  if (z > 1.5) {
    const t = Math.min(1, (z - 1.5) / 0.75);
    return 0.858 - 0.032 * t - 0.175 * t * t * t;
  }
  if (z < -1.58) {
    const t = Math.min(1, (-1.58 - z) / 0.67);
    return 0.858 - 0.025 * t - 0.13 * t * t * t;
  }
  return 0.858;
}

// Canvas texture for authentic Iranian Peugeot Pars license plate.
function createPlateTexture() {
  const canvas = document.createElement('canvas');
  canvas.width = 512;
  canvas.height = 112;
  const ctx = canvas.getContext('2d')!;
  ctx.fillStyle = '#f8fafc';
  ctx.fillRect(0, 0, 512, 112);
  ctx.strokeStyle = '#1e293b';
  ctx.lineWidth = 6;
  ctx.strokeRect(3, 3, 506, 106);
  ctx.fillStyle = '#154ea3';
  ctx.fillRect(6, 6, 48, 100);
  ctx.fillStyle = '#2ea44f';
  ctx.fillRect(14, 14, 32, 8);
  ctx.fillStyle = '#ffffff';
  ctx.fillRect(14, 22, 32, 8);
  ctx.fillStyle = '#d93025';
  ctx.fillRect(14, 30, 32, 8);
  ctx.fillStyle = '#ffffff';
  ctx.font = 'bold 15px sans-serif';
  ctx.fillText('I.R.', 16, 72);
  ctx.fillText('IRAN', 11, 92);
  ctx.fillStyle = '#0f172a';
  ctx.font = 'bold 68px sans-serif';
  ctx.fillText('۲۱ ب ۷۸۵', 78, 80);
  ctx.fillRect(396, 6, 5, 100);
  ctx.font = 'bold 30px sans-serif';
  ctx.fillText('ایران', 420, 38);
  ctx.font = 'bold 54px sans-serif';
  ctx.fillText('۱۱', 424, 92);
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

// Canvas texture for Peugeot Pars multi-reflector crystal headlights.
// UV u=0 is outer corner wrap (turn signal), u=1 is slanted inner edge (high beam).
function createHeadlightTexture(mirror: boolean) {
  const canvas = document.createElement('canvas');
  canvas.width = 256;
  canvas.height = 128;
  const ctx = canvas.getContext('2d')!;
  if (mirror) {
    ctx.translate(256, 0);
    ctx.scale(-1, 1);
  }
  const bg = ctx.createLinearGradient(0, 0, 0, 128);
  bg.addColorStop(0, '#36424f');
  bg.addColorStop(0.24, '#889aab');
  bg.addColorStop(0.58, '#b5c5d4');
  bg.addColorStop(1, '#465462');
  ctx.fillStyle = bg;
  ctx.fillRect(0, 0, 256, 128);

  // Outer clear fluted corner turn signal
  const corner = ctx.createLinearGradient(0, 0, 64, 0);
  corner.addColorStop(0, '#b3c2d0');
  corner.addColorStop(0.5, '#dbe5ee');
  corner.addColorStop(1, '#6b7c8c');
  ctx.fillStyle = corner;
  ctx.fillRect(4, 8, 58, 112);
  ctx.strokeStyle = 'rgba(255,255,255,0.5)';
  ctx.lineWidth = 2;
  for (let y = 16; y < 116; y += 8) {
    ctx.beginPath();
    ctx.moveTo(6, y);
    ctx.lineTo(60, y);
    ctx.stroke();
  }
  const amb = ctx.createRadialGradient(33, 68, 2, 33, 68, 17);
  amb.addColorStop(0, 'rgba(235, 160, 48, 0.7)');
  amb.addColorStop(1, 'rgba(235, 160, 48, 0)');
  ctx.fillStyle = amb;
  ctx.beginPath();
  ctx.arc(33, 68, 17, 0, Math.PI * 2);
  ctx.fill();

  ctx.fillStyle = '#2d3945';
  ctx.fillRect(60, 6, 4, 116);

  // Twin crystal multi-reflector parabolic bowls (low beam + high beam)
  for (const [cx, cy, rx, ry] of [
    [114, 66, 42, 46],
    [198, 68, 42, 42],
  ]) {
    const grad = ctx.createRadialGradient(cx - 4, cy - 6, 4, cx, cy, rx);
    grad.addColorStop(0, '#ffffff');
    grad.addColorStop(0.24, '#f0f6fc');
    grad.addColorStop(0.56, '#b4c4d4');
    grad.addColorStop(0.84, '#607282');
    grad.addColorStop(1, '#2a3642');
    ctx.fillStyle = grad;
    ctx.beginPath();
    ctx.ellipse(cx, cy, rx, ry, 0, 0, Math.PI * 2);
    ctx.fill();

    ctx.strokeStyle = 'rgba(255,255,255,0.36)';
    ctx.lineWidth = 2;
    for (let a = 0; a < Math.PI * 2; a += Math.PI / 4) {
      ctx.beginPath();
      ctx.moveTo(cx + Math.cos(a) * 11, cy + Math.sin(a) * 11);
      ctx.lineTo(cx + Math.cos(a) * (rx - 4), cy + Math.sin(a) * (ry - 4));
      ctx.stroke();
    }

    ctx.fillStyle = '#dae4ee';
    ctx.beginPath();
    ctx.arc(cx, cy, 10, 0, Math.PI * 2);
    ctx.fill();
    ctx.strokeStyle = '#384755';
    ctx.lineWidth = 2.5;
    ctx.stroke();
  }

  // Glossy diagonal glass highlight
  const sheen = ctx.createLinearGradient(0, 0, 256, 128);
  sheen.addColorStop(0, 'rgba(255,255,255,0.2)');
  sheen.addColorStop(0.45, 'rgba(255,255,255,0.02)');
  sheen.addColorStop(0.55, 'rgba(255,255,255,0.14)');
  sheen.addColorStop(1, 'rgba(255,255,255,0)');
  ctx.fillStyle = sheen;
  ctx.fillRect(0, 0, 256, 128);

  ctx.strokeStyle = '#1e2833';
  ctx.lineWidth = 8;
  ctx.strokeRect(2, 2, 252, 124);

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

// Canvas texture for iconic Peugeot Pars deep ruby-red trapezoidal taillights.
// u=0 is outer wrap corner, u=1 is inner slanted edge (toward license plate).
function createTaillightTexture(mirror: boolean) {
  const canvas = document.createElement('canvas');
  canvas.width = 256;
  canvas.height = 128;
  const ctx = canvas.getContext('2d')!;
  if (mirror) {
    ctx.translate(256, 0);
    ctx.scale(-1, 1);
  }
  // Rich, deep glossy ruby-red base matching reference photo
  const grad = ctx.createLinearGradient(0, 0, 0, 128);
  grad.addColorStop(0, '#c41422');
  grad.addColorStop(0.45, '#9d0916');
  grad.addColorStop(1, '#5d040c');
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, 256, 128);

  // Upper band: bright crimson turn/reverse band (subtle warm rose highlight on inner-upper corner)
  const upper = ctx.createLinearGradient(0, 0, 256, 0);
  upper.addColorStop(0, '#ce1d28');
  upper.addColorStop(0.56, '#d62a34');
  upper.addColorStop(0.64, '#df5258');
  upper.addColorStop(1, '#d8666a');
  ctx.fillStyle = upper;
  ctx.fillRect(6, 8, 244, 42);

  // Subtle horizontal prism flutes
  ctx.strokeStyle = 'rgba(255,215,215,0.13)';
  ctx.lineWidth = 2;
  for (let y = 14; y < 120; y += 9) {
    ctx.beginPath();
    ctx.moveTo(6, y);
    ctx.lineTo(250, y);
    ctx.stroke();
  }

  // Crisp dark ruby chamber divider
  ctx.fillStyle = 'rgba(35, 2, 6, 0.65)';
  ctx.fillRect(6, 50, 244, 5);

  // Deep ruby lower brake reflector depth
  const brakeGlow = ctx.createRadialGradient(128, 86, 6, 128, 86, 100);
  brakeGlow.addColorStop(0, 'rgba(235, 35, 45, 0.42)');
  brakeGlow.addColorStop(1, 'rgba(65, 0, 6, 0.25)');
  ctx.fillStyle = brakeGlow;
  ctx.fillRect(8, 56, 240, 64);

  // Dark housing gasket border
  ctx.strokeStyle = '#240307';
  ctx.lineWidth = 8;
  ctx.strokeRect(2, 2, 252, 124);

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

// Canvas texture for Peugeot Lion emblem on dark badge housing.
function createLionBadgeTexture() {
  const canvas = document.createElement('canvas');
  canvas.width = 96;
  canvas.height = 112;
  const ctx = canvas.getContext('2d')!;
  ctx.fillStyle = '#18212b';
  ctx.fillRect(0, 0, 96, 112);
  ctx.strokeStyle = '#9aaab8';
  ctx.lineWidth = 4;
  ctx.strokeRect(5, 5, 86, 102);

  ctx.fillStyle = '#e2ebf4';
  ctx.beginPath();
  ctx.moveTo(46, 18);
  ctx.lineTo(59, 24);
  ctx.lineTo(57, 36);
  ctx.lineTo(72, 34);
  ctx.lineTo(75, 44);
  ctx.lineTo(58, 48);
  ctx.lineTo(66, 62);
  ctx.lineTo(73, 86);
  ctx.lineTo(61, 88);
  ctx.lineTo(52, 68);
  ctx.lineTo(42, 74);
  ctx.lineTo(44, 92);
  ctx.lineTo(31, 92);
  ctx.lineTo(32, 68);
  ctx.lineTo(22, 54);
  ctx.lineTo(28, 40);
  ctx.lineTo(38, 42);
  ctx.lineTo(37, 28);
  ctx.closePath();
  ctx.fill();

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

export function createPars() {
  const root = new THREE.Group();
  const body = new THREE.Group();
  root.add(body);

  const { halfX: w, halfZ: l, axle, track, tire } = vehicle;

  // Materials calibrated for the island's warm sun & stylized clay/gloss aesthetic.
  const white = gloss('#f0f4f7', 96);
  white.specular.set('#96a8b8');
  white.reflectivity = 0.12;

  const trim = clay('#1b232c');
  const darkInner = clay('#141920');
  darkInner.side = THREE.DoubleSide;
  const wheelSlotMat = clay('#27303a');
  const seam = clay('#788792');
  const chrome = gloss('#c4d2dc', 110);
  chrome.specular.set('#ffffff');
  chrome.reflectivity = 0.28;

  const glass = gloss('#0c1924', 145);
  glass.transparent = true;
  glass.opacity = 0.85;
  glass.specular.set('#7fa5c4');
  glass.reflectivity = 0.16;
  glass.side = THREE.DoubleSide;

  const headlightLeft = gloss('#f4f8fc', 130);
  headlightLeft.map = createHeadlightTexture(false);
  headlightLeft.specular.set('#ffffff');
  headlightLeft.reflectivity = 0.2;

  const headlightRight = gloss('#f4f8fc', 130);
  headlightRight.map = createHeadlightTexture(true);
  headlightRight.specular.set('#ffffff');
  headlightRight.reflectivity = 0.2;

  // Saturated glossy ruby-red taillights (low sky reflectivity so red stays deep and rich!)
  const brakeLeft = gloss('#d01424', 115);
  brakeLeft.map = createTaillightTexture(false);
  brakeLeft.specular.set('#ff9ca4');
  brakeLeft.reflectivity = 0.05;

  const brakeRight = gloss('#d01424', 115);
  brakeRight.map = createTaillightTexture(true);
  brakeRight.specular.set('#ff9ca4');
  brakeRight.reflectivity = 0.05;

  const fogLamp = gloss('#d8e6f2', 110);
  fogLamp.specular.set('#ffffff');
  fogLamp.reflectivity = 0.28;

  const amber = gloss('#e07e18', 70);
  const rubber = clay('#1d2127');
  const rimSilver = gloss('#d8e0e8', 100);
  rimSilver.specular.set('#ffffff');
  rimSilver.reflectivity = 0.22;

  const plateMat = new THREE.MeshBasicMaterial({ map: createPlateTexture() });
  const badgeMat = new THREE.MeshBasicMaterial({ map: createLionBadgeTexture() });

  const panel = (m: THREE.Material, a: number, b: number, c: number, x: number, y: number, z: number, r = 0.008) =>
    box(body, m, a, b, c, x, y, z, r);

  // ---------------------------------------------------------------------------
  // 1. SCULPTED UPPER BODY SHELL (Hood, Beltline Shoulders, Trunk, Nose & Tail)
  // ---------------------------------------------------------------------------
  const upperStations: readonly [number, number, number, number, number, number, number][] = [
    [-2.19, 0.56, 0.56, 0.53, 0.67, 0.65, 0.0],
    [-2.17, 0.875, 0.855, 0.54, 0.742, 0.722, 0.0],
    [-2.12, 0.922, 0.902, 0.54, 0.788, 0.768, 0.005],
    [-1.92, 0.936, 0.916, 0.54, 0.838, 0.814, 0.006],
    [-1.58, 0.945, 0.93, 0.54, 0.858, 0.825, 0.006],
    [-0.95, 0.934, 0.92, 0.54, 0.858, 0.824, 0.0],
    [-0.18, 0.918, 0.902, 0.54, 0.858, 0.822, 0.0],
    [0.62, 0.896, 0.88, 0.54, 0.858, 0.82, 0.0],
    [0.88, 0.892, 0.875, 0.54, 0.858, 0.818, 0.012],
    [1.35, 0.854, 0.826, 0.54, 0.856, 0.812, 0.02],
    [1.76, 0.798, 0.766, 0.54, 0.842, 0.794, 0.02],
    [2.02, 0.742, 0.71, 0.54, 0.805, 0.762, 0.014],
    [2.16, 0.692, 0.676, 0.54, 0.755, 0.728, 0.006],
    [2.215, 0.555, 0.55, 0.53, 0.665, 0.645, 0.0],
  ];

  const upperRings: Vec3[][] = upperStations.map(([z, yC, yS, yL, wL, wS, dome]) => {
    const wMid = (wL + wS) * 0.5 + 0.006;
    const yMid = (yL + yS) * 0.52;
    const yRoll = yS - 0.036;
    const wRoll = wS + 0.018;
    const creaseX = Math.min(0.46, wS * 0.62);
    const yCrease = (yC + yS) * 0.5 + dome * 0.72;
    return [
      [-wL, yL, z],
      [-wMid, yMid, z],
      [-wRoll, yRoll, z],
      [-wS, yS, z],
      [-creaseX, yCrease, z],
      [0, yC + dome, z],
      [creaseX, yCrease, z],
      [wS, yS, z],
      [wRoll, yRoll, z],
      [wMid, yMid, z],
      [wL, yL, z],
    ];
  });
  mesh(body, loft(upperRings, false, true, true), white, 0, 0, 0);

  // Subtle sculpted hood side shut-lines (outward facing +Y, leading into grille edges)
  for (const side of [-1, 1]) {
    const inner: Vec3[] = [
      [side * 0.665, 0.885, 0.89],
      [side * 0.635, 0.842, 1.35],
      [side * 0.555, 0.786, 1.76],
      [side * 0.44, 0.73, 2.02],
      [side * 0.37, 0.684, 2.15],
    ];
    const outer: Vec3[] = inner.map(([x, y, z]) => [x + side * 0.01, y - 0.001, z] as const);
    mesh(body, quadStrip(side > 0 ? outer : inner, side > 0 ? inner : outer, false), seam, 0, 0, 0);
  }

  // ---------------------------------------------------------------------------
  // 2. LOWER BODY SIDES WITH CIRCULAR WHEEL ARCH CUTOUTS & CLEAN WHEEL WELLS
  // ---------------------------------------------------------------------------
  const archR = 0.354;
  const archY = 0.315;
  const lowerProfile = new THREE.Shape();
  lowerProfile.moveTo(-1.82, 0.22);
  lowerProfile.lineTo(-axle - archR, 0.22);
  lowerProfile.lineTo(-axle - archR, archY);
  lowerProfile.absarc(-axle, archY, archR, Math.PI, 0, true);
  lowerProfile.lineTo(-axle + archR, 0.21);
  lowerProfile.lineTo(axle - archR, 0.21);
  lowerProfile.lineTo(axle - archR, archY);
  lowerProfile.absarc(axle, archY, archR, Math.PI, 0, true);
  lowerProfile.lineTo(axle + archR, 0.22);
  lowerProfile.lineTo(1.82, 0.22);
  lowerProfile.lineTo(1.82, 0.555);
  lowerProfile.lineTo(-1.82, 0.555);
  lowerProfile.closePath();

  const lowerShell = new THREE.ExtrudeGeometry(lowerProfile, {
    depth: 1.656,
    bevelThickness: 0.028,
    bevelSize: 0.022,
    bevelSegments: 2,
    curveSegments: 18,
  });
  const posAttr = lowerShell.attributes.position;
  for (let i = 0; i < posAttr.count; i++) {
    const lz = posAttr.getX(i);
    const ly = posAttr.getY(i);
    const lx = posAttr.getZ(i) - 0.828;
    const targetHalfW = bodyHalfWidth(lz) - 0.005;
    const scaleX = targetHalfW / 0.858;
    // Gently tuck rocker bottom inward AND tuck very top edge flush into upper shell (eliminating seam ridge!)
    const bottomTuck = ly < 0.34 ? 1 - (0.34 - ly) * 0.28 : 1;
    const topBlend = ly > 0.52 ? 1 - (ly - 0.52) * 0.28 : 1;
    posAttr.setZ(i, lx * scaleX * bottomTuck * topBlend + 0.828);
  }
  lowerShell.rotateY(-Math.PI / 2);
  lowerShell.computeVertexNormals();
  mesh(body, lowerShell, white, 0.828, 0, 0);

  // Dark chassis floor pan strictly tucked inside axles & rocker sills
  panel(darkInner, 1.16, 0.2, 3.16, 0, 0.36, 0, 0.02);
  // Inner dark wheelhouse drums strictly inboard of tires (width 1.20 -> ±0.60, tire inner face ±0.63)
  for (const end of [-1, 1]) {
    const tub = new THREE.CylinderGeometry(archR - 0.015, archR - 0.015, 1.2, 18, 1, false, 0, Math.PI);
    tub.rotateZ(Math.PI / 2);
    tub.rotateX(-Math.PI / 2);
    mesh(body, tub, darkInner, 0, archY, end * axle);
    const liner = new THREE.CylinderGeometry(archR - 0.006, archR - 0.006, 1.66, 18, 1, true, 0, Math.PI);
    liner.rotateZ(Math.PI / 2);
    liner.rotateX(-Math.PI / 2);
    mesh(body, liner, darkInner, 0, archY, end * axle);
  }

  // ---------------------------------------------------------------------------
  // 3. WRAPAROUND SCULPTED FRONT & REAR BUMPERS + CONTINUOUS BLACK RUB STRIPS
  // ---------------------------------------------------------------------------
  const frontPath: [number, number][] = [
    [-0.852, 1.69],
    [-0.838, 1.93],
    [-0.788, 2.09],
    [-0.68, 2.185],
    [-0.48, 2.228],
    [-0.22, 2.245],
    [0.0, 2.25],
    [0.22, 2.245],
    [0.48, 2.228],
    [0.68, 2.185],
    [0.788, 2.09],
    [0.838, 1.93],
    [0.852, 1.69],
  ];

  const frontBumperProfile: [number, number][] = [
    [-0.12, 0.22],
    [-0.018, 0.225],
    [0.015, 0.268],
    [0.022, 0.365],
    [0.022, 0.48],
    [0.004, 0.542],
    [-0.10, 0.55],
  ];
  mesh(body, sweepXZ(frontPath, frontBumperProfile, true), white, 0, 0, 0);

  // Continuous matte-black front bumper rub strip (exact height y = 0.464..0.526 matching doors & rear!)
  const frontRubProfile: [number, number][] = [
    [0.01, 0.462],
    [0.038, 0.466],
    [0.039, 0.522],
    [0.012, 0.528],
  ];
  mesh(body, sweepXZ(frontPath, frontRubProfile, true), trim, 0, 0, 0);

  // Front bumper lower dark air-dam intake + recessed fog lamps + license plate
  panel(trim, 0.78, 0.086, 0.06, 0, 0.282, l - 0.025, 0.018);
  panel(chrome, 0.74, 0.01, 0.02, 0, 0.282, l + 0.002, 0.003);
  for (const side of [-1, 1]) {
    const fx = side * 0.545;
    const fz = 2.205;
    const fogPocket = panel(trim, 0.215, 0.072, 0.055, fx, 0.288, fz, 0.022);
    fogPocket.rotation.y = side * 0.16;
    const fogLens = panel(fogLamp, 0.17, 0.048, 0.045, fx + side * 0.004, 0.288, fz + 0.015, 0.016);
    fogLens.rotation.y = side * 0.16;
  }
  panel(trim, 0.55, 0.124, 0.032, 0, 0.384, l + 0.012, 0.008);
  mesh(body, new THREE.PlaneGeometry(0.52, 0.108), plateMat, 0, 0.384, l + 0.029);

  const rearPath: [number, number][] = [
    [0.852, -1.69],
    [0.838, -1.96],
    [0.792, -2.13],
    [0.70, -2.215],
    [0.48, -2.24],
    [0.0, -2.248],
    [-0.48, -2.24],
    [-0.70, -2.215],
    [-0.792, -2.13],
    [-0.838, -1.96],
    [-0.852, -1.69],
  ];

  // Clean wraparound rear bumper with gentle departure-angle lift
  const rearBumperProfile: [number, number][] = [
    [-0.12, 0.235],
    [-0.012, 0.24],
    [0.018, 0.285],
    [0.026, 0.425],
    [0.026, 0.502],
    [0.005, 0.548],
    [-0.11, 0.552],
  ];
  mesh(body, sweepXZ(rearPath, rearBumperProfile, true), white, 0, 0, 0);

  const rearRubProfile: [number, number][] = [
    [0.012, 0.464],
    [0.042, 0.468],
    [0.044, 0.526],
    [0.014, 0.532],
  ];
  mesh(body, sweepXZ(rearPath, rearRubProfile, true), trim, 0, 0, 0);

  for (const px of [-0.52, -0.19, 0.19, 0.52]) {
    const dot = cylinder(body, seam, 0.011, 0.01, px, 0.498, -2.286, 0.011, 10);
    dot.rotation.x = Math.PI / 2;
  }

  // Single chrome circular exhaust tailpipe under left-rear bumper (driver side = +X)
  const exhaustOuter = cylinder(body, chrome, 0.036, 0.16, 0.56, 0.228, -2.18, 0.036, 16);
  exhaustOuter.rotation.x = Math.PI / 2;
  const exhaustHole = cylinder(body, darkInner, 0.027, 0.02, 0.56, 0.228, -2.256, 0.027, 14);
  exhaustHole.rotation.x = Math.PI / 2;

  // ---------------------------------------------------------------------------
  // 4. SIGNATURE PEUGEOT PARS FRONT GRILLE & SLANTED TRAPEZOIDAL HEADLIGHTS
  // ---------------------------------------------------------------------------
  panel(trim, 0.66, 0.118, 0.05, 0, 0.612, 2.188, 0.012);

  const slatPath: [number, number][] = [
    [-0.35, 2.208],
    [-0.17, 2.226],
    [0.0, 2.232],
    [0.17, 2.226],
    [0.35, 2.208],
  ];
  mesh(
    body,
    sweepXZ(
      slatPath,
      [
        [-0.02, 0.654],
        [0.022, 0.656],
        [0.022, 0.692],
        [-0.02, 0.696],
      ],
      true,
    ),
    white,
    0,
    0,
    0,
  );
  mesh(
    body,
    sweepXZ(
      slatPath,
      [
        [-0.02, 0.594],
        [0.022, 0.596],
        [0.022, 0.638],
        [-0.02, 0.64],
      ],
      true,
    ),
    white,
    0,
    0,
    0,
  );
  mesh(
    body,
    sweepXZ(
      slatPath,
      [
        [-0.02, 0.542],
        [0.022, 0.544],
        [0.022, 0.578],
        [-0.02, 0.58],
      ],
      true,
    ),
    white,
    0,
    0,
    0,
  );

  // Central trapezoidal black Peugeot Lion emblem housing
  const frontEmblemBox = panel(trim, 0.125, 0.138, 0.048, 0, 0.62, 2.225, 0.012);
  frontEmblemBox.rotation.x = -0.18;
  const frontLion = mesh(body, new THREE.PlaneGeometry(0.102, 0.116), badgeMat, 0, 0.622, 2.252);
  frontLion.rotation.x = -0.18;

  // Iconic Slanted Trapezoidal Wraparound Clear-Lens Headlights ("Cat-eye" 406/Pars shape!)
  for (const side of [-1, 1]) {
    // 5 smooth columns wrapping around the front corner (proud of body shell so zero clipping!)
    const lensTop: Vec3[] = [
      [side * 0.822, 0.672, 1.96],
      [side * 0.794, 0.678, 2.075],
      [side * 0.728, 0.676, 2.155],
      [side * 0.595, 0.674, 2.205],
      [side * 0.425, 0.665, 2.232],
    ];
    const lensBot: Vec3[] = [
      [side * 0.842, 0.55, 1.96],
      [side * 0.812, 0.546, 2.085],
      [side * 0.742, 0.544, 2.172],
      [side * 0.595, 0.544, 2.226],
      [side * 0.34, 0.548, 2.25],
    ];
    // Inset backing strictly tucked *behind/below* the white hood lip so no dark bar pokes above the hood!
    const backTop: Vec3[] = lensTop.map(([x, y, z]) => [x * 0.96, y - 0.002, z - 0.045] as const);
    const backBot: Vec3[] = lensBot.map(([x, y, z]) => [x * 0.96, y - 0.004, z - 0.045] as const);

    const rev = side > 0;
    const mat = side > 0 ? headlightRight : headlightLeft;
    mesh(body, quadStrip(lensTop, lensBot, rev), mat, 0, 0, 0);
    mesh(body, quadStrip(backTop, lensTop, rev), trim, 0, 0, 0);
    mesh(body, quadStrip(lensBot, backBot, rev), trim, 0, 0, 0);
    mesh(body, quadStrip([backTop[0], lensTop[0]], [backBot[0], lensBot[0]], !rev), trim, 0, 0, 0);
    mesh(body, quadStrip([lensTop[4], backTop[4]], [lensBot[4], backBot[4]], !rev), trim, 0, 0, 0);
  }

  // ---------------------------------------------------------------------------
  // 5. SIGNATURE PEUGEOT PARS REAR TRUNK, LICENSE RECESS & TRAPEZOIDAL TAILLIGHTS
  // ---------------------------------------------------------------------------
  panel(seam, 0.68, 0.165, 0.02, 0, 0.672, -2.186, 0.006);
  panel(white, 0.66, 0.036, 0.055, 0, 0.768, -2.196, 0.012);
  panel(trim, 0.56, 0.128, 0.025, 0, 0.672, -2.196, 0.006);
  const rearPlate = mesh(body, new THREE.PlaneGeometry(0.53, 0.11), plateMat, 0, 0.672, -2.21);
  rearPlate.rotation.y = Math.PI;

  // Rear Peugeot Lion badge + subtle chrome PEUGEOT / PARS trunk lettering strips
  panel(trim, 0.095, 0.102, 0.024, 0, 0.842, -2.19, 0.008);
  const rearLion = mesh(body, new THREE.PlaneGeometry(0.08, 0.09), badgeMat, 0, 0.842, -2.204);
  rearLion.rotation.y = Math.PI;
  panel(chrome, 0.21, 0.018, 0.012, 0.58, 0.835, -2.186, 0.004);
  panel(chrome, 0.14, 0.018, 0.012, -0.58, 0.835, -2.186, 0.004);
  // Crisp trunk lid shut-line
  panel(seam, 1.38, 0.009, 0.012, 0, 0.562, -2.2, 0);
  for (const side of [-1, 1]) {
    panel(seam, 0.008, 0.34, 0.01, side * 0.355, 0.735, -2.195, 0);
  }

  // Iconic Wraparound Trapezoidal Deep Ruby-Red Taillights (5 smooth corner columns — zero body clipping!)
  for (const side of [-1, 1]) {
    const tailTop: Vec3[] = [
      [side * 0.842, 0.725, -1.945],
      [side * 0.822, 0.735, -2.075],
      [side * 0.765, 0.738, -2.165],
      [side * 0.62, 0.735, -2.212],
      [side * 0.435, 0.708, -2.222],
    ];
    const tailBot: Vec3[] = [
      [side * 0.858, 0.585, -1.945],
      [side * 0.838, 0.58, -2.078],
      [side * 0.78, 0.578, -2.172],
      [side * 0.62, 0.576, -2.222],
      [side * 0.37, 0.58, -2.228],
    ];
    const backTop: Vec3[] = tailTop.map(([x, y, z]) => [x * 0.96, y - 0.002, z + 0.045] as const);
    const backBot: Vec3[] = tailBot.map(([x, y, z]) => [x * 0.96, y - 0.004, z + 0.045] as const);

    const rev = side < 0;
    const mat = side < 0 ? brakeRight : brakeLeft;
    mesh(body, quadStrip(tailTop, tailBot, rev), mat, 0, 0, 0);
    mesh(body, quadStrip(backTop, tailTop, rev), trim, 0, 0, 0);
    mesh(body, quadStrip(tailBot, backBot, rev), trim, 0, 0, 0);
    mesh(body, quadStrip([backTop[0], tailTop[0]], [backBot[0], tailBot[0]], !rev), trim, 0, 0, 0);
    mesh(body, quadStrip([tailTop[4], backTop[4]], [tailBot[4], backBot[4]], !rev), trim, 0, 0, 0);
  }

  // ---------------------------------------------------------------------------
  // 6. SEAMLESS SCULPTED GREENHOUSE (Crowned Roof, A/C Pillars, Curved Glass & Interior)
  // ---------------------------------------------------------------------------
  const roofStations: readonly [number, number, number, number][] = [
    [-0.96, 1.368, 0.625, 0.028],
    [-0.65, 1.392, 0.646, 0.033],
    [-0.25, 1.404, 0.652, 0.036],
    [0.10, 1.394, 0.642, 0.032],
    [0.28, 1.372, 0.624, 0.026],
  ];

  const roofRings: Vec3[][] = roofStations.map(([z, yEdge, halfW, crown]) => [
    [-halfW - 0.012, yEdge - 0.03, z],
    [-halfW, yEdge, z],
    [-halfW * 0.62, yEdge + crown * 0.78, z],
    [0, yEdge + crown, z],
    [halfW * 0.62, yEdge + crown * 0.78, z],
    [halfW, yEdge, z],
    [halfW + 0.012, yEdge - 0.03, z],
  ]);
  mesh(body, loft(roofRings, false, true, true), white, 0, 0, 0);

  panel(darkInner, 1.18, 0.036, 1.18, 0, 1.352, -0.34, 0.015);

  function addSolidPillar(
    bOutFront: Vec3,
    bOutBack: Vec3,
    bInBack: Vec3,
    bInFront: Vec3,
    tOutFront: Vec3,
    tOutBack: Vec3,
    tInBack: Vec3,
    tInFront: Vec3,
    material: THREE.Material,
  ) {
    const mid = (a: Vec3, b: Vec3): Vec3 => [(a[0] + b[0]) * 0.5, (a[1] + b[1]) * 0.5 + 0.012, (a[2] + b[2]) * 0.5];
    const rings: Vec3[][] = [
      [bOutFront, bOutBack, bInBack, bInFront],
      [mid(bOutFront, tOutFront), mid(bOutBack, tOutBack), mid(bInBack, tInBack), mid(bInFront, tInFront)],
      [tOutFront, tOutBack, tInBack, tInFront],
    ];
    mesh(body, loft(rings, true, true, true), material, 0, 0, 0);
  }

  for (const side of [-1, 1]) {
    // Slender swept white A-pillar
    const aBotOutF: Vec3 = [side * 0.808, 0.87, 0.90];
    const aBotOutB: Vec3 = [side * 0.818, 0.87, 0.805];
    const aBotInB: Vec3 = [side * 0.745, 0.87, 0.815];
    const aBotInF: Vec3 = [side * 0.735, 0.87, 0.90];

    const aTopOutF: Vec3 = [side * 0.632, 1.372, 0.28];
    const aTopOutB: Vec3 = [side * 0.638, 1.374, 0.195];
    const aTopInB: Vec3 = [side * 0.575, 1.365, 0.205];
    const aTopInF: Vec3 = [side * 0.568, 1.362, 0.28];

    addSolidPillar(
      side > 0 ? aBotOutF : aBotOutB,
      side > 0 ? aBotOutB : aBotOutF,
      side > 0 ? aBotInB : aBotInF,
      side > 0 ? aBotInF : aBotInB,
      side > 0 ? aTopOutF : aTopOutB,
      side > 0 ? aTopOutB : aTopOutF,
      side > 0 ? aTopInB : aTopInF,
      side > 0 ? aTopInF : aTopInB,
      white,
    );

    // Wide solid sculpted white C-pillar (authentic Peugeot 405/Pars!)
    const cBotOutF: Vec3 = [side * 0.822, 0.922, -1.21];
    const cBotOutB: Vec3 = [side * 0.822, 0.924, -1.585];
    const cBotInB: Vec3 = [side * 0.735, 0.924, -1.575];
    const cBotInF: Vec3 = [side * 0.745, 0.922, -1.22];

    const cTopOutF: Vec3 = [side * 0.646, 1.385, -0.74];
    const cTopOutB: Vec3 = [side * 0.632, 1.368, -0.96];
    const cTopInB: Vec3 = [side * 0.56, 1.358, -0.95];
    const cTopInF: Vec3 = [side * 0.58, 1.375, -0.75];

    addSolidPillar(
      side > 0 ? cBotOutF : cBotOutB,
      side > 0 ? cBotOutB : cBotOutF,
      side > 0 ? cBotInB : cBotInF,
      side > 0 ? cBotInF : cBotInB,
      side > 0 ? cTopOutF : cTopOutB,
      side > 0 ? cTopOutB : cTopOutF,
      side > 0 ? cTopInB : cTopInF,
      side > 0 ? cTopInF : cTopInB,
      white,
    );

    // Side glass pane
    const sideGlassBot: Vec3[] = [
      [side * 0.794, 0.892, 0.825],
      [side * 0.802, 0.905, 0.28],
      [side * 0.806, 0.916, -0.22],
      [side * 0.806, 0.924, -0.78],
      [side * 0.802, 0.93, -1.25],
    ];
    const sideGlassTop: Vec3[] = [
      [side * 0.628, 1.355, 0.215],
      [side * 0.636, 1.372, 0.04],
      [side * 0.64, 1.38, -0.24],
      [side * 0.634, 1.374, -0.58],
      [side * 0.628, 1.362, -0.77],
    ];
    const sideGlassMid: Vec3[] = sideGlassBot.map((b, i) => {
      const t = sideGlassTop[i];
      return [(b[0] + t[0]) * 0.5 + side * 0.016, (b[1] + t[1]) * 0.5 + 0.012, (b[2] + t[2]) * 0.5] as const;
    });
    mesh(
      body,
      loft(side > 0 ? [sideGlassBot, sideGlassMid, sideGlassTop] : [sideGlassTop, sideGlassMid, sideGlassBot]),
      glass,
      0,
      0,
      0,
    );

    // Exterior black rubber beltline window sill strip & upper door-frame arch trim
    const sillBot = sideGlassBot.map(([x, y, z]) => [x + side * 0.02, y - 0.012, z] as const);
    const sillTop = sideGlassBot.map(([x, y, z]) => [x + side * 0.018, y + 0.022, z] as const);
    mesh(body, quadStrip(sillTop, sillBot, side > 0), trim, 0, 0, 0);

    const upperSealBot = sideGlassTop.map(([x, y, z]) => [x + side * 0.016, y - 0.028, z] as const);
    const upperSealTop = sideGlassTop.map(([x, y, z]) => [x + side * 0.012, y + 0.012, z] as const);
    mesh(body, quadStrip(upperSealTop, upperSealBot, side > 0), trim, 0, 0, 0);

    // Exterior slanted matte-black B-pillar
    const bMidOut = (b: number, t: number) => (b + t) * 0.5 + side * 0.018;
    const bStripFront: Vec3[] = [
      [side * 0.818, 0.895, -0.175],
      [bMidOut(side * 0.818, side * 0.648), 1.148, -0.195],
      [side * 0.648, 1.375, -0.21],
    ];
    const bStripBack: Vec3[] = [
      [side * 0.818, 0.895, -0.275],
      [bMidOut(side * 0.818, side * 0.648), 1.148, -0.285],
      [side * 0.648, 1.375, -0.295],
    ];
    mesh(body, loft(side > 0 ? [bStripFront, bStripBack] : [bStripBack, bStripFront]), trim, 0, 0, 0);
    addSolidPillar(
      side > 0 ? [side * 0.814, 0.895, -0.178] : [side * 0.814, 0.895, -0.272],
      side > 0 ? [side * 0.814, 0.895, -0.272] : [side * 0.814, 0.895, -0.178],
      side > 0 ? [side * 0.77, 0.895, -0.272] : [side * 0.77, 0.895, -0.178],
      side > 0 ? [side * 0.77, 0.895, -0.178] : [side * 0.77, 0.895, -0.272],
      side > 0 ? [side * 0.644, 1.375, -0.212] : [side * 0.644, 1.375, -0.292],
      side > 0 ? [side * 0.644, 1.375, -0.292] : [side * 0.644, 1.375, -0.212],
      side > 0 ? [side * 0.60, 1.375, -0.292] : [side * 0.60, 1.375, -0.212],
      side > 0 ? [side * 0.60, 1.375, -0.212] : [side * 0.60, 1.375, -0.292],
      trim,
    );

    // Exterior thin black rear-door quarter glass divider bar
    const qStripFront: Vec3[] = [
      [side * 0.816, 0.916, -0.895],
      [bMidOut(side * 0.816, side * 0.678), 1.115, -0.865],
      [side * 0.678, 1.29, -0.835],
    ];
    const qStripBack: Vec3[] = [
      [side * 0.816, 0.916, -0.922],
      [bMidOut(side * 0.816, side * 0.678), 1.115, -0.892],
      [side * 0.678, 1.29, -0.862],
    ];
    mesh(body, loft(side > 0 ? [qStripFront, qStripBack] : [qStripBack, qStripFront]), trim, 0, 0, 0);
  }

  // Curved Front Windshield + Crisp Black Rubber Perimeter Seal
  const windBot: Vec3[] = [
    [-0.76, 0.88, 0.865],
    [-0.42, 0.895, 0.91],
    [0.0, 0.902, 0.925],
    [0.42, 0.895, 0.91],
    [0.76, 0.88, 0.865],
  ];
  const windTop: Vec3[] = [
    [-0.59, 1.362, 0.258],
    [-0.32, 1.384, 0.292],
    [0.0, 1.392, 0.302],
    [0.32, 1.384, 0.292],
    [0.59, 1.362, 0.258],
  ];
  const windMid: Vec3[] = windBot.map((b, i) => {
    const t = windTop[i];
    return [(b[0] + t[0]) * 0.5, (b[1] + t[1]) * 0.5 + 0.015, (b[2] + t[2]) * 0.5 + 0.02] as const;
  });
  mesh(body, loft([windBot, windMid, windTop]), glass, 0, 0, 0);

  mesh(
    body,
    quadStrip(
      windTop.map(([x, y, z]) => [x, y + 0.008, z - 0.012] as const),
      windTop.map(([x, y, z]) => [x, y - 0.022, z + 0.022] as const),
    ),
    trim,
    0,
    0,
    0,
  );
  mesh(
    body,
    quadStrip(
      windBot.map(([x, y, z]) => [x, y + 0.022, z - 0.006] as const),
      windBot.map(([x, y, z]) => [x, y - 0.012, z + 0.05] as const),
    ),
    trim,
    0,
    0,
    0,
  );
  for (const wx of [-0.26, 0.26]) {
    const wiper = panel(trim, 0.44, 0.014, 0.015, wx, 0.914, 0.918, 0.004);
    wiper.rotation.y = 0.08;
    wiper.rotation.z = -0.04;
  }

  // Curved Rear Window + Crisp Black Rubber Perimeter Seal
  const rearWinBot: Vec3[] = [
    [-0.75, 0.932, -1.545],
    [-0.42, 0.945, -1.585],
    [0.0, 0.95, -1.595],
    [0.42, 0.945, -1.585],
    [0.75, 0.932, -1.545],
  ];
  const rearWinTop: Vec3[] = [
    [-0.59, 1.364, -0.942],
    [-0.32, 1.384, -0.968],
    [0.0, 1.392, -0.976],
    [0.32, 1.384, -0.968],
    [0.59, 1.364, -0.942],
  ];
  const rearWinMid: Vec3[] = rearWinBot.map((b, i) => {
    const t = rearWinTop[i];
    return [(b[0] + t[0]) * 0.5, (b[1] + t[1]) * 0.5 + 0.014, (b[2] + t[2]) * 0.5 - 0.016] as const;
  });
  mesh(body, loft([rearWinTop, rearWinMid, rearWinBot]), glass, 0, 0, 0);

  mesh(
    body,
    quadStrip(
      rearWinTop.map(([x, y, z]) => [x, y + 0.008, z + 0.014] as const),
      rearWinTop.map(([x, y, z]) => [x, y - 0.022, z - 0.02] as const),
      true,
    ),
    trim,
    0,
    0,
    0,
  );
  mesh(
    body,
    quadStrip(
      rearWinBot.map(([x, y, z]) => [x, y + 0.02, z + 0.006] as const),
      rearWinBot.map(([x, y, z]) => [x, y - 0.01, z - 0.032] as const),
      true,
    ),
    trim,
    0,
    0,
    0,
  );

  // Classic Peugeot Pars front-center angled black roof radio antenna
  panel(trim, 0.03, 0.018, 0.048, 0, 1.404, 0.21, 0.006);
  const antenna = cylinder(body, trim, 0.005, 0.25, 0, 1.492, 0.112, 0.003, 8);
  antenna.rotation.x = -0.78;

  // Clean Dark Cabin Interior
  panel(darkInner, 1.38, 0.12, 2.15, 0, 0.86, -0.36, 0.02);
  panel(darkInner, 1.3, 0.14, 0.34, 0, 0.915, 0.48, 0.04);
  panel(trim, 0.4, 0.065, 0.14, 0.35, 0.995, 0.44, 0.02);
  const steeringWheel = new THREE.TorusGeometry(0.135, 0.016, 8, 18);
  const swMesh = mesh(body, steeringWheel, trim, 0.35, 1.01, 0.32);
  swMesh.rotation.x = 0.42;
  for (const sx of [-0.36, 0.36]) {
    const frontBack = panel(darkInner, 0.44, 0.34, 0.12, sx, 1.04, -0.14, 0.04);
    frontBack.rotation.x = -0.22;
    panel(trim, 0.22, 0.13, 0.08, sx, 1.24, -0.2, 0.03);
    const rearBack = panel(darkInner, 0.54, 0.26, 0.12, sx, 1.01, -1.04, 0.04);
    rearBack.rotation.x = -0.18;
    panel(trim, 0.22, 0.125, 0.08, sx, 1.16, -1.09, 0.03);
  }

  // ---------------------------------------------------------------------------
  // 7. SIDE DETAILS: CONTINUOUS RUB STRIP, MIRRORS, HANDLES, REPEATERS & SEAMS
  // ---------------------------------------------------------------------------
  for (const side of [-1, 1]) {
    const x = side * 0.858;
    // Continuous matte-black protective side rub strip spanning cleanly from front arch to rear arch!
    panel(trim, 0.034, 0.066, 1.96, x + side * 0.005, 0.495, 0.0, 0.01);

    // Small amber front-fender turn-signal repeater
    panel(amber, 0.02, 0.028, 0.062, side * 0.852, 0.655, 0.95, 0.008);

    // Subtle flush body-colored Pars door handles
    for (const hz of [-0.04, -0.82]) {
      panel(seam, 0.01, 0.036, 0.138, side * 0.848, 0.785, hz, 0.005);
      panel(white, 0.024, 0.026, 0.13, side * 0.854, 0.787, hz, 0.008);
    }

    // Delicate vertical door shut-lines
    for (const sz of [0.835, -0.195, -1.02]) {
      panel(seam, 0.008, 0.65, 0.007, side * 0.856, 0.565, sz, 0);
    }

    // Aerodynamic body-colored teardrop side mirrors on black sail-panels
    panel(trim, 0.04, 0.082, 0.11, side * 0.812, 0.935, 0.69, 0.012);
    const mirrorStem = panel(trim, 0.072, 0.034, 0.05, side * 0.86, 0.938, 0.665, 0.01);
    mirrorStem.rotation.y = side * -0.18;
    const mirrorCap = panel(white, 0.155, 0.09, 0.1, side * 0.932, 0.954, 0.648, 0.038);
    mirrorCap.rotation.y = side * -0.18;
    const mirrorGlass = panel(darkInner, 0.125, 0.07, 0.02, side * 0.93, 0.954, 0.602, 0.008);
    mirrorGlass.rotation.y = side * -0.18;
  }

  // Fuel filler flap outline on right rear quarter (-X side)
  panel(seam, 0.008, 0.15, 0.16, -0.848, 0.785, -1.48, 0.002);
  panel(white, 0.012, 0.138, 0.148, -0.849, 0.785, -1.48, 0.004);

  batch(body);

  // ---------------------------------------------------------------------------
  // 8. GROUND CONTACT SHADOW
  // ---------------------------------------------------------------------------
  const contact = new THREE.Mesh(
    new THREE.CircleGeometry(1, 32),
    new THREE.MeshBasicMaterial({
      color: '#172035',
      transparent: true,
      opacity: 0.34,
      depthWrite: false,
    }),
  );
  contact.scale.set(w * 1.15, l * 1.08, 1);
  contact.rotation.x = -Math.PI / 2;
  root.add(contact);

  // ---------------------------------------------------------------------------
  // 9. ROUNDED TIRES & AUTHENTIC PEUGEOT PARS 8-SLOT SILVER WHEELS
  // ---------------------------------------------------------------------------
  const tireHalfW = 0.108;
  const rimR = 0.212;
  const tireProfilePoints = [
    new THREE.Vector2(rimR - 0.008, -tireHalfW * 0.92),
    new THREE.Vector2(rimR + 0.03, -tireHalfW * 1.03),
    new THREE.Vector2(tire - 0.022, -tireHalfW * 1.0),
    new THREE.Vector2(tire, -tireHalfW * 0.76),
    new THREE.Vector2(tire, tireHalfW * 0.76),
    new THREE.Vector2(tire - 0.022, tireHalfW * 1.0),
    new THREE.Vector2(rimR + 0.03, tireHalfW * 1.03),
    new THREE.Vector2(rimR - 0.008, tireHalfW * 0.92),
  ];
  const tireGeo = new THREE.LatheGeometry(tireProfilePoints, 28);
  tireGeo.rotateZ(Math.PI / 2);

  const rimProfilePoints = [
    new THREE.Vector2(0.001, -tireHalfW * 0.84),
    new THREE.Vector2(rimR, -tireHalfW * 0.84),
    new THREE.Vector2(rimR, tireHalfW * 0.96),
    new THREE.Vector2(rimR - 0.018, tireHalfW * 0.89),
    new THREE.Vector2(0.095, tireHalfW * 0.86),
    new THREE.Vector2(0.075, tireHalfW * 0.96),
    new THREE.Vector2(0.001, tireHalfW * 0.96),
  ];
  const baseRimGeo = new THREE.LatheGeometry(rimProfilePoints, 28);

  const wheels: { pivot: THREE.Group; wheel: THREE.Group; end: number }[] = [];
  for (const side of [-1, 1]) {
    const rimGeo = baseRimGeo.clone().rotateZ(side > 0 ? -Math.PI / 2 : Math.PI / 2);
    for (const end of [-1, 1]) {
      const pivot = new THREE.Group();
      const wheel = new THREE.Group();
      root.add(pivot);
      pivot.add(wheel);
      pivot.position.set(side * track, tire, end * axle);

      mesh(wheel, tireGeo.clone(), rubber, 0, 0, 0);
      mesh(wheel, rimGeo.clone(), rimSilver, 0, 0, 0);

      // 8 refined radial oval slots matching classic Pars wheel covers / ELX alloys
      for (let i = 0; i < 8; i++) {
        const a = (i * Math.PI) / 4;
        const slot = cylinder(
          wheel,
          wheelSlotMat,
          0.021,
          0.012,
          side * (tireHalfW * 0.90),
          0.151 * Math.sin(a),
          0.151 * Math.cos(a),
          0.021,
          10,
        );
        slot.rotation.z = Math.PI / 2;
        slot.scale.set(1, 1, 1.24);
      }

      // Smooth silver central hub cap with subtle metallic center ring
      const hub = cylinder(wheel, rimSilver, 0.068, 0.015, side * (tireHalfW * 0.96), 0, 0, 0.062, 18);
      hub.rotation.z = Math.PI / 2;
      const centerRing = cylinder(wheel, seam, 0.024, 0.016, side * (tireHalfW * 0.97), 0, 0, 0.024, 14);
      centerRing.rotation.z = Math.PI / 2;
      const centerCap = cylinder(wheel, rimSilver, 0.018, 0.018, side * (tireHalfW * 0.975), 0, 0, 0.018, 12);
      centerCap.rotation.z = Math.PI / 2;

      batch(wheel);
      wheels.push({ pivot, wheel, end });
    }
  }

  return {
    root,
    update(dt: number, pose: VehiclePose, reduced: boolean) {
      contact.position.y = 0.017 - pose.height;
      contact.material.opacity = 0.34 / (1 + pose.height * 2);
      body.position.y = reduced ? 0 : -pose.compression;
      body.rotation.set(reduced ? 0 : pose.pitch, 0, reduced ? 0 : pose.roll);
      const brakeEmissive = pose.braking ? 0xff1828 : 0x2a0206;
      brakeLeft.emissive.setHex(brakeEmissive);
      brakeRight.emissive.setHex(brakeEmissive);
      for (const { pivot, wheel, end } of wheels) {
        pivot.rotation.y = end > 0 ? pose.steer * 0.48 : 0;
        wheel.rotation.x += (dt * pose.speed) / tire;
      }
    },
  };
}

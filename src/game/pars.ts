import * as THREE from 'three';
import { batch, box, clay, cylinder, gloss, mesh } from './models';
import { vehicle } from './layout';
import type { VehiclePose } from './driving';

type Vec2 = readonly [number, number];
type Vec3 = readonly [number, number, number];

// Smoothly resample a 3D polyline using centripetal Catmull-Rom interpolation.
function resample3D(points: readonly Vec3[], segments: number): Vec3[] {
  const curve = new THREE.CatmullRomCurve3(
    points.map(([x, y, z]) => new THREE.Vector3(x, y, z)),
    false,
    'centripetal',
  );
  return curve.getPoints(segments).map(p => [p.x, p.y, p.z] as const);
}

// Smoothly resample a 2D XZ path using centripetal Catmull-Rom interpolation.
function resample2D(points: readonly Vec2[], segments: number): Vec2[] {
  const curve = new THREE.CatmullRomCurve3(
    points.map(([x, z]) => new THREE.Vector3(x, 0, z)),
    false,
    'centripetal',
  );
  return curve.getPoints(segments).map(p => [p.x, p.z] as const);
}

// Smoothstep helper for C1-continuous blending.
function smoothstep(edge0: number, edge1: number, x: number) {
  const t = THREE.MathUtils.clamp((x - edge0) / (edge1 - edge0), 0, 1);
  return t * t * (3 - 2 * t);
}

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

// Build a smoothly bowed multi-row curved sheet between bottom and top curves.
function curvedSheet(
  botRow: readonly Vec3[],
  topRow: readonly Vec3[],
  bow: Vec3,
  rows = 5,
  reverseOrder = false,
) {
  const rings: Vec3[][] = [];
  for (let r = 0; r <= rows; r++) {
    const t = r / rows;
    const b = 4 * t * (1 - t);
    rings.push(
      botRow.map((p0, i) => {
        const p1 = topRow[i];
        return [
          p0[0] + (p1[0] - p0[0]) * t + bow[0] * b,
          p0[1] + (p1[1] - p0[1]) * t + bow[1] * b,
          p0[2] + (p1[2] - p0[2]) * t + bow[2] * b,
        ] as const;
      }),
    );
  }
  return loft(reverseOrder ? rings.reverse() : rings);
}

// Sweep a 2D profile (outward offset, height) along a curved horizontal path in XZ.
function sweepXZ(
  path: readonly Vec2[],
  profile: readonly Vec2[],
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

// Half-width of the Pars body along Z (smooth C1 plan-view taper at nose and tail).
function bodyHalfWidth(z: number) {
  if (z > 1.5) {
    const t = Math.min(1, (z - 1.5) / 0.75);
    return 0.858 - 0.028 * t * t - 0.179 * t * t * t;
  }
  if (z < -1.58) {
    const t = Math.min(1, (-1.58 - z) / 0.67);
    return 0.858 - 0.022 * t * t - 0.133 * t * t * t;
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
  const grad = ctx.createLinearGradient(0, 0, 0, 128);
  grad.addColorStop(0, '#c41422');
  grad.addColorStop(0.45, '#9d0916');
  grad.addColorStop(1, '#5d040c');
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, 256, 128);

  // Upper band: bright crimson turn/reverse band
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
  // 1. SCULPTED UPPER BODY SHELL (Smooth High-Density Hood, Shoulders, Trunk)
  // ---------------------------------------------------------------------------
  // Station tuple: [z, yCenter, yShoulder, wLower, wShoulder, hoodDome]
  const upperControl: readonly [number, number, number, number, number, number][] = [
    [-2.195, 0.565, 0.562, 0.655, 0.635, 0.0],
    [-2.182, 0.74, 0.725, 0.71, 0.688, 0.0],
    [-2.155, 0.875, 0.858, 0.752, 0.73, 0.002],
    [-2.09, 0.924, 0.906, 0.798, 0.774, 0.005],
    [-1.92, 0.938, 0.918, 0.838, 0.812, 0.006],
    [-1.58, 0.946, 0.93, 0.858, 0.824, 0.006],
    [-0.95, 0.935, 0.92, 0.858, 0.824, 0.0],
    [-0.18, 0.918, 0.902, 0.858, 0.822, 0.0],
    [0.62, 0.896, 0.88, 0.858, 0.82, 0.0],
    [0.88, 0.892, 0.875, 0.858, 0.818, 0.012],
    [1.35, 0.854, 0.826, 0.856, 0.812, 0.02],
    [1.76, 0.798, 0.766, 0.838, 0.79, 0.02],
    [2.02, 0.742, 0.71, 0.798, 0.754, 0.014],
    [2.14, 0.70, 0.682, 0.752, 0.72, 0.006],
    [2.185, 0.662, 0.648, 0.712, 0.686, 0.002],
    [2.212, 0.562, 0.556, 0.658, 0.638, 0.0],
  ];

  // Lower edge sits above wheel arches (y = 0.672) across the wheelbase and drops cleanly behind bumpers.
  const upperLowerY = (z: number) => {
    const frontDrop = smoothstep(1.62, 1.74, z);
    const rearDrop = smoothstep(-1.62, -1.74, z);
    return 0.672 - 0.136 * Math.max(frontDrop, rearDrop);
  };

  // Sample densely along Z using Catmull-Rom on the parameter curves for C1 longitudinal smoothness.
  const makeParamCurve = (index: number) =>
    new THREE.CatmullRomCurve3(
      upperControl.map(s => new THREE.Vector3(s[0], s[index], 0)),
      false,
      'centripetal',
    );
  const cYC = makeParamCurve(1);
  const cYS = makeParamCurve(2);
  const cWL = makeParamCurve(3);
  const cWS = makeParamCurve(4);
  const cDome = makeParamCurve(5);

  const sampleUpperStation = (t: number) => {
    const pC = cYC.getPoint(t);
    const z = pC.x;
    const yC = pC.y;
    const yS = cYS.getPoint(t).y;
    const wL = cWL.getPoint(t).y;
    const wS = cWS.getPoint(t).y;
    const dome = Math.max(0, cDome.getPoint(t).y);
    const yL = Math.min(upperLowerY(z), yS - 0.015);
    return { z, yC, yS, yL, wL, wS, dome };
  };

  // Build a smooth 19-point cross-section ring with vertical side tangent at yL and rounded shoulder roll.
  const buildUpperRing = (s: ReturnType<typeof sampleUpperStation>): Vec3[] => {
    const { z, yC, yS, yL, wL, wS, dome } = s;
    const h = Math.max(0.015, yS - yL);
    const rollH = Math.min(0.055, h * 0.42);
    const shoulderY = yS - rollH;
    // Smooth convex upper flank starting vertically at wL so it joins lowerShell seamlessly
    const sidePts: [number, number][] = [
      [wL, yL],
      [wL, yL + (shoulderY - yL) * 0.34],
      [wL - (wL - wS) * 0.14, yL + (shoulderY - yL) * 0.72],
      [wS + (wL - wS) * 0.56, shoulderY],
      [wS + (wL - wS) * 0.28, yS - rollH * 0.52],
      [wS + (wL - wS) * 0.08, yS - rollH * 0.15],
      [wS, yS],
    ];
    const creaseX = Math.min(0.47, wS * 0.62);
    const midDeckX = (wS + creaseX) * 0.5;
    const yCrease = (yC + yS) * 0.5 + dome * 0.74;
    const yMidDeck = (yS + yCrease) * 0.5 + dome * 0.14;
    const yCrown = yC + dome;
    const innerX = creaseX * 0.48;
    const yInner = (yCrease + yCrown) * 0.5 + dome * 0.18;

    const rightHalf: [number, number][] = [
      ...sidePts,
      [midDeckX, yMidDeck],
      [creaseX, yCrease],
      [innerX, yInner],
    ];
    const ring: Vec3[] = [];
    for (const [x, y] of rightHalf) ring.push([-x, y, z]);
    ring.push([0, yCrown, z]);
    for (let i = rightHalf.length - 1; i >= 0; i--) {
      const [x, y] = rightHalf[i];
      ring.push([x, y, z]);
    }
    return ring;
  };

  const upperSamples = 42;
  const upperRings: Vec3[][] = [];
  for (let i = 0; i <= upperSamples; i++) {
    upperRings.push(buildUpperRing(sampleUpperStation(i / upperSamples)));
  }
  mesh(body, loft(upperRings, false, true, true), white, 0, 0, 0);

  // Evaluate exact upper-shell ring at any Z via Newton refinement on the station curve.
  const findUpperU = (z: number) => {
    const zMin = upperControl[0][0];
    const zMax = upperControl[upperControl.length - 1][0];
    let u = THREE.MathUtils.clamp((z - zMin) / (zMax - zMin), 0, 1);
    for (let k = 0; k < 5; k++) {
      const curZ = cYC.getPoint(u).x;
      const dz = cYC.getPoint(Math.min(1, u + 0.004)).x - cYC.getPoint(Math.max(0, u - 0.004)).x;
      u = THREE.MathUtils.clamp(u + ((z - curZ) / (dz || 1)) * 0.008, 0, 1);
    }
    return u;
  };

  // Exact hood height from the actual lofted ring so shut-lines never dive or clip.
  const hoodHeightAt = (x: number, z: number) => {
    const ring = buildUpperRing(sampleUpperStation(findUpperU(z)));
    const mid = Math.floor(ring.length / 2); // crown at x = 0
    const ax = Math.abs(x);
    for (let i = mid; i < ring.length - 1; i++) {
      const x0 = ring[i][0];
      const x1 = ring[i + 1][0];
      if (ax >= x0 && ax <= x1) {
        const f = (ax - x0) / (x1 - x0 || 1);
        return ring[i][1] + (ring[i + 1][1] - ring[i][1]) * f;
      }
    }
    return ring[ring.length - 1][1];
  };

  // Exact side outer X at (y, z) from lowerShell / upperRing so door seams & fuel flap sit flush.
  const sideXAt = (y: number, z: number) => {
    if (y <= 0.672) return bodyHalfWidth(z);
    const ring = buildUpperRing(sampleUpperStation(findUpperU(z)));
    // Left flank runs indices 0..6 from yL up to yS (with negative X).
    for (let i = 0; i < 6; i++) {
      const y0 = ring[i][1];
      const y1 = ring[i + 1][1];
      if (y >= y0 && y <= y1) {
        const f = (y - y0) / (y1 - y0 || 1);
        return Math.abs(ring[i][0] + (ring[i + 1][0] - ring[i][0]) * f);
      }
    }
    return Math.abs(ring[6][0]);
  };

  // Subtle sculpted hood side shut-lines conformed cleanly to the smooth hood surface
  for (const side of [-1, 1]) {
    const seamXZ = resample2D(
      [
        [side * 0.655, 0.89],
        [side * 0.625, 1.35],
        [side * 0.545, 1.76],
        [side * 0.435, 2.02],
        [side * 0.365, 2.135],
      ],
      22,
    );
    const inner: Vec3[] = seamXZ.map(([x, z]) => [x, hoodHeightAt(x, z) + 0.007, z] as const);
    const outer: Vec3[] = seamXZ.map(([x, z]) => {
      const ox = x + side * 0.011;
      return [ox, hoodHeightAt(ox, z) + 0.0065, z] as const;
    });
    mesh(body, quadStrip(side > 0 ? outer : inner, side > 0 ? inner : outer, false), seam, 0, 0, 0);
  }

  // ---------------------------------------------------------------------------
  // 2. LOWER BODY SIDES WITH CLEAN 32-SEGMENT WHEEL ARCHES (ZERO FACE WARP!)
  // ---------------------------------------------------------------------------
  const archR = 0.354;
  const archY = 0.315;
  const bevel = 0.016;
  const shapeArchR = archR + bevel;

  const lowerProfile = new THREE.Shape();
  lowerProfile.moveTo(-1.76, 0.236);
  lowerProfile.lineTo(-axle - shapeArchR, 0.236);
  lowerProfile.lineTo(-axle - shapeArchR, archY);
  lowerProfile.absarc(-axle, archY, shapeArchR, Math.PI, 0, true);
  lowerProfile.lineTo(-axle + shapeArchR, 0.226);
  lowerProfile.lineTo(axle - shapeArchR, 0.226);
  lowerProfile.lineTo(axle - shapeArchR, archY);
  lowerProfile.absarc(axle, archY, shapeArchR, Math.PI, 0, true);
  lowerProfile.lineTo(axle + shapeArchR, 0.236);
  lowerProfile.lineTo(1.76, 0.236);
  lowerProfile.lineTo(1.76, 0.54);
  lowerProfile.lineTo(1.62, 0.672);
  lowerProfile.lineTo(-1.62, 0.672);
  lowerProfile.lineTo(-1.76, 0.54);
  lowerProfile.closePath();

  const lowerDepth = 1.716 - bevel * 2;
  const lowerShell = new THREE.ExtrudeGeometry(lowerProfile, {
    depth: lowerDepth,
    bevelThickness: bevel,
    bevelSize: bevel,
    bevelSegments: 5,
    curveSegments: 32,
  });
  lowerShell.translate(0, 0, -lowerDepth / 2);
  const posAttr = lowerShell.attributes.position;
  for (let i = 0; i < posAttr.count; i++) {
    const lz = posAttr.getX(i);
    const lx = posAttr.getZ(i);
    const scaleX = bodyHalfWidth(lz) / 0.858;
    posAttr.setZ(i, lx * scaleX);
  }
  lowerShell.rotateY(-Math.PI / 2);
  lowerShell.computeVertexNormals();
  mesh(body, lowerShell, white, 0, 0, 0);

  // Dark chassis floor pan & rocker pinch-weld rail tucked cleanly inside axles & sills
  panel(darkInner, 1.16, 0.2, 3.16, 0, 0.36, 0, 0.02);
  panel(trim, 1.56, 0.028, 1.94, 0, 0.218, 0, 0.01);

  // Smooth 32-segment inner dark wheelhouse drums & arch liners (upper semicircle over the tire)
  for (const end of [-1, 1]) {
    const tub = new THREE.CylinderGeometry(archR - 0.015, archR - 0.015, 1.2, 32, 1, false, 0, Math.PI);
    tub.rotateZ(Math.PI / 2);
    mesh(body, tub, darkInner, 0, archY, end * axle);
    const liner = new THREE.CylinderGeometry(archR - 0.004, archR - 0.004, 1.66, 32, 1, true, 0, Math.PI);
    liner.rotateZ(Math.PI / 2);
    mesh(body, liner, darkInner, 0, archY, end * axle);
  }

  // ---------------------------------------------------------------------------
  // 3. WRAPAROUND SCULPTED FRONT & REAR BUMPERS + BEVELLED RUB STRIPS
  // ---------------------------------------------------------------------------
  const frontPath = resample2D(
    [
      [-0.852, 1.69],
      [-0.84, 1.92],
      [-0.79, 2.09],
      [-0.68, 2.185],
      [-0.48, 2.228],
      [-0.22, 2.245],
      [0.0, 2.25],
      [0.22, 2.245],
      [0.48, 2.228],
      [0.68, 2.185],
      [0.79, 2.09],
      [0.84, 1.92],
      [0.852, 1.69],
    ],
    36,
  );

  const frontBumperProfile: Vec2[] = [
    [-0.12, 0.222],
    [-0.025, 0.224],
    [0.004, 0.242],
    [0.018, 0.278],
    [0.024, 0.345],
    [0.025, 0.435],
    [0.022, 0.495],
    [0.012, 0.532],
    [-0.006, 0.548],
    [-0.10, 0.552],
  ];
  mesh(body, sweepXZ(frontPath, frontBumperProfile, true), white, 0, 0, 0);

  // Bevelled matte-black front bumper rub strip (crisp flat outer face + soft bevelled top/bottom)
  const frontRubProfile: Vec2[] = [
    [0.008, 0.462],
    [0.032, 0.463],
    [0.038, 0.471],
    [0.039, 0.495],
    [0.039, 0.517],
    [0.033, 0.525],
    [0.01, 0.528],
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

  const rearPath = resample2D(
    [
      [0.852, -1.69],
      [0.84, -1.96],
      [0.794, -2.13],
      [0.7, -2.215],
      [0.48, -2.24],
      [0.0, -2.248],
      [-0.48, -2.24],
      [-0.7, -2.215],
      [-0.794, -2.13],
      [-0.84, -1.96],
      [-0.852, -1.69],
    ],
    36,
  );

  const rearBumperProfile: Vec2[] = [
    [-0.12, 0.236],
    [-0.02, 0.24],
    [0.006, 0.258],
    [0.02, 0.295],
    [0.027, 0.38],
    [0.028, 0.465],
    [0.024, 0.515],
    [0.012, 0.542],
    [-0.008, 0.552],
    [-0.11, 0.554],
  ];
  mesh(body, sweepXZ(rearPath, rearBumperProfile, true), white, 0, 0, 0);

  const rearRubProfile: Vec2[] = [
    [0.01, 0.464],
    [0.036, 0.466],
    [0.043, 0.474],
    [0.044, 0.498],
    [0.044, 0.52],
    [0.038, 0.529],
    [0.012, 0.532],
  ];
  mesh(body, sweepXZ(rearPath, rearRubProfile, true), trim, 0, 0, 0);

  for (const px of [-0.52, -0.19, 0.19, 0.52]) {
    const dot = cylinder(body, seam, 0.011, 0.01, px, 0.498, -2.288, 0.011, 14);
    dot.rotation.x = Math.PI / 2;
  }

  // Single chrome circular exhaust tailpipe under left-rear bumper (driver side = +X)
  const exhaustOuter = cylinder(body, chrome, 0.036, 0.16, 0.56, 0.228, -2.18, 0.036, 24);
  exhaustOuter.rotation.x = Math.PI / 2;
  const exhaustHole = cylinder(body, darkInner, 0.027, 0.02, 0.56, 0.228, -2.256, 0.027, 20);
  exhaustHole.rotation.x = Math.PI / 2;

  // ---------------------------------------------------------------------------
  // 4. SIGNATURE PEUGEOT PARS FRONT GRILLE & SMOOTH WRAPAROUND HEADLIGHTS
  // ---------------------------------------------------------------------------
  panel(trim, 0.72, 0.12, 0.055, 0, 0.612, 2.186, 0.012);

  const slatPath = resample2D(
    [
      [-0.365, 2.206],
      [-0.18, 2.226],
      [0.0, 2.233],
      [0.18, 2.226],
      [0.365, 2.206],
    ],
    18,
  );
  for (const [y0, y1] of [
    [0.654, 0.692],
    [0.596, 0.634],
    [0.544, 0.578],
  ]) {
    const ym = (y0 + y1) * 0.5;
    mesh(
      body,
      sweepXZ(
        slatPath,
        [
          [-0.02, y0],
          [0.015, y0],
          [0.022, y0 + 0.006],
          [0.023, ym],
          [0.022, y1 - 0.006],
          [0.015, y1],
          [-0.02, y1 + 0.002],
        ],
        true,
      ),
      white,
      0,
      0,
      0,
    );
  }

  // Central trapezoidal black Peugeot Lion emblem housing
  const frontEmblemBox = panel(trim, 0.125, 0.138, 0.048, 0, 0.62, 2.225, 0.012);
  frontEmblemBox.rotation.x = -0.18;
  const frontLion = mesh(body, new THREE.PlaneGeometry(0.102, 0.116), badgeMat, 0, 0.622, 2.252);
  frontLion.rotation.x = -0.18;

  // Iconic Slanted Trapezoidal Wraparound Headlights (16 smooth spline columns, strictly proud of nose!)
  for (const side of [-1, 1]) {
    const lensTop = resample3D(
      [
        [side * 0.844, 0.668, 1.94],
        [side * 0.818, 0.675, 2.045],
        [side * 0.768, 0.674, 2.135],
        [side * 0.68, 0.672, 2.192],
        [side * 0.555, 0.668, 2.222],
        [side * 0.42, 0.662, 2.238],
      ],
      16,
    );
    const lensBot = resample3D(
      [
        [side * 0.858, 0.55, 1.94],
        [side * 0.832, 0.548, 2.052],
        [side * 0.782, 0.546, 2.148],
        [side * 0.692, 0.545, 2.208],
        [side * 0.555, 0.545, 2.238],
        [side * 0.345, 0.548, 2.254],
      ],
      16,
    );
    const backTop: Vec3[] = lensTop.map(([x, y, z]) => [x * 0.94, y - 0.008, z - 0.055] as const);
    const backBot: Vec3[] = lensBot.map(([x, y, z]) => [x * 0.94, y - 0.004, z - 0.055] as const);

    const rev = side > 0;
    const mat = side > 0 ? headlightRight : headlightLeft;
    mesh(body, quadStrip(lensTop, lensBot, rev), mat, 0, 0, 0);
    mesh(body, quadStrip(backTop, lensTop, rev), trim, 0, 0, 0);
    mesh(body, quadStrip(lensBot, backBot, rev), trim, 0, 0, 0);
    const last = lensTop.length - 1;
    mesh(body, quadStrip([backTop[0], lensTop[0]], [backBot[0], lensBot[0]], !rev), trim, 0, 0, 0);
    mesh(body, quadStrip([lensTop[last], backTop[last]], [lensBot[last], backBot[last]], !rev), trim, 0, 0, 0);
  }

  // ---------------------------------------------------------------------------
  // 5. SIGNATURE PEUGEOT PARS REAR TRUNK, LICENSE RECESS & SMOOTH TAILLIGHTS
  // ---------------------------------------------------------------------------
  panel(seam, 0.68, 0.165, 0.02, 0, 0.672, -2.186, 0.006);
  panel(white, 0.66, 0.036, 0.055, 0, 0.768, -2.196, 0.012);
  panel(trim, 0.56, 0.128, 0.025, 0, 0.672, -2.196, 0.006);
  const rearPlate = mesh(body, new THREE.PlaneGeometry(0.53, 0.11), plateMat, 0, 0.672, -2.21);
  rearPlate.rotation.y = Math.PI;

  panel(trim, 0.095, 0.102, 0.024, 0, 0.842, -2.19, 0.008);
  const rearLion = mesh(body, new THREE.PlaneGeometry(0.08, 0.09), badgeMat, 0, 0.842, -2.204);
  rearLion.rotation.y = Math.PI;
  panel(chrome, 0.21, 0.018, 0.012, 0.58, 0.835, -2.186, 0.004);
  panel(chrome, 0.14, 0.018, 0.012, -0.58, 0.835, -2.186, 0.004);
  panel(seam, 1.38, 0.008, 0.012, 0, 0.562, -2.2, 0);
  for (const side of [-1, 1]) {
    panel(seam, 0.007, 0.34, 0.01, side * 0.355, 0.735, -2.195, 0);
  }

  // Iconic Wraparound Trapezoidal Deep Ruby-Red Taillights (16 smooth spline columns)
  for (const side of [-1, 1]) {
    const tailTop = resample3D(
      [
        [side * 0.846, 0.725, -1.935],
        [side * 0.826, 0.734, -2.065],
        [side * 0.774, 0.736, -2.158],
        [side * 0.665, 0.735, -2.208],
        [side * 0.54, 0.728, -2.222],
        [side * 0.43, 0.708, -2.226],
      ],
      16,
    );
    const tailBot = resample3D(
      [
        [side * 0.86, 0.585, -1.935],
        [side * 0.84, 0.582, -2.068],
        [side * 0.788, 0.58, -2.166],
        [side * 0.675, 0.578, -2.218],
        [side * 0.535, 0.578, -2.228],
        [side * 0.368, 0.58, -2.232],
      ],
      16,
    );
    const backTop: Vec3[] = tailTop.map(([x, y, z]) => [x * 0.94, y - 0.004, z + 0.055] as const);
    const backBot: Vec3[] = tailBot.map(([x, y, z]) => [x * 0.94, y - 0.004, z + 0.055] as const);

    const rev = side < 0;
    const mat = side < 0 ? brakeRight : brakeLeft;
    mesh(body, quadStrip(tailTop, tailBot, rev), mat, 0, 0, 0);
    mesh(body, quadStrip(backTop, tailTop, rev), trim, 0, 0, 0);
    mesh(body, quadStrip(tailBot, backBot, rev), trim, 0, 0, 0);
    const last = tailTop.length - 1;
    mesh(body, quadStrip([backTop[0], tailTop[0]], [backBot[0], tailBot[0]], !rev), trim, 0, 0, 0);
    mesh(body, quadStrip([tailTop[last], backTop[last]], [tailBot[last], backBot[last]], !rev), trim, 0, 0, 0);
  }

  // ---------------------------------------------------------------------------
  // 6. SEAMLESS SCULPTED GREENHOUSE (Smooth Roof, Bevelled Pillars & Curved Glass)
  // ---------------------------------------------------------------------------
  const roofControl: readonly [number, number, number, number][] = [
    [-0.985, 1.352, 0.608, 0.022],
    [-0.955, 1.372, 0.628, 0.028],
    [-0.65, 1.394, 0.646, 0.034],
    [-0.25, 1.404, 0.652, 0.036],
    [0.10, 1.395, 0.643, 0.032],
    [0.275, 1.374, 0.626, 0.026],
    [0.305, 1.356, 0.606, 0.02],
  ];

  const rYE = new THREE.CatmullRomCurve3(roofControl.map(s => new THREE.Vector3(s[0], s[1], 0)), false, 'centripetal');
  const rHW = new THREE.CatmullRomCurve3(roofControl.map(s => new THREE.Vector3(s[0], s[2], 0)), false, 'centripetal');
  const rCR = new THREE.CatmullRomCurve3(roofControl.map(s => new THREE.Vector3(s[0], s[3], 0)), false, 'centripetal');

  const roofRings: Vec3[][] = [];
  const roofRows = 16;
  const roofHalfCols = 7;
  for (let i = 0; i <= roofRows; i++) {
    const t = i / roofRows;
    const pE = rYE.getPoint(t);
    const z = pE.x;
    const yEdge = pE.y;
    const halfW = rHW.getPoint(t).y;
    const crown = rCR.getPoint(t).y;

    const ring: Vec3[] = [
      [-halfW - 0.012, yEdge - 0.034, z],
      [-halfW - 0.01, yEdge - 0.014, z],
      [-halfW - 0.002, yEdge - 0.003, z],
    ];
    for (let c = -roofHalfCols; c <= roofHalfCols; c++) {
      const f = c / roofHalfCols;
      const dome = Math.cos(f * Math.PI * 0.5);
      ring.push([f * halfW, yEdge + crown * Math.pow(Math.max(0, dome), 0.78), z]);
    }
    ring.push(
      [halfW + 0.002, yEdge - 0.003, z],
      [halfW + 0.01, yEdge - 0.014, z],
      [halfW + 0.012, yEdge - 0.034, z],
    );
    roofRings.push(ring);
  }
  mesh(body, loft(roofRings, false, true, true), white, 0, 0, 0);
  panel(darkInner, 1.18, 0.036, 1.18, 0, 1.35, -0.34, 0.015);

  // Build a smooth bevelled-rectangle pillar (12-point cross-section prevents 90° normal smearing!).
  function addBevelledPillar(
    bOutF: Vec3,
    bOutB: Vec3,
    bInB: Vec3,
    bInF: Vec3,
    tOutF: Vec3,
    tOutB: Vec3,
    tInB: Vec3,
    tInF: Vec3,
    material: THREE.Material,
    bowOut: Vec3,
    steps = 6,
  ) {
    const lerp3 = (a: Vec3, b: Vec3, t: number): Vec3 => [
      a[0] + (b[0] - a[0]) * t,
      a[1] + (b[1] - a[1]) * t,
      a[2] + (b[2] - a[2]) * t,
    ];
    const quadRing = (c0: Vec3, c1: Vec3, c2: Vec3, c3: Vec3): Vec3[] => {
      const b = 0.14;
      const corners = [c0, c1, c2, c3];
      const out: Vec3[] = [];
      for (let i = 0; i < 4; i++) {
        const prev = corners[(i + 3) % 4];
        const curr = corners[i];
        const next = corners[(i + 1) % 4];
        const pIn = lerp3(curr, prev, b);
        const pOut = lerp3(curr, next, b);
        const pMid: Vec3 = [
          (pIn[0] + pOut[0]) * 0.3 + curr[0] * 0.4,
          (pIn[1] + pOut[1]) * 0.3 + curr[1] * 0.4,
          (pIn[2] + pOut[2]) * 0.3 + curr[2] * 0.4,
        ];
        out.push(pIn, pMid, pOut);
      }
      return out;
    };

    const rings: Vec3[][] = [];
    for (let s = 0; s <= steps; s++) {
      const t = s / steps;
      const bow = 4 * t * (1 - t);
      const lift = (a: Vec3, b: Vec3): Vec3 => [
        a[0] + (b[0] - a[0]) * t + bowOut[0] * bow,
        a[1] + (b[1] - a[1]) * t + bowOut[1] * bow,
        a[2] + (b[2] - a[2]) * t + bowOut[2] * bow,
      ];
      rings.push(quadRing(lift(bOutF, tOutF), lift(bOutB, tOutB), lift(bInB, tInB), lift(bInF, tInF)));
    }
    mesh(body, loft(rings, true, true, true), material, 0, 0, 0);
  }

  for (const side of [-1, 1]) {
    // Slender swept white A-pillar blending cleanly into roof cant-rail
    const aBotOutF: Vec3 = [side * 0.808, 0.865, 0.90];
    const aBotOutB: Vec3 = [side * 0.818, 0.865, 0.805];
    const aBotInB: Vec3 = [side * 0.745, 0.865, 0.815];
    const aBotInF: Vec3 = [side * 0.735, 0.865, 0.90];

    const aTopOutF: Vec3 = [side * 0.626, 1.374, 0.278];
    const aTopOutB: Vec3 = [side * 0.635, 1.38, 0.195];
    const aTopInB: Vec3 = [side * 0.57, 1.368, 0.205];
    const aTopInF: Vec3 = [side * 0.562, 1.362, 0.278];

    addBevelledPillar(
      side < 0 ? aBotOutF : aBotOutB,
      side < 0 ? aBotOutB : aBotOutF,
      side < 0 ? aBotInB : aBotInF,
      side < 0 ? aBotInF : aBotInB,
      side < 0 ? aTopOutF : aTopOutB,
      side < 0 ? aTopOutB : aTopOutF,
      side < 0 ? aTopInB : aTopInF,
      side < 0 ? aTopInF : aTopInB,
      white,
      [side * 0.015, 0.012, 0.016],
    );

    // Wide solid sculpted white C-pillar flush with roof rail & rear quarter shoulder
    const cBotOutF: Vec3 = [side * 0.82, 0.916, -1.21];
    const cBotOutB: Vec3 = [side * 0.822, 0.92, -1.585];
    const cBotInB: Vec3 = [side * 0.735, 0.92, -1.575];
    const cBotInF: Vec3 = [side * 0.745, 0.916, -1.22];

    const cTopOutF: Vec3 = [side * 0.644, 1.388, -0.74];
    const cTopOutB: Vec3 = [side * 0.628, 1.372, -0.955];
    const cTopInB: Vec3 = [side * 0.558, 1.36, -0.948];
    const cTopInF: Vec3 = [side * 0.578, 1.376, -0.75];

    addBevelledPillar(
      side < 0 ? cBotOutF : cBotOutB,
      side < 0 ? cBotOutB : cBotOutF,
      side < 0 ? cBotInB : cBotInF,
      side < 0 ? cBotInF : cBotInB,
      side < 0 ? cTopOutF : cTopOutB,
      side < 0 ? cTopOutB : cTopOutF,
      side < 0 ? cTopInB : cTopInF,
      side < 0 ? cTopInF : cTopInB,
      white,
      [side * 0.015, 0.012, -0.012],
    );

    // Smoothly curved side glass pane (16 cols x 5 bowed rows)
    const sideGlassBot = resample3D(
      [
        [side * 0.794, 0.892, 0.825],
        [side * 0.802, 0.905, 0.28],
        [side * 0.806, 0.916, -0.22],
        [side * 0.806, 0.924, -0.78],
        [side * 0.802, 0.93, -1.25],
      ],
      16,
    );
    const sideGlassTop = resample3D(
      [
        [side * 0.626, 1.356, 0.215],
        [side * 0.635, 1.374, 0.04],
        [side * 0.642, 1.384, -0.24],
        [side * 0.638, 1.378, -0.58],
        [side * 0.63, 1.366, -0.77],
      ],
      16,
    );
    mesh(body, curvedSheet(sideGlassBot, sideGlassTop, [side * 0.016, 0.012, 0], 5, side < 0), glass, 0, 0, 0);

    // Smooth exterior black rubber beltline window sill & upper door-frame seal
    const sillBot = sideGlassBot.map(([x, y, z]) => [x + side * 0.02, y - 0.012, z] as const);
    const sillTop = sideGlassBot.map(([x, y, z]) => [x + side * 0.018, y + 0.022, z] as const);
    mesh(body, quadStrip(sillTop, sillBot, side > 0), trim, 0, 0, 0);

    const sideSealTop = resample3D(
      [
        [side * 0.628, 1.358, 0.195],
        [side * 0.637, 1.375, 0.02],
        [side * 0.644, 1.384, -0.24],
        [side * 0.64, 1.378, -0.56],
        [side * 0.632, 1.368, -0.745],
      ],
      16,
    );
    const upperSealBot = sideSealTop.map(([x, y, z]) => [x + side * 0.013, y - 0.024, z] as const);
    const upperSealTop = sideSealTop.map(([x, y, z]) => [x + side * 0.008, y + 0.006, z] as const);
    mesh(body, quadStrip(upperSealTop, upperSealBot, side > 0), trim, 0, 0, 0);

    // Exterior slanted matte-black B-pillar (smooth 6-step bowed bevelled pillar, outward normals!)
    addBevelledPillar(
      side < 0 ? [side * 0.822, 0.896, -0.175] : [side * 0.822, 0.896, -0.275],
      side < 0 ? [side * 0.822, 0.896, -0.275] : [side * 0.822, 0.896, -0.175],
      side < 0 ? [side * 0.774, 0.896, -0.275] : [side * 0.774, 0.896, -0.175],
      side < 0 ? [side * 0.774, 0.896, -0.175] : [side * 0.774, 0.896, -0.275],
      side < 0 ? [side * 0.652, 1.38, -0.21] : [side * 0.652, 1.38, -0.295],
      side < 0 ? [side * 0.652, 1.38, -0.295] : [side * 0.652, 1.38, -0.21],
      side < 0 ? [side * 0.604, 1.38, -0.295] : [side * 0.604, 1.38, -0.21],
      side < 0 ? [side * 0.604, 1.38, -0.21] : [side * 0.604, 1.38, -0.295],
      trim,
      [side * 0.018, 0.012, 0],
    );

    // Exterior thin black rear-door quarter glass divider bar extending cleanly all the way to the roof rail
    const qBot: Vec3[] = [
      [side * 0.82, 0.918, -0.895],
      [side * 0.82, 0.918, -0.922],
    ];
    const qTop: Vec3[] = [
      [side * 0.65, 1.366, -0.768],
      [side * 0.65, 1.366, -0.794],
    ];
    mesh(body, curvedSheet(qBot, qTop, [side * 0.018, 0.012, 0], 6, side > 0), trim, 0, 0, 0);
  }

  // Smooth Curved Front Windshield (16 cols x 5 bowed rows) + Crisp Perimeter Seal
  const windBot = resample3D(
    [
      [-0.755, 0.88, 0.862],
      [-0.42, 0.896, 0.908],
      [0.0, 0.902, 0.924],
      [0.42, 0.896, 0.908],
      [0.755, 0.88, 0.862],
    ],
    16,
  );
  const windTop = resample3D(
    [
      [-0.568, 1.364, 0.258],
      [-0.31, 1.386, 0.292],
      [0.0, 1.394, 0.302],
      [0.31, 1.386, 0.292],
      [0.568, 1.364, 0.258],
    ],
    16,
  );
  mesh(body, curvedSheet(windBot, windTop, [0, 0.015, 0.02], 5, false), glass, 0, 0, 0);

  mesh(
    body,
    quadStrip(
      windTop.map(([x, y, z]) => [x, y + 0.008, z - 0.01] as const),
      windTop.map(([x, y, z]) => [x, y - 0.02, z + 0.02] as const),
    ),
    trim,
    0,
    0,
    0,
  );
  mesh(
    body,
    quadStrip(
      windBot.map(([x, y, z]) => [x, y + 0.02, z - 0.006] as const),
      windBot.map(([x, y, z]) => [x, y - 0.012, z + 0.048] as const),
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

  // Smooth Curved Rear Window (16 cols x 5 bowed rows) + Crisp Perimeter Seal
  const rearWinBot = resample3D(
    [
      [-0.745, 0.932, -1.545],
      [-0.42, 0.946, -1.585],
      [0.0, 0.952, -1.595],
      [0.42, 0.946, -1.585],
      [0.745, 0.932, -1.545],
    ],
    16,
  );
  const rearWinTop = resample3D(
    [
      [-0.568, 1.366, -0.942],
      [-0.31, 1.386, -0.968],
      [0.0, 1.394, -0.976],
      [0.31, 1.386, -0.968],
      [0.568, 1.366, -0.942],
    ],
    16,
  );
  mesh(body, curvedSheet(rearWinBot, rearWinTop, [0, 0.014, -0.016], 5, true), glass, 0, 0, 0);

  mesh(
    body,
    quadStrip(
      rearWinTop.map(([x, y, z]) => [x, y + 0.004, z + 0.01] as const),
      rearWinTop.map(([x, y, z]) => [x, y - 0.02, z - 0.02] as const),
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
      rearWinBot.map(([x, y, z]) => [x, y + 0.018, z + 0.006] as const),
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
  const antenna = cylinder(body, trim, 0.005, 0.25, 0, 1.492, 0.112, 0.003, 12);
  antenna.rotation.x = -0.78;

  // Clean Dark Cabin Interior
  panel(darkInner, 1.38, 0.12, 2.15, 0, 0.86, -0.36, 0.02);
  panel(darkInner, 1.3, 0.14, 0.34, 0, 0.915, 0.48, 0.04);
  panel(trim, 0.4, 0.065, 0.14, 0.35, 0.995, 0.44, 0.02);
  const steeringWheel = new THREE.TorusGeometry(0.135, 0.016, 12, 28);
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
  // 7. SIDE DETAILS: RUB STRIP, SMOOTH TEARDROP MIRRORS, HANDLES & CONFORMED SEAMS
  // ---------------------------------------------------------------------------
  for (const side of [-1, 1]) {
    const x = side * 0.858;
    // Continuous matte-black protective side rub strip spanning cleanly from front arch to rear arch
    panel(trim, 0.034, 0.064, 1.94, x + side * 0.005, 0.495, 0.0, 0.012);

    // Small amber front-fender turn-signal repeater
    panel(amber, 0.018, 0.026, 0.062, side * 0.856, 0.652, 0.95, 0.008);

    // Subtle flush body-colored Pars door handles conformed to exact side curvature
    for (const hz of [-0.04, -0.82]) {
      const hx = sideXAt(0.785, hz);
      panel(seam, 0.01, 0.036, 0.138, side * (hx + 0.001), 0.785, hz, 0.005);
      panel(white, 0.022, 0.025, 0.13, side * (hx + 0.007), 0.787, hz, 0.009);
    }

    // Delicate vertical door shut-lines conformed cleanly to the exact curved side flank
    for (const sz of [0.835, -0.195, -1.02]) {
      const yPts = [0.25, 0.45, 0.672, 0.71, 0.75, 0.79, 0.83, 0.865, 0.89];
      const frontEdge: Vec3[] = yPts.map(y => [side * (sideXAt(y, sz) + 0.004), y, sz + 0.0035] as const);
      const backEdge: Vec3[] = yPts.map(y => [side * (sideXAt(y, sz) + 0.004), y, sz - 0.0035] as const);
      mesh(body, quadStrip(frontEdge, backEdge, side < 0), seam, 0, 0, 0);
    }

    // Smooth aerodynamic lofted teardrop side mirrors on black sail-panels
    panel(trim, 0.04, 0.082, 0.11, side * 0.812, 0.935, 0.69, 0.014);
    const mirrorStem = panel(trim, 0.072, 0.032, 0.046, side * 0.86, 0.938, 0.665, 0.012);
    mirrorStem.rotation.y = side * -0.18;

    const mirrorRings: Vec3[][] = [];
    const mSegs = 16;
    const mSlices = 8;
    for (let s = 0; s <= mSlices; s++) {
      const u = s / mSlices; // 0 = inner base, 1 = outer tip
      const rx = 0.008 + Math.sin(Math.pow(u, 0.72) * Math.PI) * 0.046;
      const ry = 0.008 + Math.sin(Math.pow(u, 0.68) * Math.PI) * 0.044;
      const cx = (u - 0.5) * 0.16;
      const cz = Math.sin(u * Math.PI) * 0.012;
      const ring: Vec3[] = [];
      for (let a = 0; a < mSegs; a++) {
        const ang = (a / mSegs) * Math.PI * 2;
        ring.push([cx, Math.sin(ang) * ry, cz + Math.cos(ang) * rx]);
      }
      mirrorRings.push(ring);
    }
    const mirrorCap = mesh(body, loft(mirrorRings, true, true, true), white, side * 0.935, 0.954, 0.65);
    mirrorCap.rotation.y = side * -0.18;
    const mirrorGlass = panel(darkInner, 0.12, 0.064, 0.014, side * 0.932, 0.954, 0.608, 0.008);
    mirrorGlass.rotation.y = side * -0.18;
  }

  // Fuel filler flap outline on right rear quarter (-X side) conformed cleanly to upper side
  const fuelTopX = sideXAt(0.84, -1.48);
  const fuelMidX = sideXAt(0.785, -1.48);
  const fuelBotX = sideXAt(0.72, -1.48);
  const fuelTilt = Math.atan2(fuelBotX - fuelTopX, 0.12);
  const fuelBorder = panel(seam, 0.008, 0.15, 0.16, -(fuelMidX + 0.001), 0.785, -1.48, 0.002);
  fuelBorder.rotation.z = -fuelTilt;
  const fuelLid = panel(white, 0.012, 0.138, 0.148, -(fuelMidX + 0.003), 0.785, -1.48, 0.005);
  fuelLid.rotation.z = -fuelTilt;

  batch(body);

  // ---------------------------------------------------------------------------
  // 7B. SHIFT (NITRO) SUPERSONIC AFTERBURNER FLAME, SHOCK RINGS & BUMPER GLOW
  // ---------------------------------------------------------------------------
  // Sculpted axisymmetric nozzle-to-tip plasma jet shell (v = 0 at exhaust mouth, v = 1 at tip).
  function createFlameGeometry(maxRadius: number, length: number, radialSegs = 28, axialSegs = 32) {
    const pts: THREE.Vector2[] = [];
    for (let i = 0; i <= axialSegs; i++) {
      const v = i / axialSegs;
      const profile = Math.pow(Math.sin(Math.pow(v, 0.48) * Math.PI), 0.9);
      const r = Math.max(0.0015, maxRadius * (0.24 * Math.pow(1 - v, 2.2) + 0.86 * profile));
      pts.push(new THREE.Vector2(r, v * length));
    }
    const geo = new THREE.LatheGeometry(pts, radialSegs);
    geo.rotateX(-Math.PI / 2);
    return geo;
  }

  const nitroUniforms = {
    uTime: { value: 0 },
    uPower: { value: 0 },
    uFlash: { value: 0 },
    uSway: { value: 0 },
  };

  // Multi-layered plasma shader: outer cobalt-violet turbulent sheath + crisp inner Mach shock diamonds.
  function createFlameMaterial(isCore: boolean) {
    return new THREE.ShaderMaterial({
      transparent: true,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
      side: THREE.DoubleSide,
      toneMapped: false,
      uniforms: {
        ...nitroUniforms,
        uIsCore: { value: isCore ? 1.0 : 0.0 },
      },
      vertexShader: `
        uniform float uTime;
        uniform float uPower;
        uniform float uSway;
        uniform float uIsCore;
        varying vec2 vUv;
        varying vec3 vNormalDir;
        varying vec3 vViewDir;

        void main() {
          vUv = uv;
          float axial = uv.y;
          vec3 pos = position;

          // Supersonic Mach standing waves + high-velocity plasma tongue turbulence
          float waveA = sin(axial * 22.0 - uTime * 56.0 + uv.x * 6.28318);
          float waveB = cos(axial * 39.0 - uTime * 82.0 - uv.x * 12.56636);
          float shock = 1.0 + 0.16 * sin(axial * 26.0 - 0.8) * smoothstep(0.04, 0.2, axial) * (1.0 - axial);
          float flutter = (waveA * 0.095 + waveB * 0.05) * smoothstep(0.06, 0.5, axial) * (1.0 - uIsCore * 0.45);

          pos.xy *= shock + flutter;
          pos.x += uSway * axial * axial * 0.32;
          pos.y += (waveA * 0.016 + waveB * 0.012) * axial * (1.0 - uIsCore * 0.5);

          vec4 mvPos = modelViewMatrix * vec4(pos, 1.0);
          vNormalDir = normalize(normalMatrix * normal);
          vViewDir = normalize(-mvPos.xyz);
          gl_Position = projectionMatrix * mvPos;
        }
      `,
      fragmentShader: `
        uniform float uTime;
        uniform float uPower;
        uniform float uFlash;
        uniform float uIsCore;
        varying vec2 vUv;
        varying vec3 vNormalDir;
        varying vec3 vViewDir;

        float hash(vec2 p) {
          return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453);
        }

        float noise(vec2 p) {
          vec2 i = floor(p);
          vec2 f = fract(p);
          f = f * f * (3.0 - 2.0 * f);
          return mix(
            mix(hash(i), hash(i + vec2(1.0, 0.0)), f.x),
            mix(hash(i + vec2(0.0, 1.0)), hash(i + vec2(1.0, 1.0)), f.x),
            f.y
          );
        }

        void main() {
          float axial = vUv.y;
          float angle = vUv.x * 6.28318;

          // Soft volumetric Fresnel falloff so outer shell glows richly without washing out the core
          float ndv = abs(dot(normalize(vNormalDir), normalize(vViewDir)));
          float edgeFade = pow(clamp(ndv, 0.0, 1.0), mix(1.9, 1.15, uIsCore));

          // Fast streaky plasma filaments flowing backward
          float n1 = noise(vec2(angle * 2.6, axial * 6.5 - uTime * 24.0));
          float n2 = noise(vec2(angle * 5.4 + 2.7, axial * 15.0 - uTime * 42.0));
          float plasma = n1 * 0.62 + n2 * 0.38;

          // Distinct standing supersonic Mach shock diamonds (4 crisp glowing pressure nodes)
          float dPhase = axial * 26.0 - 1.35;
          float diamonds = pow(max(0.0, cos(dPhase)), 7.5) * smoothstep(0.04, 0.14, axial) * (1.0 - smoothstep(0.58, 0.94, axial));

          // Organic flickering flame tongues at the tapering tail
          float tipCutoff = clamp(1.0 - axial + (plasma - 0.45) * 0.34, 0.0, 1.0);
          float axialFade = smoothstep(0.0, 0.055, axial) * pow(tipCutoff, mix(1.55, 1.32, uIsCore));

          // High-contrast color hierarchy: deep sapphire/violet outer sheath vs razor-crisp white-cyan Mach core
          vec3 whiteHot = vec3(0.96, 0.99, 1.0);
          vec3 amberIgnition = vec3(1.0, 0.54, 0.12);
          vec3 electricCyan = vec3(0.04, 0.76, 1.0);
          vec3 deepCobalt = vec3(0.03, 0.24, 0.98);
          vec3 royalViolet = vec3(0.48, 0.08, 0.98);

          vec3 col;
          if (uIsCore > 0.5) {
            col = mix(whiteHot, electricCyan, smoothstep(0.08, 0.48, axial));
            col = mix(col, deepCobalt, smoothstep(0.48, 0.95, axial));
            col = mix(col, whiteHot, diamonds * 0.95);
          } else {
            col = mix(electricCyan, deepCobalt, smoothstep(0.06, 0.48, axial));
            col = mix(col, royalViolet, smoothstep(0.44, 0.95, axial));
            // Subtle incandescent inner-collar warmth right at the tailpipe lip
            col = mix(col, amberIgnition, (1.0 - smoothstep(0.0, 0.13, axial)) * 0.38);
            col = mix(col, electricCyan * 1.25, diamonds * 0.72);
          }

          // Explosive warm golden-white flash on initial Shift ignition
          col = mix(col, amberIgnition, uFlash * (1.0 - axial * 0.55) * mix(0.72, 0.45, uIsCore));

          float flicker = 0.86 + 0.14 * sin(uTime * 64.0 + axial * 11.0);
          float baseAlpha = mix(0.52, 0.84, uIsCore);
          float alpha = axialFade * edgeFade * (0.5 + 0.55 * plasma + diamonds * 0.85) * uPower * flicker * baseAlpha;

          gl_FragColor = vec4(col * (1.0 + diamonds * 0.65 + uFlash * 0.35), clamp(alpha, 0.0, 1.0));
        }
      `,
    });
  }

  const nitroRig = new THREE.Group();
  nitroRig.position.set(0.56, 0.228, -2.255);
  nitroRig.visible = false;
  body.add(nitroRig);

  const outerFlame = new THREE.Mesh(createFlameGeometry(0.17, 2.12), createFlameMaterial(false));
  const innerFlame = new THREE.Mesh(createFlameGeometry(0.054, 1.28), createFlameMaterial(true));
  nitroRig.add(outerFlame, innerFlame);

  // Crisp glowing exhaust-lip collar (tight halo so it frames the chrome tailpipe without blowing out white)
  const nozzleGlowMat = new THREE.ShaderMaterial({
    transparent: true,
    depthWrite: false,
    blending: THREE.AdditiveBlending,
    side: THREE.DoubleSide,
    toneMapped: false,
    uniforms: {
      uPower: nitroUniforms.uPower,
      uFlash: nitroUniforms.uFlash,
      uTime: nitroUniforms.uTime,
    },
    vertexShader: `
      varying vec2 vUv;
      void main() {
        vUv = uv;
        gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
      }
    `,
    fragmentShader: `
      uniform float uPower;
      uniform float uFlash;
      uniform float uTime;
      varying vec2 vUv;
      void main() {
        float d = length(vUv - 0.5) * 2.0;
        float core = exp(-d * d * 13.0);
        float ring = exp(-pow((d - 0.36) * 5.0, 2.0)) * 0.48;
        vec3 col = mix(vec3(0.06, 0.58, 1.0), vec3(0.96, 0.99, 1.0), core);
        col = mix(col, vec3(1.0, 0.6, 0.16), uFlash * 0.58);
        float pulse = 0.88 + 0.12 * sin(uTime * 58.0);
        gl_FragColor = vec4(col, (core * 0.66 + ring * 0.42) * uPower * pulse);
      }
    `,
  });
  const nozzleFlare = new THREE.Mesh(new THREE.PlaneGeometry(0.26, 0.26), nozzleGlowMat);
  nozzleFlare.position.set(0, 0, -0.015);
  nitroRig.add(nozzleFlare);

  // Volumetric 3D Fresnel-softened supersonic shock rings (soft from ALL angles including side profile!)
  const ringGeo = new THREE.TorusGeometry(0.08, 0.022, 12, 28);
  const shockRings = [0, 1, 2].map(idx => {
    const mat = new THREE.ShaderMaterial({
      transparent: true,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
      toneMapped: false,
      uniforms: {
        uAlpha: { value: 0 },
        uFlash: nitroUniforms.uFlash,
      },
      vertexShader: `
        varying vec3 vNormalDir;
        varying vec3 vViewDir;
        void main() {
          vec4 mv = modelViewMatrix * vec4(position, 1.0);
          vNormalDir = normalize(normalMatrix * normal);
          vViewDir = normalize(-mv.xyz);
          gl_Position = projectionMatrix * mv;
        }
      `,
      fragmentShader: `
        uniform float uAlpha;
        uniform float uFlash;
        varying vec3 vNormalDir;
        varying vec3 vViewDir;
        void main() {
          float ndv = abs(dot(normalize(vNormalDir), normalize(vViewDir)));
          float soft = pow(clamp(ndv, 0.0, 1.0), 1.85);
          vec3 col = mix(vec3(0.08, 0.66, 1.0), vec3(0.5, 0.18, 1.0), 0.36);
          col = mix(col, vec3(1.0, 0.68, 0.24), uFlash * 0.48);
          gl_FragColor = vec4(col, soft * uAlpha);
        }
      `,
    });
    const ringMesh = new THREE.Mesh(ringGeo, mat);
    nitroRig.add(ringMesh);
    return { mesh: ringMesh, mat, phaseOffset: idx / 3 };
  });

  // Real dynamic point light behind the exhaust so the white rear bumper & chrome catch cyan bounce!
  const nitroLight = new THREE.PointLight('#22b4ff', 0, 4.4, 2);
  nitroLight.position.set(0.56, 0.26, -2.62);
  body.add(nitroLight);

  // Soft ground-projected cyan-blue-violet afterburner light pool (strict zero-at-boundary elliptical mask!)
  const groundGlowMat = new THREE.ShaderMaterial({
    transparent: true,
    depthWrite: false,
    blending: THREE.AdditiveBlending,
    toneMapped: false,
    uniforms: {
      uPower: nitroUniforms.uPower,
      uFlash: nitroUniforms.uFlash,
      uTime: nitroUniforms.uTime,
      uHeightFade: { value: 1.0 },
    },
    vertexShader: `
      varying vec2 vUv;
      void main() {
        vUv = uv;
        gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
      }
    `,
    fragmentShader: `
      uniform float uPower;
      uniform float uFlash;
      uniform float uTime;
      uniform float uHeightFade;
      varying vec2 vUv;
      void main() {
        // Strict radial window hits exact 0.0 before any quad edge so zero rectangular border can ever appear
        float edgeMask = smoothstep(1.0, 0.18, length((vUv - 0.5) * 2.0));
        vec2 p = vec2((vUv.x - 0.5) * 2.4, (vUv.y - 0.68) * 1.75);
        float d = length(p);
        float pool = exp(-d * d * 2.8) * edgeMask;
        float hotspot = exp(-dot(p * vec2(2.3, 2.5), p * vec2(2.3, 2.5)) * 4.5) * edgeMask;
        vec3 col = mix(vec3(0.24, 0.16, 1.0), vec3(0.06, 0.78, 1.0), smoothstep(0.0, 0.8, pool + hotspot));
        col = mix(col, vec3(1.0, 0.62, 0.18), uFlash * hotspot * 0.68);
        float flicker = 0.86 + 0.14 * sin(uTime * 48.0);
        float alpha = (pool * 0.44 + hotspot * 0.26) * uPower * uHeightFade * flicker;
        gl_FragColor = vec4(col, alpha);
      }
    `,
  });
  const groundGlow = new THREE.Mesh(new THREE.PlaneGeometry(2.4, 3.8), groundGlowMat);
  groundGlow.rotation.x = -Math.PI / 2;
  groundGlow.position.set(0.56, 0.032, -3.28);
  groundGlow.visible = false;
  root.add(groundGlow);

  let nitroLevel = 0;
  let ignitionFlash = 0;
  let wasBoosting = false;
  let nitroTime = 0;

  // ---------------------------------------------------------------------------
  // 8. GROUND CONTACT SHADOW
  // ---------------------------------------------------------------------------
  const contact = new THREE.Mesh(
    new THREE.CircleGeometry(1, 48),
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
  // 9. SILKY ROUNDED TIRES & AUTHENTIC PEUGEOT PARS 8-SLOT SILVER WHEELS
  // ---------------------------------------------------------------------------
  const tireHalfW = 0.108;
  const rimR = 0.212;
  const tireProfilePoints = [
    new THREE.Vector2(rimR - 0.008, -tireHalfW * 0.9),
    new THREE.Vector2(rimR + 0.012, -tireHalfW * 0.98),
    new THREE.Vector2(rimR + 0.042, -tireHalfW * 1.03),
    new THREE.Vector2(tire - 0.036, -tireHalfW * 1.02),
    new THREE.Vector2(tire - 0.014, -tireHalfW * 0.94),
    new THREE.Vector2(tire - 0.003, -tireHalfW * 0.8),
    new THREE.Vector2(tire, -tireHalfW * 0.62),
    new THREE.Vector2(tire, tireHalfW * 0.62),
    new THREE.Vector2(tire - 0.003, tireHalfW * 0.8),
    new THREE.Vector2(tire - 0.014, tireHalfW * 0.94),
    new THREE.Vector2(tire - 0.036, tireHalfW * 1.02),
    new THREE.Vector2(rimR + 0.042, tireHalfW * 1.03),
    new THREE.Vector2(rimR + 0.012, tireHalfW * 0.98),
    new THREE.Vector2(rimR - 0.008, tireHalfW * 0.9),
  ];
  const tireGeo = new THREE.LatheGeometry(tireProfilePoints, 44);
  tireGeo.rotateZ(Math.PI / 2);

  const rimProfilePoints = [
    new THREE.Vector2(0.001, -tireHalfW * 0.84),
    new THREE.Vector2(rimR, -tireHalfW * 0.84),
    new THREE.Vector2(rimR, tireHalfW * 0.96),
    new THREE.Vector2(rimR - 0.006, tireHalfW * 0.99),
    new THREE.Vector2(rimR - 0.016, tireHalfW * 0.93),
    new THREE.Vector2(rimR - 0.028, tireHalfW * 0.87),
    new THREE.Vector2(0.115, tireHalfW * 0.85),
    new THREE.Vector2(0.088, tireHalfW * 0.91),
    new THREE.Vector2(0.068, tireHalfW * 0.96),
    new THREE.Vector2(0.001, tireHalfW * 0.96),
  ];
  const baseRimGeo = new THREE.LatheGeometry(rimProfilePoints, 44);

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
          0.02,
          0.01,
          side * (tireHalfW * 0.89),
          0.148 * Math.sin(a),
          0.148 * Math.cos(a),
          0.02,
          16,
        );
        slot.rotation.z = Math.PI / 2;
        slot.rotation.x = a;
        slot.scale.set(1, 1, 1.28);
      }

      // Smooth silver central hub cap with subtle metallic center ring
      const hub = cylinder(wheel, rimSilver, 0.068, 0.014, side * (tireHalfW * 0.96), 0, 0, 0.06, 28);
      hub.rotation.z = Math.PI / 2;
      const centerRing = cylinder(wheel, seam, 0.024, 0.016, side * (tireHalfW * 0.97), 0, 0, 0.024, 24);
      centerRing.rotation.z = Math.PI / 2;
      const centerCap = cylinder(wheel, rimSilver, 0.018, 0.018, side * (tireHalfW * 0.975), 0, 0, 0.018, 20);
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

      // Update Shift (nitro) afterburner flame & ground light pool
      if (pose.boosting && !wasBoosting) ignitionFlash = 1;
      wasBoosting = pose.boosting;
      const ramp = pose.boosting ? 18 : 9;
      nitroLevel += ((pose.boosting ? 1 : 0) - nitroLevel) * (dt > 0 ? 1 - Math.exp(-dt * ramp) : 1);
      if (nitroLevel < 0.004 && !pose.boosting) nitroLevel = 0;
      ignitionFlash *= dt > 0 ? Math.exp(-dt * 9.5) : 0;
      nitroTime += reduced ? dt * 0.25 : dt;

      const showNitro = nitroLevel > 0.004;
      nitroRig.visible = showNitro;
      groundGlow.visible = showNitro;
      nitroLight.intensity = showNitro
        ? (2.4 + ignitionFlash * 2.2 + (reduced ? 0 : Math.sin(nitroTime * 54) * 0.35)) * nitroLevel
        : 0;
      if (showNitro) {
        nitroLight.color.setHex(ignitionFlash > 0.35 ? 0x8ce8ff : 0x1ea8ff);
        nitroUniforms.uTime.value = nitroTime;
        nitroUniforms.uPower.value = nitroLevel;
        nitroUniforms.uFlash.value = reduced ? 0 : ignitionFlash;
        nitroUniforms.uSway.value = reduced ? 0 : THREE.MathUtils.clamp(pose.steer * 0.75 + pose.lateral * 0.08, -1, 1);

        const speedFactor = Math.min(1, Math.abs(pose.speed) / 22);
        const jetLen = (0.72 + 0.68 * speedFactor + ignitionFlash * 0.25) * (0.45 + 0.55 * nitroLevel);
        const jetWidth = (0.86 + 0.24 * speedFactor + ignitionFlash * 0.16) * (0.5 + 0.5 * nitroLevel);
        outerFlame.scale.set(jetWidth, jetWidth, jetLen);
        innerFlame.scale.set(jetWidth * 0.92, jetWidth * 0.92, jetLen * 1.04);
        const flareScale = (0.78 + 0.28 * nitroLevel + ignitionFlash * 0.38) * (reduced ? 0.85 : 1);
        nozzleFlare.scale.setScalar(flareScale);

        // Animate expanding 3D supersonic shock rings pulsing smoothly down the jet
        for (const ring of shockRings) {
          const cycle = (nitroTime * 3.8 + ring.phaseOffset) % 1;
          const ringScale = 0.72 + cycle * 2.35;
          ring.mesh.position.set(
            nitroUniforms.uSway.value * cycle * cycle * 0.18,
            0,
            -0.08 - cycle * (0.85 + speedFactor * 0.72),
          );
          ring.mesh.scale.set(ringScale, ringScale, ringScale * 1.65);
          ring.mat.uniforms.uAlpha.value =
            reduced ? 0 : Math.sin(cycle * Math.PI) * (1 - cycle) * nitroLevel * (0.44 + ignitionFlash * 0.32);
        }

        groundGlow.position.y = 0.032 - pose.height;
        groundGlow.scale.set(0.85 + 0.25 * nitroLevel, 0.78 + 0.45 * speedFactor, 1);
        groundGlowMat.uniforms.uHeightFade.value = 1 / (1 + pose.height * 2.4);
      }

      for (const { pivot, wheel, end } of wheels) {
        pivot.rotation.y = end > 0 ? pose.steer * 0.48 : 0;
        wheel.rotation.x += (dt * pose.speed) / tire;
      }
    },
  };
}

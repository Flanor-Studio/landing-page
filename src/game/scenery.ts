import * as THREE from 'three';

export function createDust(scene: THREE.Scene) {
  const count = 80;
  const positions = new Float32Array(count * 3);
  const life = new Float32Array(count);
  const geometry = new THREE.BufferGeometry();
  const xyz = new THREE.BufferAttribute(positions, 3).setUsage(THREE.DynamicDrawUsage);
  const ages = new THREE.BufferAttribute(life, 1).setUsage(THREE.DynamicDrawUsage);
  geometry.setAttribute('position', xyz);
  geometry.setAttribute('aLife', ages);
  const material = new THREE.ShaderMaterial({
    depthWrite: false,
    transparent: true,
    uniforms: { dustColor: { value: new THREE.Color('#e8c18d') } },
    vertexShader: `
      attribute float aLife;
      varying float vLife;
      void main() {
        vLife = aLife;
        vec4 projected = modelViewMatrix * vec4(position, 1.0);
        gl_Position = projectionMatrix * projected;
        gl_PointSize = clamp((17.0 + (1.0 - aLife) * 39.0) / max(1.0, -projected.z), 2.0, 24.0);
      }
    `,
    fragmentShader: `
      uniform vec3 dustColor;
      varying float vLife;
      void main() {
        float radius = length(gl_PointCoord - 0.5);
        float opacity = (1.0 - smoothstep(0.06, 0.5, radius)) * vLife * 0.34;
        gl_FragColor = vec4(dustColor, opacity);
        #include <tonemapping_fragment>
        #include <colorspace_fragment>
      }
    `,
  });
  const dust = new THREE.Points(geometry, material);
  dust.frustumCulled = false;
  scene.add(dust);

  let cursor = 0;
  let accumulator = 0;

  return {
    reset() {
      life.fill(0);
      ages.needsUpdate = true;
      accumulator = 0;
    },
    update(dt: number, state: { x: number; z: number; heading: number; speed: number; braking: boolean; height: number }, active: boolean) {
      let dirty = false;
      for (let index = 0; index < count; index += 1) {
        if (life[index] <= 0) continue;
        life[index] = Math.max(0, life[index] - dt * .91);
        positions[index * 3 + 1] += dt * .53;
        positions[index * 3] -= dt * .19;
        dirty = true;
      }
      if (active && Math.abs(state.speed) > 2 && state.height < .12) {
        accumulator += dt * (11 + Math.abs(state.speed) * 1.8 + (state.braking ? 19 : 0));
        while (accumulator >= 1) {
          const offset = cursor * 3;
          const side = (cursor % 2 ? .76 : -.76) + (Math.random() - .5) * .36;
          const sine = Math.sin(state.heading);
          const cosine = Math.cos(state.heading);
          const behind = Math.sign(state.speed) * 2.05;
          positions[offset] = state.x - behind * sine + cosine * side;
          positions[offset + 1] = .15 + Math.random() * .13;
          positions[offset + 2] = state.z - behind * cosine - sine * side;
          life[cursor] = .6 + Math.random() * .4;
          cursor = (cursor + 1) % count;
          accumulator -= 1;
          dirty = true;
        }
      }
      if (dirty) {
        xyz.needsUpdate = true;
        ages.needsUpdate = true;
      }
    },
  };
}

// World-space Shift (nitro) trail: velocity-stretched hot sparks, wispy cobalt/violet vapor & twin slipstream ribbons.
export function createNitroTrail(scene: THREE.Scene) {
  // 1. Velocity-stretched 3D glowing spark streaks (true motion-blurred needles, zero round-dot artifacts!)
  const sparkCount = 96;
  const spPos = new Float32Array(sparkCount * 3);
  const spVel = new Float32Array(sparkCount * 3);
  const spLife = new Float32Array(sparkCount);
  const spMaxLife = new Float32Array(sparkCount);
  const spWarm = new Float32Array(sparkCount); // 0 = electric cyan-white, 1 = warm gold-amber ember

  // Each spark is a crossed pair of tapered quads (8 verts, 4 tris) so it reads cleanly from both side AND top-down views!
  const vertsPerSpark = 8;
  const streakPositions = new Float32Array(sparkCount * vertsPerSpark * 3);
  const streakUvs = new Float32Array(sparkCount * vertsPerSpark * 2);
  const streakLife = new Float32Array(sparkCount * vertsPerSpark);
  const streakWarm = new Float32Array(sparkCount * vertsPerSpark);
  const streakIndices: number[] = [];

  for (let i = 0; i < sparkCount; i++) {
    const vBase = i * vertsPerSpark;
    // Two crossed quads sharing the spark axis: quad 0 (horizontal wing) and quad 1 (vertical wing)
    for (let q = 0; q < 2; q++) {
      const b = vBase + q * 4;
      streakUvs[b * 2] = 0;
      streakUvs[b * 2 + 1] = 0;
      streakUvs[(b + 1) * 2] = 1;
      streakUvs[(b + 1) * 2 + 1] = 0;
      streakUvs[(b + 2) * 2] = 0;
      streakUvs[(b + 2) * 2 + 1] = 1;
      streakUvs[(b + 3) * 2] = 1;
      streakUvs[(b + 3) * 2 + 1] = 1;
      streakIndices.push(b, b + 2, b + 1, b + 1, b + 2, b + 3);
    }
  }

  const streakGeo = new THREE.BufferGeometry();
  const sPosAttr = new THREE.BufferAttribute(streakPositions, 3).setUsage(THREE.DynamicDrawUsage);
  const sLifeAttr = new THREE.BufferAttribute(streakLife, 1).setUsage(THREE.DynamicDrawUsage);
  const sWarmAttr = new THREE.BufferAttribute(streakWarm, 1).setUsage(THREE.DynamicDrawUsage);
  streakGeo.setAttribute('position', sPosAttr);
  streakGeo.setAttribute('uv', new THREE.BufferAttribute(streakUvs, 2));
  streakGeo.setAttribute('aLife', sLifeAttr);
  streakGeo.setAttribute('aWarm', sWarmAttr);
  streakGeo.setIndex(streakIndices);

  const streakMat = new THREE.ShaderMaterial({
    transparent: true,
    depthWrite: false,
    blending: THREE.AdditiveBlending,
    side: THREE.DoubleSide,
    toneMapped: false,
    vertexShader: `
      attribute float aLife;
      attribute float aWarm;
      varying vec2 vUv;
      varying float vLife;
      varying float vWarm;
      void main() {
        vUv = uv;
        vLife = aLife;
        vWarm = aWarm;
        gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
      }
    `,
    fragmentShader: `
      varying vec2 vUv;
      varying float vLife;
      varying float vWarm;
      void main() {
        if (vLife <= 0.001) discard;
        // vUv.y = 0 at bright leading tip, 1 at tapered glowing tail; vUv.x across width
        float cross = 1.0 - abs(vUv.x * 2.0 - 1.0);
        float radial = pow(clamp(cross, 0.0, 1.0), 1.6);
        float along = smoothstep(0.0, 0.15, vUv.y) * pow(1.0 - vUv.y, 1.45);
        float headHot = exp(-vUv.y * 5.0) * radial;

        vec3 cyanSpark = mix(vec3(0.08, 0.62, 1.0), vec3(0.95, 1.0, 1.0), headHot * 0.85 + 0.15);
        vec3 warmSpark = mix(vec3(1.0, 0.36, 0.06), vec3(1.0, 0.94, 0.68), headHot * 0.88 + 0.12);
        vec3 col = mix(cyanSpark, warmSpark, vWarm);

        float alpha = (radial * along * 0.95 + headHot * 0.55) * smoothstep(0.0, 0.18, vLife);
        gl_FragColor = vec4(col * 1.2, clamp(alpha, 0.0, 1.0));
      }
    `,
  });
  const sparkMesh = new THREE.Mesh(streakGeo, streakMat);
  sparkMesh.frustumCulled = false;
  scene.add(sparkMesh);

  // 2. Soft downstream cobalt-to-violet plasma vapor wisps (spawned past the flame tip so they never blob over the nozzle)
  const vaporCount = 64;
  const vPos = new Float32Array(vaporCount * 3);
  const vVel = new Float32Array(vaporCount * 3);
  const vLife = new Float32Array(vaporCount);
  const vMaxLife = new Float32Array(vaporCount);
  const vSize = new Float32Array(vaporCount);

  const vaporGeo = new THREE.BufferGeometry();
  const vPosAttr = new THREE.BufferAttribute(vPos, 3).setUsage(THREE.DynamicDrawUsage);
  const vLifeAttr = new THREE.BufferAttribute(vLife, 1).setUsage(THREE.DynamicDrawUsage);
  const vSizeAttr = new THREE.BufferAttribute(vSize, 1).setUsage(THREE.DynamicDrawUsage);
  vaporGeo.setAttribute('position', vPosAttr);
  vaporGeo.setAttribute('aLife', vLifeAttr);
  vaporGeo.setAttribute('aSize', vSizeAttr);

  const vaporMat = new THREE.ShaderMaterial({
    depthWrite: false,
    transparent: true,
    blending: THREE.AdditiveBlending,
    toneMapped: false,
    vertexShader: `
      attribute float aLife;
      attribute float aSize;
      varying float vLife;
      void main() {
        vLife = aLife;
        vec4 mv = modelViewMatrix * vec4(position, 1.0);
        gl_Position = projectionMatrix * mv;
        float projScale = projectionMatrix[1][1] * 300.0 / max(1.0, abs(projectionMatrix[3][3] > 0.5 ? 1.0 : -mv.z));
        float growth = 0.65 + (1.0 - aLife) * 1.6;
        gl_PointSize = aLife > 0.001 ? clamp(aSize * growth * projScale, 2.0, 44.0) : 0.0;
      }
    `,
    fragmentShader: `
      varying float vLife;
      void main() {
        if (vLife <= 0.001) discard;
        float r = length(gl_PointCoord - 0.5);
        if (r > 0.5) discard;
        // Ultra-soft Gaussian halo so vapor melts seamlessly into the air with zero hard dot edges
        float puff = exp(-r * r * 14.0) * smoothstep(0.5, 0.2, r);
        vec3 col = mix(vec3(0.38, 0.1, 0.96), vec3(0.06, 0.52, 1.0), smoothstep(0.0, 0.65, vLife));
        col = mix(col, vec3(0.28, 0.86, 1.0), smoothstep(0.65, 1.0, vLife));
        gl_FragColor = vec4(col, puff * vLife * 0.28);
      }
    `,
  });
  const vaporMesh = new THREE.Points(vaporGeo, vaporMat);
  vaporMesh.frustumCulled = false;
  scene.add(vaporMesh);

  // 3. Twin aerodynamic rear-corner slipstream ribbons (silky speed vortices curving smoothly through turns)
  const ribbonSegments = 28;
  const ribbonSides = [-1, 1] as const;
  const ribbonMat = new THREE.ShaderMaterial({
    transparent: true,
    depthWrite: false,
    blending: THREE.AdditiveBlending,
    side: THREE.DoubleSide,
    toneMapped: false,
    uniforms: {
      uOpacity: { value: 0 },
      uTime: { value: 0 },
    },
    vertexShader: `
      varying vec2 vUv;
      void main() {
        vUv = uv;
        gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
      }
    `,
    fragmentShader: `
      uniform float uOpacity;
      uniform float uTime;
      varying vec2 vUv;
      void main() {
        float cross = 1.0 - abs(vUv.x * 2.0 - 1.0);
        float edge = pow(clamp(cross, 0.0, 1.0), 1.65);
        // Gentle onset behind rear fenders, tapering smoothly to zero along the trailing vortex
        float along = smoothstep(0.0, 0.16, vUv.y) * pow(1.0 - vUv.y, 1.75);
        float shimmer = 0.78 + 0.22 * sin(vUv.y * 18.0 - uTime * 22.0);
        vec3 col = mix(vec3(0.42, 0.94, 1.0), vec3(0.18, 0.36, 1.0), smoothstep(0.05, 0.85, vUv.y));
        gl_FragColor = vec4(col, edge * along * shimmer * uOpacity * 0.56);
      }
    `,
  });

  const ribbons = ribbonSides.map(() => {
    const pos = new Float32Array((ribbonSegments + 1) * 2 * 3);
    const uvs = new Float32Array((ribbonSegments + 1) * 2 * 2);
    const idx: number[] = [];
    for (let i = 0; i <= ribbonSegments; i++) {
      const v = i / ribbonSegments;
      uvs[i * 4] = 0;
      uvs[i * 4 + 1] = v;
      uvs[i * 4 + 2] = 1;
      uvs[i * 4 + 3] = v;
      if (i < ribbonSegments) {
        const a = i * 2;
        const b = a + 1;
        const c = a + 2;
        const d = a + 3;
        idx.push(a, c, b, b, c, d);
      }
    }
    const geo = new THREE.BufferGeometry();
    const attr = new THREE.BufferAttribute(pos, 3).setUsage(THREE.DynamicDrawUsage);
    geo.setAttribute('position', attr);
    geo.setAttribute('uv', new THREE.BufferAttribute(uvs, 2));
    geo.setIndex(idx);
    const ribbonMesh = new THREE.Mesh(geo, ribbonMat);
    ribbonMesh.frustumCulled = false;
    ribbonMesh.visible = false;
    scene.add(ribbonMesh);
    return {
      mesh: ribbonMesh,
      attr,
      pos,
      history: Array.from({ length: ribbonSegments + 1 }, () => [0, 0, 0] as [number, number, number]),
      initialized: false,
    };
  });

  let sparkCursor = 0;
  let vaporCursor = 0;
  let sparkAcc = 0;
  let vaporAcc = 0;
  let ribbonOpacity = 0;
  let ribbonTimer = 0;
  let trailTime = 0;
  let wasBoosting = false;

  function worldPoint(
    state: { x: number; z: number; heading: number; height: number },
    lx: number,
    ly: number,
    lz: number,
  ): [number, number, number] {
    const sin = Math.sin(state.heading);
    const cos = Math.cos(state.heading);
    return [
      state.x + cos * lx + sin * lz,
      0.025 + state.height + ly,
      state.z - sin * lx + cos * lz,
    ];
  }

  function spawnSpark(
    state: { x: number; z: number; heading: number; speed: number; height: number },
    ignitionBurst: boolean,
  ) {
    const sin = Math.sin(state.heading);
    const cos = Math.cos(state.heading);
    const [ex, ey, ez] = worldPoint(state, 0.56 + (Math.random() - 0.5) * 0.08, 0.228 + (Math.random() - 0.5) * 0.05, -2.42 - Math.random() * 0.35);
    const jetSpeed = (ignitionBurst ? 14 : 11.5) + Math.random() * 9.5 + Math.abs(state.speed) * 0.18;
    const spread = ignitionBurst ? 2.4 : 1.75;
    const side = (Math.random() - 0.5) * spread;
    const up = (Math.random() - 0.34) * spread * 0.55 + 0.45;
    const i3 = sparkCursor * 3;
    spPos[i3] = ex;
    spPos[i3 + 1] = ey;
    spPos[i3 + 2] = ez;
    spVel[i3] = -sin * jetSpeed + cos * side + sin * state.speed * 0.32;
    spVel[i3 + 1] = up;
    spVel[i3 + 2] = -cos * jetSpeed - sin * side + cos * state.speed * 0.32;
    spLife[sparkCursor] = 1;
    spMaxLife[sparkCursor] = 0.22 + Math.random() * 0.24;
    spWarm[sparkCursor] = ignitionBurst ? (Math.random() > 0.35 ? 1 : 0) : (Math.random() > 0.78 ? 1 : 0);
    sparkCursor = (sparkCursor + 1) % sparkCount;
  }

  function spawnVapor(state: { x: number; z: number; heading: number; speed: number; height: number }) {
    const sin = Math.sin(state.heading);
    const cos = Math.cos(state.heading);
    // Spawn downstream past the inner core so vapor forms a wispy plasma wake rather than white dots at the mouth
    const [ex, ey, ez] = worldPoint(state, 0.56 + (Math.random() - 0.5) * 0.12, 0.22 + (Math.random() - 0.5) * 0.08, -2.95 - Math.random() * 0.45);
    const jetSpeed = 4.5 + Math.random() * 3.5;
    const side = (Math.random() - 0.5) * 0.9;
    const i3 = vaporCursor * 3;
    vPos[i3] = ex;
    vPos[i3 + 1] = ey;
    vPos[i3 + 2] = ez;
    vVel[i3] = -sin * jetSpeed + cos * side + sin * state.speed * 0.28;
    vVel[i3 + 1] = 0.35 + Math.random() * 0.35;
    vVel[i3 + 2] = -cos * jetSpeed - sin * side + cos * state.speed * 0.28;
    vLife[vaporCursor] = 1;
    vMaxLife[vaporCursor] = 0.36 + Math.random() * 0.28;
    vSize[vaporCursor] = 0.17 + Math.random() * 0.12;
    vaporCursor = (vaporCursor + 1) % vaporCount;
  }

  return {
    reset() {
      spLife.fill(0);
      streakLife.fill(0);
      sLifeAttr.needsUpdate = true;
      vLife.fill(0);
      vLifeAttr.needsUpdate = true;
      sparkAcc = 0;
      vaporAcc = 0;
      ribbonOpacity = 0;
      wasBoosting = false;
      for (const r of ribbons) {
        r.initialized = false;
        r.mesh.visible = false;
      }
    },
    update(
      dt: number,
      state: { x: number; z: number; heading: number; speed: number; lateral: number; height: number; boosting: boolean },
      active: boolean,
    ) {
      trailTime += dt;
      let sparkDirty = false;
      let vaporDirty = false;

      if (active && state.boosting) {
        if (!wasBoosting) {
          for (let b = 0; b < 20; b++) spawnSpark(state, true);
          for (let b = 0; b < 6; b++) spawnVapor(state);
          sparkDirty = true;
          vaporDirty = true;
        }
        sparkAcc += dt * (72 + Math.abs(state.speed) * 3.2);
        while (sparkAcc >= 1) {
          spawnSpark(state, false);
          sparkAcc -= 1;
          sparkDirty = true;
        }
        vaporAcc += dt * (36 + Math.abs(state.speed) * 1.4);
        while (vaporAcc >= 1) {
          spawnVapor(state);
          vaporAcc -= 1;
          vaporDirty = true;
        }
      }
      wasBoosting = active && state.boosting;

      // Integrate velocity-stretched 3D spark streaks
      for (let i = 0; i < sparkCount; i++) {
        const alive = spLife[i];
        const vBase = i * vertsPerSpark;
        if (alive <= 0) {
          if (streakLife[vBase] > 0) {
            for (let k = 0; k < vertsPerSpark; k++) streakLife[vBase + k] = 0;
            sparkDirty = true;
          }
          continue;
        }
        const nextLife = Math.max(0, alive - dt / (spMaxLife[i] || 0.28));
        spLife[i] = nextLife;
        const i3 = i * 3;
        const drag = Math.exp(-dt * 2.1);
        spVel[i3] *= drag;
        spVel[i3 + 1] = spVel[i3 + 1] * drag - dt * 6.2;
        spVel[i3 + 2] *= drag;
        spPos[i3] += spVel[i3] * dt;
        spPos[i3 + 1] += spVel[i3 + 1] * dt;
        // Subtle crisp bounce when hot sparks skim the asphalt!
        if (spPos[i3 + 1] < 0.04) {
          spPos[i3 + 1] = 0.04;
          spVel[i3 + 1] = Math.abs(spVel[i3 + 1]) * 0.42;
        }
        spPos[i3 + 2] += spVel[i3 + 2] * dt;

        const vx = spVel[i3];
        const vy = spVel[i3 + 1];
        const vz = spVel[i3 + 2];
        const speed = Math.hypot(vx, vy, vz) || 1;
        const dx = vx / speed;
        const dy = vy / speed;
        const dz = vz / speed;

        // Streak length proportional to velocity (true motion-blurred glowing needle!)
        const tailLen = Math.min(0.76, Math.max(0.2, speed * 0.036)) * (0.45 + 0.55 * nextLife);
        const halfW = (0.023 + 0.009 * spWarm[i]) * (0.45 + 0.55 * nextLife);

        // Two orthogonal axes perpendicular to velocity direction for crossed spark planes
        const hxLen = Math.hypot(dz, dx) || 1;
        const h1x = (-dz / hxLen) * halfW;
        const h1z = (dx / hxLen) * halfW;
        // Second perpendicular axis (vertical-ish)
        const h2x = (-dy * dx / hxLen) * halfW;
        const h2y = hxLen * halfW;
        const h2z = (-dy * dz / hxLen) * halfW;

        const px = spPos[i3];
        const py = spPos[i3 + 1];
        const pz = spPos[i3 + 2];
        const tx = px - dx * tailLen;
        const ty = Math.max(0.03, py - dy * tailLen);
        const tz = pz - dz * tailLen;

        // Quad 0 (horizontal wing)
        const writeQuad = (offset: number, wx: number, wy: number, wz: number) => {
          const b = offset * 3;
          streakPositions[b] = px - wx;
          streakPositions[b + 1] = py - wy;
          streakPositions[b + 2] = pz - wz;
          streakPositions[b + 3] = px + wx;
          streakPositions[b + 4] = py + wy;
          streakPositions[b + 5] = pz + wz;
          streakPositions[b + 6] = tx - wx * 0.25;
          streakPositions[b + 7] = ty - wy * 0.25;
          streakPositions[b + 8] = tz - wz * 0.25;
          streakPositions[b + 9] = tx + wx * 0.25;
          streakPositions[b + 10] = ty + wy * 0.25;
          streakPositions[b + 11] = tz + wz * 0.25;
        };
        writeQuad(vBase, h1x, 0, h1z);
        writeQuad(vBase + 4, h2x, h2y, h2z);
        for (let k = 0; k < vertsPerSpark; k++) {
          streakLife[vBase + k] = nextLife;
          streakWarm[vBase + k] = spWarm[i];
        }
        sparkDirty = true;
      }

      // Integrate downstream plasma vapor wisps
      for (let i = 0; i < vaporCount; i++) {
        if (vLife[i] <= 0) continue;
        vLife[i] = Math.max(0, vLife[i] - dt / (vMaxLife[i] || 0.4));
        const i3 = i * 3;
        const drag = Math.exp(-dt * 4.2);
        vVel[i3] *= drag;
        vVel[i3 + 1] = vVel[i3 + 1] * drag + dt * 0.75;
        vVel[i3 + 2] *= drag;
        vPos[i3] += vVel[i3] * dt;
        vPos[i3 + 1] = Math.max(0.05, vPos[i3 + 1] + vVel[i3 + 1] * dt);
        vPos[i3 + 2] += vVel[i3 + 2] * dt;
        vaporDirty = true;
      }

      if (sparkDirty) {
        sPosAttr.needsUpdate = true;
        sLifeAttr.needsUpdate = true;
        sWarmAttr.needsUpdate = true;
      }
      if (vaporDirty) {
        vPosAttr.needsUpdate = true;
        vLifeAttr.needsUpdate = true;
        vSizeAttr.needsUpdate = true;
      }

      // Update twin rear slipstream ribbons
      const sin = Math.sin(state.heading);
      const cos = Math.cos(state.heading);
      const wantRibbon = active && state.boosting && Math.abs(state.speed) > 4.5;
      ribbonOpacity +=
        ((wantRibbon ? Math.min(1, (Math.abs(state.speed) - 3.5) / 14) : 0) - ribbonOpacity) *
        (dt > 0 ? 1 - Math.exp(-dt * (wantRibbon ? 9 : 5)) : 1);
      if (ribbonOpacity < 0.01 && !wantRibbon) ribbonOpacity = 0;
      ribbonMat.uniforms.uOpacity.value = ribbonOpacity;
      ribbonMat.uniforms.uTime.value = trailTime;

      ribbonTimer += dt;
      const stepRibbon = ribbonTimer >= 1 / 60;
      if (stepRibbon) ribbonTimer %= 1 / 60;

      for (let s = 0; s < 2; s++) {
        const side = ribbonSides[s];
        const r = ribbons[s];
        const anchor = worldPoint(state, side * 0.79, 0.68, -2.24);
        if (!r.initialized || ribbonOpacity <= 0.01) {
          for (let i = 0; i <= ribbonSegments; i++) {
            r.history[i][0] = anchor[0] - sin * i * 0.04;
            r.history[i][1] = anchor[1];
            r.history[i][2] = anchor[2] - cos * i * 0.04;
          }
          r.initialized = true;
        } else if (stepRibbon) {
          for (let i = ribbonSegments; i >= 1; i--) {
            r.history[i][0] = r.history[i - 1][0];
            r.history[i][1] = r.history[i - 1][1];
            r.history[i][2] = r.history[i - 1][2];
          }
          r.history[0][0] = anchor[0];
          r.history[0][1] = anchor[1];
          r.history[0][2] = anchor[2];
        } else {
          r.history[0][0] = anchor[0];
          r.history[0][1] = anchor[1];
          r.history[0][2] = anchor[2];
        }

        r.mesh.visible = ribbonOpacity > 0.01;
        if (!r.mesh.visible) continue;

        for (let i = 0; i <= ribbonSegments; i++) {
          const t = i / ribbonSegments;
          const halfW = 0.042 * (1 - t * 0.65) + 0.01;
          const p = r.history[i];
          const prev = r.history[Math.max(0, i - 1)];
          const next = r.history[Math.min(ribbonSegments, i + 1)];
          let tx = prev[0] - next[0];
          let tz = prev[2] - next[2];
          const len = Math.hypot(tx, tz) || 1;
          tx /= len;
          tz /= len;
          const px = -tz * halfW;
          const pz = tx * halfW;
          const base = i * 6;
          r.pos[base] = p[0] - px;
          r.pos[base + 1] = p[1];
          r.pos[base + 2] = p[2] - pz;
          r.pos[base + 3] = p[0] + px;
          r.pos[base + 4] = p[1];
          r.pos[base + 5] = p[2] + pz;
        }
        r.attr.needsUpdate = true;
      }
    },
  };
}

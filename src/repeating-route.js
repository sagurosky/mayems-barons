// Reusable sections with continuous position, height and heading.
export function createRepeatingRoute({ THREE, scene, width, roadMat, edgeMat, stripeMat, grassMat }) {
  const start = 0, BOUNDARIES = [0, 600, 1300, 2000, 2700, 3500], CYCLE = 3500;
  function sectionAt(u) {
    for (let i = 0; i < BOUNDARIES.length - 2; i++) if (u < BOUNDARIES[i + 1]) return i;
    return BOUNDARIES.length - 2;
  }
  const clamp = THREE.MathUtils.clamp;
  function smooth(t) { return t * t * (3 - 2 * t); }
  const points = [];
  let x = 0, z = 0;
  for (let i = 0; i <= CYCLE; i++) {
    const section = sectionAt(i);
    const t = (i - BOUNDARIES[section]) / (BOUNDARIES[section + 1] - BOUNDARIES[section]);
    const hills = [12, -10, 8, 10, 9];
    // Five short, steep crests in the fourth section.
    const wave = section === 3 ? Math.sin(5 * Math.PI * t) ** 2 : Math.sin(Math.PI * t) ** 2;
    const y = 3 + hills[section] * wave;
    points.push(new THREE.Vector3(x, y, z));
    if (i < CYCLE) {
      const sectionMid = sectionAt(i);
      const u = (i + 0.5 - BOUNDARIES[sectionMid]) / (BOUNDARIES[sectionMid + 1] - BOUNDARIES[sectionMid]);
      const angles = [
        0.65 * Math.sin(2 * Math.PI * u),
        -0.58 * Math.sin(2 * Math.PI * u),
        0.48 * Math.sin(2 * Math.PI * u) + 0.1 * Math.sin(4 * Math.PI * u),
        0.35 * Math.sin(2 * Math.PI * u),
        1.35 * Math.tanh(2 * Math.sin(2 * Math.PI * u)) / Math.tanh(2),
      ];
      x += Math.sin(angles[sectionMid]); z -= Math.cos(angles[sectionMid]);
    }
  }
  const cycleShift = points[CYCLE].clone().sub(points[0]);
  cycleShift.y = 0;
  function canonical(u) {
    if (u < 0) return new THREE.Vector3(0, 3, -u);
    const i = Math.min(Math.floor(u), CYCLE - 1);
    return points[i].clone().lerp(points[i + 1], u - i);
  }
  function centerAt(s) {
    if (s < 0) return canonical(s);
    const cycle = Math.floor(s / CYCLE), u = s - cycle * CYCLE;
    return canonical(u).addScaledVector(cycleShift, cycle);
  }
  function rightAt(u) {
    const a = centerAt(u - 1), b = centerAt(u + 1);
    const d = b.sub(a);
    return new THREE.Vector3(-d.z, 0, d.x).normalize();
  }
  const cells = new Map(), cellSize = 32;
  for (let u = -120; u < CYCLE; u += 4) {
    const a = canonical(u), b = canonical(u + 4);
    const key = Math.floor(a.x / cellSize) + ',' + Math.floor(a.z / cellSize);
    if (!cells.has(key)) cells.set(key, []);
    cells.get(key).push({ a, b, u });
  }
  const active = new Map();
  const neighborhoods = new Map();
  function candidates(cx, cz, radius) {
    const key = radius + ':' + cx + ',' + cz;
    let result = neighborhoods.get(key);
    if (!result) {
      result = [];
      for (let ix = cx - radius; ix <= cx + radius; ix++) {
        for (let iz = cz - radius; iz <= cz + radius; iz++) {
          const cell = cells.get(ix + ',' + iz);
          if (cell) result.push(...cell);
        }
      }
      neighborhoods.set(key, result);
    }
    return result;
  }
  function closest(px, pz, cycles, radius) {
    let best = null, bestD = Infinity;
    for (const cycle of cycles) {
      const x = px - cycleShift.x * cycle, z = pz - cycleShift.z * cycle;
      const cx = Math.floor(x / cellSize), cz = Math.floor(z / cellSize);
      for (const { a, b, u } of candidates(cx, cz, radius)) {
        if (u < 0 && cycle !== 0) continue;
          const dx = b.x - a.x, dz = b.z - a.z;
          const t = clamp(((x - a.x) * dx + (z - a.z) * dz) / (dx * dx + dz * dz), 0, 1);
          const d = (x - a.x - t * dx) ** 2 + (z - a.z - t * dz) ** 2;
          if (d < bestD) {
            bestD = d;
            best = { distance: Math.sqrt(d), y: THREE.MathUtils.lerp(a.y, b.y, t),
              s: start + cycle * CYCLE + u + t * 4, cycle, u: u + t * 4 };
          }
      }
    }
    return best;
  }
  function nearest(px, pz) { return closest(px, pz, active.keys(), 2); }

  const material = color => new THREE.MeshStandardMaterial({ color, roughness: 0.9 });
  const terrainMat = new THREE.MeshStandardMaterial({ vertexColors: true, flatShading: true, roughness: 1 });
  const assets = {
    trunk: [new THREE.CylinderGeometry(0.22, 0.38, 1, 5), material('#604630')],
    crown: [new THREE.IcosahedronGeometry(1, 0), material('#426b39')],
    lightCrown: [new THREE.IcosahedronGeometry(1, 0), material('#66894a')],
    canopy: [new THREE.IcosahedronGeometry(1, 0), material('#527d40')],
    rock: [new THREE.DodecahedronGeometry(1, 0), material('#77796b')],
    wall: [new THREE.BoxGeometry(1, 1, 1), material('#c3a47d')],
    roof: [new THREE.ConeGeometry(1, 1, 4), material('#874b36')],
    door: [new THREE.BoxGeometry(1, 1, 1), material('#594331')],
    post: [new THREE.BoxGeometry(0.24, 1.3, 0.24), material('#d7d0b6')],
    top: [new THREE.BoxGeometry(0.25, 0.23, 0.25), material('#c74f3d')],
  };
  function groundY(x, z, road) {
    const d = road ? road.distance : 150;
    const hills = Math.sin(x * 0.025 + z * 0.012) * 8
      + Math.cos(z * 0.034 - x * 0.009) * 6 + Math.sin(x * 0.061 + z * 0.046) * 2.5;
    const mountains = -5 + hills + Math.max(0, Math.sin(x * 0.012 - z * 0.009)) * 23;
    const near = (road?.y ?? 0) - 0.55 + Math.sin(x * 0.18) * Math.cos(z * 0.15) * 0.12;
    const y = THREE.MathUtils.lerp(near, mountains, smooth(clamp((d - 13) / 52, 0, 1)));
    return THREE.MathUtils.lerp(y, -27, smooth(clamp((d - 115) / 25, 0, 1)));
  }
  // Sample a world-space grid, as the original landscape does. A grid avoids
  // folding the terrain around the tighter bends of section A.
  function makeTerrain(cycle) {
    const shift = cycleShift.clone().multiplyScalar(cycle);
    const bounds = new THREE.Box3();
    for (let u = 0; u <= CYCLE; u += 8) bounds.expandByPoint(canonical(u).add(shift));
    const step = 9, margin = 145;
    const x0 = Math.floor((bounds.min.x - margin) / step) * step;
    const z0 = Math.floor((bounds.min.z - margin) / step) * step;
    const nx = Math.ceil((bounds.max.x + margin - x0) / step);
    const nz = Math.ceil((bounds.max.z + margin - z0) / step);
    const neighbors = cycle === 0 ? [0, 1] : [cycle - 1, cycle, cycle + 1];
    const vertices = [], colors = [], indices = [];
    const low = new THREE.Color('#526b43'), high = new THREE.Color('#87915d');
    const lightLow = new THREE.Color('#78964b'), lightHigh = new THREE.Color('#a3ae68');
    for (let j = 0; j <= nz; j++) for (let i = 0; i <= nx; i++) {
      const x = x0 + i * step, z = z0 + j * step;
      const road = closest(x, z, neighbors, 5);
      const y = groundY(x, z, road);
      vertices.push(x, y, z);
      const u = road?.u || 0;
      const section = sectionAt(Math.max(0, u));
      const phase = Math.max(0, u) - BOUNDARIES[section];
      const green = smooth(clamp(Math.min(phase, BOUNDARIES[section + 1] - BOUNDARIES[section] - phase) / 30, 0, 1));
      const level = clamp((y + 12) / 42, 0, 1);
      const lows = ['#78964b', '#64864b', '#858e48', '#70854b', '#657c50'];
      const highs = ['#a3ae68', '#91a468', '#aaa064', '#9ba269', '#90a06b'];
      const tintLow = section === 0 ? lightLow : new THREE.Color(lows[section]);
      const tintHigh = section === 0 ? lightHigh : new THREE.Color(highs[section]);
      const color = low.clone().lerp(high, level).lerp(tintLow.clone().lerp(tintHigh, level), green);
      colors.push(color.r, color.g, color.b);
    }
    function triangle(a, b, c) {
      const x = (vertices[a * 3] + vertices[b * 3] + vertices[c * 3]) / 3;
      const z = (vertices[a * 3 + 2] + vertices[b * 3 + 2] + vertices[c * 3 + 2]) / 3;
      const road = closest(x, z, neighbors, 5);
      if (!road || road.cycle !== cycle || road.distance > 140) return;
      indices.push(a, b, c);
    }
    for (let j = 0; j < nz; j++) for (let i = 0; i < nx; i++) {
      const a = j * (nx + 1) + i, b = a + nx + 1;
      triangle(a, b, a + 1); triangle(b, b + 1, a + 1);
    }
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.Float32BufferAttribute(vertices, 3));
    geo.setAttribute('color', new THREE.Float32BufferAttribute(colors, 3));
    geo.setIndex(indices); geo.computeVertexNormals();
    const mesh = new THREE.Mesh(geo, terrainMat);
    mesh.receiveShadow = true;
    return mesh;
  }
  function makeSection(from, to) {
    const group = new THREE.Group();
    function surface(vertices, indices, mat, colors) {
      const geo = new THREE.BufferGeometry();
      geo.setAttribute('position', new THREE.Float32BufferAttribute(vertices, 3));
      if (colors) geo.setAttribute('color', new THREE.Float32BufferAttribute(colors, 3));
      geo.setIndex(indices); geo.computeVertexNormals();
      const mesh = new THREE.Mesh(geo, mat);
      mesh.receiveShadow = true; group.add(mesh);
    }
    function point(u, offset, lift = 0) {
      const p = canonical(u).addScaledVector(rightAt(u), offset);
      p.y += lift; return p;
    }
    function ribbon(a, b, w, offset, lift, mat, step, batch = null) {
      const v = [], ix = [], count = Math.ceil((b - a) / step);
      for (let i = 0; i <= count; i++) {
        const u = a + (b - a) * i / count;
        for (const side of [-1, 1]) {
          const p = point(u, offset + side * w / 2, lift);
          v.push(p.x, p.y, p.z);
        }
        if (i) { const k = i * 2; ix.push(k - 2, k - 1, k, k - 1, k + 1, k); }
      }
      if (batch) {
        const base = batch.vertices.length / 3;
        batch.vertices.push(...v);
        for (const index of ix) batch.indices.push(index + base);
      } else surface(v, ix, mat);
    }
    ribbon(from, to, width, 0, 0, roadMat, 1);
    for (const side of [-1, 1]) ribbon(from, to, 0.2, side * (width / 2 + 0.18), 0.02, edgeMat, 2);
    const dashes = { vertices: [], indices: [] };
    for (let u = from; u + 8 <= to; u += 18) ribbon(u, u + 8, 0.19, 0, 0.035, stripeMat, 2, dashes);
    if (dashes.vertices.length) surface(dashes.vertices, dashes.indices, stripeMat);
    let seed = 38719 + from * 13421;
    function random() { seed = (seed * 1664525 + 1013904223) >>> 0; return seed / 4294967296; }
    const batches = new Map(), dummy = new THREE.Object3D();
    function place(type, p, sx, sy, sz, rotation = 0) {
      dummy.position.copy(p); dummy.scale.set(sx, sy, sz); dummy.rotation.y = rotation; dummy.updateMatrix();
      if (!batches.has(type)) batches.set(type, []);
      batches.get(type).push(dummy.matrix.clone());
    }
    for (let u = from + 3; u < to; u += 5) {
      for (const side of [-1, 1]) for (let n = 0; n < 3; n++) {
        const offset = side * (18 + random() * 105);
        const p = point(u, offset);
        const road = closest(p.x, p.z, [0, 1], 5);
        if (!road || road.distance < 17) continue;
        p.y = groundY(p.x, p.z, road);
        if (random() < 0.72) {
          const h = 2.5 + random() * 4.5;
          place('trunk', p.clone().add(new THREE.Vector3(0, h * 0.25, 0)), 1, h * 0.5, 1);
          place(random() < 0.5 ? 'crown' : 'lightCrown', p.clone().add(new THREE.Vector3(0, h * 0.72, 0)),
            h * 0.42, h * 0.49, h * 0.42, random() * 6.28);
          if (h > 4.5) place('canopy', p.clone().add(new THREE.Vector3(h * 0.2, h * 0.68, 0)),
            h * 0.3, h * 0.3, h * 0.3, random() * 6.28);
        } else {
          const size = 0.5 + random() * 1.8;
          place('rock', p.clone().add(new THREE.Vector3(0, size * 0.24, 0)), size, size * 0.7, size * 0.8, random() * 6.28);
        }
      }
    }
    for (let u = from + 55; u < to - 20; u += 145) {
      const p = point(u, random() < 0.5 ? -30 : 30);
      p.y = groundY(p.x, p.z, closest(p.x, p.z, [0, 1], 5));
      place('wall', p.clone().add(new THREE.Vector3(0, 1.6, 0)), 5, 3.2, 4);
      place('roof', p.clone().add(new THREE.Vector3(0, 3.8, 0)), 4.3, 2, 3.7, Math.PI / 4);
      place('door', p.clone().add(new THREE.Vector3(0, 0.95, 2.02)), 0.9, 1.9, 0.12);
    }
    for (let u = from + 4; u < to; u += 24) for (const side of [-1, 1]) {
      place('post', point(u, side * (width / 2 + 1.5), 0.62), 1, 1, 1);
      place('top', point(u, side * (width / 2 + 1.5), 1.33), 1, 1, 1);
    }
    for (const [type, matrices] of batches) {
      const [geo, mat] = assets[type], mesh = new THREE.InstancedMesh(geo, mat, matrices.length);
      matrices.forEach((m, i) => mesh.setMatrixAt(i, m));
      if (type !== 'post' && type !== 'top') {
        mesh.userData.groundHeights = matrices.map(m => {
          const x = m.elements[12], z = m.elements[14];
          return groundY(x, z, closest(x, z, [0, 1], 5));
        });
      }
      mesh.instanceMatrix.needsUpdate = true; mesh.computeBoundingSphere(); group.add(mesh);
    }
    return group;
  }
  let templates, distantBase, approach;
  function update(distance) {
    if (!distantBase) {
      distantBase = new THREE.Mesh(new THREE.PlaneGeometry(9000, 9000), grassMat);
      distantBase.rotation.x = -Math.PI / 2;
      distantBase.position.y = -27.1;
      scene.add(distantBase);
    }
    if (distantBase) {
      const p = centerAt(distance);
      distantBase.position.x = p.x; distantBase.position.z = p.z;
    }
    const current = Math.floor((distance - start) / CYCLE);
    const first = Math.max(0, current - 1), last = current + 1;
    if (last < 0) return;
    if (!templates) {
      templates = BOUNDARIES.slice(0, -1).map((from, i) => makeSection(from, BOUNDARIES[i + 1]));
      approach = makeSection(-90, 0); scene.add(approach);
    }
    if (approach && distance > 300) {
      scene.remove(approach);
      approach.traverse(obj => { if (obj.isInstancedMesh) obj.dispose(); else if (obj.isMesh) obj.geometry.dispose(); });
      approach = null;
    }
    for (let cycle = first; cycle <= last; cycle++) {
      if (active.has(cycle)) continue;
      const group = new THREE.Group();
      for (const template of templates) group.add(template.clone(true));
      group.position.copy(cycleShift).multiplyScalar(cycle);
      const neighbors = cycle === 0 ? [0, 1] : [cycle - 1, cycle, cycle + 1];
      const matrix = new THREE.Matrix4();
      group.traverse(obj => {
        if (!obj.isInstancedMesh || !obj.userData.groundHeights) return;
        for (let i = 0; i < obj.count; i++) {
          obj.getMatrixAt(i, matrix);
          const x = matrix.elements[12] + group.position.x, z = matrix.elements[14] + group.position.z;
          matrix.elements[13] += groundY(x, z, closest(x, z, neighbors, 5)) - obj.userData.groundHeights[i];
          obj.setMatrixAt(i, matrix);
        }
        obj.instanceMatrix.needsUpdate = true;
        obj.computeBoundingSphere();
      });
      const terrain = makeTerrain(cycle);
      terrain.userData.ownedTerrain = true;
      // Terrain vertices are already in world space.
      const terrainGroup = new THREE.Group();
      terrainGroup.add(terrain);
      scene.add(terrainGroup);
      group.userData.terrainGroup = terrainGroup;
      scene.add(group); active.set(cycle, group);
    }
    for (const [cycle, group] of active) {
      if (cycle >= first && cycle <= last) continue;
      scene.remove(group);
      const terrainGroup = group.userData.terrainGroup;
      scene.remove(terrainGroup);
      terrainGroup.traverse(obj => { if (obj.userData.ownedTerrain) obj.geometry.dispose(); });
      group.traverse(obj => { if (obj.isInstancedMesh) obj.dispose(); });
      active.delete(cycle);
    }
  }
  function crestLaunch(previous, distance) {
    const cycle = Math.floor(distance / CYCLE);
    const base = cycle * CYCLE + BOUNDARIES[3];
    const spacing = (BOUNDARIES[4] - BOUNDARIES[3]) / 5;
    for (let i = 0; i < 5; i++) {
      const launch = base + (i + 0.5) * spacing - 8;
      if (previous < launch && distance >= launch) return true;
    }
    return false;
  }
  return { centerAt, nearest, update, groundY, crestLaunch, activeCycles: () => [...active.keys()],
    cycleLength: CYCLE, thirdStart: BOUNDARIES[2], fourthStart: BOUNDARIES[3], fifthStart: BOUNDARIES[4] };
}

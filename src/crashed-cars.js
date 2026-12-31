// The debris profile is shared by the visible ramp and the bike collision.
const OFFSET = 2.5, HALF_WIDTH = 1.45;
function smooth(a, b, x) {
  const t = Math.max(0, Math.min(1, (x - a) / (b - a)));
  return t * t * (3 - 2 * t);
}
function riseAt(s, car) {
  const u = s - car.start;
  if (u < 0 || u > car.run + car.lip) return 0;
  return u <= car.run ? car.rise * smooth(0, car.run, u)
    : car.rise * (1 - smooth(car.run, car.run + car.lip, u));
}
export function carSurfaceAt(s, lane, cars) {
  let y = 0;
  for (const car of cars) {
    const lateral = Math.abs(lane - car.side * OFFSET);
    y = Math.max(y, riseAt(s, car) * (1 - smooth(HALF_WIDTH * 0.76, HALF_WIDTH, lateral)));
  }
  return y;
}
export function carLaunchAt(previous, distance, lane, cars) {
  return cars.find(car => {
    const lip = car.start + car.run * 0.82;
    return previous < lip && distance >= lip && Math.abs(lane - car.side * OFFSET) < HALF_WIDTH;
  });
}

export function buildCrashedCar({ THREE, car, group, centerAt, rightAt, tangentAt, materials }) {
  function box(parent, w, h, d, mat, x, y, z) {
    const mesh = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), mat);
    mesh.position.set(x, y, z); mesh.castShadow = true; mesh.receiveShadow = true;
    parent.add(mesh);
  }
  // A low debris apron bridges the road to the overturned body.
  const v = [], ix = [], rows = 24, cols = 6;
  for (let i = 0; i <= rows; i++) {
    const s = car.start + (car.run + car.lip) * i / rows;
    for (let j = 0; j <= cols; j++) {
      const lane = car.side * OFFSET + (j / cols * 2 - 1) * HALF_WIDTH;
      const p = centerAt(s).addScaledVector(rightAt(s), lane);
      v.push(p.x, p.y + carSurfaceAt(s, lane, [car]) + 0.045, p.z);
      if (i && j) {
        const a = i * (cols + 1) + j, b = a - cols - 1;
        ix.push(a, b, a - 1, b, b - 1, a - 1);
      }
    }
  }
  const apronGeo = new THREE.BufferGeometry();
  apronGeo.setAttribute('position', new THREE.Float32BufferAttribute(v, 3));
  apronGeo.setIndex(ix); apronGeo.computeVertexNormals();
  const apron = new THREE.Mesh(apronGeo, materials.debris);
  apron.receiveShadow = true; group.add(apron);

  const s = car.start + car.run * 0.65;
  const p = centerAt(s).addScaledVector(rightAt(s), car.side * OFFSET);
  const dir = tangentAt(s);
  const body = new THREE.Group();
  body.rotation.order = 'YXZ';
  body.rotation.y = Math.atan2(-dir.x, -dir.z);
  body.rotation.x = Math.atan2(dir.y, Math.hypot(dir.x, dir.z)) + 0.16;
  body.rotation.z = Math.PI * 0.97;
  body.position.copy(p); body.position.y += 2.05;
  group.add(body);
  box(body, 1.9, 0.5, 4.2, materials.paint, 0, 0.72, 0);
  box(body, 1.55, 0.67, 1.95, materials.paint, 0, 1.22, 0.18);
  box(body, 1.42, 0.4, 0.06, materials.glass, 0, 1.28, -0.82);
  box(body, 1.42, 0.4, 0.06, materials.glass, 0, 1.28, 1.17);
  for (const side of [-1, 1]) {
    box(body, 0.04, 0.36, 1.55, materials.glass, side * 0.79, 1.29, 0.18);
    for (const z of [-1.35, 1.35]) {
      const wheel = new THREE.Mesh(new THREE.CylinderGeometry(0.34, 0.34, 0.23, 10), materials.tire);
      wheel.rotation.z = Math.PI / 2; wheel.position.set(side * 0.94, 0.39, z);
      wheel.castShadow = true; body.add(wheel);
      const hub = new THREE.Mesh(new THREE.CylinderGeometry(0.16, 0.16, 0.24, 8), materials.hub);
      hub.rotation.z = Math.PI / 2; hub.position.copy(wheel.position); body.add(hub);
    }
  }
  box(body, 1.65, 0.18, 0.12, materials.hub, 0, 0.65, -2.13);
  box(body, 1.65, 0.18, 0.12, materials.hub, 0, 0.65, 2.13);
}

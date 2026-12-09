// Pose-space cloth for the exported metre-scale, Y-up garment meshes.
// All positions are formed before skinning; depth and shadow passes see the same silhouette.
import * as THREE from 'three';

const ease = THREE.MathUtils.smoothstep;
const bell = (distance, width) => Math.exp(-0.5 * (distance / width) ** 2);

function addShapes(mesh, shapes) {
  const g = mesh.geometry.clone();
  const position = g.attributes.position;
  const rest = new THREE.Vector3(), offset = new THREE.Vector3();
  const work = g.clone();
  work.computeVertexNormals();
  const restNormals = work.attributes.normal.array.slice();
  g.morphTargetsRelative = true;
  g.morphAttributes.position = [];
  g.morphAttributes.normal = [];
  for (const shape of shapes) {
    const delta = new Float32Array(position.count * 3);
    for (let i = 0; i < position.count; i++) {
      rest.fromBufferAttribute(position, i);
      offset.set(0, 0, 0);
      shape(rest, offset);
      offset.toArray(delta, 3 * i);
      work.attributes.position.setXYZ(i, rest.x + offset.x, rest.y + offset.y, rest.z + offset.z);
    }
    work.computeVertexNormals();
    const normals = work.attributes.normal.array.map((v, i) => v - restNormals[i]);
    g.morphAttributes.position.push(new THREE.BufferAttribute(delta, 3));
    g.morphAttributes.normal.push(new THREE.BufferAttribute(normals, 3));
  }
  work.dispose();
  mesh.geometry = g;
  mesh.updateMorphTargets();
  return mesh.morphTargetInfluences;
}

export function clothPose(mesh, kind, bones) {
  if (kind === 'tee') {
    const weights = addShapes(mesh, [
      (p, d) => {
        // A seated torso shortens the front panel. The back is held by the chair.
        const waist = bell(p.y - 1.09, 0.115);
        const front = ease(p.z, -0.07, 0.10);
        const bias = 0.024 * Math.sin(p.x * 12 + 0.4) + p.x * 0.09;
        const folds = 0.016 * bell(p.y - 1.05 - bias, 0.023) + 0.009 * bell(p.y - 1.13 + bias * 0.5, 0.025);
        const hem = (1 - ease(p.y, 0.98, 1.11)) * front;
        d.set(p.x * waist * 0.035, (0.016 * waist * front) - hem * 0.038,
          folds * front + hem * 0.009);
      },
      (p, d) => {
        const hem = 1 - ease(p.y, 1.015, 1.23);
        const side = ease(Math.abs(p.x), 0.035, 0.20);
        d.x = hem * 0.015;
        d.y = hem * side * Math.sign(p.x) * 0.012;
        d.z = hem * 0.009 * Math.sin(11 * p.x + 0.4);
      },
      (p, d) => {
        // The loose front hangs away from the torso during its forward lean;
        // the collar, shoulders and back remain fixed to the base garment.
        const lower = 1 - ease(p.y, 1.02, 1.28);
        const front = ease(p.z, -0.035, 0.10);
        d.z = lower * front * (0.014 + 0.009 * bell(p.x - 0.05, 0.073));
        d.y = lower * front * 0.007;
      },
    ]);
    return (seat, sway = 0, hang = 0) => {
      weights[0] = seat; weights[1] = sway; weights[2] = hang;
    };
  }

  const V = THREE.Vector3;
  const sides = ['l', 'r'].map(side => {
    const hip = bones['thigh_' + side], knee = bones['calf_' + side], ankle = bones['foot_' + side];
    const joint = mesh.worldToLocal(knee.getWorldPosition(new V()));
    const a = new V(), b = new V(), c = new V();
    return { hip, knee, ankle, joint, bend() {
      hip.getWorldPosition(a); knee.getWorldPosition(b); ankle.getWorldPosition(c);
      return ease(Math.PI - a.sub(b).angleTo(c.sub(b)), 0.24, 1.70);
    }};
  });
  const weights = addShapes(mesh, [
    (p, d) => {
      // The original cuff extends below the shoe sole. Stack excess fabric over the upper.
      const ankle = 1 - ease(p.y, 0.052, 0.205);
      const front = ease(p.z, -0.06, 0.12);
      const legX = p.x - Math.sign(p.x) * 0.10;
      d.y = ankle * (0.052 + 0.026 * front);
      const ridge = bell(p.y - 0.103 + 0.23 * p.z, 0.021);
      const upperRidge = bell(p.y - 0.145 - 0.12 * p.z + 0.12 * legX, 0.018);
      d.x = legX * (0.10 * ridge + 0.065 * upperRidge);
      d.z = front * (0.010 * ridge + 0.006 * upperRidge);
    },
    ...sides.map(({joint}) => (p, d) => {
      const side = ease(p.x * Math.sign(joint.x), 0, 0.047);
      const x = p.x - joint.x, z = p.z - joint.z, h = p.y - joint.y;
      const back = 1 - ease(z, -0.065, 0.055);
      const diagonal = 0.22 * x + 0.10 * z;
      const fold = 0.015 * bell(h - diagonal - 0.045, 0.025)
        + 0.011 * bell(h + diagonal + 0.042, 0.021);
      const wrap = side * back * fold / Math.max(0.045, Math.hypot(x, z));
      d.x = x * wrap;
      d.z = z * wrap + side * 0.008 * (1 - back) * bell(h, 0.085);
      d.y = side * (1 - ease(p.y, 0.10, 0.50)) * 0.011;
    }),
    (p, d) => {
      // Compression at the upper thigh when the hips fold into the chair.
      // Let the front ease outward and the back seat panel flatten.
      const rise = bell(p.y - 0.83, 0.122);
      const front = ease(p.z, -0.045, 0.10);
      const line = p.y - 0.83 - 0.27 * Math.abs(p.x) + 0.16 * p.z;
      const folds = 0.009 * bell(line, 0.020) + 0.006 * bell(line - 0.061, 0.024);
      d.x = p.x * rise * 0.031;
      d.z = front * folds + (1 - front) * rise * 0.011;
      d.y = -0.011 * rise * front;
    },
  ]);
  return (seat) => {
    weights[0] = 1; weights[1] = sides[0].bend(); weights[2] = sides[1].bend(); weights[3] = seat;
  };
}

import * as THREE from 'three';
import RAPIER from '@dimforge/rapier3d-compat';

// Solid contact for the MetaHuman's limbs (Rapier as the collision engine).
// Arms and legs are capsules sized from the skinned meshes, the furniture is
// Rapier colliders. Each frame, after the motion capture and the leg solver
// posed the bones, every limb capsule (parents first) is tested against the
// room; where one is inside a solid, its bone turns about its joint by the
// smallest rotation that brings the capsule back onto the surface, and the
// rest of the limb follows. A pose that touches nothing is left exactly as
// captured, so a free limb never lags or jitters; a correction eases in and
// out over ~50 ms, so a contact normal that flips on a thin part cannot pop.
//
// Why not powered rigid bodies: tried first (dynamic capsules on ball joints,
// velocity-driven toward the pose). Off contact they lagged the pose (soles
// 2 to 3 cm under the floor, feet spinning at 1800 deg/s in the walk), and a
// shin held against the seat cushion shook at 2600 deg/s (lessons-learned).
const V = THREE.Vector3, Q = THREE.Quaternion;

// what each limb is kept out of. Cushions (SOFT) give under the seated thighs
// and calves, which press into them; hands and forearms rest on top of them.
const ENV = 1, SOFT = 2;
const HITS = { upperarm: ENV | SOFT, lowerarm: ENV | SOFT, hand: ENV | SOFT, thigh: ENV, calf: ENV, foot: ENV };
// capsule radius over the measured flesh radius: a seated thigh flattens, an upper arm is mostly sleeve, a forearm thins to the wrist
const SQUASH = { thigh: 0.6, upperarm: 0.9, lowerarm: 0.8, hand: 0.45 };   // a hand is flat: its capsule is its thickness, not its width
const SLOP = 0.003;                         // deepest overlap left alone (m), and the gap a correction leaves
const ITER = 4, MAX_TURN = 0.15;            // iterations per limb, rad per iteration
const EASE = 0.05;                          // s, correction time constant

// segments: bone, the joint its capsule runs to; parents first
const LIMBS = (s) => [
  [`upperarm_${s}`, `lowerarm_${s}`], [`lowerarm_${s}`, `hand_${s}`], [`hand_${s}`, `middle_02_${s}`],
  [`thigh_${s}`, `calf_${s}`], [`calf_${s}`, `foot_${s}`], [`foot_${s}`, `ball_${s}`],
];
const ENV_OBJECTS = /^(LoungeChair|SideTableWood|Sideboard|Walls)/;

let ready = null;
export const initPhysics = () => (ready ||= RAPIER.init());

export function makePhysics({ bones, scene, room, rig }) {
  const world = new RAPIER.World({ x: 0, y: -9.81, z: 0 });
  const wpos = (n) => bones[n].getWorldPosition(new V());
  const wquat = (n) => bones[n].getWorldQuaternion(new Q());
  scene.updateMatrixWorld(true);
  const limbs = [...LIMBS('l'), ...LIMBS('r')];

  // ---- capsule radii from the skinned meshes (bind pose): each vertex belongs
  // to the segment of its strongest bone (or that bone's nearest segment
  // ancestor); the garments are left out, cloth gives way
  const segOf = new Map(limbs.map((s) => [bones[s[0]], s[0]]));
  const stop = new Set(['clavicle_l', 'clavicle_r', 'pelvis'].map((n) => bones[n]));
  const owner = (b) => { for (let p = b; p && !stop.has(p); p = p.parent) if (segOf.has(p)) return segOf.get(p); return null; };
  const dists = Object.fromEntries(limbs.map((s) => [s[0], []]));
  const ends = Object.fromEntries(limbs.map(([b, e]) => [b, [wpos(b), wpos(e)]]));
  const v = new V(), line = new THREE.Line3(), cp = new V();
  scene.traverse((o) => {
    if (!o.isSkinnedMesh || /^Garment_/.test(rig.gltfName(o) || '')) return;
    const si = o.geometry.attributes.skinIndex, sw = o.geometry.attributes.skinWeight, n = o.geometry.attributes.position.count;
    o.skeleton.update();
    for (let i = 0; i < n; i += 2) {
      let best = 0, bi = 0;
      for (let c = 0; c < 4; c++) { const w = sw.getComponent(i, c); if (w > best) { best = w; bi = si.getComponent(i, c); } }
      const seg = owner(o.skeleton.bones[bi]);
      if (!seg) continue;
      o.getVertexPosition(i, v).applyMatrix4(o.matrixWorld);
      line.set(...ends[seg]);
      dists[seg].push(line.closestPointToPoint(v, true, cp).distanceTo(v));
    }
  });
  const radius = (seg) => {
    const d = dists[seg].sort((a, b) => a - b);
    return d.length ? d[Math.floor(d.length * 0.85)] : 0.04;
  };

  // ---- limb capsules, in their bone's frame
  const limb = limbs.map(([b, e]) => {
    const p = wpos(b), inv = wquat(b).invert(), [A, B] = ends[b];
    const a = A.clone().sub(p).applyQuaternion(inv), c = B.clone().sub(p).applyQuaternion(inv);
    let r = Math.min(radius(b) * (SQUASH[b.slice(0, -2)] ?? 1), a.distanceTo(c) * 0.45);
    if (/^foot_/.test(b)) r = Math.min(r, B.y - 0.005);   // over the floor at the ball: the leg solver keeps the soles down
    const half = Math.max(0.001, a.distanceTo(c) / 2 - r * 0.5);
    return {
      bone: b, r: +r.toFixed(3), shape: new RAPIER.Capsule(half, r), reach: half + r,
      mid: a.clone().add(c).multiplyScalar(0.5), rot: new Q().setFromUnitVectors(new V(0, 1, 0), c.clone().sub(a).normalize()),
      hits: HITS[b.slice(0, -2)],
    };
  });

  // ---- the room: each furniture mesh split into its parts (connected pieces);
  // a solid, box-like part (a cushion, a board) is a convex volume, so a limb
  // found inside is pushed back out; a thin curved one (the chair's wooden
  // shell, the base) is a triangle surface. No floor: the leg solver keeps the
  // soles on it.
  room.updateMatrixWorld(true);
  const env = [];
  room.traverse((o) => {
    if (!o.isMesh) return;
    let p = o;
    while (p && p !== room && !ENV_OBJECTS.test(p.name)) p = p.parent;
    if (!p || p === room) return;
    const pos = o.geometry.attributes.position;
    const idx = o.geometry.index ? o.geometry.index.array : [...Array(pos.count).keys()];
    const w = Array.from({ length: pos.count }, (_, i) => new V().fromBufferAttribute(pos, i).applyMatrix4(o.matrixWorld));
    // parts: vertices welded by position, joined through the triangles
    const weld = new Map(), id = w.map((q) => { const k = `${q.x.toFixed(4)},${q.y.toFixed(4)},${q.z.toFixed(4)}`; if (!weld.has(k)) weld.set(k, weld.size); return weld.get(k); });
    const root = [...Array(weld.size).keys()];
    const find = (x) => { while (root[x] !== x) { root[x] = root[root[x]]; x = root[x]; } return x; };
    for (let t = 0; t < idx.length; t += 3) { const a = find(id[idx[t]]); root[find(id[idx[t + 1]])] = a; root[find(id[idx[t + 2]])] = a; }
    const parts = new Map();
    for (let t = 0; t < idx.length; t += 3) {
      const r = find(id[idx[t]]);
      if (!parts.has(r)) parts.set(r, []);
      parts.get(r).push(idx[t], idx[t + 1], idx[t + 2]);
    }
    for (const tri of parts.values()) {
      const used = [...new Set(tri)], at = new Map(used.map((i, j) => [i, j]));
      const vs = new Float32Array(used.length * 3);
      used.forEach((i, j) => vs.set([w[i].x, w[i].y, w[i].z], j * 3));
      const box = new THREE.Box3().setFromArray(vs), size = box.getSize(new V());
      const ctr = box.getCenter(new V());
      let vol = 0;                                          // enclosed volume (about the centre: a part open underneath still counts)
      for (let t = 0; t < tri.length; t += 3) {
        const [A, B2, C] = [w[tri[t]], w[tri[t + 1]], w[tri[t + 2]]].map((q) => q.clone().sub(ctr));
        vol += A.dot(new V().crossVectors(B2, C)) / 6;
      }
      const fill = Math.abs(vol) / (size.x * size.y * size.z);
      // The wide, concave wooden seat shell cups the cushion. Its convex
      // hull fills the empty bowl and erroneously rotates the seated thighs up.
      const seatShell = p.name === 'LoungeChair' && size.x > 0.55 && size.z > 0.38
        && box.max.y < 0.54 && !/pillow|cushion/i.test(o.material?.name || '');
      const solid = fill > 0.1 && !seatShell;                             // measured: chair cushions 0.14 (back, tilted) and 0.27, swivel 0.19; wooden shells and base 0.02 to 0.05
      const desc = (solid && RAPIER.ColliderDesc.convexHull(vs)) || RAPIER.ColliderDesc.trimesh(vs, new Uint32Array(tri.map((i) => at.get(i))));
      const soft = /pillow|cushion/i.test(`${o.material?.name || ''} ${o.name}`);   // the chair's cushions (by material or part name: Eames_SeatCushion)
      env.push({ c: world.createCollider(desc), box, kind: soft ? SOFT : ENV, name: `${p.name}${soft ? ':cushion' : solid ? ':solid' : ''}` });
    }
  });

  // ---- contacts of one limb capsule at its bone's current pose
  const P = new V(), R = new Q(), sphere = new THREE.Sphere();
  const contacts = (L, out = []) => {
    const bone = bones[L.bone];
    bone.updateWorldMatrix(true, false);
    const bq = bone.getWorldQuaternion(new Q());
    P.copy(L.mid).applyQuaternion(bq).add(bone.getWorldPosition(new V()));
    R.copy(bq).multiply(L.rot);
    sphere.set(P, L.reach);
    for (const e of env) {
      if (!(e.kind & L.hits) || !e.box.intersectsSphere(sphere)) continue;
      const k = e.c.contactShape(L.shape, P, R, 0);
      if (k && k.distance < -SLOP) out.push({ d: k.distance, p: new V(k.point2.x, k.point2.y, k.point2.z), n: new V(k.normal1.x, k.normal1.y, k.normal1.z), e });
    }
    return out;
  };
  // the bone turns about its joint: the rotation that moves the contact point out along the normal
  const push = (L, k) => {
    const bone = bones[L.bone], J = bone.getWorldPosition(new V());
    const r = k.p.clone().sub(J), axis = new V().crossVectors(r, k.n), lever = axis.length();
    if (lever < 0.01) return false;                         // pushed along the bone: turning it cannot help
    const ang = Math.min(MAX_TURN, (-k.d + SLOP) / lever);
    const dq = new Q().setFromAxisAngle(axis.divideScalar(lever), ang);
    const q = dq.multiply(bone.getWorldQuaternion(new Q()));
    bone.quaternion.copy(bone.parent.getWorldQuaternion(new Q()).invert().multiply(q));
    bone.updateWorldMatrix(false, true);
    return true;
  };

  const report = () => {
    let worst = { d: 0, pair: '' };
    for (const L of limb) for (const k of contacts(L)) if (k.d < worst.d) worst = { d: k.d, pair: `${L.bone}/${k.e.name}` };
    return worst;
  };
  let last = { d: 0, pair: '' };
  const prev = new Map(limb.map((L) => [L, new Q()]));      // each bone's world correction, last frame
  return {
    world, env, limb,
    radii: () => Object.fromEntries(limb.map((L) => [L.bone, L.r])),
    // after the animation posed the bones; dt 0 (a jump in time): no easing
    step(dt = 0, seatWeight = 0) {
      last = report();
      const a = dt > 0 ? 1 - Math.exp(-dt / EASE) : 1;
      for (const L of limb) {
        const bone = bones[L.bone], q0 = bone.getWorldQuaternion(new Q());
        for (let i = 0; i < ITER; i++) {
          // The sit IK owns the two floor contacts during weight transfer.
          // Chair contact on leg capsules remains visible in diagnostics, but
          // must not lift the feet out of those authored contact points.
          const plantedInSeat = seatWeight > 0.40 && /^(thigh|calf|foot)_/.test(L.bone);
          const ks = contacts(L).filter(k => !(plantedInSeat && k.e.name.startsWith('LoungeChair')));
          if (!ks.length) break;
          if (!push(L, ks.reduce((x, y) => (y.d < x.d ? y : x)))) break;
        }
        const want = bone.getWorldQuaternion(new Q()).multiply(q0.clone().invert());
        const c = prev.get(L).slerp(want, a);
        const q = c.clone().multiply(q0);
        bone.quaternion.copy(bone.parent.getWorldQuaternion(new Q()).invert().multiply(q));
        bone.updateWorldMatrix(false, true);
      }
    },
    // deepest limb overlap with the room (metres, negative = inside) before and after the last correction
    penetration: () => ({ before: last, after: report() }),
  };
}

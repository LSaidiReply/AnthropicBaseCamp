// The scene's performance, from motion capture (mocap.js), as in the reference
// video: the character walks in from the camera's right toward the projection,
// passes the lounge chair's right side, curves left in front of it, turns his
// back to it and sits down, then sits watching the screen.
//
// The segments (PLAN) are chained from the chair: the sit-down is placed so
// its seated hips land on the seat facing the screen, each earlier segment so
// that it meets the next one at their crossfade (hips position and facing
// matched), each later one from where the previous ends. Post passes: the
// seated hips settle into the cushion and recline against the back, the
// forearms rest on the armrests, two-bone leg IK keeps the soles on (never
// under) the floor and pins standing feet, the head turns toward the screen.
import * as THREE from 'three';
import { parseBVH, samplePose, makeRetarget, clipFrame, MAPPED } from './mocap.js';

const V = THREE.Vector3, Q = THREE.Quaternion;
const UP = new V(0, 1, 0);
const smooth = (u) => (u <= 0 ? 0 : u >= 1 ? 1 : u * u * (3 - 2 * u));

export const CLIPS = ['113_21', '113_06', '113_25', '113_15', '114_05'];

export async function loadClips(base = './mocap/') {
  const out = {};
  await Promise.all(CLIPS.map(async (n) => {
    const r = await fetch(`${base}${n}.bvh`);
    if (!r.ok) throw new Error(`mocap ${n}: ${r.status}`);
    out[n] = parseBVH(await r.text(), n);
  }));
  return out;
}

// Mirror a clip left/right (x -> -x, Left* <-> Right* joints).
export function mirrorClip(clip) {
  const swap = (n) => (n.startsWith('Left') ? `Right${n.slice(4)}` : n.startsWith('Right') ? `Left${n.slice(5)}`
    : n.startsWith('L') && /^L[A-Z]/.test(n) ? `R${n.slice(1)}` : n.startsWith('R') && /^R[A-Z]/.test(n) ? `L${n.slice(1)}` : n);
  const nj = clip.joints.length;
  const src = clip.joints.map((j) => clip.index[swap(j.name)] ?? clip.index[j.name]);
  const rot = new Float32Array(clip.rot.length);
  const pos = new Float32Array(clip.pos.length);
  for (let f = 0; f < clip.frames; f++) {
    pos[f * 3] = -clip.pos[f * 3]; pos[f * 3 + 1] = clip.pos[f * 3 + 1]; pos[f * 3 + 2] = clip.pos[f * 3 + 2];
    for (let k = 0; k < nj; k++) {
      const s = (f * nj + src[k]) * 4, d = (f * nj + k) * 4;
      rot[d] = clip.rot[s]; rot[d + 1] = -clip.rot[s + 1]; rot[d + 2] = -clip.rot[s + 2]; rot[d + 3] = clip.rot[s + 3];
    }
  }
  const joints = clip.joints.map((j, k) => ({ ...j, offset: clip.joints[src[k]].offset.clone().multiply(new V(-1, 1, 1)) }));
  const rest = [];
  joints.forEach((j, k) => { rest[k] = j.parent < 0 ? j.offset.clone() : rest[j.parent].clone().add(j.offset); });
  return { ...clip, name: `${clip.name}m`, joints, rot, pos, rest };
}

// The performance as segments: clip (mirrored or not), in and out clip times,
// crossfade into the next, role. One take of walking (113_25, from a standstill)
// straight toward the screen past the chair's right side, then turning left in
// front of it (`bend` rad per clip second, eased in at `bendFrom` and out at
// `bendTo` over `bendRamp`); 113_15 (mirrored: he turns right) turns his back to the chair and
// sits; he sits watching. (114_05, another actor seated, half rises and crosses
// his legs: not used, the reference sits with both feet down.)
export const PLAN = [
  { role: 'walk', clip: '113_25', mirror: true, a: 0.05, b: 4.75, fade: 0.6, bend: 1.15, bendFrom: 2.44, bendTo: 3.7, bendRamp: 0.4 },
  { role: 'sit', clip: '113_15', mirror: true, a: 0.15, b: 3.70, fade: 0.2 },
  // Let the original take play through its settle.
  { role: 'seated', clip: '113_15', mirror: true, a: 3.70, b: 4.12, fade: 0 },
];

export function makePerformer({ clips, bones, room, rig, scene, plan = PLAN, crewFit = false, shorterNeck = false }) {
  const rt = makeRetarget(bones, 0);
  // Shorten the actual cervical chain, not the head mesh or the camera.
  // Leave the shoulder anchor where it is; head accessories follow the rig.
  const neckSegments = ['neck_02','head'].map(n=>[bones[n],bones[n].position.clone()]);
  const neckLength = neckSegments.reduce((s,[,p])=>s+p.length(),0);
  const neckRatio = shorterNeck ? 1-THREE.MathUtils.clamp(.026/neckLength,0,.33) : 1;
  const at = (n) => room.getObjectByName(n).getWorldPosition(new V());
  const seat = at('SitAnchor');
  const chairQ = room.getObjectByName('LoungeChair').getWorldQuaternion(new Q());
  const chairFwd = new V(0, 0, 1).applyQuaternion(chairQ).setY(0).normalize();
  const sitYaw = Math.atan2(chairFwd.x, chairFwd.z);
  const screen = new V(0, 1.6, -2.95);
  // seated hips target (room_build.py measures it on the chair: the hip
  // joints over the cushion they sink into, the sacrum against the back cushion)
  const pelvisSeat = seat.clone().addScaledVector(chairFwd, 0.027).add(new V(0, 0.036, 0));
  // armrest top centre lines, back to front, per side
  const armRest = Object.fromEntries(['l', 'r'].map((s) => [s, [at(`ArmRest_${s}_back`), at(`ArmRest_${s}_front`)]]));

  const mirrored = {};
  const clipOf = (n, m) => (m ? (mirrored[n] ||= mirrorClip(clips[n])) : clips[n]);
  const segs = plan.map((s) => ({ ...s, clip: clipOf(s.clip, s.mirror) }));
  // neutral standing moments, per actor (and mirrored), for the retarget calibration
  for (const [i, s] of segs.entries()) {
    s.clip.neutral = plan[i].clip.startsWith('114') ? { clip: s.clip, t0: 15.0, t1: 15.4 }
      : { clip: clipOf('113_21', plan[i].mirror), t0: 10.0, t1: 10.3 };   // both knees ~18 deg: a square stance (at 1 to 2 s the knees differ by 10 deg, and the walk stood on one tiptoe)
  }
  const k = (c) => rt.prep(c).k;

  // ---- path bending: a take's ground track turned gradually (seg.bend, rad
  // per clip second, nil at its out time b), so a straight walk follows a
  // gentle curve; the body turns with its track. Track table at 60 Hz.
  for (const seg of segs) {
    if (!seg.bend) continue;
    const s = k(seg.clip), n = Math.max(2, Math.round((seg.b - seg.a) * 60) + 1), h = (seg.b - seg.a) / (n - 1);
    const P = (t) => { const f = clipFrame(seg.clip, t); return new V(f.x * s, 0, f.z * s); };
    const from = seg.bendFrom ?? seg.a, to = seg.bendTo ?? seg.b + 1, ramp = seg.bendRamp || 1e-3;
    const rate = (t) => seg.bend * smooth((t - from) / ramp) * (1 - smooth((t - to) / ramp));
    const A = new Float64Array(n);               // the track's turn at each sample, nil at b
    for (let i = n - 2; i >= 0; i--) A[i] = A[i + 1] - h * rate(seg.a + (i + 0.5) * h);
    const W = new Array(n);
    W[n - 1] = P(seg.b);
    let prev = W[n - 1].clone();
    for (let i = n - 2; i >= 0; i--) {
      const cur = P(seg.a + i * h);
      W[i] = W[i + 1].clone().sub(prev.clone().sub(cur).applyAxisAngle(UP, (A[i] + A[i + 1]) / 2));
      prev = cur;
    }
    seg.track = (t) => {
      const x = THREE.MathUtils.clamp((t - seg.a) / h, 0, n - 1), i = Math.min(Math.floor(x), n - 2), f = x - i;
      return { theta: A[i] + (A[i + 1] - A[i]) * f, w: W[i].clone().lerp(W[i + 1], f) };
    };
  }
  // where the clip origin goes at clip time t (hips ground position hx, hz in clip space, scaled)
  const placeAt = (seg, t, hx, hz) => {
    if (!seg.track) return seg.place;
    const { theta, w } = seg.track(t);
    const yaw = seg.place.yaw + theta;
    const room = w.applyAxisAngle(UP, seg.place.yaw);
    const p = new V(hx, 0, hz).applyAxisAngle(UP, yaw);
    return { yaw, x: room.x + seg.place.x - p.x, z: room.z + seg.place.z - p.z };
  };

  // ---- placement, backwards from the seat
  const roomFrame = (seg, t) => {
    const f = clipFrame(seg.clip, t);
    const s = k(seg.clip);
    const pl = placeAt(seg, t, f.x * s, f.z * s);
    const p = new V(f.x * s, 0, f.z * s).applyAxisAngle(UP, pl.yaw);
    return { yaw: f.yaw + pl.yaw, x: p.x + pl.x, z: p.z + pl.z };
  };
  const placeTo = (seg, t, target) => {      // place seg so its frame at t equals target {yaw, x, z}
    const f = clipFrame(seg.clip, t);
    const yaw = target.yaw - f.yaw;
    const s = k(seg.clip);
    const p = new V(f.x * s, 0, f.z * s).applyAxisAngle(UP, yaw);
    seg.place = { yaw, x: target.x - p.x, z: target.z - p.z };
  };
  const sitI = segs.findIndex((g) => g.role === 'sit');
  const walkSeg = segs.find((g) => g.role === 'walk'), sitSeg = segs[sitI], seatedSeg = segs[sitI + 1];
  const sitEnd = 3.6;                           // seated, still
  placeTo(sitSeg, sitEnd, { yaw: sitYaw, x: pelvisSeat.x, z: pelvisSeat.z });
  // the seated clip: matched to the sit-down clip's seated hips
  for (let i = sitI + 1; i < segs.length; i++) placeTo(segs[i], segs[i].a, roomFrame(segs[i - 1], segs[i - 1].b));
  for (let i = sitI - 1; i >= 0; i--) placeTo(segs[i], segs[i].b, roomFrame(segs[i + 1], segs[i + 1].a));

  // ---- timeline
  let T = 0;
  for (const s of segs) {
    s.rate = s.rate || 1;
    s.start = T;
    s.len = (s.b - s.a) / s.rate;
    T += s.len;
  }
  const total = T;

  // ---- pose evaluation in the room
  const tmpA = {}, tmpB = {};
  // CMU hands and head carry marker jitter: a 3-tap average over +-1/30 s
  const NOISY = ['LeftHand', 'RightHand', 'Head', 'Neck1'];
  const poseAt = (seg, clipT, out) => {
    const c = seg.clip;
    const p = samplePose(c, clipT);
    const sm = [samplePose(c, clipT - 1 / 30), samplePose(c, clipT + 1 / 30)];
    for (const n of NOISY) {
      const k = c.index[n];
      const q = p.q[k], a = sm[0].q[k], b = sm[1].q[k];
      const s0 = q.dot(a) < 0 ? -1 : 1, s1 = q.dot(b) < 0 ? -1 : 1;
      q.set(q.x + s0 * a.x + s1 * b.x, q.y + s0 * a.y + s1 * b.y, q.z + s0 * a.z + s1 * b.z, q.w + s0 * a.w + s1 * b.w).normalize();
    }
    const h = p.p[c.index.Hips], s = k(c);
    return rt.convert(c, p, placeAt(seg, clipT, h.x * s, h.z * s), out);
  };
  function blendInto(a, b, w) {
    for (const n of MAPPED) a.q[n].slerp(b.q[n], w);
    a.pelvis.lerp(b.pelvis, w);
    return a;
  }
  function evaluate(tau) {
    tau = Math.min(Math.max(tau, 0), total - 1e-3);
    let i = segs.findIndex((s) => tau < s.start + s.len);
    if (i < 0) i = segs.length - 1;
    const s = segs[i];
    let pose = poseAt(s, s.a + (tau - s.start) * s.rate, tmpA);
    // crossfade window centred on each boundary
    const prev = segs[i - 1], next = segs[i + 1];
    if (next && s.fade && tau > s.start + s.len - s.fade / 2) {
      const d = tau - (s.start + s.len);                       // negative, until the boundary
      const w = smooth((d + s.fade / 2) / s.fade);
      pose = blendInto(pose, poseAt(next, next.a + d * next.rate, tmpB), w);
    } else if (prev && prev.fade && tau < s.start + prev.fade / 2) {
      const d = tau - s.start;
      const w = smooth((d + prev.fade / 2) / prev.fade);
      const pp = poseAt(prev, prev.b + d * prev.rate, tmpB);
      pose = blendInto(pp, pose, w);
    }
    return pose;
  }

  // ---- skeleton access (world space)
  const pq = new Q(), m = new THREE.Matrix4();
  const setWorldQ = (bone, q) => {
    bone.parent.updateWorldMatrix(true, false);
    bone.parent.getWorldQuaternion(pq);
    bone.quaternion.copy(pq.invert().multiply(q));
    bone.updateWorldMatrix(false, false);
  };
  const setWorldP = (bone, p) => {
    bone.parent.updateWorldMatrix(true, false);
    bone.position.copy(p).applyMatrix4(m.copy(bone.parent.matrixWorld).invert());
    bone.updateWorldMatrix(false, false);
  };
  const wpos = (n, v = new V()) => { bones[n].updateWorldMatrix(true, false); return bones[n].getWorldPosition(v); };
  const wquat = (n, q = new Q()) => { bones[n].updateWorldMatrix(true, false); return bones[n].getWorldQuaternion(q); };
  const applyPose = (pose) => {
    setWorldP(bones.pelvis, pose.pelvis);
    for (const n of MAPPED) setWorldQ(bones[n], pose.q[n]);
  };

  // ---- seat: the clip's chair is upright; the armchair reclines. Seated,
  // the hips go onto the cushion and the trunk leans back against the back
  // cushion, the feet stay where the clip put them (leg IK).
  const chairLeft = new V().crossVectors(UP, chairFwd).normalize();
  const UPPER = MAPPED.filter((n) => !/^(pelvis|thigh|calf|foot)/.test(n));
  // lean of the hips-to-chest line from vertical in the chair's plane (negative: back);
  // the armchair's back cushion runs 24 deg back (room_build.py), the lumbar curve adds a little
  const RECLINE = -0.44;
  const trunkLean = () => {
    const d = wpos('spine_05').sub(wpos('pelvis'));
    return Math.atan2(d.dot(chairFwd), d.y);
  };
  const refOf = (seg, clipT) => {
    const p = poseAt(seg, clipT, {});
    return { dp: pelvisSeat.clone().sub(p.pelvis) };
  };
  const seatRef = [refOf(sitSeg, sitEnd), refOf(seatedSeg, seatedSeg.a)];
  const sitDown = sitSeg.start + (1.25 - sitSeg.a);         // the hips begin to drop
  const seatedness = (tau) => smooth((tau - sitDown) / 1.3);
  const seatBlend = (tau) => smooth((tau - (seatedSeg.start - sitSeg.fade / 2)) / sitSeg.fade);
  const rq = new Q(), pv = new V();
  function seatAdjust(pose, tau) {
    const s = seatedness(tau);
    if (s <= 0) return;
    const w = seatBlend(tau);
    const dp = seatRef[0].dp.clone().lerp(seatRef[1].dp, w).multiplyScalar(s);
    // the back stays on the backrest: the trunk's lean in the chair's plane is
    // set every frame (twist, side lean, arms and head keep the clip's motion)
    // the lean waits for the hips to reach the cushion: sitting down, the trunk
    // tips forward over the knees (the clip's own motion), then settles back
    pose.pelvis.add(dp);
    applyPose(pose);
    const da = (RECLINE - trunkLean()) * smooth((tau - sitDown - 0.7) / 1.3);
    rq.setFromAxisAngle(chairLeft, da);                     // about the chair's left axis: negative leans back
    for (const n of ['pelvis', ...UPPER]) pose.q[n].premultiply(rq);
  }

  // ---- legs: two-bone IK to the clip's ankle positions (after the seat
  // moved the hips), never below the floor; feet in contact are pinned.
  const legs = ['l', 'r'].map((s) => ({ s, lock: null, lockW: 0, last: null }));
  const a0 = new V(), a1 = new V(), a2 = new V(), d = new V(), p = new V(), K = new V();
  const fromTo = (u, v) => new Q().setFromUnitVectors(u.clone().normalize(), v.clone().normalize());
  const legDbg = {};
  // the knee's forward in the thigh's frame (rest pose: the toes' direction),
  // so the knee plane follows the thigh's twist even when the leg is straight
  scene.updateMatrixWorld(true);
  const kneePole = {};
  for (const s of ['l', 'r']) {
    const ax = wpos(`calf_${s}`, new V()).sub(wpos(`thigh_${s}`, new V())).normalize();
    const f = wpos(`ball_${s}`, new V()).sub(wpos(`foot_${s}`, new V()));
    f.addScaledVector(ax, -f.dot(ax)).normalize();
    kneePole[s] = f.applyQuaternion(wquat(`thigh_${s}`).invert());
  }
  function solveLeg(s, target, footQ) {
    const hip = wpos(`thigh_${s}`, a0), knee = wpos(`calf_${s}`, a1), ankle = wpos(`foot_${s}`, a2);
    const a = hip.distanceTo(knee), b = knee.distanceTo(ankle);
    // soft IK: the reach eases into full extension, so a near-straight knee does not snap
    let r = hip.distanceTo(target);
    const SOFT = 0.004, rs = a + b - SOFT;
    if (r > rs) r = rs + SOFT * (1 - Math.exp(-(r - rs) / SOFT));
    const c = THREE.MathUtils.clamp(r, Math.abs(a - b) + 1e-3, a + b - 1e-3);
    legDbg[s] = { ext: +(hip.distanceTo(target) / (a + b)).toFixed(3) };
    d.copy(target).sub(hip).normalize();
    // knee plane: the clip's knee, steadied by the toes' direction, which a
    // near-straight leg cannot give (its knee offset is a few mm of noise)
    p.copy(knee).sub(hip);
    p.addScaledVector(d, -p.dot(d));
    const pole = kneePole[s].clone().applyQuaternion(wquat(`thigh_${s}`));
    pole.addScaledVector(d, -pole.dot(d));
    p.addScaledVector(pole, a * 0.04);   // only decides the plane once the knee is within ~2 deg of straight
    if (p.lengthSq() < 1e-8) p.copy(chairFwd);
    p.normalize();
    const al = Math.acos(THREE.MathUtils.clamp((a * a + c * c - b * b) / (2 * a * c), -1, 1));
    K.copy(hip).addScaledVector(d, a * Math.cos(al)).addScaledVector(p, a * Math.sin(al));
    setWorldQ(bones[`thigh_${s}`], fromTo(knee.clone().sub(hip), K.clone().sub(hip)).multiply(wquat(`thigh_${s}`)));
    const k2 = wpos(`calf_${s}`, new V()), an2 = wpos(`foot_${s}`, new V());
    const goal = hip.clone().addScaledVector(d, c);
    setWorldQ(bones[`calf_${s}`], fromTo(an2.sub(k2), goal.sub(k2)).multiply(wquat(`calf_${s}`)));
    setWorldQ(bones[`foot_${s}`], footQ);
  }
  // Sole points of each shoe (rest pose), kept in the frame of the bone that
  // carries them (foot, or ball for the toe box), and the floor under them:
  // the rug's top on the rug, else the concrete.
  const rugBox = new THREE.Box3();
  room.traverse((o) => { if (o.isMesh && /^Rug/.test(o.name)) { o.geometry.computeBoundingBox(); rugBox.union(o.geometry.boundingBox.clone().applyMatrix4(o.matrixWorld)); } });
  const floorAt = (x, z) => (x > rugBox.min.x && x < rugBox.max.x && z > rugBox.min.z && z < rugBox.max.z ? rugBox.max.y - 0.003 : 0);
  const sole = { l: { foot: [], ball: [] }, r: { foot: [], ball: [] } };
  scene.updateMatrixWorld(true);
  for (const s of ['l', 'r']) {
    const pts = [], v = new V();
    const sneaker = scene.getObjectByName(`Sneaker_${s.toUpperCase()}`);
    const ballBone = bones[`ball_${s}`];
    scene.traverse((o) => {
      const name = o.isSkinnedMesh && rig.gltfName(o);
      if (!o.isSkinnedMesh || (sneaker ? o.parent !== sneaker || !o.userData.supportSole : !new RegExp(`^Shoe_${s.toUpperCase()}_`).test(name))) return;
      o.skeleton.update();
      const si = o.geometry.attributes.skinIndex, sw = o.geometry.attributes.skinWeight;
      const n = o.geometry.attributes.position.count;
      for (let i = 0; i < n; i++) {
        o.getVertexPosition(i, v);
        v.applyMatrix4(o.matrixWorld);
        let toe = 0;
        for (let c = 0; c < 4; c++) if (rig.gltfName(o.skeleton.bones[si.getComponent(i, c)]) === rig.gltfName(ballBone)) toe += sw.getComponent(i, c);
        pts.push([v.clone(), toe > 0.5 ? 'ball' : 'foot']);
      }
    });
    const minY = pts.reduce((min, [v]) => Math.min(min, v.y), Infinity);
    // the sole and its rim, and the toe cap (a pitched foot puts the toe tip lowest)
    const low = pts.filter((p) => p[0].y < minY + (p[1] === 'ball' ? 0.07 : 0.035));
    for (const b of ['foot', 'ball']) {
      const grp = low.filter((p) => p[1] === b);
      if (!grp.length) continue;
      // Sample the outsole's support points across the pitch and roll of a step.
      const support = new Set();
      for (const tilt of [0, 0.45, 0.9, 1.35]) {
        for (let az = 0; az < 12; az++) {
          const angle = az * Math.PI / 6;
          const dir = new V(Math.sin(tilt) * Math.cos(angle), -Math.cos(tilt), Math.sin(tilt) * Math.sin(angle));
          let best = grp[0][0], score = -Infinity;
          for (const [w] of grp) {
            const d = w.dot(dir);
            if (d > score) { score = d; best = w; }
          }
          support.add(best);
        }
      }
      const inverse = bones[`${b}_${s}`].matrixWorld.clone().invert();
      for (const w of support) sole[s][b].push(w.clone().applyMatrix4(inverse));
    }
  }
  const soleLow = (s, which = ['foot', 'ball']) => {
    let lo = Infinity, at = null;
    for (const b of which) {
      bones[`${b}_${s}`].updateWorldMatrix(true, false);
      for (const p of sole[s][b]) {
        const w = p.clone().applyMatrix4(bones[`${b}_${s}`].matrixWorld);
        const d = w.y - floorAt(w.x, w.z);
        if (d < lo) { lo = d; at = w; }
      }
    }
    return { d: lo, at };
  };
  // toes bend up at the ball so the toe box stays on the floor
  function toeFlex(s) {
    let budget = 0.55;
    for (let it = 0; it < 3 && budget > 0.005; it++) {
      const t = soleLow(s, ['ball']);
      if (!t.at || t.d >= -0.0005) return;
      const ball = wpos(`ball_${s}`, new V());
      const lat = new V(1, 0, 0).applyQuaternion(wquat(`foot_${s}`).multiply(rt.restQ[`foot_${s}`].clone().invert()));
      const arm = t.at.clone().sub(ball);
      const len = Math.max(0.03, Math.hypot(arm.x, arm.z));
      const ang = Math.min(budget, Math.asin(Math.min(1, -t.d / len)));
      budget -= ang;
      const q = new Q().setFromAxisAngle(lat, ang);
      if (arm.clone().applyQuaternion(q).y < arm.y) q.setFromAxisAngle(lat, -ang);
      setWorldQ(bones[`ball_${s}`], q.multiply(wquat(`ball_${s}`)));
    }
  }

  const readFeet = () => legs.map((L) => ({
    ankle: wpos(`foot_${L.s}`), ball: wpos(`ball_${L.s}`), footQ: wquat(`foot_${L.s}`),
  }));
  function legPass(feet, dt, seatWeight) {
    for (const [i, L] of legs.entries()) {
      const { ankle, footQ } = feet[i];
      const ball = bones['ball_' + L.s];
      ball.quaternion.copy(ballRestQ[L.s]);
      const speed = L.last && dt > 0 ? Math.hypot(ankle.x - L.last.x, ankle.z - L.last.z) / dt : 0;
      L.last = ankle.clone();
      // Hysteresis keeps a planted shoe from releasing on a single noisy sample.
      const distance = soleLow(L.s).d;
      const planted = distance < (L.wasPlanted ? 0.032 : 0.019) && speed < (L.wasPlanted ? 0.48 : 0.25);
      L.wasPlanted = planted;
      if (planted && !L.lock) L.lock = ankle.clone();
      if (!planted && L.lockW <= 0) L.lock = null;
      L.lockW = dt === 0 ? Number(planted) :
        THREE.MathUtils.clamp(L.lockW + (planted ? dt / 0.075 : -dt / 0.11), 0, 1);
      const target = ankle.clone();
      if (L.lock) target.lerp(new V(L.lock.x, ankle.y, L.lock.z), smooth(L.lockW) * (1 - seatWeight));
      target.lerp(seatedFeet[L.s].ankle, seatWeight);
      const q = footQ.clone().slerp(seatedFeet[L.s].q, seatWeight);
      const minClearance = 0.012 * smooth((speed - 0.85) / 0.85) * (1 - L.lockW) * (1 - seatWeight);
      const settle = Math.max(L.lockW, seatWeight);
      let dy = 0;
      solveLeg(L.s, target, q);
      toeFlex(L.s);
      // Correct the entire outsole, not just the heel. Iterate since the
      // reachable ankle height is not identical to the requested height.
      for (let pass = 0; pass < 4; pass++) {
        const d = soleLow(L.s).d;
        const correction = d < minClearance ? minClearance - d : -Math.min(d - minClearance, 0.022) * settle;
        if (Math.abs(correction) < 0.0008) break;
        dy += correction;
        target.y += correction;
        ball.quaternion.copy(ballRestQ[L.s]);
        solveLeg(L.s, target, q);
        toeFlex(L.s);
      }
      Object.assign(legDbg[L.s], { lockW: +L.lockW.toFixed(2), dy: +dy.toFixed(4), planted });
    }
  }
  const ballRestQ = { l: bones.ball_l.quaternion.clone(), r: bones.ball_r.quaternion.clone() };
  const seatedFeet = Object.fromEntries(legs.map(({s}, i) => {
    const sign = i === 0 ? 1 : -1;
    // A seat-relative target fixes the borrowed actor's different chair and leg length.
    // The small asymmetry keeps the final stance from reading as a mirrored stock pose.
    const xz = pelvisSeat.clone().addScaledVector(chairFwd, 0.47 + 0.045 * i)
      .addScaledVector(chairLeft, sign * (0.12 + 0.012 * i));
    const q = new Q().setFromAxisAngle(UP, sitYaw + sign * 0.13).multiply(rt.restQ['foot_' + s]);
    const ankleY = wpos('foot_' + s).y - soleLow(s, ['foot']).at.y;
    xz.y = floorAt(xz.x, xz.z) + ankleY;
    return [s, { ankle: xz, q }];
  }));

  // Settling into the seat: flex through the lower back and bring the upper
  // chest back up instead of tilting the entire torso as one rigid plank.
  // Leave the pelvis and legs exactly where the original cloth cache put them.
  const jerseyChestDelta = new THREE.Matrix4();
  const priorChest = new THREE.Matrix4(), seatRotation = new Q();

  // Hand-labelled footplants for this edited 113_25 take, in scene seconds.
  // Foot yaw stays fixed through the support interval even on the curved path.
  const options=typeof location!=='undefined'?new URLSearchParams(location.search):null;
  const gaitEnabled = !!options && options.get('gait') !== 'previous'
    && (!options.has('top')||options.get('top')==='unreal');
  const contactTimes = {
    l: [[0,1.43,.93],[2.02,2.77,2.28],[3.36,4.14,3.69],[4.30,4.72,4.50]],
    r: [[0,.75,.41],[1.45,2.09,1.70],[2.73,3.43,3.06],[4.10,4.73,4.35]],
  };
  const gaitBones=['pelvis','thigh_l','calf_l','foot_l','thigh_r','calf_r','foot_r'];
  const gaitCloth=Object.fromEntries(gaitBones.map(n=>[n,new THREE.Matrix4()]));
  const before=Object.fromEntries(gaitBones.map(n=>[n,new THREE.Matrix4()]));
  const flatX=new V(1,0,0), maxBeforeWalk=walkSeg.start+walkSeg.len;
  function travelYaw(t){
    const from=Math.max(0,t-.11), to=Math.min(maxBeforeWalk-.02,t+.11);
    const a=evaluate(from).pelvis,b=evaluate(to).pelvis;
    const d=b.clone().sub(a).setY(0);
    const q=evaluate(t).q.spine_05.clone().multiply(rt.restQ.spine_05.clone().invert());
    const f=new V(0,0,1).applyQuaternion(q).setY(0);
    const face=Math.atan2(f.x,f.z);
    // When the track nearly stops or curls toward the chair, do not
    // aim a shoe along a noisy instantaneous displacement.
    if(d.lengthSq()<.0025)return face;
    const dir=Math.atan2(d.x,d.z);
    const offset=Math.atan2(Math.sin(dir-face),Math.cos(dir-face));
    return face+THREE.MathUtils.clamp(offset*.33,-.14,.14);
  }
  const plants={};
  if(gaitEnabled){
    const saved=bones.pelvis.position.clone(),q0=Object.fromEntries(MAPPED.map(n=>[n,bones[n].quaternion.clone()]));
    for(const s of ['l','r'])plants[s]=contactTimes[s].map(([start,end,when])=>{
      const pose=evaluate(when);applyPose(pose);
      return {start,end,ankle:wpos('foot_'+s,new V()),yaw:travelYaw(when)+(s==='l'?.105:-.105)};
    });
    bones.pelvis.position.copy(saved);
    for(const n of MAPPED)bones[n].quaternion.copy(q0[n]);
    scene.updateMatrixWorld(true);
  }
  const rad=THREE.MathUtils.degToRad;
  function gaitPass(t) {
    for(const n of gaitBones)gaitCloth[n].identity();
    if(!gaitEnabled||t>=maxBeforeWalk-.01)return;
    const fade=smooth((t+.06)/.15)*(1-smooth((t-(maxBeforeWalk-.25))/.24));
    for(const n of gaitBones){bones[n].updateWorldMatrix(true,false);before[n].copy(bones[n].matrixWorld).invert();}
    const specs=[],heading=travelYaw(t);
    for(const s of ['l','r']){
      const foot=bones['foot_'+s],base=wquat('foot_'+s),raw=wpos('foot_'+s,new V());
      const baseZ=new V(0,0,1).applyQuaternion(base.clone().multiply(rt.restQ['foot_'+s].clone().invert()));
      const rawPitch=Math.atan2(baseZ.y,Math.hypot(baseZ.x,baseZ.z));
      const hold=plants[s].find(o=>t>=o.start&&t<=o.end);
      const near=hold||plants[s].find(o=>t>o.start-.095&&t<o.end+.095);
      const inW=near?smooth((t-near.start+.08)/.12):0,outW=near?1-smooth((t-near.end+.05)/.145):0;
      const w=inW*outW*fade;
      const u=near?THREE.MathUtils.clamp((t-near.start)/(near.end-near.start),0,1):0;
      const duty=Boolean(hold);
      const rocker=rad(12)*(1-smooth(u/.24))-rad(28)*smooth((u-.72)/.28);
      const yaw0=heading+(s==='l'?.105:-.105);
      const turn=near?Math.atan2(Math.sin(near.yaw-yaw0),Math.cos(near.yaw-yaw0)):0;
      const pitch=THREE.MathUtils.lerp(THREE.MathUtils.clamp(rawPitch,rad(-38),rad(25)),rocker,w);
      const yaw=yaw0+THREE.MathUtils.clamp(turn,-.38,.38)*w;
      const q=base.clone().slerp(new Q().setFromAxisAngle(UP,yaw).multiply(new Q().setFromAxisAngle(flatX,-pitch)).multiply(rt.restQ['foot_'+s]),fade);
      const target=raw.clone();
      if(near){
        const toeRock=.12*(1-Math.cos(Math.max(0,-rocker)));
        target.x=THREE.MathUtils.lerp(raw.x,near.ankle.x+Math.sin(yaw)*toeRock,w);
        target.z=THREE.MathUtils.lerp(raw.z,near.ankle.z+Math.cos(yaw)*toeRock,w);
      }
      specs.push({s,q,target,w,duty,rawGap:soleLow(s).d});
    }
    const inSupport=specs.filter(x=>x.duty);
    if(!inSupport.length)specs.reduce((a,b)=>a.rawGap<b.rawGap?a:b).duty=true;
    function fit(spec) {
      const {s,target,q,w,duty,rawGap}=spec;
      const ball=bones['ball_'+s];ball.quaternion.copy(ballRestQ[s]);
      if(duty){
        const foot=bones['foot_'+s];setWorldQ(foot,q);
        const estimate=soleLow(s).d;
        target.y=THREE.MathUtils.lerp(target.y,wpos('foot_'+s,new V()).y-estimate,fade);
      }
      solveLeg(s,target,q);
      toeFlex(s);
      // A planted heel/toe is anchored on the visible shoe sole, not the ankle.
      const desired=duty?.0008+(1-fade)*Math.max(0,rawGap):Math.max(.009*fade,Math.min(.04,rawGap)*.45);
      for(let j=0;j<7;j++){
        const d=soleLow(s).d;const correction=duty ? desired-d : Math.max(0,desired-d);
        if(Math.abs(correction)<.00065)break;
        target.y+=THREE.MathUtils.clamp(correction,-.10,.10);
        ball.quaternion.copy(ballRestQ[s]);solveLeg(s,target,q);toeFlex(s);
      }
      Object.assign(legDbg[s],{planted:duty,lockW:+w.toFixed(2),gait:true});
    }
    for(const spec of specs)fit(spec);

    const live=inSupport.length?inSupport:specs.filter(x=>x.duty);
    // Flat support: resolve the hip-to-ankle reach before the final solve,
    // otherwise a straight knee pulls the nominally locked shoe along the floor.
    const rootShift=new V();
    for(const spec of live){
      const {s,target,w}=spec, gate=smooth((w-.65)/.25)*fade;
      if(gate<.001)continue;
      const hip=wpos('thigh_'+s,new V()),knee=wpos('calf_'+s,new V()),ankle=wpos('foot_'+s,new V());
      const want=new V(target.x,ankle.y+(.0008-soleLow(s).d),target.z);
      const dir=want.sub(hip),d=dir.length(),reach=hip.distanceTo(knee)+knee.distanceTo(ankle)-.004;
      if(d>reach)rootShift.addScaledVector(dir,Math.min(.045,d-reach)*gate/d);
    }
    rootShift.clampLength(0,.045);
    const gap=Math.min(...live.map(x=>soleLow(x.s).d));
    if(gap>.003&&fade>.92)rootShift.y-=Math.min(.038,gap*.87)*fade;
    if(rootShift.lengthSq()>.00000016){
      setWorldP(bones.pelvis,wpos('pelvis',new V()).add(rootShift));
      for(const spec of specs)fit(spec);
    }
    for(const n of gaitBones){bones[n].updateWorldMatrix(true,false);gaitCloth[n].multiplyMatrices(bones[n].matrixWorld,before[n]);}
  }

  function settleUpperBack(weight) {
    if (!crewFit || weight <= 0) { jerseyChestDelta.identity(); return; }
    bones.spine_05.updateWorldMatrix(true, false);
    priorChest.copy(bones.spine_05.matrixWorld).invert();
    const offsets = [['spine_01', -.16], ['spine_03', -.20], ['spine_05', .11],
      ['neck_01', .07], ['neck_02', .025], ['head', 0]];
    const posed = offsets.map(([name]) => wquat(name));
    offsets.forEach(([name, angle], i) => {
      seatRotation.setFromAxisAngle(chairLeft, angle * weight);
      setWorldQ(bones[name], posed[i].premultiply(seatRotation));
    });
    jerseyChestDelta.multiplyMatrices(bones.spine_05.matrixWorld, priorChest);
  }

  // ---- gaze: neck and head turn toward a target (the screen, or ahead)
  const FWD = new V(0, 0, 1);
  let previousGaze = null;
  function gaze(target, weight, deltaTime) {
    const chest = wquat('spine_05').multiply(rt.restQ.spine_05.clone().invert());
    const raw = wquat('head').multiply(rt.restQ.head.clone().invert());
    const inv = chest.clone().invert();
    const aim = wpos('head', new V());
    const to = target.clone().sub(aim).normalize().applyQuaternion(inv);
    const forward = FWD.clone().applyQuaternion(raw).applyQuaternion(inv);
    const angles = v => [Math.atan2(v.x, v.z), -Math.asin(THREE.MathUtils.clamp(v.y, -1, 1))];
    const [lookYaw, lookPitch] = angles(to), [rawYaw, rawPitch] = angles(forward);
    const limit = THREE.MathUtils.clamp;
    const dy = Math.atan2(Math.sin(lookYaw - rawYaw), Math.cos(lookYaw - rawYaw));
    const range = THREE.MathUtils.lerp(0.48, 1.02, seatedness(t));
    const yaw = limit(rawYaw + limit(dy, -range, range) * weight, -0.76, 0.76);
    const pitch = limit(rawPitch + limit(lookPitch - rawPitch, -0.38, 0.38) * weight, -0.44, 0.42);
    // Keep head roll from the actor but damp it, and distribute the pose as
    // cumulative world-space corrections so neck motion is not counted twice.
    const rawLocal = inv.clone().multiply(raw);
    const er = new THREE.Euler().setFromQuaternion(rawLocal, 'YXZ');
    const desired = chest.clone().multiply(new Q().setFromEuler(new THREE.Euler(
      pitch, yaw, limit(er.z, -0.20, 0.20) * (1 - 0.47 * weight), 'YXZ')));
    const correction = desired.clone().multiply(raw.invert());
    const chain = [['neck_01', 0.14], ['neck_02', 0.39], ['head', 1]];
    const measured = chain.map(([n]) => wquat(n));
    const poses = chain.map(([, influence], i) => new Q().slerp(correction, influence).multiply(measured[i]));
    // Blend the bend from the clip and the gaze over the full cervical
    // chain, instead of accumulating their difference at the skull.
    if (crewFit) for (let i=0;i<2;i++) {
      const [name]=chain[i];
      const frame=chest.clone().slerp(desired,i===0?.34:.67);
      poses[i].slerp(frame.multiply(rt.restQ[name]),i===0?.88:.90);
    }
    if (previousGaze && deltaTime > 0) {
      const dt = Math.min(deltaTime, 0.1);
      const ease = 1 - Math.exp(-dt * 24);
      for (let i = 0; i < poses.length; i++) {
        const last = previousGaze[i], angular = last.angleTo(poses[i]);
        poses[i] = last.clone().slerp(poses[i], Math.min(ease, angular ? 2.45 * dt / angular : 1));
      }
    }
    previousGaze = poses;
    chain.forEach(([n], i) => setWorldQ(bones[n], poses[i]));
  }

  // Resolve a target in the moving torso frame. Smooth local angles, not
  // world rotations: on a turn the head must not lag behind the entire torso.
  let localGaze=null;
  function nativeGaze(target, weight=1, dt=0, preparing=false) {
    const chest=wquat('spine_05').multiply(rt.restQ.spine_05.clone().invert());
    const inv=chest.clone().invert();
    const head=wpos('head',new V());
    const raw=wquat('head').multiply(rt.restQ.head.clone().invert());
    const natural=new THREE.Euler().setFromQuaternion(inv.clone().multiply(raw),'YXZ');
    const direction=target.clone().sub(head).normalize().applyQuaternion(inv);
    const yaw0=Math.atan2(direction.x,direction.z);
    const pitch0=-Math.atan2(direction.y,Math.hypot(direction.x,direction.z));
    const limit=THREE.MathUtils.clamp;
    const available=1-smooth((Math.abs(yaw0)-1.33)/1.62);
    const blend=weight*available;
    const yaw=limit(yaw0,-.96,.96)*blend+limit(natural.y,-.32,.32)*.37*(1-blend);
    const pitch=limit(pitch0,-.37,.59)*blend+limit(natural.x,-.20,.20)*.50*(1-blend);
    const roll=limit(natural.z,-.12,.12)*.28;
    let u=[yaw,pitch,roll];
    if(!preparing){
      if(localGaze&&dt>0){
        const alpha=1-Math.exp(-dt*12.5);
        u=u.map((value,i)=>localGaze[i]+limit((value-localGaze[i])*alpha,-1.85*dt,1.85*dt));
      }
      localGaze=u;
    }
    const relative=new Q().setFromEuler(new THREE.Euler(u[1],u[0],u[2],'YXZ'));
    const desired=chest.clone().multiply(relative);
    // Keep the cervical line continuous and cap how much bend the skull alone carries.
    const influence=[['neck_01',.25],['neck_02',.57],['head',1]];
    const poses=influence.map(([name,part])=>chest.clone().slerp(desired,part).multiply(rt.restQ[name]));
    influence.forEach(([n],i)=>setWorldQ(bones[n],poses[i]));
    return {fwd:FWD.clone().applyQuaternion(desired),target};
  }

  // ---- hands: fingers in a relaxed curl (the clips carry no finger motion),
  // forearm twist bones share the wrist's roll
  (function relaxFingers() {
    for (const s of ['l', 'r']) {
      const mid = (n) => wpos(`${n}_${s}`, new V());
      const across = mid('index_01').sub(mid('pinky_01'));
      const along = mid('middle_02').sub(mid('middle_01'));
      const palm = new V().crossVectors(across, along).normalize();
      const inward = new V(s === 'l' ? -1 : 1, 0, 0);
      if (palm.dot(inward) < 0) palm.negate();
      ['index', 'middle', 'ring', 'pinky'].forEach((f, fi) => {
        [0.28, 0.42, 0.3].forEach((ang, j) => {
          const n = `${f}_0${j + 1}_${s}`, c = `${f}_0${j + 2}_${s}`;
          if (!bones[n]) return;
          const dir = (bones[c] ? wpos(c, new V()) : wpos(n, new V()).add(along)).sub(wpos(n, new V())).normalize();
          const axis = new V().crossVectors(dir, palm).normalize();
          setWorldQ(bones[n], new Q().setFromAxisAngle(axis, ang * (1 + 0.12 * fi)).multiply(wquat(n)));
        });
      });
      for (const [n, ang] of [['thumb_02', 0.15], ['thumb_03', 0.2]]) {
        const b = bones[`${n}_${s}`];
        if (!b) continue;
        const dir = new V().subVectors(wpos(`${n}_${s}`, new V()), wpos(`thumb_01_${s}`, new V())).normalize();
        setWorldQ(b, new Q().setFromAxisAngle(new V().crossVectors(dir, palm).normalize(), ang).multiply(wquat(`${n}_${s}`)));
      }
    }
  }());
  // which way the palm faces, from the knuckle line and the fingers (built in the rest pose, palms in)
  const palmSign = {};
  for (const s of ['l', 'r']) {
    const h = wpos(`hand_${s}`), along = wpos(`middle_01_${s}`).sub(h);
    const across = wpos(`index_01_${s}`).sub(wpos(`pinky_01_${s}`));
    palmSign[s] = new V().crossVectors(across, along).x * (s === 'l' ? -1 : 1) > 0 ? 1 : -1;
  }
  const twistRest = {};
  for (const s of ['l', 'r']) for (const n of [`lowerarm_twist_01_${s}`, `lowerarm_twist_02_${s}`]) if (bones[n]) twistRest[n] = bones[n].quaternion.clone();
  function twistPass() {
    for (const s of ['l', 'r']) {
      const lo = wquat(`lowerarm_${s}`), hand = wquat(`hand_${s}`);
      const axis = wpos(`hand_${s}`, new V()).sub(wpos(`lowerarm_${s}`, new V())).normalize();
      // the hand's roll about the forearm axis, relative to the forearm (swing-twist)
      const rel = hand.clone().multiply(rt.restQ[`hand_${s}`].clone().invert())
        .premultiply(lo.clone().multiply(rt.restQ[`lowerarm_${s}`].clone().invert()).invert());
      const ax = axis.clone().applyQuaternion(lo.clone().multiply(rt.restQ[`lowerarm_${s}`].clone().invert()).invert());
      const proj = ax.multiplyScalar(ax.dot(new V(rel.x, rel.y, rel.z)));
      const tw = new Q(proj.x, proj.y, proj.z, rel.w).normalize();
      let ang = 2 * Math.atan2(new V(tw.x, tw.y, tw.z).length(), tw.w);
      if (new V(tw.x, tw.y, tw.z).dot(ax) < 0) ang = -ang;
      if (ang > Math.PI) ang -= 2 * Math.PI;
      [[`lowerarm_twist_01_${s}`, 0.33], [`lowerarm_twist_02_${s}`, 0.66]].forEach(([n, f]) => {
        if (!bones[n]) return;
        bones[n].quaternion.copy(twistRest[n]);
        bones[n].updateWorldMatrix(false, false);
        setWorldQ(bones[n], new Q().setFromAxisAngle(axis, ang * f).multiply(wquat(n)));
      });
    }
  }

  // ---- seated, the forearms lie on the armrests: the elbow goes onto the
  // armrest line (raised by the forearm's flesh) at upper-arm length from the
  // shoulder, the wrist onto it a forearm length further on, the hand palm
  // down with its fingers following the forearm and tipping 3 deg down.
  // Reclined, the shoulders sit behind the armrest's end: the line runs on
  // behind it (the elbow hangs just past the end, the forearm lies on it), and
  // where the line is out of reach the elbow stops as close as it gets.
  // Weight: in once the trunk has settled back.
  const FLESH = 0.045, WRIST = 0.045, BEHIND = 0.25;   // elbow and wrist joints over the armrest top; line beyond its back end (m)
  const armW = (tau) => smooth((tau - sitDown - 1.2) / 1.0);
  const lerpQ = new Q();
  const turnTo = (n, from, to, w) => {
    const q = fromTo(from, to).multiply(wquat(n));
    setWorldQ(bones[n], lerpQ.copy(wquat(n)).slerp(q, w));
  };
  // the point of the line B + u dir (u in [lo, hi]) at distance r from c, the forward one; else the nearest
  const onLine = (B, dir, lo, hi, c, r) => {
    const m = B.clone().sub(c), pb = m.dot(dir), disc = pb * pb - (m.lengthSq() - r * r);
    const u = THREE.MathUtils.clamp(disc >= 0 ? -pb + Math.sqrt(disc) : -pb, lo, hi);
    return { u, p: c.clone().add(B.clone().addScaledVector(dir, u).sub(c).setLength(r)) };
  };
  function restArms(w) {
    if (w <= 0) return;
    for (const s of ['l', 'r']) {
      const [B0, F0] = armRest[s];
      const sh = wpos(`upperarm_${s}`), el = wpos(`lowerarm_${s}`), wr = wpos(`hand_${s}`);
      const a = sh.distanceTo(el), b = el.distanceTo(wr);
      const D = F0.clone().sub(B0), len = D.length(), dir = D.divideScalar(len);
      const E = onLine(B0.clone().setY(B0.y + FLESH), dir, -BEHIND, len, sh, a);
      turnTo(`upperarm_${s}`, el.clone().sub(sh), E.p.clone().sub(sh), w);
      const el2 = wpos(`lowerarm_${s}`), wr2 = wpos(`hand_${s}`);
      const W = onLine(B0.clone().setY(B0.y + WRIST), dir, E.u, len - 0.06, el2, b);   // the hand stays on the armrest, short of its rounded front end
      turnTo(`lowerarm_${s}`, wr2.clone().sub(el2), W.p.clone().sub(el2), w);
      // hand: fingers along the forearm, tipped 3 deg down; palm toward the armrest
      const h = wpos(`hand_${s}`), fa = h.clone().sub(wpos(`lowerarm_${s}`)).normalize();
      const along = wpos(`middle_02_${s}`).sub(h).normalize();   // to the first knuckle: the line the hand lies along
      const across = wpos(`index_01_${s}`).sub(wpos(`pinky_01_${s}`));
      const palm = new V().crossVectors(across, along).normalize();
      palm.multiplyScalar(palmSign[s]);
      const side = new V().crossVectors(fa, UP).normalize();
      const wantAlong = fa.clone().applyAxisAngle(side, -0.05).normalize();
      const q1 = fromTo(along, wantAlong);
      const palm1 = palm.clone().applyQuaternion(q1);
      const down = UP.clone().negate().addScaledVector(wantAlong, UP.dot(wantAlong)).normalize();
      palm1.addScaledVector(wantAlong, -palm1.dot(wantAlong)).normalize();
      let roll = palm1.angleTo(down);
      if (new V().crossVectors(palm1, down).dot(wantAlong) < 0) roll = -roll;
      const q = new Q().setFromAxisAngle(wantAlong, roll).multiply(q1).multiply(wquat(`hand_${s}`));
      setWorldQ(bones[`hand_${s}`], lerpQ.copy(wquat(`hand_${s}`)).slerp(q, w));
    }
  }

  // ---- where he looks
  const look = (tau) => {
    const g = new V(screen.x + 0.12 * Math.sin(tau * 0.31), screen.y + 0.045 * Math.sin(tau * 0.43 + 1), screen.z);
    const walkW = 1 - smooth((tau - (walkSeg.start - 0.3)) / 0.6) + smooth((tau - (sitSeg.start + 1.8)) / 1.5);
    return { at: g, w: THREE.MathUtils.clamp(walkW, 0, 1) * (0.72 + 0.22 * seatedness(tau)) };
  };

  let t = 0, lastT = 0;
  return {
    nativeGaze, jerseyChestDelta, neckLength, neckRatio, legDbg, gaitCloth, gaitEnabled, total, segs, roomFrame, sitYaw, pelvisSeat, seat, chairFwd, screen, armRest, evaluate, rt, seatedness, floorAt, sole, soleLow,
    get time() { return t; },
    restart(offset = 0) { t = offset; lastT = offset; previousGaze = null; localGaze=null; rig.restartBlinks(offset); for (const L of legs) { L.lock = null; L.lockW = 0; L.last = null; L.wasPlanted = false; } },
    update(dt) {
      t += dt;
      for(const [bone,offset] of neckSegments)bone.position.copy(offset).multiplyScalar(neckRatio);
      const pose = evaluate(t);
      applyPose(pose);
      // on his feet one sole is always on the floor: trials differ by a few
      // centimetres in hips height, so the hips drop by the lower foot's gap
      const stand = 1 - seatedness(t);
      for (const {s} of legs) bones['ball_' + s].quaternion.copy(ballRestQ[s]);
      if (stand > 0) {
        const gap = Math.min(soleLow('l').d, soleLow('r').d);
        if (gap > 0) {
          pose.pelvis.y -= gap * stand;
          applyPose(pose);
        }
      }
      const feet = readFeet();                 // where the clip puts the feet
      if (seatedness(t) > 0) {
        seatAdjust(pose, t);
        applyPose(pose);
      }
      if (!globalThis.astraNoLegs) legPass(feet, t - lastT, smooth((seatedness(t) - 0.15) / 0.70));   // debug switch: the raw clip legs
      if (!globalThis.astraNoLegs) gaitPass(t);
      lastT = t;
      settleUpperBack(smooth((t - sitDown - .8) / 1.15));
      // Keep a small chest excursion while the pelvis rests on the seat.
      const breath = Math.sin(1.38 * t + 0.21 * Math.sin(0.53 * t)) * 0.008 * seatedness(t);
      bones.spine_05.rotateOnAxis(chairLeft.clone().applyQuaternion(wquat('spine_05').invert()), breath);
      bones.spine_05.updateWorldMatrix(false, true);
      restArms(armW(t));
      twistPass();
      const g = look(t);
      if (!globalThis.astraNoGaze) {
        if(rig.nativeSkeleton){
          const h=wpos('head',new V()),p=wpos('pelvis',new V());
          const follow=evaluate(Math.min(total,t+.37)).pelvis.clone();
          const forward=follow.sub(p).setY(0);
          const base=FWD.clone().applyQuaternion(wquat('spine_05').multiply(rt.restQ.spine_05.clone().invert())).setY(0).normalize();
          const moving=forward.lengthSq()>.005&&forward.normalize().dot(base)>.20;
          const ahead=h.clone().addScaledVector(moving?forward:base,1.4);
          const settle=seatedness(t);
          // Glance down while finding the seat, without turning around on a backward step.
          const checkSeat=smooth((t-sitSeg.start)/.7)*(1-smooth((t-sitDown-.28)/.80));
          ahead.y-=.34*checkSeat;
          if(settle>0)ahead.lerp(g.at,smooth((settle-.25)/.72));
          nativeGaze(ahead,.94,dt);
        }else gaze(g.at,g.w,dt);
      }
      
      const i = segs.findIndex((s) => t < s.start + s.len);
      const role = segs[i < 0 ? segs.length - 1 : i].role;
      return { walk: 'walking to the chair', sit: 'sitting down', seated: 'seated, watching the screen' }[role];
    },
  };
}

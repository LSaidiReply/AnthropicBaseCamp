// Motion capture on the MetaHuman: BVH clips (CMU motion capture database,
// subject 113/114, see public/mocap/README.md) parsed here and retargeted onto
// the GLB's body skeleton.
//
// Retarget: every mapped target bone takes the source bone's world rotation
// change since the source rest pose (the BVH OFFSET T-pose), applied after a
// fixed correction that turns the target's rest frame (bone direction plus a
// hint axis) onto the source's rest frame. Hips travel is scaled by the
// leg-length ratio, so stride lengths match the MetaHuman's legs.
import * as THREE from 'three';

const V = THREE.Vector3, Q = THREE.Quaternion;
const UP = new V(0, 1, 0), LEFT = new V(1, 0, 0), FWD = new V(0, 0, 1);

export function parseBVH(text, name) {
  const tok = text.split(/\s+/).filter(Boolean);
  const joints = [];
  const stack = [];
  let i = 0;
  while (tok[i] !== 'MOTION') {
    const t = tok[i];
    if (t === 'ROOT' || t === 'JOINT') {
      joints.push({ name: tok[i + 1], parent: stack.length ? stack[stack.length - 1] : -1, channels: [], offset: new V() });
      i += 2;
    } else if (t === 'End') {
      joints.push({ name: `${joints[stack[stack.length - 1]].name}_end`, parent: stack[stack.length - 1], channels: [], offset: new V(), end: true });
      i += 2;
    } else if (t === '{') { stack.push(joints.length - 1); i++; }
    else if (t === '}') { stack.pop(); i++; }
    else if (t === 'OFFSET') { joints[joints.length - 1].offset.set(+tok[i + 1], +tok[i + 2], +tok[i + 3]); i += 4; }
    else if (t === 'CHANNELS') {
      const n = +tok[i + 1];
      joints[joints.length - 1].channels = tok.slice(i + 2, i + 2 + n);
      i += 2 + n;
    } else i++;
  }
  const frames = +tok[i + 2];
  const dt = +tok[i + 5];
  const data = tok.slice(i + 6).map(Number);
  const stride = data.length / frames;
  // per frame: root position + local quaternion per joint
  const nj = joints.length;
  const pos = new Float32Array(frames * 3);
  const rot = new Float32Array(frames * nj * 4);
  const e = new Q(), r = new Q();
  const axes = { X: LEFT, Y: UP, Z: FWD };
  for (let f = 0; f < frames; f++) {
    let k = f * stride;
    joints.forEach((j, ji) => {
      r.identity();
      for (const c of j.channels) {
        const v = data[k++];
        if (c.endsWith('position')) pos[f * 3 + 'XYZ'.indexOf(c[0])] = v;
        else r.multiply(e.setFromAxisAngle(axes[c[0]], THREE.MathUtils.degToRad(v)));
      }
      r.toArray(rot, (f * nj + ji) * 4);
    });
  }
  const index = Object.fromEntries(joints.map((j, k) => [j.name, k]));
  // rest pose (all rotations zero): joint positions from the offsets
  const rest = [];
  joints.forEach((j, k) => { rest[k] = j.parent < 0 ? j.offset.clone() : rest[j.parent].clone().add(j.offset); });
  return { name, joints, index, frames, dt, duration: (frames - 1) * dt, pos, rot, rest };
}

// Pose of a clip at time t (seconds, clamped): world quaternions and positions
// of every joint, in the clip's own space and units.
export function samplePose(clip, t, out) {
  const nj = clip.joints.length;
  const x = THREE.MathUtils.clamp(t / clip.dt, 1, clip.frames - 1);   // frame 0 is the T-pose
  const f0 = Math.floor(x), f1 = Math.min(f0 + 1, clip.frames - 1), u = x - f0;
  out = out || { q: clip.joints.map(() => new Q()), p: clip.joints.map(() => new V()) };
  const a = new Q(), b = new Q();
  clip.joints.forEach((j, k) => {
    a.fromArray(clip.rot, (f0 * nj + k) * 4);
    b.fromArray(clip.rot, (f1 * nj + k) * 4);
    a.slerp(b, u);
    if (j.parent < 0) {
      out.q[k].copy(a);
      out.p[k].fromArray(clip.pos, f0 * 3).lerp(new V().fromArray(clip.pos, f1 * 3), u);
    } else {
      out.q[k].copy(out.q[j.parent]).multiply(a);
      out.p[k].copy(j.offset).applyQuaternion(out.q[j.parent]).add(out.p[j.parent]);
    }
  });
  return out;
}

// target bone <- source joint, with the joints that give each one's rest
// direction ([source from, source to], [target from, target to]) and the hint
// axis that fixes the roll about it.
const MAP = [
  ['pelvis', 'Hips', ['RightUpLeg', 'LeftUpLeg'], ['thigh_r', 'thigh_l'], UP],
  ['spine_01', 'LowerBack', ['LowerBack', 'Spine'], ['spine_01', 'spine_03'], LEFT],
  ['spine_03', 'Spine', ['Spine', 'Spine1'], ['spine_03', 'spine_05'], LEFT],
  ['spine_05', 'Spine1', ['Spine1', 'Neck1'], ['spine_05', 'neck_01'], LEFT],
  ['neck_01', 'Neck', ['Neck', 'Neck1'], ['neck_01', 'neck_02'], LEFT],
  ['neck_02', 'Neck1', ['Neck1', 'Head'], ['neck_02', 'head'], LEFT],
  ['head', 'Head', ['Head', 'Head_end'], null, LEFT],
];
for (const [s, S] of [['l', 'Left'], ['r', 'Right']]) {
  MAP.push(
    [`clavicle_${s}`, `${S}Shoulder`, [`${S}Shoulder`, `${S}Arm`], [`clavicle_${s}`, `upperarm_${s}`], FWD],
    [`upperarm_${s}`, `${S}Arm`, [`${S}Arm`, `${S}ForeArm`], [`upperarm_${s}`, `lowerarm_${s}`], FWD],
    [`lowerarm_${s}`, `${S}ForeArm`, [`${S}ForeArm`, `${S}Hand`], [`lowerarm_${s}`, `hand_${s}`], FWD],
    [`hand_${s}`, `${S}Hand`, [`${S}Hand`, `${S}HandIndex1`], [`hand_${s}`, `middle_01_${s}`], FWD],
    [`thigh_${s}`, `${S}UpLeg`, [`${S}UpLeg`, `${S}Leg`], [`thigh_${s}`, `calf_${s}`], FWD],
    [`calf_${s}`, `${S}Leg`, [`${S}Leg`, `${S}Foot`], [`calf_${s}`, `foot_${s}`], FWD],
    [`foot_${s}`, `${S}Foot`, [`${S}Foot`, `${S}ToeBase`], [`foot_${s}`, `ball_${s}`], UP],
  );
}
export const MAPPED = MAP.map((m) => m[0]);
// not the feet: in the takes' stance a foot sits at its BVH rest pitch (113_25: left 12 to 14 deg against 13, right 16 to 18 against 19),
// while a standing moment has one heel a little up, which put the walk on one tiptoe
const NEUTRAL = /^(pelvis|spine|neck|head|clavicle|thigh|calf)/;

function basis(dir, hint) {
  const x = dir.clone().normalize();
  const z = hint.clone().addScaledVector(x, -hint.dot(x)).normalize();
  const y = new V().crossVectors(z, x);
  return new THREE.Matrix4().makeBasis(x, y, z);
}

// Retargeter for one target skeleton. `bones`: name -> THREE.Bone of the body
// skeleton, in its rest pose, with world matrices up to date. All target
// quantities are in the skeleton's world space (the room, the holder being the
// identity), floor at y = `floorY`.
export function makeRetarget(bones, floorY = 0) {
  const wq = (n) => bones[n].getWorldQuaternion(new Q());
  const wp = (n) => bones[n].getWorldPosition(new V());
  const restQ = Object.fromEntries(MAPPED.map((n) => [n, wq(n)]));
  const tPelvis = wp('pelvis');
  const tAnkle = (wp('foot_l').y + wp('foot_r').y) / 2;
  const tLeg = wp('thigh_l').distanceTo(wp('calf_l')) + wp('calf_l').distanceTo(wp('foot_l'));
  const cache = new Map();

  // Per source skeleton: corrections and scale. The trunk, head, thighs and calves are
  // calibrated on a neutral standing moment of the same actor
  // (clip.neutral = {clip, t0, t1}): there the target takes its own rest pose,
  // since the BVH zero pose is no physical neutral for them (it tips the head
  // back by 25 degrees). The arms keep the T-pose calibration (their rest
  // directions are the T-pose's).
  function prep(clip) {
    if (cache.has(clip.name)) return cache.get(clip.name);
    const R = (n) => clip.rest[clip.index[n]];
    const corr = {};
    for (const [t, , sDir, tDir, hint] of MAP) {
      const sd = R(sDir[1]).clone().sub(R(sDir[0]));
      const td = tDir ? wp(tDir[1]).sub(wp(tDir[0])) : UP.clone();
      const mS = basis(sd, hint), mT = basis(td, hint);
      corr[t] = new Q().setFromRotationMatrix(mS.multiply(mT.transpose()));   // target rest frame -> source rest frame
    }
    const sLeg = R('LeftUpLeg').distanceTo(R('LeftLeg')) + R('LeftLeg').distanceTo(R('LeftFoot'));
    const k = tLeg / sLeg;
    const sAnkle = (R('LeftFoot').y + R('RightFoot').y) / 2 - Math.min(R('LeftToeBase').y, R('RightToeBase').y);
    let hipsN = null;
    const N = clip.neutral;
    if (N) {
      const acc = {}, n = 12;
      let yaw = 0, hy = 0;
      for (let i = 0; i < n; i++) {
        const tt = N.t0 + (N.t1 - N.t0) * i / (n - 1);
        const f = clipFrame(N.clip, tt);
        yaw += f.yaw / n;
        hy += f.pose.p[N.clip.index.Hips].y / n;
        for (const [t, s] of MAP) {
          if (!NEUTRAL.test(t)) continue;
          const q = f.pose.q[N.clip.index[s]];
          if (!acc[t]) acc[t] = new THREE.Vector4();
          const sgn = acc[t].lengthSq() && acc[t].dot(new THREE.Vector4(q.x, q.y, q.z, q.w)) < 0 ? -1 : 1;
          acc[t].add(new THREE.Vector4(q.x, q.y, q.z, q.w).multiplyScalar(sgn));
        }
      }
      const face = new Q().setFromAxisAngle(UP, yaw);
      for (const t in acc) {
        const a = acc[t].normalize();
        corr[t] = new Q(a.x, a.y, a.z, a.w).invert().multiply(face);
      }
      hipsN = hy;
    }
    const p = { corr, k, sAnkle, hipsN };
    cache.set(clip.name, p);
    return p;
  }

  // Source pose (samplePose) -> target pose {q: name -> world quat, pelvis: world pos},
  // the clip placed in the room by `place` = {yaw, x, z} (clip origin -> room).
  function convert(clip, pose, place, out) {
    const { corr, k, sAnkle, hipsN } = prep(clip);
    const yawQ = new Q().setFromAxisAngle(UP, place.yaw);
    out = out || {};
    out.q = out.q || {};
    out.pelvis = out.pelvis || new V();
    for (const [t, s] of MAP) {
      const q = out.q[t] || (out.q[t] = new Q());
      q.copy(yawQ).multiply(pose.q[clip.index[s]]).multiply(corr[t]).multiply(restQ[t]);
    }
    const h = pose.p[clip.index.Hips];
    out.pelvis.set(h.x * k, 0, h.z * k).applyQuaternion(yawQ);
    out.pelvis.x += place.x;
    out.pelvis.z += place.z;
    // hips height: relative to the neutral standing height when calibrated,
    // else the source's height over its ankle line, scaled, over the target's
    out.pelvis.y = hipsN !== null ? tPelvis.y + (h.y - hipsN) * k : tAnkle + (h.y - sAnkle) * k;
    return out;
  }
  return { convert, prep, tPelvis, tLeg, restQ };
}

// Facing yaw (radians, 0 = +Z) and hips ground position of a clip at time t, in clip space.
export function clipFrame(clip, t) {
  const pose = samplePose(clip, t);
  const l = pose.p[clip.index.LeftUpLeg].clone().sub(pose.p[clip.index.RightUpLeg]);
  const h = pose.p[clip.index.Hips];
  return { yaw: Math.atan2(-l.z, l.x), x: h.x, z: h.z, pose };
}

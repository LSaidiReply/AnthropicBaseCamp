// Skeleton helpers for the MetaHuman GLB: finds the body skeleton (posed by
// the performer from motion capture), keeps the face skeleton's shared bones
// on the body's world transforms, blinks.
// The face skeleton's lower spine has other proportions, so copying local
// rotations (as the viewer's idle does) would drift the neck by centimetres
// once the hips tilt; it takes the body's world transforms instead.
import * as THREE from 'three';

const SHARED = ['pelvis', 'spine_01', 'spine_02', 'spine_03', 'spine_04', 'spine_05', 'neck_01', 'neck_02', 'head',
  'clavicle_l', 'clavicle_r', 'upperarm_l', 'upperarm_r', 'lowerarm_l', 'lowerarm_r', 'hand_l', 'hand_r',
  'thigh_l', 'thigh_r', 'calf_l', 'calf_r', 'foot_l', 'foot_r'];

export function makeRig(root, parser, nativeSkeleton = null) {
  // GLTFLoader suffixes duplicate node names (pelvis_1...); use the glTF ones.
  const gltfName = (o) => {
    const a = parser?.associations.get(o);
    return a?.nodes !== undefined ? parser.json.nodes[a.nodes].name : o.name;
  };
  const skels = [];
  root.traverse((o) => { if (o.isSkinnedMesh && !skels.includes(o.skeleton)) skels.push(o.skeleton); });
  const maps = skels.map((sk) => Object.fromEntries(sk.bones.map((b) => [gltfName(b), b])));
  // the body skeleton: the biggest one with arms and legs and no facial rig
  const lead = nativeSkeleton ? maps[skels.indexOf(nativeSkeleton)] : maps.filter((m) => m.upperarm_l && m.thigh_l && !m.FACIAL_C_FacialRoot)
    .sort((a, b) => Object.keys(b).length - Object.keys(a).length)[0];
  if (!lead) throw new Error('rig: no body skeleton');
  const face = maps.find((m) => m.FACIAL_C_FacialRoot) || null;
  const followers = maps.filter((m) => m !== lead);
  const names = (nativeSkeleton ? nativeSkeleton.bones.map(gltfName) : SHARED).filter((n) => lead[n]);

  // Hair and brow cards are rigid meshes under the face armature object.
  if (face?.head) {
    const rigid = [];
    root.traverse((o) => {
      if (o.isMesh && !o.isSkinnedMesh && /^(Hair|Eyebrows|Beard|Mustache)_/.test(gltfName(o))) rigid.push(o);
    });
    root.updateMatrixWorld(true);
    for (const o of rigid) face.head.attach(o);
  }

  // Measured once in the rest pose.
  root.updateMatrixWorld(true);
  const offsets = followers.map((m) => Object.fromEntries(names.filter((n) => m[n])
    .map((n) => [n, lead[n].matrixWorld.clone().invert().multiply(m[n].matrixWorld)])));
  let sole = Infinity;
  root.traverse((o) => {
    if (o.isMesh && /^Shoe_/.test(gltfName(o))) {
      o.geometry.computeBoundingBox();
      sole = Math.min(sole, o.geometry.boundingBox.clone().applyMatrix4(o.matrixWorld).min.y);
    }
  });
  const blinkMeshes = [];
  root.traverse((o) => {
    const d = o.morphTargetDictionary;
    if (d && d.eyeBlinkLeft !== undefined) blinkMeshes.push([o, d.eyeBlinkLeft, d.eyeBlinkRight]);
  });

  const mw = new THREE.Matrix4(), pinv = new THREE.Matrix4();
  let nextBlink = 1.5, blinkStart = -1;

  return {
    bones: lead,
    gltfName,
    groundLift: Number.isFinite(sole) ? -sole : 0,   // raise so the soles touch y = 0
    // After the body is posed: face skeleton follows, eyes blink.
    finish(t) {
      root.updateMatrixWorld(true);
      followers.forEach((m, k) => {
        for (const n of names) {               // parents come first
          const b = m[n];
          if (!b) continue;
          mw.multiplyMatrices(lead[n].matrixWorld, offsets[k][n]);
          b.matrix.multiplyMatrices(pinv.copy(b.parent.matrixWorld).invert(), mw);
          b.matrix.decompose(b.position, b.quaternion, b.scale);
          b.updateMatrixWorld(true);
        }
      });
      // blink every 2.5 to 6 s, 160 ms
      if (t >= nextBlink && blinkStart < 0) blinkStart = t;
      let w = 0;
      if (blinkStart >= 0) {
        const u = (t - blinkStart) / 0.16;
        if (u >= 1 || u < 0) { blinkStart = -1; nextBlink = t + 2.5 + Math.random() * 3.5; } else w = Math.sin(u * Math.PI);
      }
      for (const [o, l, r] of blinkMeshes) {
        o.morphTargetInfluences[l] = w;
        if (r !== undefined) o.morphTargetInfluences[r] = w;
      }
    },
    restartBlinks(t) { nextBlink = t + 1.5; blinkStart = -1; },
  };
}

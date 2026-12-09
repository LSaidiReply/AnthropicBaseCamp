import { clothPose } from './clothPose.js';
import * as THREE from 'three';

// The MetaHuman's tee and trousers, made to read as cloth: fold normal maps
// (blender/garment_detail.py: drape, hem breaks, knee and crotch folds) in
// place of the plain seam maps, a second set for sitting blended in by how
// seated he is, and the fabric's weave tiled over them at its real size
// (Poly Haven cotton jersey and twill, 1k tiles from blender/assets_fetch.py).
const KIND = { Garment_TShirt: 'tee', Garment_Trousers: 'trousers' };
const WEAVE_M = { tee: 0.264, trousers: 0.273 };        // weave tile size, metres
const WEAVE_STRENGTH = { tee: 0.31, trousers: 0.46 };
// linear albedo: a plain black cotton tee (the user adds a logo later), the video's light beige chinos
const COLOR = { tee: [0.026, 0.026, 0.029], trousers: [0.43, 0.373, 0.285] };

export async function loadGarments(base = './garments/') {
  const info = await (await fetch(base + 'garments.json')).json();
  const loader = new THREE.TextureLoader();
  const tex = (file, tile) => loader.loadAsync(base + file).then((t) => {
    t.colorSpace = THREE.NoColorSpace;
    t.flipY = !!tile;                                     // atlases follow glTF's UV convention
    if (tile) t.wrapS = t.wrapT = THREE.RepeatWrapping;
    t.anisotropy = 8;
    return t;
  });
  const out = { info, atlas: {}, weave: {} };
  await Promise.all([
    ...Object.keys(KIND).map(async (n) => {
      out.atlas[n] = { stand: await tex(`${n}_nrm.png`), seated: await tex(`${n}_nrm_seated.png`) };
    }),
    ...Object.values(KIND).map(async (k) => {
      out.weave[k] = { nrm: await tex(`${k}_weave_nrm.jpg`, true), rough: await tex(`${k}_weave_rough.jpg`, true),
        col: await tex(`${k}_weave_col.jpg`, true) };
    }),
  ]);
  return out;
}

// The GLB's cloth materials carry a full white sheen, which with the rect
// lights reads as satin: cotton has a faint one.
function matte(m) {
  if (m.sheenColor) { m.sheenColor.multiplyScalar(0.25); m.sheenRoughness = Math.max(m.sheenRoughness, 0.6); }
}

// Returns setSeated(w): 0 standing .. 1 seated.
export function dressGarments(root, rig, g, useSimulatedTrousers = false, useJersey = false) {
  const seatW = { value: 0 };
  const deformations = [];
  root.traverse((o) => {
    const name = o.isMesh && rig.gltfName(o);
    const kind = KIND[name];
    if (!kind || (kind === "tee" && useJersey)) return;
    if (!(kind === "trousers" && useSimulatedTrousers)) deformations.push(clothPose(o, kind, rig.bones));
    const [aw, ah] = g.info[name].atlas_m;
    const w = g.weave[kind];
    const repeat = new THREE.Vector2(aw / WEAVE_M[kind], ah / WEAVE_M[kind]);
    const tiles = [w.rough, w.col].map((t) => { t = t.clone(); t.repeat.copy(repeat); return t; });
    const m = o.material.clone();
    m.normalMap = g.atlas[name].stand;
    if (kind === "trousers" && useSimulatedTrousers) m.normalScale.multiplyScalar(0.28);
    m.roughnessMap = tiles[0];
    m.roughness = 1.0;
    m.map = tiles[1];                                     // weave brightness, stored at half
    m.color.setRGB(...COLOR[kind]).multiplyScalar(2);
    matte(m);
    m.onBeforeCompile = (sh) => {
      Object.assign(sh.uniforms, {
        seatedMap: { value: g.atlas[name].seated }, seatW: kind === "trousers" && useSimulatedTrousers ? {value:0} : seatW,
        weaveMap: { value: w.nrm }, weaveRepeat: { value: repeat }, weaveStrength: { value: WEAVE_STRENGTH[kind] },
      });
      sh.fragmentShader = sh.fragmentShader
        .replace('#include <normalmap_pars_fragment>', `#include <normalmap_pars_fragment>
          uniform sampler2D seatedMap; uniform float seatW;
          uniform sampler2D weaveMap; uniform vec2 weaveRepeat; uniform float weaveStrength;`)
        .replace('#include <normal_fragment_maps>', `
          vec3 mapN = mix(texture2D(normalMap, vNormalMapUv).xyz, texture2D(seatedMap, vNormalMapUv).xyz, seatW) * 2.0 - 1.0;
          vec3 wN = texture2D(weaveMap, vNormalMapUv * weaveRepeat).xyz * 2.0 - 1.0;
          wN.xy *= weaveStrength;
          mapN = normalize(vec3(mapN.xy + wN.xy, mapN.z * wN.z));   // whiteout blend
          mapN.xy *= normalScale;
          normal = normalize(tbn * mapN);`);
    };
    m.customProgramCacheKey = () => `garment-${kind}`;
    o.material = m;
  });
  const shoulder = new THREE.Vector3();
  const left = new THREE.Vector3(), right = new THREE.Vector3(), pelvis = new THREE.Vector3();
  const forward = new THREE.Vector3(), pelvisQ = new THREE.Quaternion();
  const restPelvisInverse = rig.bones.pelvis.getWorldQuaternion(new THREE.Quaternion()).invert();
  let previousT = NaN, previousRawSway = 0, sway = 0, velocity = 0;
  return (w, t) => {
    seatW.value = w;
    // Use the actual lateral tilt of the torso to let the loose hem hang towards gravity.
    rig.bones.spine_05.getWorldPosition(left);
    rig.bones.pelvis.getWorldPosition(pelvis);
    const across = rig.bones.upperarm_r.getWorldPosition(right).sub(rig.bones.upperarm_l.getWorldPosition(shoulder)).normalize();
    const torso = left.sub(pelvis);
    const raw = THREE.MathUtils.clamp(torso.dot(across) * 6, -0.8, 0.8) * (1 - w);
    const dt = t - previousT;
    if (dt > 0 && dt < 0.12) {
      // Cloth lags the change in torso acceleration rather than repeating a sine.
      const speed = THREE.MathUtils.clamp((raw - previousRawSway) / dt, -4, 4);
      velocity += (speed - velocity) * (1 - Math.exp(-dt * 13));
      sway += (raw - velocity * 0.045 - sway) * (1 - Math.exp(-dt * 18));
    } else if (dt !== 0) { sway = raw; velocity = 0; }
    previousT = t; previousRawSway = raw;
    rig.bones.pelvis.getWorldQuaternion(pelvisQ).multiply(restPelvisInverse);
    forward.set(0, 0, 1).applyQuaternion(pelvisQ).setY(0).normalize();
    const hang = THREE.MathUtils.smoothstep(torso.dot(forward), 0.025, 0.17) * (1 - w * 0.55);
    for (const deform of deformations) deform(w, THREE.MathUtils.clamp(sway, -1, 1), hang);
  };
}

// The MetaHuman's shoes swapped for white leather sneakers (D:/astra_tools:
// blender/sneaker_prep.py, scripts/sneaker_fit.py): meshes in the character's bind
// space carrying the shoes' skin weights, bound to the shoes' skeleton. The shoes
// stay in the scene, hidden: the performer reads their soles for foot contact.
export function wearSneakers(root, rig, sneakers) {
  // The replacement has a lower collar than the original shoe. Tailor the sock
  // inside the shoe so its 3D shell cannot intersect the laces or the tongue.
  root.traverse((sock) => {
    if (!sock.isSkinnedMesh || sock.material.name !== 'Sock_Knit' || sock.userData.courtFit) return;
    sock.userData.courtFit = true;
    const g = sock.geometry.clone(), p = g.attributes.position;
    const mask = new Float32Array(p.count);
    for (let i = 0; i < p.count; i++) {
      const x = p.getX(i), y = p.getY(i), z = p.getZ(i);
      const blend = 1 - THREE.MathUtils.smoothstep(y, 0.067, 0.153);
      const axis = Math.sign(x) * 0.174;
      const back = THREE.MathUtils.lerp(z, -0.022 + (z + 0.022) * 0.66, blend);
      p.setXYZ(i, axis + (x-axis) * (1 - 0.32 * blend), y, back);
      // The hidden foot portion belongs inside the shoe, not on top of it.
      // Clip in bind space to leave only the actual sock shaft and a short tuck.
      const toeRise = THREE.MathUtils.smoothstep(back, -0.02, 0.07) * 0.037;
      mask[i] = y - 0.041 - toeRise;
    }
    g.setAttribute('sockCoverage',new THREE.BufferAttribute(mask,1));
    g.computeVertexNormals();
    sock.geometry = g;
    const m=sock.material.clone();
    m.onBeforeCompile=shader=>{
      shader.vertexShader='attribute float sockCoverage; varying float vSockCoverage;\n'+shader.vertexShader
        .replace('#include <begin_vertex>','#include <begin_vertex>\nvSockCoverage=sockCoverage;');
      shader.fragmentShader='varying float vSockCoverage;\n'+shader.fragmentShader
        .replace('#include <alphatest_fragment>','#include <alphatest_fragment>\nif(vSockCoverage<0.0)discard;');
    };
    m.customProgramCacheKey=()=> 'court-sock-shaft';
    sock.material=m;
    sock.castShadow=false;
  });
  const shoes = [];
  root.traverse((o) => { const m = /^Shoe_([LR])$/.exec(rig.gltfName(o) || ''); if (m && !o.userData.sneaker) shoes.push([o, m[1]]); });
  for (const [shoe, side] of shoes) {
    let skinned = null;
    shoe.traverse((c) => { if (!skinned && c.isSkinnedMesh) skinned = c; });
    const src = sneakers.getObjectByName(`Sneaker_${side}`);
    if (!skinned || !src) continue;
    const shoeModel = new THREE.Group();
    shoeModel.name = 'Sneaker_' + side;
    shoe.parent.add(shoeModel);
    src.traverse((part) => {
      if (!part.isMesh) return;
      const mesh = new THREE.SkinnedMesh(part.geometry, part.material);
      mesh.castShadow = mesh.receiveShadow = true;
      mesh.frustumCulled = false;
      // The materials label the outsole independently from the upper.
      mesh.userData.supportSole = /Cupsole|Gum_Tread/.test(part.material.name) ||
        (src.isMesh && part === src);
      shoeModel.add(mesh);
      mesh.bind(skinned.skeleton, skinned.bindMatrix);
    });
    shoe.visible = false;
    shoe.userData.sneaker = shoeModel;
  }
}

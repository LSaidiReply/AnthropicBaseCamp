import { useEffect, useMemo, useRef, useState } from 'react';
import * as THREE from 'three';
import { useFrame, useLoader, useThree } from '@react-three/fiber';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { DRACOLoader } from 'three/addons/loaders/DRACOLoader.js';
import { prepareCharacter } from '@viewer';
import { makeRig } from './rig.js';
import { createFootShadows } from './footShadows.js';
import { dressUnreal,loadUnrealWardrobe,useUnrealWardrobe } from './unrealWardrobe.js';
import { loadClips, makePerformer, PLAN } from './performer.js';
import { dressGarments, loadGarments, wearSneakers } from './garments.js';
import { initPhysics, makePhysics } from './physics.js';
import { restoreFullBody } from './restoreBody.js';
import { attachJersey,loadJersey } from './recutJersey.js';
import { attachRecutChino, loadRecutChino } from './recutChino.js';
import { attachTrouserCache, loadTrouserCache } from './trouserCache.js';

// The MetaHuman as the viewer shows it (docs/characters/ignis), moved through
// the room by motion capture (performer.js).
const DIR = '../../characters/ignis/';

export default function Character({ room, run, start, onPhase }) {
  const gl = useThree((s) => s.gl);
  const getState = useThree((s) => s.get);
  const gltf = useLoader(GLTFLoader, DIR + 'ignis.glb', (loader) => {
    const draco = new DRACOLoader();
    draco.setDecoderPath('./draco/');
    loader.setDRACOLoader(draco);
  });
  const mappingText = useLoader(THREE.FileLoader, DIR + 'mh_materials.json');
  const sneakers = useLoader(GLTFLoader, DIR + 'sneakers-court.glb');
  const holder = useRef();
  const [clips, setClips] = useState(null);
  const [garments, setGarments] = useState(null);
  useEffect(() => { Promise.all([loadClips(), initPhysics()]).then(([c]) => setClips(c)); Promise.all([loadGarments(), loadTrouserCache(), loadRecutChino(), useUnrealWardrobe() ? loadUnrealWardrobe(DIR) : loadJersey()]).then(setGarments); }, []);
  const rig = useMemo(() => {
    const mappingUrl = new URL(DIR + 'mh_materials.json', location.href).href;
    prepareCharacter(gltf, { renderer: gl, mapping: JSON.parse(mappingText), mappingUrl, charId: 'ignis' });
    gltf.scene.traverse((o) => {
      if (!o.isMesh) return;
      o.castShadow = true;
      o.receiveShadow = true;
      o.frustumCulled = false;            // posed bounds differ from the bind pose
    });
    return makeRig(gltf.scene, gltf.parser);
  }, [gltf, mappingText, gl]);
  const performer = useRef(null);
  const physics = useRef(null);
  const snap = useRef(true);              // after a restart the limbs jump to the pose, then move under physics
  const seatCloth = useRef(null);
  const trousers = useRef(null);
  const jersey = useRef(null);
  const restored = useRef(null);
  const footShadows = useRef(null);
  useEffect(() => {
    if (!clips || !garments) return;
    const [dress,cache,recut,top] = garments;
    const native=useUnrealWardrobe(),tee=native?null:top;
    const crewFit = !!tee && new URLSearchParams(location.search).get("fit") !== "previous";
    seatCloth.current = dressGarments(gltf.scene, rig, dress, !!(cache||recut),native||!!tee);
    if (recut) trousers.current = attachRecutChino(gltf.scene, rig, recut, dress);
    else if (cache) trousers.current = attachTrouserCache(gltf.scene, rig, cache);
    wearSneakers(gltf.scene, rig, sneakers.scene);
    holder.current.position.set(0, rig.groundLift, 0);   // soles on the floor in the rest pose
    holder.current.updateMatrixWorld(true);
    const shorterNeck = !!tee?.body && new URLSearchParams(location.search).get("proportions") !== "previous";
    performer.current = makePerformer({ clips, bones: rig.bones, room, rig, scene: gltf.scene, crewFit, shorterNeck });
    physics.current = makePhysics({ bones: rig.bones, scene: gltf.scene, room, rig });   // keep the validated contacts
    if(performer.current.gaitEnabled)footShadows.current=createFootShadows(getState().scene,performer.current);
    if(native) restored.current=dressUnreal(gltf.scene,top,rig);
    else if(tee?.body) restored.current=restoreFullBody(gltf.scene,tee.body,rig,performer.current);
    if(tee) jersey.current=attachJersey(gltf.scene,rig,tee,dress,crewFit ? performer.current : null,restored.current);
    performer.current.restart(start);
    snap.current = true;
    // console handle; astra.speed = 0 freezes the performance (with restart(t) to inspect a moment)
    // make(plan): a performer for another segment plan, built from the bind pose (for searching plans)
    const make = (plan) => {
      gltf.scene.traverse((o) => { if (o.isSkinnedMesh) o.skeleton.pose(); });
      gltf.scene.updateMatrixWorld(true);
      return makePerformer({ clips, bones: rig.bones, room, rig, scene: gltf.scene, plan });
    };
    window.astra = { THREE, scene: gltf.scene, room, rig, performer: performer.current, physics: physics.current, restoredBody:restored.current, fitJerseyAtCurrentPose: () => { const time=performer.current.time; restored.current?.sync(); trousers.current?.(time,performer.current); jersey.current?.(time); footShadows.current?.update(); }, clips, speed: new URLSearchParams(location.search).has('still') ? 0 : 1, r3f: getState, make, PLAN };
    return () => { footShadows.current?.dispose(); footShadows.current=null; };
  }, [clips, garments, room, rig, gltf, sneakers, getState]);
  useEffect(() => { performer.current?.restart(start); snap.current = true; }, [run, start]);
  const last = useRef('');
  useFrame((_, dt) => {
    if (!performer.current) return;
    const elapsed = Math.min(dt, 0.25) * (window.astra?.speed ?? 1);
    const count = Math.max(1, Math.ceil(elapsed / 0.05));
    const step = elapsed / count;
    let phase;
    for (let i = 0; i < count; i++) {
      phase = performer.current.update(step);
      if (!window.astra?.manualPhysics) physics.current.step(snap.current ? 0 : step, performer.current.seatedness(performer.current.time));
      snap.current = false;
    }
    rig.finish(performer.current.time);
    restored.current?.sync();
    seatCloth.current(performer.current.seatedness(performer.current.time), performer.current.time);
    trousers.current?.(performer.current.time,performer.current);
    jersey.current?.(performer.current.time);
    footShadows.current?.update();
    if (phase !== last.current) { last.current = phase; onPhase(phase); }
  });
  return (
    <group ref={holder}>
      <primitive object={gltf.scene} />
    </group>
  );
}


import { useEffect,useRef } from 'react';
import { useFrame,useThree } from '@react-three/fiber';
import * as THREE from 'three';
import {GLTFLoader} from 'three/addons/loaders/GLTFLoader.js';
import {DRACOLoader} from 'three/addons/loaders/DRACOLoader.js';
import {prepareCharacter} from '@viewer';
import { makeRig } from './rig.js';
import { loadClips,makePerformer,PLAN } from './performer.js';
import { initPhysics,makePhysics } from './physics.js';
import { loadGarments,wearSneakers } from './garments.js';
import { loadRecutChino,attachRecutChino } from './recutChino.js';
import { loadUnrealWardrobe,attachNativeLabWardrobe } from './unrealWardrobe.js';
import { makeHands,adapter,fittedWalkingChino } from './walkingLab.js';
import {bindLowerSurface} from './nativeLowerSurface.js';
import {makeRoomCinema,INTRO_END} from './astraCinema.js';
import { coverOpaqueSleeve } from './walkingFabric.js';
import {createFootShadows} from './footShadows.js';

const dir='../../characters/ignis/';
const Y=new THREE.Vector3(0,1,0);
const v=()=>new THREE.Vector3();
const q=()=>new THREE.Quaternion();
const p=b=>b.getWorldPosition(v());
const ss=THREE.MathUtils.smoothstep;
const clean=s=>s.replace(/[^A-Za-z0-9]/g,'').replace(/^mixamorig/i,'');
function roomGestures(asset,rig,performer){
 const driver=asset.scene,source={};
 driver.traverse(o=>{if(o.isBone)source[clean(o.name)]=o;});
 driver.updateMatrixWorld(true);
 const hands=makeHands(source,rig.bones);
 const mixer=new THREE.AnimationMixer(driver),clip=asset.animations.find(c=>c.name==='walk');
 const action=mixer.clipAction(clip).play();
 const groups=hands.groups;
 const caps=groups.map(g=>['clavicle_scap','clavicle_pec','spine_04_latissimus'].map((name,i)=>{
  const b=rig.bones[name+'_'+g.side];
  return b&&{b,base:b.position.clone(),depth:[.004,.003,.002][i]};
 }).filter(Boolean));
 return time=>{
  const w=1-ss(time,performer.segs[0].len-.64,performer.segs[0].len-.05);
  action.time=((time*.99+clip.duration*.19)%clip.duration+clip.duration)%clip.duration;
  mixer.update(0);driver.updateMatrixWorld(true);
  const b=rig.bones;
  const tl=p(b.upperarm_l),tr=p(b.upperarm_r),targetLeft=tl.sub(tr).setY(0).normalize();
  const srcLeft=p(source.LeftArm).sub(p(source.RightArm)).setY(0).normalize();
  const yaw=q().setFromUnitVectors(srcLeft,targetLeft);
  const fw=targetLeft.clone().cross(Y);
  for(const [i,g] of groups.entries()){
   const side=g.side,arm=b['upperarm_'+side],el=b['lowerarm_'+side];
   const amount=THREE.MathUtils.clamp(p(el).sub(p(arm)).normalize().dot(fw)*2.1,-1,1)*w;
   for(const {b,base,depth} of caps[i]){
    b.position.copy(base);
    if(w>0){
     b.parent.updateWorldMatrix(true,false);
     const inv=b.parent.matrixWorld.clone().invert();
     const offset=fw.clone().multiplyScalar(depth*amount).applyMatrix4(inv).sub(v().applyMatrix4(inv));
     b.position.add(offset);
    }
    b.updateWorldMatrix(false,false);
   }
  }
  hands.apply(g=>{
   const n=g.side==='l'?'Left':'Right';
   const sourceDir=p(g.sw).sub(p(source[n+'ForeArm'])).normalize().applyQuaternion(yaw);
   const targetDir=p(g.w).sub(p(b['lowerarm_'+g.side])).normalize();
   return q().setFromUnitVectors(sourceDir,targetDir).multiply(yaw);
  },w*.88);
 };
}

export default function RoomIgnis({room,start,onPhase}){
 const renderer=useThree(s=>s.gl),getState=useThree(s=>s.get),holder=useRef(),live=useRef(null);
 const last=useRef(null);
 useEffect(()=>{
  let cancel=false,cleanup=null;
  const draco=new DRACOLoader().setDecoderPath('./draco/');
  const loader=new GLTFLoader().setDRACOLoader(draco);
  async function load(){
   const [legacy,wardrobe,shoes,mapping,chino,dress,clips,driver]=await Promise.all([
    loader.loadAsync(dir+'ignis.glb'),loadUnrealWardrobe(dir),loader.loadAsync(dir+'sneakers-court.glb'),
    fetch(dir+'mh_materials.json').then(r=>r.json()),loadRecutChino({useDefault:true}),loadGarments(),loadClips(),
    loader.loadAsync('./walking-lab/Xbot.glb'),initPhysics(),
   ]);
   if(cancel)return;
   if(!chino)throw new Error('Missing Astra chino cache');
   const [body]=wardrobe;
   let native;body.scene.traverse(o=>{if(o.isSkinnedMesh&&o.material.name.startsWith('MI_Body'))native=o;});
   if(!native||native.skeleton.bones.length!==342)throw new Error('Unreal native skeleton unavailable');
   const groom=prepareCharacter(legacy,{renderer,mapping,mappingUrl:new URL(dir+'mh_materials.json',location.href).href,charId:'ignis',forceHairFallback: new URLSearchParams(location.search).get('look')==='blender'});
   await groom.texturesReady;
   if(cancel)return;
   const scene=new THREE.Group();scene.name='Astra_Ignis_Squelette_Unreal';
   scene.add(body.scene,legacy.scene);holder.current.add(scene);holder.current.updateMatrixWorld(true);
   const rig=makeRig(scene,legacy.parser,native.skeleton);rig.nativeSkeleton=native.skeleton;
   const look=attachNativeLabWardrobe(legacy.scene,wardrobe,{...rig,groundLift:0},native);
   const pants=attachRecutChino(legacy.scene,rig,chino,dress);
   wearSneakers(legacy.scene,rig,shoes.scene);
   coverOpaqueSleeve(look.body,{value:1});
   holder.current.position.set(0,rig.groundLift,0);holder.current.updateMatrixWorld(true);
   scene.traverse(o=>{if(o.isMesh){o.castShadow=true;o.receiveShadow=true;o.frustumCulled=false;}});
   const nativeLower=bindLowerSurface(look.body,chino.meta.rest);
   const performer=makePerformer({clips,bones:rig.bones,room,rig,scene});
   const physics=makePhysics({bones:rig.bones,scene,room,rig});
   const shadows=createFootShadows(getState().scene,performer);

   const query=new URLSearchParams(location.search);
   const cinemaEnabled=query.get('cinema')!=='off';
   const rigAdapter=cinemaEnabled?adapter(driver.scene,rig):null;
   const gestures=roomGestures(driver,rig,performer);
   const cinematic=cinemaEnabled?makeRoomCinema({scene,rig,performer,driver,walkTransfer:rigAdapter,renderScene:getState().scene}):null;
   const introGuide=cinematic?fittedWalkingChino(legacy.scene,look.body,rig,chino.meta):null;
   if(introGuide)introGuide.visible=false;
   const pantsMesh=legacy.scene.getObjectByName('Recut_Chino');
   function finishScenario(){
    const time=performer.time;gestures(time);rig.finish(time);
    look.sync();pants(time,performer,true);nativeLower.apply(pantsMesh);shadows.update();
   }
   function finishIntro(t){
    cinematic.performIntro(t);rig.finish(0);look.sync();shadows.update();
    const fit=1-ss(t,3.37,INTRO_END);
    pants(0,performer,true);
    nativeLower.apply(pantsMesh,fit,introGuide);
   }
   const introDuration=cinematic?INTRO_END:0;
   const state={t:0,advanced:0,started:false,phase:'loading'};
   function rewind(){
    state.advanced=0;state.started=false;cinematic?.replay();performer.restart(0);
   }
   function reset(t=0){
    state.t=0;rewind();advance(t);
   }
   function advance(t){
    t=Math.max(0,t);
    if(t+1e-6<state.t)rewind();
    state.t=t;
    if(cinematic){
     cinematic.state(t);
     if(t<INTRO_END){finishIntro(t);state.phase=cinematic.cue.phase;return state.phase;}
    }
    const wanted=t-introDuration;
    if(!state.started){
     cinematic?.restore();
     state.phase=performer.update(0);
     physics.step(0,performer.seatedness(0));
     state.started=true;
    }
    while(state.advanced+1/60 <= wanted+1e-7){
     state.phase=performer.update(1/60);
     physics.step(1/60,performer.seatedness(performer.time));
     state.advanced+=1/60;
    }
    finishScenario();
    return state.phase;
   }
   state.advance=advance;
   live.current=state;
   window.astra={THREE,scene,room,rig,performer,physics,restoredBody:look,fitJerseyAtCurrentPose:finishScenario,
    nativeRoom:true,lowerSurface:nativeLower.stats,nativeSkeleton:native.skeleton,clips,PLAN,speed:query.has('still')?0:1,r3f:getState,
    cinema:cinematic?.cue,cueUpdate:advance,replay:reset,introDuration};
   reset(Math.min(start,introDuration+performer.total));last.current=state.phase;onPhase(state.phase);
   cleanup=()=>{cinematic?.dispose();shadows.dispose();scene.removeFromParent();draco.dispose();if(window.astra?.scene===scene)delete window.astra;};

  }
  load().catch(e=>{if(!cancel){console.error(e);onPhase('Ignis : '+e.message);}});
  return ()=>{cancel=true;cleanup?.();live.current=null;};
 },[room,renderer,getState,start,onPhase]);
 useFrame((_,dt)=>{
  const a=live.current;if(!a||window.astra?.manualPhysics)return;
  const elapsed=Math.min(dt,.10)*(window.astra?.speed??1);
  if(elapsed>0||last.current!==a.phase)a.advance(a.t+elapsed);
  if(a.phase&&last.current!==a.phase){last.current=a.phase;onPhase(a.phase);}
 });
 return <group ref={holder}/>;
}

import {useEffect,useRef} from 'react';
import {useFrame,useThree} from '@react-three/fiber';
import * as T from 'three';
import {GLTFLoader} from 'three/addons/loaders/GLTFLoader.js';
import {createMetaHumanLab} from './ignisRigAdapter.js';
import {createIgnisRoomTour} from './ignisRoomTour.js';

export default function RoomTourIgnis({room,run,start,onPhase}){
 const getState=useThree(x=>x.get),live=useRef(null),last=useRef(null);
 useEffect(()=>{
  let cancelled=false,avatar,tour;
  const {scene,gl}=getState();
  const loader=new GLTFLoader();
  (async()=>{
   const driver=await loader.loadAsync('./walking-lab/Xbot.glb');
   if(cancelled)return;
   avatar=await createMetaHumanLab(driver,gl,{dir:'../../characters/ignis/',roomBase:'.',clothBase:'./walking-lab-direct/'});
   if(cancelled)return;
   scene.add(avatar.root);
   tour=createIgnisRoomTour(driver,avatar,scene);
   live.current=tour;
   window.astra={THREE:T,room,scene:avatar.root,rig:avatar.rig,nativeSkeleton:avatar.rig.nativeSkeleton,
    speed:new URLSearchParams(location.search).has('still')?0:1,cinema:tour.cue,tour,avatar,
    cueUpdate:tour.sample,replay:(t=0)=>tour.sample(t),r3f:getState};
   onPhase(tour.sample(start));
  })().catch(e=>{if(!cancelled){console.error(e);onPhase('Ignis: '+e.message);}});
  return ()=>{cancelled=true;live.current=null;tour?.dispose();avatar?.root.removeFromParent();};
 },[room,getState]);
 useEffect(()=>{if(live.current)onPhase(live.current.sample(start));},[run,start]);
 useFrame((_,dt)=>{
  const tour=live.current;if(!tour||window.astra?.manualPhysics)return;
  const speed=window.astra?.speed??1;
  if(speed>0&&tour.t<tour.end+2.7){
   const phase=tour.sample(tour.t+Math.min(dt,.10)*speed);
   if(last.current!==phase){last.current=phase;onPhase(phase);}
  }
 });
 return null;
}

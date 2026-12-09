import { useLayoutEffect, useRef } from 'react';
import { useFrame, useThree } from '@react-three/fiber';
import * as THREE from 'three';
import { INTRO_END, SWITCH_TIME } from './astraCinema.js';
const V=THREE.Vector3;
const smooth=THREE.MathUtils.smoothstep;
const walls=new WeakMap();
const ray=new THREE.Raycaster();
const probe=new THREE.PerspectiveCamera();
const up=new V(0,1,0);
function architecturalMesh(room){
 if(!walls.has(room)){
  const list=[];
  room.traverse(o=>{if(o.isMesh&&/^(Walls|Astra_Entry_(Left|Right|Head|Header|Transom)|Astra_Hall_.*Wall)/.test(o.name))list.push(o);});
  walls.set(room,list);
 }
 return walls.get(room);
}
function blocked(eye,to,list){
 const d=to.clone().sub(eye);ray.near=.045;ray.far=d.length()-.05;ray.set(eye,d.normalize());
 return ray.intersectObjects(list,false).length>0;
}
function lensFit(eye,aim,aspect,points,base){
 probe.position.copy(eye);probe.aspect=aspect;probe.lookAt(aim);probe.updateMatrixWorld(true);
 let half=0;
 for(const p of points){
  const u=p.clone().applyMatrix4(probe.matrixWorldInverse);
  if(u.z>=-.05)return 80;
  half=Math.max(half,Math.abs(u.y)/(-u.z*.83),Math.abs(u.x)/(-u.z*.85*aspect));
 }
 return Math.max(base,THREE.MathUtils.radToDeg(2*Math.atan(half)));
}
function setView(camera, controls, position, target, fov){
 camera.position.copy(position);
 camera.fov=fov;
 camera.updateProjectionMatrix();
 controls.target.copy(target);
 controls.update();
 camera.updateMatrixWorld(true);
}

export default function AstraCamera({follow, screen, screenFocused}){
 const camera=useThree(state=>state.camera);
 const controls=useThree(state=>state.controls);
 const roomView=useRef(null);
 const manualView=useRef(false);

 useLayoutEffect(()=>{
  if(!controls)return;
  const takeControl=()=>{manualView.current=true;};
  controls.addEventListener('start',takeControl);
  return ()=>controls.removeEventListener('start',takeControl);
 },[controls]);

 useFrame(()=>{
  const a=window.astra;
  if(!follow||manualView.current||!a?.cinema||a.manualCamera||!controls)return;
  const time=a.cinema.time,action=Math.max(0,time-INTRO_END);
  if(action>=7.56&&a.cameraAudit?.shot==='projection')return;
  const p=n=>a.rig.bones[n].getWorldPosition(new V());
  const hip=p('pelvis'),head=p('head'),neck=p('neck_02'),left=p('foot_l'),right=p('foot_r');
  const crown=head.clone().addScaledVector(up,.17);
  const floor=new V((left.x+right.x)/2,Math.min(left.y,right.y)-.10,(left.z+right.z)/2);
  const aim=floor.clone().lerp(crown,.52);
  const points=[crown,floor,left.clone().add(new V(-.09,-.10,.10)),right.clone().add(new V(.09,-.10,-.10)),p('upperarm_l'),p('upperarm_r'),p('hand_l'),p('hand_r')];
  for(const side of ['l','r']){
   const ball=p('ball_'+side),ankle=side==='l'?left:right;
   const f=ball.clone().sub(ankle).setY(0).normalize(),r=new V(f.z,0,-f.x);
   const toe=ball.clone().addScaledVector(f,.095).addScaledVector(up,-.075);
   points.push(toe.clone().addScaledVector(r,.054),toe.clone().addScaledVector(r,-.054));
   points.push(ankle.clone().addScaledVector(f,-.09).addScaledVector(up,-.115));
  }
  let eye,base,shot,fallbacks;
  if(time<1.53){
   const w=smooth(time,.1,1.53);
   eye=new V(.62-.27*w,1.20+.01*w,1.04-.67*w);base=45;shot='arrival';
   fallbacks=[new V(.45,1.18,.75),new V(.45,1.21,.34)];
  }else if(time<INTRO_END+.04){
   const w=smooth(time,1.53,2.1);
   eye=new V(.35-.27*w,1.21+.08*w,.37-.19*w);base=46;shot='switch';
   const switchPoint=new V(.929,1.268,1.91);
   aim.lerp(switchPoint,.22*smooth(time,1.62,2.12)*(1-.32*smooth(time,SWITCH_TIME+.3,INTRO_END)));
   points.push(switchPoint);
   fallbacks=[new V(.41,1.29,.19),new V(-.15,1.32,.22)];
  }else if(action<4.64){
   // Cut to the walking shot so the camera stays inside the room.
   const around=smooth(action,2.65,4.62);
   eye=new V(-1.28-.31*around,1.19+.04*around,Math.max(-2.39,hip.z-.54-.17*around));
   base=44;shot='walk';
   fallbacks=[new V(-1.46,1.27,hip.z-.19),new V(-1.05,1.29,hip.z-.43)];
  }else if(action<7.56){
   eye=new V(-1.59,1.23,-2.36+.44*smooth(action,4.64,7.36));
   base=44;shot='sit';
   fallbacks=[new V(-1.47,1.28,-1.68),new V(-1.39,1.32,-1.10)];
  }else{
   eye=new V(-1.55,1.29,.69);base=54;shot='projection';
   aim.lerp(new V(.09,1,-1.52),.66);
   fallbacks=[new V(-1.3,1.32,.70)];
  }
  const opaque=architecturalMesh(a.room), key=[crown,neck,hip];
  const options=[eye,...fallbacks];
  const safe=options.find(e=>key.every(point=>!blocked(e,point,opaque)))??eye;
  setView(camera,controls,safe,aim,lensFit(safe,aim,camera.aspect,points,base));
  a.cameraAudit={shot,blocked:key.filter(point=>blocked(safe,point,opaque)).length,
   frame:points.map(p=>p.clone().project(camera).toArray())};
 },.5);

 useLayoutEffect(()=>{
  if(!controls||!screen)return;
  if(!screenFocused){
   const view=roomView.current;
   if(view)setView(camera,controls,view.position,view.target,view.fov);
   roomView.current=null;
   return;
  }
  const bounds=new THREE.Box3().setFromObject(screen);
  if(bounds.isEmpty())return;
  manualView.current=true;
  roomView.current??={position:camera.position.clone(),target:controls.target.clone(),fov:camera.fov};
  const target=bounds.getCenter(new V());
  const size=bounds.getSize(new V());
  // The projection faces +Z. Position the camera in front of the chair and
  // fit the full screen on both landscape and portrait viewports.
  const distance=size.x*.45;
  const position=target.clone().add(new V(0,0,distance));
  const halfHeight=Math.max(size.y,size.x/camera.aspect)*.55;
  const fov=THREE.MathUtils.radToDeg(2*Math.atan2(halfHeight,distance));
  setView(camera,controls,position,target,fov);
 },[screenFocused,screen,camera,controls]);

 return null;
}

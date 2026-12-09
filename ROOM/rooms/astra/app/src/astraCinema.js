
import * as THREE from 'three';
export const INTRO_END=3.72;
export const SWITCH_TIME=2.38;
const V=THREE.Vector3,Q=THREE.Quaternion;
const up=new V(0,1,0),v=()=>new V(),q=()=>new Q();
const p=b=>b.getWorldPosition(v());
const wq=b=>b.getWorldQuaternion(q());
const s=THREE.MathUtils.smoothstep;
const clamp=THREE.MathUtils.clamp;
function setQ(b,g){b.quaternion.copy(wq(b.parent).invert().multiply(g));b.updateWorldMatrix(false,false);}
function setP(b,g){b.parent.updateWorldMatrix(true,false);b.position.copy(b.parent.worldToLocal(g.clone()));b.updateWorldMatrix(false,false);}
function fromTo(a,b){return q().setFromUnitVectors(a.normalize(),b.normalize());}

function buildEntrance(scene){
 const group=new THREE.Group();group.name='Astra_Entrance_And_Switch';scene.add(group);
 function box(name,dimensions,at,mat){
  const o=new THREE.Mesh(new THREE.BoxGeometry(...dimensions),mat);o.name=name;o.position.set(...at);
  o.receiveShadow=true;group.add(o);return o;
 }
 const plaster=new THREE.MeshStandardMaterial({color:0x171b23,roughness:.93});
 const trim=new THREE.MeshStandardMaterial({color:0x292a30,roughness:.69});
 const floor=new THREE.MeshStandardMaterial({color:0x202129,roughness:.94});
 const switchMat=new THREE.MeshStandardMaterial({color:0xddd8ce,roughness:.52});
 box('Entree_sol_pose',[1.58,.04,1.30],[.48,-.024,2.95],floor);
 box('Entree_jambage',[.15,2.25,1.01],[1.046,1.12,2.30],plaster);
 box('Entree_montant',[.065,2.24,.085],[-.17,1.12,2.70],trim);
 box('Entree_linteau',[1.26,.09,.13],[.439,2.224,2.70],trim);
 box('Seuil',[1.19,.006,.064],[.414,.003,2.70],trim);
 box('Interrupteur_plaque',[.023,.119,.078],[.957,1.257,1.91],switchMat);
 const rocker=box('Interrupteur_bascule',[.018,.054,.037],[.94,1.259,1.91],switchMat);
 const ledMat=new THREE.MeshStandardMaterial({color:0xffb46a,emissive:0xd77932,emissiveIntensity:.28});
 box('Interrupteur_repere',[.002,.007,.013],[.944,1.221,1.91],ledMat);
 const look=new URLSearchParams(location.search).get('look');
 if(look===null||look==='blender'){
  const keep=new Set(['Interrupteur_bascule','Interrupteur_repere']);
  group.children.forEach(o=>{if(!keep.has(o.name))o.visible=false;});
 }
 const fingerTarget=new V(.929,1.268,1.91);
 return {group,rocker,ledMat,fingerTarget,dispose(){group.traverse(o=>{if(o.isMesh)o.geometry.dispose();});[plaster,trim,floor,switchMat,ledMat].forEach(m=>m.dispose());group.removeFromParent();}};
}
function solveArm(bones,target,weight){
 const u=bones.upperarm_r,e=bones.lowerarm_r,w=bones.hand_r,idx=bones.index_03_r,idx2=bones.index_02_r;
 const oldW=wq(w),a0=p(u),e0=p(e),w0=p(w);
 const baseFinger=p(idx),tip=baseFinger.clone().addScaledVector(baseFinger.clone().sub(p(idx2)).normalize(),.019);
 const finger=tip.clone().sub(w0),rot=fromTo(finger.clone(),target.clone().sub(w0));
 const goalW=rot.clone().multiply(oldW);
 const wrist=target.clone().sub(finger.applyQuaternion(rot));
 const to=w0.clone().lerp(wrist,weight),d=to.clone().sub(a0);
 const A=a0.distanceTo(e0),B=e0.distanceTo(w0),C=clamp(d.length(),Math.abs(A-B)+.001,A+B-.001);
 d.normalize();
 const pole=e0.clone().sub(a0);
 pole.addScaledVector(d,-pole.dot(d));if(pole.lengthSq()<.0001)pole.set(0,-1,0);
 pole.addScaledVector(up,-.22*weight);pole.addScaledVector(d,-pole.dot(d)).normalize();
 const line=(A*A+C*C-B*B)/(2*C), height=Math.sqrt(Math.max(0,A*A-line*line));
 const desiredEl=a0.clone().addScaledVector(d,line).addScaledVector(pole,height);
 setQ(u,fromTo(e0.clone().sub(a0),desiredEl.clone().sub(a0)).multiply(wq(u)));
 const ep=p(e),wp=p(w),goal=a0.clone().addScaledVector(d,C);
 setQ(e,fromTo(wp.sub(ep),goal.sub(ep)).multiply(wq(e)));
 setQ(w,oldW.slerp(goalW,weight));
 const ip=p(idx);return ip.addScaledVector(ip.clone().sub(p(idx2)).normalize(),.019);
}
function profile(t){
 const main=s(t,SWITCH_TIME+.04,SWITCH_TIME+1.00);
 const screen=s(t,SWITCH_TIME+.58,SWITCH_TIME+1.31);
 return {main,screen,exposure:.62+.38*main};
}

export function makeRoomCinema({scene,rig,performer,driver,walkTransfer,renderScene}){
 const set=buildEntrance(renderScene),mixer=new THREE.AnimationMixer(driver.scene),clip=driver.animations.find(c=>c.name==='walk');
 const action=mixer.clipAction(clip).play();
 const b=rig.bones, list=rig.nativeSkeleton.bones,base=new Map();
 performer.restart(0);performer.update(0);rig.finish(0);
 for(const bone of list)base.set(bone,{p:bone.position.clone(),q:bone.quaternion.clone()});
 const end=p(b.pelvis),start=end.clone().add(new V(0,0,1.46));
 const cue={time:0,main:0,screen:0,exposure:.62,tipGap:null,entered:false,pressed:false,phase:'enter'};
 const restore=()=>{
  for(const [bone,n] of base){bone.position.copy(n.p);bone.quaternion.copy(n.q);}
  scene.updateMatrixWorld(true);
 };
 let touched=false;
 function performIntro(time){
  restore();
  const enterPhase=s(time,.16,1.87);
  const walking=s(time,.02,.28)*(1-s(time,1.55,1.88));
  if(walking>.001){
   action.time=((time*.94+.12)%clip.duration);mixer.update(0);
   walkTransfer.apply(1);
   const yaw=q().setFromAxisAngle(up,Math.PI);
   setQ(b.pelvis,yaw.multiply(wq(b.pelvis)));
   for(const [bone,n] of base)bone.quaternion.slerp(n.q,1-walking);
   scene.updateMatrixWorld(true);
  }
  const pos=start.clone().lerp(end,enterPhase);
  if(walking>.001)pos.y=THREE.MathUtils.lerp(end.y,p(b.pelvis).y,walking);
  setP(b.pelvis,pos);
  const gap=Math.min(performer.soleLow('l').d,performer.soleLow('r').d);
  if(walking>.001&&Number.isFinite(gap))setP(b.pelvis,pos.clone().addScaledVector(up,.001-gap));
  const glance=s(time,1.54,2.13)*(1-s(time,2.54,3.55));
  const skull=p(b.head);
  if(glance>.001){
   const f=new V(0,0,1).applyQuaternion(wq(b.spine_05).multiply(performer.rt.restQ.spine_05.clone().invert())).setY(0).normalize();
   const toward=set.fingerTarget.clone().sub(skull).setY(0).normalize();
   const theta=Math.atan2(new V().crossVectors(f,toward).y,f.dot(toward));
   // Let the shoulders participate in the sideways task; arm IK then recalculates.
   setQ(b.spine_01,q().setFromAxisAngle(up,clamp(theta*.40,-.48,.48)*glance).multiply(wq(b.spine_01)));
  }
  const reach=s(time,1.75,SWITCH_TIME-.045)*(1-s(time,SWITCH_TIME+.21,3.32));
  const tip=reach>.001?solveArm(b,set.fingerTarget,reach):p(b.index_03_r);
  cue.tipGap=tip.distanceTo(set.fingerTarget);
  const h=p(b.head),walkAhead=h.clone().add(new V(0,-.065,-1.6));
  const introBlend=1-s(time,3.24,INTRO_END);
  if(introBlend>.001){
   const baseForward=new V(0,0,1).applyQuaternion(wq(b.spine_05).multiply(performer.rt.restQ.spine_05.clone().invert())).setY(0).normalize();
   const aim=walkAhead.lerp(h.clone().addScaledVector(baseForward,1.6),s(time,1.25,1.86));
   const aimed=aim.lerp(set.fingerTarget,glance);
   if(!globalThis.astraNoGaze)performer.nativeGaze(aimed,introBlend,0,true);
  }
  cue.switchLook=new V(0,0,1).applyQuaternion(wq(b.head).multiply(performer.rt.restQ.head.clone().invert()))
   .angleTo(set.fingerTarget.clone().sub(p(b.head)).normalize());
  if(cue.tipGap<.028&&time>=SWITCH_TIME-.1&&time<=SWITCH_TIME+.20)touched=true;
  cue.entered=p(b.pelvis).z<2.70;
  cue.pressed=touched||time>SWITCH_TIME+.14;
  cue.phase=time<1.85?'enter':time<SWITCH_TIME+.18?'switch':'lights';
  set.rocker.rotation.z=.16-.33*s(time,SWITCH_TIME-.01,SWITCH_TIME+.17);
  set.ledMat.emissiveIntensity=.33*(1-s(time,SWITCH_TIME,SWITCH_TIME+.28));
 }
 function state(t){
  Object.assign(cue,profile(t),{time:t});
  if(t>=INTRO_END){cue.pressed=true;cue.entered=true;cue.phase='scenario';}
 }
 return {cue,end,fixture:set.group,restore,performIntro,state,
  replay(){touched=false;restore();state(0);},
  dispose(){set.dispose();},
 };
}

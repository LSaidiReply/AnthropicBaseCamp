import * as T from 'three';
import {createFootShadows} from './footShadows.js';
const v=(x=0,y=0,z=0)=>new T.Vector3(x,y,z),q=()=>new T.Quaternion();
const Y=v(0,1,0),X=v(1),clamp=T.MathUtils.clamp,s=T.MathUtils.smoothstep;
const p=b=>b.getWorldPosition(v());
const wp=b=>b.getWorldQuaternion(q());
const mod=(n,d)=>(n%d+d)%d;
const route=new T.CatmullRomCurve3([
 [0,1.67],[.72,1.42],[1.08,.67],[1.13,-.53],[1.10,-1.47],[.64,-2.14],
 [-.10,-2.40],[-.83,-2.22],[-1.12,-1.62],[-1.075,-1.00],[-1.10,-.40],[-1.21,.56],[-.81,1.41],
].map(([x,z])=>v(x,0,z)),true,'centripetal');
route.arcLengthDivisions=1200;route.updateArcLengths();
const lap=route.getLength();
const floorAt=(x,z)=>{const a=.091,dx=x-.2,dz=z+.3;return Math.abs(dx*Math.cos(a)-dz*Math.sin(a))<1.46&&Math.abs(dx*Math.sin(a)+dz*Math.cos(a))<1.63?.010:0;};
const gate=.85, speed=1.56;
const distanceEase=(t,w)=>t*t*t/(w*w)*(1-.5*t/w);
const routeOffset=.048*lap;
const routeAt=d=>route.getPointAt(mod((d+routeOffset)/lap,1));
const tangent=d=>route.getTangentAt(mod((d+routeOffset)/lap,1)).setY(0).normalize();
const progressDist=t=>{
 const d0=speed*gate/2, travel=2*lap, straight=(travel-2*d0)/speed;
 const u=Math.max(0,t-.65);
 if(u<gate)return speed*distanceEase(u,gate);
 if(u<gate+straight)return d0+speed*(u-gate);
 if(u>=2*gate+straight)return travel;
 return travel-speed*distanceEase(2*gate+straight-u,gate);
};
const end=.65+gate+2*lap/speed;
const blinkTimes=[1.54,4.52,7.81,8.14,11.44,14.31,17.42,20.06,22.72,25.9];
const pulse=(t,c,w)=>{const z=(t-c)/w;return Math.abs(z)<1?.5+.5*Math.cos(Math.PI*z):0;};
function createFace(root){
 const parts=[];root.traverse(o=>{if(o.morphTargetDictionary?.eyeBlinkLeft!==undefined)parts.push(o);});
 function apply(t,yaw,pitch,walking,rest){
  const blink=Math.max(.94*pulse(t,end+.83,.086),...blinkTimes.map(c=>pulse(t,c,.087)));
  const brief=Math.max(pulse(t,5.4,.74),pulse(t,13.7,.9),pulse(t,end+1.05,1.24));
  const breath=.5+.5*Math.sin(t*2.35);
  const x=clamp(yaw*1.65,-.48,.48),y=clamp(pitch*1.45,-.18,.18),attention=(1-blink*.85);
  const channels={
   eyeBlinkLeft:.95*blink,eyeBlinkRight:.95*blink,
   eyeLookInLeft:Math.max(0,-x)*attention,eyeLookOutLeft:Math.max(0,x)*attention,
   eyeLookInRight:Math.max(0,x)*attention,eyeLookOutRight:Math.max(0,-x)*attention,
   eyeLookUpLeft:Math.max(0,-y)*attention,eyeLookUpRight:Math.max(0,-y)*attention,
   eyeLookDownLeft:Math.max(0,y)*attention,eyeLookDownRight:Math.max(0,y)*attention,
   browInnerUp:.035+.15*brief,browOuterUpLeft:.12*brief,browOuterUpRight:.09*brief,
   eyeSquintLeft:.055*brief*(1-blink),eyeSquintRight:.047*brief*(1-blink),
   mouthSmileLeft:.085*brief*rest,mouthSmileRight:.077*brief*rest,
   jawOpen:(.013+.015*breath)*walking,mouthPressLeft:.032*rest,mouthPressRight:.032*rest,
  };
  for(const o of parts)for(const [n,w] of Object.entries(channels)){const i=o.morphTargetDictionary[n];if(i!==undefined)o.morphTargetInfluences[i]=w;}
  return channels;
 }
 return {apply,parts};
}
function soles(avatar){
 const mounts={l:[],r:[]};
 avatar.root.traverse(o=>{
  if(!o.isSkinnedMesh||!o.userData.supportSole)return;
  const side=o.parent.name.endsWith('_L')?'l':'r',attr=o.geometry.attributes.position;
  const lo=Math.min(...Array.from({length:attr.count},(_,i)=>attr.getY(i)));
  const ids=[];for(let i=0;i<attr.count;i++)if(attr.getY(i)<lo+.032)ids.push(i);
  if(ids.length)mounts[side].push({o,ids});
 });
 const samples={l:{},r:{}};let min=Infinity;
 function scan(){
  min=Infinity;
  for(const side of ['l','r']){
   const foot=avatar.rig.bones['foot_'+side], toe=avatar.rig.bones['ball_'+side];
   const center=p(foot).lerp(p(toe),.68),forward=p(toe).sub(p(foot)).setY(0).normalize();
   let heel=null,ball=null;
   for(const {o,ids} of mounts[side]){
    const pos=v();
    for(const i of ids){
     o.getVertexPosition(i,pos).applyMatrix4(o.matrixWorld);
     const d=pos.y-floorAt(pos.x,pos.z);min=Math.min(d,min);
     const f=(pos.x-center.x)*forward.x+(pos.z-center.z)*forward.z;
     if(f<0&&(!heel||d<heel.d))heel={at:pos.clone(),d};
     if(f>=0&&(!ball||d<ball.d))ball={at:pos.clone(),d};
    }
   }
   samples[side]={foot:heel||ball,ball:ball||heel};
  }
  return min;
 }
 return {scan,samples,mounts,soleLow:(side,[part])=>samples[side][part]||{},floorAt};
}
function angle(a,b){return Math.atan2(a.x*b.z-a.z*b.x,a.dot(b));}
function turnHead(b,yaw,pitch,rootYaw){
 const axis=X.clone().applyAxisAngle(Y,rootYaw);
 for(const [name,w] of [['neck_01',.18],['neck_02',.30],['head',.52]]){
  const bone=b[name],now=wp(bone);
  const adjust=q().setFromAxisAngle(Y,yaw*w).multiply(q().setFromAxisAngle(axis,pitch*w));
  bone.quaternion.copy(wp(bone.parent).invert().multiply(adjust).multiply(now));
  bone.updateWorldMatrix(false,false);
 }
}
function setWorld(b,w){b.quaternion.copy(wp(b.parent).invert().multiply(w));b.updateWorldMatrix(false,false);}
function solveLeg(b,side,offset){
 const thigh=b['thigh_'+side],knee=b['calf_'+side],foot=b['foot_'+side];
 const a=p(thigh),e=p(knee),f=p(foot),saved=wp(foot);
 const A=a.distanceTo(e),B=e.distanceTo(f);
 const line=f.clone().add(offset).sub(a),L=clamp(line.length(),Math.abs(A-B)+.001,A+B-.001);
 line.normalize();
 const pole=e.clone().sub(a);pole.addScaledVector(line,-pole.dot(line)).normalize();
 if(pole.lengthSq()<.5)return;
 const along=(A*A+L*L-B*B)/(2*L);
 const bend=a.clone().addScaledVector(line,along).addScaledVector(pole,Math.sqrt(Math.max(0,A*A-along*along)));
 setWorld(thigh,q().setFromUnitVectors(e.sub(a).normalize(),bend.clone().sub(a).normalize()).multiply(wp(thigh)));
 const now=p(knee);
 setWorld(knee,q().setFromUnitVectors(p(foot).sub(now).normalize(),a.clone().addScaledVector(line,L).sub(now).normalize()).multiply(wp(knee)));
 setWorld(foot,saved);
}
export function createIgnisRoomTour(driver,avatar,scene){
 const mixer=new T.AnimationMixer(driver.scene),act={};
 for(const n of ['idle','walk','run']){
  const clip=driver.animations.find(c=>c.name===n);
  if(!clip)throw Error('Missing Xbot '+n);
  act[n]={action:mixer.clipAction(clip).play()};
 }
 const shoe=soles(avatar),shadows=createFootShadows(scene,shoe),face=createFace(avatar.root);
 const walkDur=act.walk.action.getClip().duration;
 const b=avatar.rig.bones;
 const gait=[
  {side:'l',on:.34,flat:.42,center:.55,release:.66,off:.76},
  {side:'r',on:.84,flat:.92,center:1.04,release:1.15,off:1.25},
 ];
 act.idle.action.setEffectiveWeight(0);act.walk.action.setEffectiveWeight(1);act.run.action.setEffectiveWeight(0);
 for(const step of gait){
  act.walk.action.time=mod(step.center,1)*walkDur;mixer.update(0);avatar.transfer.apply();
  step.ball=p(b['ball_'+step.side]);
 }
 function steadyFeet(d,phase,blend){
  for(const step of gait){
   const u=phase<step.on&&step.side==='r'?phase+1:phase;
   const w=s(u,step.on,step.flat)*(1-s(u,step.release,step.off))*s(blend,.40,.96);
   if(w<.001)continue;
   const anchorDistance=d+(step.center-u)*speed*walkDur;
   const h=tangent(anchorDistance),yaw=Math.atan2(h.x,h.z);
   const pin=step.ball.clone().applyAxisAngle(Y,yaw).add(routeAt(anchorDistance));
   const delta=pin.sub(p(b['ball_'+step.side])).setY(0).clampLength(0,.14).multiplyScalar(w);
   solveLeg(b,step.side,delta);
  }
 }
 const cue={time:0,main:0,screen:0,exposure:.62,phase:'idle'};
 const state={cue,lap,end,act,shoe,face,routeAt,disposed:false};
 function clearSideTable(){
  const toe=p(b.ball_l),ankle=p(b.foot_l);
  const ahead=toe.clone().sub(ankle).setY(0).normalize();
  const tip=toe.clone().addScaledVector(ahead,.084);
  const inZ=s(tip.z,-1.61,-1.27)*(1-s(tip.z,-.69,-.39));
  const near=1-s(toe.x,-.82,-.60);
  const overlap=Math.max(0,tip.x+.96);
  if(inZ*near*overlap>.00005)solveLeg(b,'l',v(-Math.min(.10,overlap)*inZ*near,0,0));
 }
 function sample(t){
  t=Math.max(0,Math.min(end+2.7,t));
  const d=progressDist(t),at=routeAt(d),heading=tangent(d), rootYaw=Math.atan2(heading.x,heading.z);
  const ramp=s(t,.65,.65+gate)*(1-s(t,end-gate,end));
  const plantPhase=mod(d/(speed*walkDur)+.19,1);
  act.idle.action.setEffectiveWeight(1-ramp).time=mod(t,act.idle.action.getClip().duration);
  act.walk.action.setEffectiveWeight(ramp).time=plantPhase*walkDur;
  act.run.action.setEffectiveWeight(0).time=0;mixer.update(0);
  avatar.root.position.copy(at);
  avatar.root.rotation.set(0,rootYaw,0);
  const anticipation=angle(tangent(d+.40),heading);
  const event=pulse(t,4.2,1.15)*.25-pulse(t,7.25,1.18)*.28+pulse(t,12.3,1.25)*.21-pulse(t,16.0,1.3)*.17;
  const turn=clamp(anticipation*.61+event,-.34,.34);
  const lookDown=.042*pulse(t,3.8,.75)+.075*pulse(t,9.1,1.1);
  const stop=s(t,end-.32,end+.65);
  const screenYaw=clamp(angle(v(0,0,-2.91).sub(at).normalize(),heading),-.40,.40);
  const gaze=turn*(1-stop)+screenYaw*stop;
  avatar.update(act,{},{
   time:t,beforeFinish:()=>{steadyFeet(d,plantPhase,ramp);clearSideTable();turnHead(b,gaze,lookDown-.06*stop,rootYaw);},
   afterFinish:()=>{state.faceWeights=face.apply(t,anticipation*.50+event*.30+screenYaw*.32*stop,lookDown-.06*stop,ramp,1-ramp);},
  });
  const uncorrected=shoe.scan();
  const y=Number.isFinite(uncorrected)?clamp(.0025-uncorrected,-.13,.13):0;
  avatar.root.position.y=y;avatar.root.updateMatrixWorld(true);
  shoe.scan();shadows.update();
  Object.assign(state,{t,d,ramp,at,heading,rootYaw,plantPhase,uncorrected,gaze,floorCorrection:y});
  Object.assign(cue,{time:t,main:s(t,.16,1.12),screen:s(t,1.05,2.0),exposure:.62+.38*s(t,.16,1.12),
   phase:ramp>.05?'Room walk':t>end-.2?'Watching the screen':'Ready'});
  return cue.phase;
 }
 return Object.assign(state,{sample,dispose(){shadows.dispose();mixer.stopAllAction();state.disposed=true;}});
}

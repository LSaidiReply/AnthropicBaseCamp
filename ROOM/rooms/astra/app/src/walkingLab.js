
import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { DRACOLoader } from 'three/addons/loaders/DRACOLoader.js';
import { prepareCharacter } from '@viewer';
import { makeRig } from './rig.js';
import { buildWalkingFabric } from './walkingFabric.js';
import { wearSneakers } from './garments.js';
import { attachNativeLabWardrobe,loadUnrealWardrobe } from './unrealWardrobe.js';

const DIR='../../../characters/ignis/';
const v=()=>new THREE.Vector3(),q=()=>new THREE.Quaternion();
const clean=s=>s.replace(/[^A-Za-z0-9]/g,'').replace(/^mixamorig/i,'');
const wp=b=>b.getWorldPosition(v());
const wq=b=>b.getWorldQuaternion(q());
const blend=(a,b,t)=>a===b?a.clone():a.clone().slerp(b,t);
const jointPairs={
 pelvis:['Hips'],
 spine_01:['Hips','Spine',.72],
 spine_02:['Spine'],
 spine_03:['Spine1'],
 spine_04:['Spine1','Spine2',.55],
 spine_05:['Spine2'],
 neck_01:['Spine2','Neck',.64],
 neck_02:['Neck'],
 head:['Head'],
};
for(const [s,n] of [['l','Left'],['r','Right']]){
 for(const [a,b] of Object.entries({clavicle:'Shoulder',upperarm:'Arm',lowerarm:'ForeArm',hand:'Hand',thigh:'UpLeg',calf:'Leg',foot:'Foot',ball:'ToeBase'}))
  jointPairs[a+'_'+s]=[n+b];
 for(const [f,F] of Object.entries({thumb:'Thumb',index:'Index',middle:'Middle',ring:'Ring',pinky:'Pinky'}))
  for(let i=1;i<=3;i++)jointPairs[f+'_0'+i+'_'+s]=[n+'Hand'+F+i];
}

function palmFrame(wrist,index,middle,pinky){
 const y=wp(middle).sub(wp(wrist)).normalize();
 const x=wp(index).sub(wp(pinky));x.addScaledVector(y,-x.dot(y)).normalize();
 const z=x.clone().cross(y).normalize();
 return q().setFromRotationMatrix(new THREE.Matrix4().makeBasis(x,y,z));
}
export function makeHands(sb,tb){
 const groups=[];
 for(const [side,label] of [['l','Left'],['r','Right']]){
  const w=tb['hand_'+side],sw=sb[label+'Hand'];
  const d=(f,i)=>tb[f+'_0'+i+'_'+side],s=(f,i)=>sb[label+'Hand'+f+i];
  const nativeFrame=palmFrame(w,d('index',1),d('middle',1),d('pinky',1));
  const localPalm=wq(w).invert().multiply(nativeFrame);
  const items=[];
  for(const [fn,F] of Object.entries({thumb:'Thumb',index:'Index',middle:'Middle',ring:'Ring',pinky:'Pinky'})){
   for(let i=1;i<=3;i++){
    const bone=d(fn,i),next=d(fn,i+1),from=s(F,i),to=s(F,i+1);
    if(!bone||!from||!to)continue;
    const prev=d(fn,i-1);
    // MetaHuman exports no extra endpoint bone after the distal phalanx.
    // Infer only its local reference axis from the preceding segment.
    const axis=next?wp(next).sub(wp(bone)):wp(bone).sub(wp(prev));
    const localDir=axis.normalize().applyQuaternion(wq(bone).invert());
    items.push({bone,from,to,localDir,restQ:bone.quaternion.clone(),kind:fn,level:i});
   }
  }
  groups.push({side,w,sw,localPalm,items,sourcePalm:()=>palmFrame(sw,s('Index',1),s('Middle',1),s('Pinky',1))});
 }
 const set=(b,world)=>{
  const parent=wq(b.parent);
  b.quaternion.copy(parent.invert().multiply(world));
  b.updateWorldMatrix(false,false);
 };
 return {
  groups,
  apply(transform,amount=1){
   for(const g of groups){
    const adjust=transform?transform(g):q();
    g.w.updateWorldMatrix(true,false);
    set(g.w,wq(g.w).slerp(adjust.clone().multiply(g.sourcePalm()).multiply(g.localPalm.clone().invert()),amount));
    for(const {bone,from,to,localDir,restQ,kind,level} of g.items){
     bone.quaternion.copy(restQ);
     bone.updateWorldMatrix(true,false);
     const current=wq(bone),restDirection=localDir.clone().applyQuaternion(current);
     const goal=wp(to).sub(wp(from)).normalize().applyQuaternion(adjust);
     const angle=restDirection.angleTo(goal);
     // Keep the native twist instead of importing arbitrary roll from joints
     // from two differently oriented hand rigs.
     const limit=kind==='thumb'&&level===1?.80:1.55;
     const delta=q().setFromUnitVectors(restDirection,goal);
     if(angle>limit)delta.slerp(q(),1-limit/angle);
     set(bone,current.clone().slerp(delta.multiply(current),amount));
    }
   }
  },
 };
}


function walkingUpperBody(sb,tb) {
 const torso=['spine_02','spine_03','spine_04','spine_05'].map(n=>tb[n]);
 const tips=['clavicle_l','clavicle_r','upperarm_l','upperarm_r','lowerarm_l','lowerarm_r','neck_01','neck_02','head'].map(n=>tb[n]);
 const clamp=THREE.MathUtils.clamp;
 const guides=['l','r'].map((side,i)=>{
  const label=i===0?'Left':'Right', sign=i===0?1:-1;
  const drivers=[
   ['clavicle_scap',.006,-.003],['clavicle_pec',.004,.0015],['spine_04_latissimus',.003,-.0028],
   ['upperarm_fwd',.0035,.0024],['upperarm_bck',.0028,-.001],['clavicle_out',.0024,.0008],
  ].map(([n,depth,lift])=>{const b=tb[n+'_'+side];return b&&{b,base:b.position.clone(),depth,lift};}).filter(Boolean);
  return {side,sign,label,drivers};
 });
 const set=(b,world)=>{
  const parent=wq(b.parent);
  b.quaternion.copy(parent.invert().multiply(world));
  b.updateWorldMatrix(false,false);
 };
 const normalizeSwing=(from,to,maxAngle)=>{
  const u=from.clone().normalize(),v=to.clone().normalize();
  const a=u.angleTo(v),r=q().setFromUnitVectors(u,v);
  return a>maxAngle?r.slerp(q(),1-maxAngle/a):r;
 };
 function reset(){
  for(const g of guides)for(const d of g.drivers)d.b.position.copy(d.base);
 }
 return {
  reset,
  apply(weight){
   if(weight<1e-4)return;
   // Compare the actual anatomical mid-lines, rather than assuming these two
   // rigs have the same spine count or share the same rest pitch.
   const chestSource=wp(sb.Spine2).sub(wp(sb.Hips));
   const chestTarget=wp(tb.spine_05).sub(wp(tb.pelvis));
   const delta=normalizeSwing(chestTarget,chestSource,.115);
   const upper=[...torso,...tips].map(wq);
   const controls=[.66,.84,.96,1.0];
   torso.forEach((b,i)=>set(b,q().slerp(delta,controls[i]*weight).multiply(upper[i])));
   for(let i=0;i<tips.length;i++)set(tips[i],upper[torso.length+i]);
   // Match the source shoulder line separately from pelvis rotation. The
   // clavicles may protract a little with the swinging arm; rotations of the
   // arms in world space are restored below so the already verified swing
   // and the independent palm/finger transfer do not get replaced.
   const shoulderSrc=wp(sb.LeftArm).sub(wp(sb.RightArm));
   const shoulderDst=wp(tb.upperarm_l).sub(wp(tb.upperarm_r));
   const bridge=q().slerp(normalizeSwing(shoulderDst,shoulderSrc,.095),.94*weight);
   const z=shoulderSrc.clone().cross(chestSource).normalize(),up=chestSource.clone().normalize();
   for(const g of guides){
    const cl=tb['clavicle_'+g.side],arm=tb['upperarm_'+g.side],fore=tb['lowerarm_'+g.side];
    const armQ=wq(arm),foreQ=wq(fore);
    const hum=wp(sb[g.label+'ForeArm']).sub(wp(sb[g.label+'Arm'])).normalize();
    const swing=clamp(hum.dot(z)*2.65,-1,1);
    const rise=clamp((wp(sb[g.label+'Arm']).sub(wp(sb.Spine2)).dot(up)-.115)*6,-.65,.65);
    const clav=wq(cl),out=wp(arm).sub(wp(cl));
    const aim=out.clone().applyQuaternion(bridge).addScaledVector(z,swing*.004*weight).addScaledVector(up,rise*.003*weight);
    set(cl,normalizeSwing(out,aim,.105).multiply(clav));
    set(arm,armQ);set(fore,foreQ);
    // Browser approximation of the passive shoulder tissue drivers: move
    // only the existing skin-corrective joints, by millimetres, in response
    // to the current source pose. Main limb lengths are not changed.
    for(const {b,base,depth,lift} of g.drivers){
     b.parent.updateWorldMatrix(true,false);
     const inv=b.parent.matrixWorld.clone().invert();
     const offset=z.clone().multiplyScalar(depth*swing*weight).addScaledVector(up,lift*Math.abs(swing)*weight);
     const local=offset.applyMatrix4(inv).sub(new THREE.Vector3().applyMatrix4(inv));
     b.position.copy(base).add(local);
     b.updateWorldMatrix(false,false);
    }
   }
  },
 };
}

export function adapter(source,dest){
 let src;
 source.traverse(o=>{if(o.isSkinnedMesh&&!src)src=o.skeleton;});
 if(!src)throw new Error('Skeleton missing from original Xbot');
 source.updateMatrixWorld(true);
 const sb=Object.fromEntries(src.bones.map(b=>[clean(b.name),b]));
 const tb=dest.bones;
 const precise=new URLSearchParams(location.search).get("hands")!=="previous";
 const hands=makeHands(sb,tb);
 const upperOn=new URLSearchParams(location.search).get("upper")!=="previous";
 const upper=walkingUpperBody(sb,tb);
 const restS=Object.fromEntries(Object.entries(sb).map(([n,b])=>[n,wq(b)]));
 const hipsRest=wp(sb.Hips),pelvisRest=wp(tb.pelvis);
 const factor=pelvisRest.distanceTo(wp(tb.foot_l))/hipsRest.distanceTo(wp(sb.LeftFoot));
 const retarget=[];
 for(const n of dest.nativeSkeleton.bones.map(x=>x.name)){
  const definition=jointPairs[n];
  if(!definition||!tb[n])continue;
  if(precise&&/^(hand|thumb|index|middle|ring|pinky)_/.test(n))continue;
  const [a,b=a,t=0]=definition;
  if(!sb[a]||!sb[b])throw new Error('Rig map missing '+a);
  const targetRest=wq(tb[n]);
  // The target's bone roll and lengths remain its own. Align A/T pose arm
  // directions before applying world rotation deltas from the Mixamo driver.
  let child;
  if(/^upperarm_/.test(n))child='lowerarm_'+n.at(-1);
  if(/^lowerarm_/.test(n))child='hand_'+n.at(-1);
  if(child&&tb[child]&&sb[jointPairs[child][0]]){
   const u=wp(tb[child]).sub(wp(tb[n])).normalize();
   const w=wp(sb[jointPairs[child][0]]).sub(wp(sb[a])).normalize();
   targetRest.premultiply(q().setFromUnitVectors(u,w));
  }
  retarget.push([n,a,b,t,blend(restS[a],restS[b],t).invert().multiply(targetRest)]);
 }
 const inv=new THREE.Matrix4(),local=q();
 return {
  count:retarget.length+(precise?32:0),src,hipScale:factor,hands,precise,upperOn,
  apply(walk=0){
   source.updateMatrixWorld(true);
   if(upperOn)upper.reset();
   const current=Object.fromEntries(Object.entries(sb).map(([n,b])=>[n,wq(b)]));
   const pelvis=tb.pelvis;
   const translation=wp(sb.Hips).sub(hipsRest).multiplyScalar(factor).add(pelvisRest);
   pelvis.parent.updateWorldMatrix(true,false);
   pelvis.position.copy(translation.applyMatrix4(inv.copy(pelvis.parent.matrixWorld).invert()));
   for(const [n,a,b,t,basis] of retarget){
    const bone=tb[n];bone.parent.updateWorldMatrix(true,false);
    const desired=blend(current[a],current[b],t).multiply(basis);
    bone.parent.getWorldQuaternion(local);
    bone.quaternion.copy(local.invert().multiply(desired));
    bone.updateWorldMatrix(false,false);
   }
   if(upperOn&&precise)upper.apply(walk);
   if(precise)hands.apply();
  },
 };
}


export function fittedWalkingChino(root,body,rig,meta) {
 const g=new THREE.BufferGeometry(),p=new Float32Array(meta.rest.length*3);
 const idx=new Uint16Array(meta.rest.length*4),weights=new Float32Array(meta.rest.length*4);
 const inv=body.matrixWorld.clone().invert();
 const b=rig.bones,si=Object.fromEntries(body.skeleton.bones.map((bone,i)=>[bone.name,i]));
 const ss=THREE.MathUtils.smoothstep;
 for(let i=0;i<meta.rest.length;i++){
  const [x,y,z]=meta.rest[i];v().set(x,y,z).applyMatrix4(inv).toArray(p,i*3);
  const s=x>=0?'l':'r',c=wp(b['calf_'+s]).y;
  const pelvis=ss(y,.76,.98),calf=1-ss(y,c-.07,c+.072);
  const sides=ss(x,-.018,.018);
  if(y>.71 && y<.96){
   idx.set([si.pelvis,si.thigh_l,si.thigh_r,0],4*i);weights.set([pelvis,(1-pelvis)*sides,(1-pelvis)*(1-sides),0],4*i);
  }else{
   idx.set([si.pelvis,si['thigh_'+s],si['calf_'+s],0],4*i);
   weights.set([pelvis,(1-pelvis)*(1-calf),(1-pelvis)*calf,0],4*i);
  }
 }
 g.setAttribute('position',new THREE.BufferAttribute(p,3));
 g.setAttribute('uv',new THREE.BufferAttribute(new Float32Array(meta.uv.flat()),2));
 g.setAttribute('skinIndex',new THREE.BufferAttribute(idx,4));
 g.setAttribute('skinWeight',new THREE.BufferAttribute(weights,4));
 g.setIndex(meta.indices);g.computeVertexNormals();
 const outer=new THREE.MeshStandardMaterial({color:new THREE.Color().setRGB(.45,.388,.303),roughness:.95,side:THREE.DoubleSide});
 const inner=outer.clone();inner.color.multiplyScalar(.90);
 g.addGroup(0,meta.startHemIndex,0);g.addGroup(meta.startHemIndex,meta.indices.length-meta.startHemIndex,1);
 const pants=new THREE.SkinnedMesh(g,[outer,inner]);pants.name='Chino_Recut_NativeRig';
 pants.position.copy(body.position);pants.quaternion.copy(body.quaternion);pants.scale.copy(body.scale);
 pants.bind(body.skeleton,body.bindMatrix);body.parent.add(pants);
 root.traverse(o=>{if(o.isMesh&&rig.gltfName(o)==='Garment_Trousers')o.visible=false;});
 return pants;
}

export async function createMetaHumanLab(xbot,renderer) {
 const draco=new DRACOLoader().setDecoderPath('../draco/');
 const loader=new GLTFLoader().setDRACOLoader(draco);
 const [legacy,wardrobe,shoes,mapping,chino]=await Promise.all([
  loader.loadAsync(DIR+'ignis.glb'),
  loadUnrealWardrobe(DIR),
  loader.loadAsync(DIR+'sneakers-court.glb'),
  fetch(DIR+'mh_materials.json').then(r=>r.json()),
  fetch('../garments/recut-chino.json').then(r=>r.json()),
 ]);
 const [body]=wardrobe;
 let native;
 body.scene.traverse(o=>{if(o.isSkinnedMesh&&o.material.name.startsWith('MI_Body'))native=o;});
 if(!native||native.skeleton.bones.length!==342)throw new Error('Unexpected Unreal body skeleton');
 prepareCharacter(legacy,{renderer,mapping,mappingUrl:new URL(DIR+'mh_materials.json',location.href).href,charId:'ignis'});
 const root=new THREE.Group(), floating=new THREE.Group();
 root.name='MetaHuman_Ignis_Native_Rig';root.add(floating);floating.add(body.scene,legacy.scene);root.updateMatrixWorld(true);
 const rig=makeRig(floating,legacy.parser,native.skeleton);
 rig.nativeSkeleton=native.skeleton;rig.groundLift=0;
 wearSneakers(legacy.scene,rig,shoes.scene);
 const skins=attachNativeLabWardrobe(legacy.scene,wardrobe,rig,native);
 const pants=fittedWalkingChino(legacy.scene,skins.body,rig,chino);
 const fabric=await buildWalkingFabric(skins.shirt,pants,skins.body);
 root.traverse(o=>{if(o.isMesh){o.castShadow=true;o.receiveShadow=false;o.frustumCulled=false;}});
 const transfer=adapter(xbot.scene,rig);
 const sole=[];
 root.traverse(o=>{
  if(!o.isSkinnedMesh||!o.userData.supportSole)return;
  const a=o.geometry.attributes.position,yMin=Math.min(...Array.from({length:a.count},(_,i)=>a.getY(i)));
  const ids=Array.from({length:a.count},(_,i)=>i).filter(i=>a.getY(i)<yMin+.026);
  sole.push({o,ids});
 });
 let contact=0,t=0;
 const point=v();
 return {root,helper:body.scene,rig,skins,pants,transfer,fabric,source:xbot.scene,
  get contact(){return contact;},
  update(dt,walk=0,phase=0,overlay=0) {
   // The official sample's clips run in place. Fit their height to this shoe
   // sole without replacing the native bones or injecting a travel trajectory.
   floating.position.y=0;floating.updateMatrixWorld(true);
   transfer.apply(walk);
   t+=dt;rig.finish(t);skins.sync();
   let low=Infinity;
   for(const {o,ids} of sole){
    o.skeleton.update();
    for(const i of ids){o.getVertexPosition(i,point).applyMatrix4(o.matrixWorld);low=Math.min(low,point.y);}
   }
   contact=Number.isFinite(low)?low:0;
   floating.position.y=-contact;
   floating.updateMatrixWorld(true);
   fabric?.update(walk,phase,overlay);
  }
 };
}

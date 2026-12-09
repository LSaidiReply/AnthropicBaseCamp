import {createIgnisHands} from './ignisHands.js';
import { attachWholeBodyCloth, playbackWholeBodyCloth, keepCoveredTorsoOpaque } from '../../../../docs/rooms/astra/walking-lab-direct/wholeBodyCloth.js';

import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { DRACOLoader } from 'three/addons/loaders/DRACOLoader.js';
import { prepareCharacter } from '@viewer';
import { makeRig } from './rig.js';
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

export function adapter(source,dest,root){
 let src;
 source.traverse(o=>{if(o.isSkinnedMesh&&!src)src=o.skeleton;});
 if(!src)throw new Error('Skeleton missing from original Xbot');
 source.updateMatrixWorld(true);
 const sb=Object.fromEntries(src.bones.map(b=>[clean(b.name),b]));
 const tb=dest.bones;
 const restS=Object.fromEntries(Object.entries(sb).map(([n,b])=>[n,wq(b)]));
 const hipsRest=wp(sb.Hips),pelvisRest=wp(tb.pelvis);
 const factor=pelvisRest.distanceTo(wp(tb.foot_l))/hipsRest.distanceTo(wp(sb.LeftFoot));
 const retarget=[];
 for(const n of dest.nativeSkeleton.bones.map(x=>x.name)){
  const definition=jointPairs[n];
  if(!definition||!tb[n])continue;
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
 const inv=new THREE.Matrix4(),local=q(),actorQ=q();
 return {
  count:retarget.length,src,hipScale:factor,
  apply(){
   source.updateMatrixWorld(true);
   const current=Object.fromEntries(Object.entries(sb).map(([n,b])=>[n,wq(b)]));
   root.updateWorldMatrix(true,false);root.getWorldQuaternion(actorQ);
   const pelvis=tb.pelvis;
   const translation=wp(sb.Hips).sub(hipsRest).multiplyScalar(factor).add(pelvisRest).applyMatrix4(root.matrixWorld);
   pelvis.parent.updateWorldMatrix(true,false);
   pelvis.position.copy(translation.applyMatrix4(inv.copy(pelvis.parent.matrixWorld).invert()));
   for(const [n,a,b,t,basis] of retarget){
    const bone=tb[n];bone.parent.updateWorldMatrix(true,false);
    const desired=blend(current[a],current[b],t).multiply(basis).premultiply(actorQ);
    bone.parent.getWorldQuaternion(local);
    bone.quaternion.copy(local.invert().multiply(desired));
    bone.updateWorldMatrix(false,false);
   }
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

export async function createMetaHumanLab(xbot,renderer,{dir=DIR,roomBase="..",clothBase="./",handsOn=true}={}) {
 const draco=new DRACOLoader().setDecoderPath(roomBase+'/draco/');
 const loader=new GLTFLoader().setDRACOLoader(draco);
 const [legacy,wardrobe,shoes,mapping,chino]=await Promise.all([
  loader.loadAsync(dir+'ignis.glb'),
  loadUnrealWardrobe(dir),
  loader.loadAsync(dir+'sneakers-court.glb'),
  fetch(dir+'mh_materials.json').then(r=>r.json()),
  fetch(roomBase+'/garments/recut-chino.json').then(r=>r.json()),
 ]);
 const [body]=wardrobe;
 let native;
 body.scene.traverse(o=>{if(o.isSkinnedMesh&&o.material.name.startsWith('MI_Body'))native=o;});
 if(!native||native.skeleton.bones.length!==342)throw new Error('Unexpected Unreal body skeleton');
 prepareCharacter(legacy,{renderer,mapping,mappingUrl:new URL(dir+'mh_materials.json',location.href).href,charId:'ignis'});
 const root=new THREE.Group(), floating=new THREE.Group();
 root.name='MetaHuman_Ignis_Native_Rig';root.add(floating);floating.add(body.scene,legacy.scene);root.updateMatrixWorld(true);
 const rig=makeRig(floating,legacy.parser,native.skeleton);
 rig.nativeSkeleton=native.skeleton;rig.groundLift=0;
 wearSneakers(legacy.scene,rig,shoes.scene);
 const skins=attachNativeLabWardrobe(legacy.scene,wardrobe,rig,native);
 const pants=fittedWalkingChino(legacy.scene,skins.body,rig,chino);

 root.traverse(o=>{if(o.isMesh){o.castShadow=true;o.receiveShadow=false;o.frustumCulled=false;}});
 const transfer=adapter(xbot.scene,rig,root),hands=createIgnisHands(xbot.scene,rig.bones);
 const clothesMode=new URLSearchParams(location.search).get('clothes');if(clothesMode!=='baseline')keepCoveredTorsoOpaque(skins.body);const cloth=clothesMode==='baseline'?null:clothesMode==='bake'?attachWholeBodyCloth(skins.body,skins.shirt,pants):await playbackWholeBodyCloth(skins.body,skins.shirt,pants,clothBase);
 return {root,helper:body.scene,rig,skins,pants,transfer,cloth,hands,
   update(actions,overlays,{time=0,beforeFinish,afterFinish}={}){transfer.apply();if(handsOn&&new URLSearchParams(location.search).get("hands")!=="original")hands.apply(actions,root.getWorldQuaternion(q()));beforeFinish?.(rig);rig.finish(time);afterFinish?.();skins.sync();root.updateMatrixWorld(true);cloth?.update(actions,overlays);}
 };
}

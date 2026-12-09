import * as THREE from 'three';
import {GLTFLoader} from 'three/addons/loaders/GLTFLoader.js';
import { makeRig } from './rooms/astra/app/src/rig.js';
import { makePerformer } from './rooms/astra/app/src/performer.js';
import { parseBVH } from './rooms/astra/app/src/mocap.js';
import { wearSneakers } from './rooms/astra/app/src/garments.js';
import { clothPose } from './rooms/astra/app/src/clothPose.js';
import { initPhysics, makePhysics } from './rooms/astra/app/src/physics.js';
import fs from 'node:fs';
import path from 'node:path';
import draco from 'draco3d';
async function main() {
const root=process.argv[2];
const decoder=await draco.createDecoderModule({});
const loader=new GLTFLoader();
loader.setDRACOLoader({preload(){},decodeDracoFile(bytes,done,ids,types){
 const dec=new decoder.Decoder(), buf=new decoder.DecoderBuffer(), mesh=new decoder.Mesh();
 buf.Init(new Int8Array(bytes),bytes.byteLength);
 const status=dec.DecodeBufferToMesh(buf,mesh);
 if(!status.ok())throw new Error(status.error_msg());
 const geo=new THREE.BufferGeometry();
 const n=mesh.num_points();
 const arrays={Float32Array:[decoder.DT_FLOAT32,Float32Array],Uint16Array:[decoder.DT_UINT16,Uint16Array],Uint8Array:[decoder.DT_UINT8,Uint8Array],Uint32Array:[decoder.DT_UINT32,Uint32Array]};
 for(const [key,id] of Object.entries(ids)){
   const att=dec.GetAttributeByUniqueId(mesh,id), k=att.num_components(), [type,Arr]=arrays[types[key]];
   const bytes=n*k*Arr.BYTES_PER_ELEMENT,ptr=decoder._malloc(bytes);
   dec.GetAttributeDataArrayForAllPoints(mesh,att,type,bytes,ptr);
   geo.setAttribute(key,new THREE.BufferAttribute(new Arr(decoder.HEAPU8.buffer,ptr,n*k).slice(),k));decoder._free(ptr);
 }
 const cnt=mesh.num_faces()*3,ip=decoder._malloc(cnt*4);
 dec.GetTrianglesUInt32Array(mesh,cnt*4,ip);geo.setIndex(new THREE.BufferAttribute(new Uint32Array(decoder.HEAPU8.buffer,ip,cnt).slice(),1));
 decoder._free(ip);decoder.destroy(mesh);decoder.destroy(buf);decoder.destroy(dec);
 done(geo);return Promise.resolve(geo);
}});
async function readGLB(file){
 const b=fs.readFileSync(path.isAbsolute(file)?file:path.join(root,'docs',file));const jl=b.readUInt32LE(12);
 const data=JSON.parse(b.subarray(20,20+jl));data.materials=(data.materials||[]).map(m=>({name:m.name}));data.textures=[];data.images=[];
 const raw=Buffer.from(JSON.stringify(data)),sz=(raw.length+3)&~3,rest=b.subarray(20+jl);
 const out=Buffer.alloc(20+sz+rest.length,32);b.copy(out,0,0,20);out.writeUInt32LE(out.length,8);out.writeUInt32LE(sz,12);raw.copy(out,20);rest.copy(out,20+sz);
 return loader.parseAsync(out.buffer.slice(out.byteOffset,out.byteOffset+out.length),'');
}
globalThis.self=globalThis;
const character=await readGLB('characters/ignis/ignis.glb'), room=(await readGLB('rooms/astra/room.glb')).scene;
const sneakers=(await readGLB('characters/ignis/sneakers-court.glb')).scene;
const rig=makeRig(character.scene,character.parser);
let trousers;character.scene.traverse(o=>{if(o.isSkinnedMesh && rig.gltfName(o)==='Garment_Trousers') trousers=o;});
wearSneakers(character.scene,rig,sneakers);
const holder=new THREE.Group();holder.add(character.scene);holder.position.y=rig.groundLift;holder.updateMatrixWorld(true);room.updateMatrixWorld(true);
const clips={};for(const n of ['113_21','113_25','113_15'])clips[n]=parseBVH(fs.readFileSync(path.join(root,'docs/rooms/astra/mocap',n+'.bvh'),'utf8'),n);
const args={clips,bones:rig.bones,rig,room,scene:character.scene},perf=makePerformer(args);
await initPhysics();const phys=makePhysics(args);perf.restart(0);




const V=THREE.Vector3, Q=THREE.Quaternion;
const surfaces={};
character.scene.traverse(mesh=>{
 if(!mesh.isSkinnedMesh)return;
 if(mesh.material.name.startsWith('MI_Face_Skin_Baked'))surfaces.face=mesh;
 if(mesh.material.name.startsWith('MI_Body_Baked'))surfaces.body=mesh;
});
const {face,body}=surfaces;
const base='C:/metahuman-to-glb/5.8/native-glb/characters/ignis/01-glb';
const raw={};
for(const kind of ['Body','Face']){
 const src=await readGLB(path.join(base,'SKM_NewMetaHumanCharacter_'+kind+'Mesh.glb'));
 src.scene.updateMatrixWorld(true);
 src.scene.traverse(mesh=>{
  if(mesh.isSkinnedMesh && /^(MI_Face_Skin|MI_Body)/.test(mesh.material.name)){mesh.skeleton.update();raw[kind.toLowerCase()]=mesh;}
 });
 console.log('RAW_FILE',kind,Boolean(raw[kind.toLowerCase()]));
}

const joint=(mesh,name)=>mesh.skeleton.bones.find(b=>rig.gltfName(b)===name);
const pos=b=>b.getWorldPosition(new V());
const mm=d=>Math.round(d*10000)/10;
const rigid=()=>Object.fromEntries(['spine_03','spine_04','spine_05','neck_01','neck_02','head'].map(n=>{
 const b=rig.bones[n],f=joint(face,n);return [n,f?{gapMM:mm(pos(f).distanceTo(pos(b))),body:pos(b).toArray().map(mm),face:pos(f).toArray().map(mm)}:null];
}));
function border(mesh){
 const p=mesh.geometry.attributes.position, ix=mesh.geometry.index;
 const map=new Map(),index=[],vertices=[],weights=[];
 for(let i=0;i<p.count;i++){
   const v=new V().fromBufferAttribute(p,i), key=v.toArray().map(x=>Math.round(x*1e5)).join(',');
   if(!map.has(key)){map.set(key,vertices.length);vertices.push({i,v});}
   index.push(map.get(key));
 }
 const e=new Map();
 for(let i=0;i<ix.count;i+=3){
   const ids=[0,1,2].map(j=>index[ix.getX(i+j)]);
   if(new Set(ids).size<3)continue;
   for(let q=0;q<3;q++){
     const a=ids[q],b=ids[(q+1)%3], k=a<b?a+','+b:b+','+a;
     e.set(k,(e.get(k)??0)+1);
   }
 }
 const bang=new Set();
 for(const [k,count] of e)if(count===1)for(const d of k.split(','))bang.add(+d);
 return [...bang].map(k=>vertices[k]).filter(({v})=>v.y>1.38&&v.y<1.65&&Math.abs(v.x)<.24);
}
function get(mesh,i){return mesh.getVertexPosition(i,new V()).applyMatrix4(mesh.matrixWorld);}
function summarize(arr){
 const x=[...arr].sort((a,b)=>a-b);
 return x.length ? {n:x.length,min:mm(x[0]),median:mm(x[(x.length/2)|0]),p95:mm(x[Math.floor(.95*(x.length-1))]),max:mm(x.at(-1))}:null;
}

const source=raw;
const outfit=await readGLB(path.join(base,'NewMetaHumanCharacter_Outfits.glb'));
const outfitParts=[];outfit.scene.traverse(o=>{if(o.isMesh) outfitParts.push({mesh:o.name,material:o.material.name,vertices:o.geometry.attributes.position.count});});
const bind=(m,i)=>new V().fromBufferAttribute(m.geometry.attributes.position,i).applyMatrix4(m.matrixWorld);
const names=m=>new Map(m.skeleton.bones.map((b,i)=>[b.name.replace(/\.\d{3}$/,''),i]));
const rawB=border(raw.body),rawF=border(raw.face);
const pairs=rawF.map(({i})=>{let best=null;const p=bind(raw.face,i);for(const {i:j} of rawB){const d=p.distanceTo(bind(raw.body,j));if(!best||d<best.d)best={i,j,d};}return best;}).filter(x=>x.d<.002);
const weights=(m,i)=>{
 const a=m.geometry.attributes, w=new Map();
 for(const [ids,ws] of [[a.skinIndex,a.skinWeight],[a.joints_1,a.weights_1],[a.joints_2,a.weights_2]])if(ids&&ws)for(let k=0;k<4;k++){
   const v=ws.getComponent(i,k),name=m.skeleton.bones[ids.getComponent(i,k)]?.name;
   if(v>1e-6&&name)w.set(name,(w.get(name)||0)+v);
 }return w;
};
function measures(f,b){
 const face=Array.from({length:f.geometry.attributes.position.count},(_,i)=>bind(f,i));
 const body=Array.from({length:b.geometry.attributes.position.count},(_,i)=>bind(b,i));
 const crown=face.reduce((p,q)=>q.y>p.y?q:p);
 const chin=face.filter(p=>Math.abs(p.x)<.02&&p.z>.104&&p.y>1.615).reduce((p,q)=>q.y<p.y?q:p);
 const floor=Math.min(...body.map(p=>p.y));
 const bodyNames=new Map(b.skeleton.bones.map(x=>[rig.gltfName(x),x]));
 const p=n=>bodyNames.get(n)?.getWorldPosition(new V());
 const shoulder=p('upperarm_l').lerp(p('upperarm_r'),.5);
 return {stature:mm(crown.y-floor),headApprox:mm(crown.y-chin.y),headProportion:(crown.y-chin.y)/(crown.y-floor),armJointSpan:mm(p('upperarm_l').distanceTo(p('upperarm_r'))),headToShoulders:mm(p('head').distanceTo(shoulder)),neck:mm(p('head').distanceTo(p('neck_02'))+p('neck_02').distanceTo(p('neck_01'))),crown:crown.toArray(),chin:chin.toArray(),floor};
}
function verts(m,y0=-99){
 const idx=m.geometry.index,pos=m.geometry.attributes.position;
 const vertices=[],tri=[],normals=[],remap=new Map(),normalMatrix=new THREE.Matrix3().getNormalMatrix(m.matrixWorld);
 for(let i=0;i<idx.count;i+=3){
  const t=[idx.getX(i),idx.getX(i+1),idx.getX(i+2)];
  const xyz=t.map(x=>bind(m,x));
  if(xyz.some(x=>x.y<y0))continue;
  for(let k=0;k<3;k++){
   const x=t[k];if(!remap.has(x)){
    remap.set(x,vertices.length/3);vertices.push(...xyz[k].toArray());
    normals.push(...new V().fromBufferAttribute(m.geometry.attributes.normal,x).applyNormalMatrix(normalMatrix).toArray());
   }tri.push(remap.get(x));
  }
 }return {vertices,tri,normals};
}
const measure={raw:measures(raw.face,raw.body),web:measures(face,body)};
const jointDiff=Object.fromEntries(['spine_05','neck_01','neck_02','head'].map(n=>{
 const b=raw.body.skeleton.bones[names(raw.body).get(n)],f=raw.face.skeleton.bones[names(raw.face).get(n)];
 return [n,{mm:mm(pos(b).distanceTo(pos(f))),angle:THREE.MathUtils.radToDeg(b.getWorldQuaternion(new Q()).angleTo(f.getWorldQuaternion(new Q())))}];
}));
const shared=new Set(raw.body.skeleton.bones.map(b=>b.name)), sideWeights=pairs.map(({i,j})=>{
 const w=weights(raw.face,i), u=weights(raw.body,j);
 return {diff:[...new Set([...w.keys(),...u.keys()])].reduce((d,k)=>d+Math.abs((w.get(k)||0)-(u.get(k)||0)),0),faceNonShared:[...w].filter(([k])=>!shared.has(k)).reduce((d,[,v])=>d+v,0)};
});
const rawVis={body:verts(raw.body),face:verts(raw.face)},webVis={body:verts(body),face:verts(face)};
const borderBody=border(body);
const oldPairs=border(face).flatMap(({i})=>{
 let j=-1,d=.002,p=bind(face,i);for(const v of borderBody){const dd=p.distanceTo(bind(body,v.i));if(dd<d){d=dd;j=v.i;}}return j<0?[]:[{i,j,d}];
});
const oldPose={};
for(let i=0;i<263;i++){
 perf.update(i===0?0:1/30);phys.step(i===0?0:1/30,perf.seatedness(perf.time));rig.finish(perf.time);
 if([93,194,228,261].includes(i)){
  face.skeleton.update();body.skeleton.update();
  oldPose[i]=summarize(oldPairs.map(({i,j})=>get(face,i).distanceTo(get(body,j))));
 }
}

const restoredAsset=JSON.parse(fs.readFileSync(path.join(root,'docs/characters/ignis/full-body.json'),'utf8'));
const restoredPos=restoredAsset.position,restoredNorm=restoredAsset.normal;
const sourceP=raw.body.geometry.attributes.position;
if(restoredPos.length!==sourceP.count*3)throw new Error('restore does not retain source indexing');
const W=body.matrixWorld.clone(),NM=new THREE.Matrix3().getNormalMatrix(W), delta=[];
const restored={body:{vertices:[],normals:[],tri:restoredAsset.index},face:webVis.face};
for(let i=0;i<sourceP.count;i++){
 const p=new V().fromArray(restoredPos,3*i).applyMatrix4(W),q=bind(raw.body,i);
 delta.push(p.clone().sub(q));
 restored.body.vertices.push(...p.toArray());
 restored.body.normals.push(...new V().fromArray(restoredNorm,3*i).applyNormalMatrix(NM).toArray());
}
const median=x=>x.sort((a,b)=>a-b)[x.length>>1];
const shift=new V(...['x','y','z'].map(k=>median(delta.map(v=>v[k]))));
const residual=delta.map(v=>v.sub(shift).length());
const nearSeam=new Set(restoredAsset.seamZone.map(([i])=>i));
const nativeToRestored={globalTranslationMM:shift.toArray().map(mm),outsideNeckRepair:summarize(residual.filter((_,i)=>!nearSeam.has(i))),
 inNeckRepair:summarize(residual.filter((_,i)=>nearSeam.has(i))), triangles:restoredAsset.index.length/3, seamAnchors:restoredAsset.anchors.length};

const data={nativeToRestored,measure,outfitParts,jointDiff,rawSeamMM:summarize(pairs.map(p=>p.d)),rawBodyCount:raw.body.geometry.attributes.position.count,rawFaceCount:raw.face.geometry.attributes.position.count,webBodyCount:body.geometry.attributes.position.count,webFaceCount:face.geometry.attributes.position.count,rawSeamWeightDiffMax:Math.max(...sideWeights.map(p=>p.diff)),rawSeamNonSharedMax:Math.max(...sideWeights.map(p=>p.faceNonShared)),oldBind:summarize(oldPairs.map(p=>p.d)),oldPose};
console.log(JSON.stringify(data,null,2));
fs.writeFileSync(path.join(root,'captures-performance','sources-unreal-mesures.json'),JSON.stringify(data,null,2));
fs.writeFileSync(path.join(root,'captures-performance','sources-unreal-maillages.json'),JSON.stringify({raw:rawVis,web:webVis,restored}));
}
main().catch(e=>{console.error(e);process.exit(1)});

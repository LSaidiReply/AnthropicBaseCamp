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
const edges={face:border(face),body:border(body)};
function compare(moving){
 face.skeleton.update();body.skeleton.update();
 return Object.fromEntries(['face','body'].map((k,i)=>{
  const src=surfaces[k],dst=i?face:body,from=edges[k],to=edges[i?'face':'body'];
  const coords=to.map(({i})=>get(dst,i));
  return [k,summarize(from.map(({i})=>{const p=get(src,i);return Math.min(...coords.map(x=>p.distanceTo(x)));}))];
 }));
}
const bp=body.geometry.attributes.position,fp=face.geometry.attributes.position;
const hz=(arr)=>arr.length ? [Math.min(...arr),Math.max(...arr)].map(mm):[];
console.log('MESHES',JSON.stringify(Object.fromEntries(Object.entries(surfaces).map(([label,m])=>[label,{node:rig.gltfName(m),bones:m.skeleton.bones.length,vertices:m.geometry.attributes.position.count,material:m.material.name,joinY:hZ(edges[label].map(x=>x.v.y))}]))));
function hZ(x){return hz(x);}
if(raw.face&&raw.body){
 const VIZ={};
 for(const [label,pair] of Object.entries({original:raw,astra:surfaces})){
  VIZ[label]={};
  for(const [kind,m] of Object.entries(pair)){
   const idx=m.geometry.index,pos=m.geometry.attributes.position;
   const pc=Array.from({length:pos.count},(_,i)=>get(m,i));
   const remap=new Map(),vertices=[],normals=[],tri=[],normMat=new THREE.Matrix3().getNormalMatrix(m.matrixWorld);
   for(let i=0;i<idx.count;i+=3){
    const t=[idx.getX(i),idx.getX(i+1),idx.getX(i+2)];
    if(t.some(x=>pc[x].y<1.32||Math.abs(pc[x].x)>.30))continue;
    for(const x of t){
     if(!remap.has(x)){remap.set(x,vertices.length/3);vertices.push(...pc[x].toArray());normals.push(...new V().fromBufferAttribute(m.geometry.attributes.normal,x).applyNormalMatrix(normMat).toArray());}
     tri.push(remap.get(x));
    }
   }
   VIZ[label][kind]={vertices,normals,tri};
  }
 }
 fs.writeFileSync(path.join(root,'captures-performance','raccord-diagnostic.json'),JSON.stringify(VIZ));

 const ba=border(raw.body),fa=border(raw.face);
 const rawB=ba.map(({i})=>get(raw.body,i)),rawF=fa.map(({i})=>get(raw.face,i));
 const pts=mesh=>Array.from({length:mesh.geometry.attributes.position.count},(_,i)=>get(mesh,i)).filter(v=>Math.abs(v.x)<.24&&v.y>1.3&&v.y<1.7);
 const yR=x=>[Math.min(...x.map(p=>p.y)),Math.max(...x.map(p=>p.y))].map(mm);
 console.log('EXPORTED_FROM_UNREAL',JSON.stringify({
  body:raw.body.geometry.attributes.position.count,face:raw.face.geometry.attributes.position.count,
  bodyBorderY:yR(rawB),faceBorderY:yR(rawF),bodySkinY:yR(pts(raw.body)),faceSkinY:yR(pts(raw.face)),
  faceToBodyMM:summarize(rawF.map(p=>Math.min(...rawB.map(q=>p.distanceTo(q))))),
  bodyToFaceMM:summarize(rawB.map(p=>Math.min(...rawF.map(q=>p.distanceTo(q)))))
 }));
}
console.log('BIND_BONES',JSON.stringify(rigid()));
console.log('BIND_SEAM_MM',JSON.stringify(compare(false)));
const pairs=[];
const {face:ff,body:bb}=edges;
for(const a of ff){
 const p0=get(face,a.i);
 let d=Infinity,bi;
 for(const b of bb){const dist=p0.distanceTo(get(body,b.i));if(dist<d){d=dist;bi=b.i;}}
 if(d<.003)pairs.push({fi:a.i,bi,d});
}
console.log('MATCHED_BIND_PAIRS',JSON.stringify(summarize(pairs.map(p=>p.d))));
const both=Array.from({length:263},(_,i)=>i);
let worst={gap:0};
for(const i of both){
 perf.update(i===0?0:1/30);phys.step(i===0?0:1/30,perf.seatedness(perf.time));rig.finish(perf.time);
 face.skeleton.update();body.skeleton.update();
 const gaps=pairs.map(p=>get(face,p.fi).distanceTo(get(body,p.bi)));
 if(gaps.length&&Math.max(...gaps)>worst.gap)worst={t:perf.time,gap:Math.max(...gaps)};
 if([93,194,228,261].includes(i))console.log('POSE',i,JSON.stringify({neck:rigid(),matchedMM:summarize(gaps),edgesMM:compare(true)}));
}
console.log('WORST_MATCHED',worst);
}
main().catch(e=>{console.error(e);process.exit(1)});

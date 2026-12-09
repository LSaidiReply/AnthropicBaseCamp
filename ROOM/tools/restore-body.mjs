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
function topology(mesh) {
 const p=mesh.geometry.attributes.position, ix=mesh.geometry.index;
 const map=new Map(),index=[],vertices=[],copies=[];
 for(let i=0;i<p.count;i++){
   const v=new V().fromBufferAttribute(p,i), key=v.toArray().map(x=>Math.round(x*1e5)).join(',');
   if(!map.has(key)){map.set(key,vertices.length);vertices.push({i,v});copies.push([]);}
   const j=map.get(key);index.push(j);copies[j].push(i);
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
 const borders=vertices.map(()=>[]),adj=vertices.map(()=>[]);
 for(const [k,count] of e){
   const [a,b]=k.split(',').map(Number);
   adj[a].push(b);adj[b].push(a);
   if(count===1){borders[a].push(b);borders[b].push(a);}
 }
 const seen=new Set(),chains=[];
 for(let i=0;i<vertices.length;i++){
   const v=vertices[i].v;
   if(seen.has(i)||borders[i].length!==2||v.y<1.38||v.y>1.65||Math.abs(v.x)>.24)continue;
   let a=i,prev=-1;const chain=[];
   while(a!==undefined&&!seen.has(a)){
    seen.add(a);chain.push(a);
    const b=borders[a].find(k=>k!==prev);
    prev=a;a=b;
   }
   if(a===i)chains.push(chain);
 }
 const ring=chains.sort((a,b)=>b.length-a.length)[0];
 return {ring,vertices,adj,copies};
}
if(!raw.body||!raw.face)throw new Error('Unreal body/face unavailable');
const orig=raw.body, M=orig.geometry.attributes, N=M.position.count;
const sourceWorld=orig.matrixWorld.clone();sourceWorld.elements[13]+=rig.groundLift;
const matrix=body.matrixWorld.clone().invert().multiply(sourceWorld);
const nrm=new THREE.Matrix3().getNormalMatrix(matrix);
const out={position:[],normal:[],uv:[],skinIndex:[],skinWeight:[],index:Array.from(orig.geometry.index.array)};
const map=new Map(body.skeleton.bones.map((b,i)=>[rig.gltfName(b),i]));
const rawNames=orig.skeleton.bones.map(b=>b.name);console.log('RAW_SKIN_ATTRIBUTES',Object.keys(M));
const loc=new V(),weights=body.skeleton.bones.map(()=>0);
const missing=new Set();
for(let i=0;i<N;i++){
 const p=new V().fromBufferAttribute(M.position,i).applyMatrix4(matrix);
 out.position.push(...p.toArray().map(x=>+x.toFixed(7)));
 const n=loc.fromBufferAttribute(M.normal,i).applyNormalMatrix(nrm);
 out.normal.push(...n.toArray().map(x=>+x.toFixed(5)));
 out.uv.push(+M.uv.getX(i).toFixed(6),+M.uv.getY(i).toFixed(6));
 const W=new Map();
 for(const [ids,ws] of [[M.skinIndex,M.skinWeight],[M.joints_1,M.weights_1],[M.joints_2,M.weights_2]]){
  if(!ids||!ws)continue;
  for(let k=0;k<4;k++){
   const w=ws.getComponent(i,k),name=rawNames[ids.getComponent(i,k)];
   if(w>1e-5&&!map.has(name))missing.add(name);
   if(w>1e-5)W.set(name,(W.get(name)??0)+w);
  }
 }
 const top=[...W.entries()].sort((a,b)=>b[1]-a[1]).slice(0,4);
 const sum=top.reduce((a,[,w])=>a+w,0)||1;
 for(let k=0;k<4;k++){
   const [name,w]=top[k]??['',0];
   out.skinIndex.push(map.get(name)??0);out.skinWeight.push(+(w/sum).toFixed(7));
 }
}
if(missing.size)throw new Error('Unmapped bone weights: '+[...missing].join(', '));
const origTop=topology(orig),faceTop=topology(face);
const ring=origTop.ring,fring=faceTop.ring;
console.log('TOPOLOGICAL_LOOP',ring?.length,fring?.length);
if(ring?.length!==92||fring?.length!==92)throw new Error('Uncertain seam topology');
const ids=fring.map(i=>faceTop.vertices[i].i);
const target=ids.map(i=>new V().fromBufferAttribute(face.geometry.attributes.position,i).applyMatrix4(face.matrixWorld).applyMatrix4(body.matrixWorld.clone().invert()));
const source=ring.map(i=>new V().fromArray(out.position,3*origTop.vertices[i].i));
let best=null;
for(const sign of [-1,1])for(let phase=0;phase<92;phase++){
 const order=ring.map((_,i)=>(phase+sign*i+92)%92);
 const rms=Math.sqrt(order.reduce((acc,j,i)=>acc+source[i].distanceToSquared(target[j]),0)/92);
 if(!best||rms<best.rms)best={rms,order};
}
const fn=face.geometry.attributes.normal,faceToBodyNormal=new THREE.Matrix3().getNormalMatrix(body.matrixWorld.clone().invert().multiply(face.matrixWorld));
const corrections=best.order.map((j,i)=>target[j].clone().sub(source[i]));
console.log('RAW_TO_ASTRA_FACE_MM',best.rms*1000,Math.max(...corrections.map(d=>d.length()))*1000);
if(best.rms>.00015)throw new Error('Incompatible body variant');
const near=new Int32Array(origTop.vertices.length).fill(-1),dist=new Float64Array(near.length).fill(Infinity);
const queue=[];
for(const [i,v] of ring.entries()){near[v]=i;dist[v]=0;queue.push(v);}
while(queue.length){
 queue.sort((a,b)=>dist[b]-dist[a]);const a=queue.pop();
 if(dist[a]>.105)continue;
 for(const b of origTop.adj[a]){
  const d=dist[a]+origTop.vertices[a].v.distanceTo(origTop.vertices[b].v);
  if(d<dist[b]&&d<=.105){near[b]=near[a];dist[b]=d;queue.push(b);}
 }
}
out.seam=[];
out.seamZone=[];
for(let i=0;i<near.length;i++){
 const j=near[i];if(j<0)continue;
 const fa=ids[best.order[j]],w=1-THREE.MathUtils.smoothstep(dist[i],0,.105);
 const n=new V().fromBufferAttribute(fn,fa).applyNormalMatrix(faceToBodyNormal);
 for(const vertex of origTop.copies[i]){
   const k=3*vertex;
   loc.fromArray(out.position,k).addScaledVector(corrections[j],w).toArray(out.position,k);
   loc.fromArray(out.normal,k).lerp(n,w).normalize().toArray(out.normal,k);
   out.seamZone.push([vertex,j,+w.toFixed(5)]);
   if(dist[i]===0)out.seam.push([vertex,fa]);
 }
}
out.anchors=ring.map((i,j)=>[origTop.vertices[i].i,ids[best.order[j]]]);
out.faceSeamCopies=best.order.map(j=>faceTop.copies[fring[j]]);
const ringSet=new Set(ring),fset=new Set(fring);
out.bridge=ring.map((id,i)=>{
 const fi=fring[best.order[i]];
 return [origTop.adj[id].filter(x=>!ringSet.has(x)).map(k=>origTop.vertices[k].i),
  faceTop.adj[fi].filter(x=>!fset.has(x)).map(k=>faceTop.vertices[k].i)];
});
const diagnostics=path.join(root,'docs/characters/ignis/full-body.json');
fs.writeFileSync(diagnostics,JSON.stringify(out));
console.log('RESTORED_ASSET',JSON.stringify({vertices:N,faces:out.index.length/3,mappedBones:map.size,seam:out.seam.length,bytes:fs.statSync(diagnostics).size}));
}
main().catch(e=>{console.error(e);process.exit(1)});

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
 const b=fs.readFileSync(path.join(root,'docs',file));const jl=b.readUInt32LE(12);
 const data=JSON.parse(b.subarray(20,20+jl));data.materials=(data.materials||[]).map(m=>({name:m.name}));data.textures=[];data.images=[];
 const raw=Buffer.from(JSON.stringify(data)),sz=(raw.length+3)&~3,rest=b.subarray(20+jl);
 const out=Buffer.alloc(20+sz+rest.length,32);b.copy(out,0,0,20);out.writeUInt32LE(out.length,8);out.writeUInt32LE(sz,12);raw.copy(out,20);rest.copy(out,20+sz);
 return loader.parseAsync(out.buffer.slice(out.byteOffset,out.byteOffset+out.length),'');
}
globalThis.self=globalThis;
const character=await readGLB('characters/ignis/ignis.glb'), room=(await readGLB('rooms/astra/room.glb')).scene;
const sneakers=(await readGLB('characters/ignis/sneakers-court.glb')).scene;
const rig=makeRig(character.scene,character.parser);
const cloth=[];character.scene.traverse(o=>{if(o.isSkinnedMesh && /^Garment_/.test(rig.gltfName(o)))cloth.push([o,clothPose(o,rig.gltfName(o).endsWith('TShirt')?'tee':'trousers',rig.bones)]);});
wearSneakers(character.scene,rig,sneakers);
const holder=new THREE.Group();holder.add(character.scene);holder.position.y=rig.groundLift;holder.updateMatrixWorld(true);room.updateMatrixWorld(true);
const clips={};for(const n of ['113_21','113_25','113_15'])clips[n]=parseBVH(fs.readFileSync(path.join(root,'docs/rooms/astra/mocap',n+'.bvh'),'utf8'),n);
const args={clips,bones:rig.bones,rig,room,scene:character.scene},perf=makePerformer(args);
await initPhysics();const phys=makePhysics(args);perf.restart(0);
let worst=0,footMin=0,footMaxSeated=0,neckMaxStep=0,lowFrame,hit,previousHead;const phases=new Set();for(let f=0;f<=360;f++){phases.add(perf.update(1/30));phys.step(f===0?0:1/30,perf.seatedness(perf.time));rig.finish(perf.time);for(const [o,pose] of cloth){pose(perf.seatedness(perf.time),Math.sin(perf.time)*0.45,0.65);if(!o.morphTargetInfluences.every(Number.isFinite))throw Error('Invalid garment');}
 for(const side of ['l','r']){const v=perf.soleLow(side).d;if(!Number.isFinite(v))throw Error('Invalid shoe support');if(f>260)footMaxSeated=Math.max(footMaxSeated,Math.abs(v));if(v<footMin){footMin=v;lowFrame=[f,side];}}
 const head=rig.bones.head.getWorldQuaternion(new THREE.Quaternion());if(previousHead)neckMaxStep=Math.max(neckMaxStep,head.angleTo(previousHead));previousHead=head;
 if(f%3===0){const q=phys.penetration().after;if(q.d<worst){worst=q.d;hit=[f,q.pair];}}}
console.log(JSON.stringify({frames:361,hit,lowFrame,phases:[...phases],worstSampledCapsuleOverlap:worst,minimumSole:footMin,maximumSeatedSoleGap:footMaxSeated,maximumHeadStepDegrees:THREE.MathUtils.radToDeg(neckMaxStep),garments:cloth.map(([o])=>[o.name,o.geometry.attributes.position.count,o.morphTargetInfluences])}));
if(footMin < -0.003 || footMaxSeated > 0.006 || neckMaxStep > 0.15) throw Error('Astra motion regression');
}
main().catch(e=>{console.error(e);process.exitCode=1;});

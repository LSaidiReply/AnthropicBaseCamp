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
let trousers;character.scene.traverse(o=>{if(o.isSkinnedMesh && rig.gltfName(o)==='Garment_Trousers') trousers=o;});
wearSneakers(character.scene,rig,sneakers);
const holder=new THREE.Group();holder.add(character.scene);holder.position.y=rig.groundLift;holder.updateMatrixWorld(true);room.updateMatrixWorld(true);
const clips={};for(const n of ['113_21','113_25','113_15'])clips[n]=parseBVH(fs.readFileSync(path.join(root,'docs/rooms/astra/mocap',n+'.bvh'),'utf8'),n);
const args={clips,bones:rig.bones,rig,room,scene:character.scene},perf=makePerformer(args);
await initPhysics();const phys=makePhysics(args);perf.restart(0);




const keys=['pelvis','spine_01','spine_02','spine_03','spine_04','spine_05','neck_01','neck_02','clavicle_l','clavicle_r','upperarm_l','upperarm_r','lowerarm_l','lowerarm_r'];
const out=path.join(root,'wardrobe'), V=THREE.Vector3,Q=THREE.Quaternion;
const pat=JSON.parse(fs.readFileSync(path.join(out,'tee-pattern.json')));
const N=pat.simCount,F=263,FPS=30;
const base=Object.fromEntries(keys.map(n=>[n,{p:rig.bones[n].getWorldPosition(new V()),q:rig.bones[n].getWorldQuaternion(new Q()).invert()}]));
const smooth=THREE.MathUtils.smoothstep;
const torsoKeys=['pelvis','spine_01','spine_02','spine_03','spine_04','spine_05'];
const torsoY=[.98,1.055,1.115,1.199,1.302,1.41];
const v=new V(),a=new V(),b=new V(),c=new V(), blend=new Q();
const io=fs.openSync(path.join(out,'tee-targets.f32'),'w');
const positions=new Float32Array(N*3),samples=[];
for(let f=0;f<F;f++){
  perf.update(f?1/FPS:0);
  phys.step(f?1/FPS:0,perf.seatedness(perf.time));
  rig.finish(perf.time);
  const pose=Object.fromEntries(keys.map(n=>[n,{p:rig.bones[n].getWorldPosition(new V()),q:rig.bones[n].getWorldQuaternion(new Q()).multiply(base[n].q)}]));
  function transform(n,p,target){return target.copy(p).sub(base[n].p).applyQuaternion(pose[n].q).add(pose[n].p);}
  for(let i=0;i<N;i++){
    const [x,y,z]=pat.rest[i], s=x>=0?'l':'r', n='upperarm_'+s;
    v.set(x,y+rig.groundLift,z);
    let k=0;
    while(k<torsoY.length-2&&y>torsoY[k+1])k++;
    const w=smooth(y,torsoY[k],torsoY[k+1]);
    transform(torsoKeys[k],v,a); transform(torsoKeys[k+1],v,b);
    a.lerp(b,w);
    const dx=Math.abs(x);
    const arm=(pat.arm[i]?smooth(dx,.158,.285):
       smooth(dx,.123,.211)*smooth(y,1.329,1.433)*(1-smooth(y,1.495,1.577))*.72);
    if(arm>0){
      transform(n,v,c);
      a.lerp(c,arm);
    }
    const neck=smooth(y,1.50,1.607)*(1-smooth(dx,.058,.120))*.15;
    if(neck>0)a.lerp(transform('neck_01',v,c),neck);
    a.toArray(positions,i*3);
  }
  fs.writeSync(io,Buffer.from(positions.buffer));
  samples.push(keys.map(n=>pose[n].p.toArray()));
}
fs.closeSync(io);
fs.writeFileSync(path.join(out,'tee-geometry.json'),JSON.stringify({
  fps:FPS,frames:F,n:N,rest:pat.rest.slice(0,N).flat(),arm:pat.arm.slice(0,N),indices:pat.sim,
  bodyKeys:keys,samples,seat:perf.seat.toArray(),forward:perf.chairFwd.toArray()
}));
console.log('exported new tee',N,F);
}
main().catch(e=>{console.error(e);process.exitCode=1;});

import * as THREE from 'three';
import {GLTFLoader} from 'three/addons/loaders/GLTFLoader.js';
import { makeRig } from './rooms/astra/app/src/rig.js';
import { makePerformer } from './rooms/astra/app/src/performer.js';
import { parseBVH } from './rooms/astra/app/src/mocap.js';
import { wearSneakers } from './rooms/astra/app/src/garments.js';
import { restoredGeometry } from './rooms/astra/app/src/restoreBody.js';
import { clothPose } from './rooms/astra/app/src/clothPose.js';
import { initPhysics, makePhysics } from './rooms/astra/app/src/physics.js';
import fs from 'node:fs';
import path from 'node:path';
import draco from 'draco3d';
async function main() {
const root=process.argv[2], restored=process.argv.includes('--restored'), tailored=process.argv.includes('--tailored');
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
const out=path.join(root,'wardrobe',tailored?'tailored':restored?'restored':''), V=THREE.Vector3,Q=THREE.Quaternion;
fs.mkdirSync(out,{recursive:true});
const pat=JSON.parse(fs.readFileSync(path.join(root,'wardrobe',tailored?'tee-pattern-tailored.json':'tee-pattern.json')));
const N=pat.simCount,F=263,FPS=30;
const base=Object.fromEntries(keys.map(n=>[n,{p:rig.bones[n].getWorldPosition(new V()),q:rig.bones[n].getWorldQuaternion(new Q()).invert()}]));
const smooth=THREE.MathUtils.smoothstep;
const torsoKeys=['pelvis','spine_01','spine_02','spine_03','spine_04','spine_05'];
const torsoY=[.98,1.055,1.115,1.199,1.302,1.41];
const v=new V(),a=new V(),b=new V(),c=new V(), blend=new Q();

const skinSurfaces={};
sceneFind();
{
 const f=skinSurfaces.neck, {position:p,skinIndex:si,skinWeight:sw}=f.geometry.attributes;
 const sums={};
 for(let i=0;i<p.count;i++){
   const x=p.getX(i),y=p.getY(i),z=p.getZ(i);
   if(Math.abs(x)>.056||z<.016||y<1.60||y>1.72)continue;
   const band=(Math.floor(y*100)/100).toFixed(2), row=sums[band]??={verts:0,minZ:9,maxZ:-9,bones:{}};
   row.verts++;row.minZ=Math.min(row.minZ,z);row.maxZ=Math.max(row.maxZ,z);
   for(let j=0;j<4;j++){
     const w=sw.getComponent(i,j);
     if(w<.01)continue;
     const n=rig.gltfName(f.skeleton.bones[si.getComponent(i,j)]);
     row.bones[n]=(row.bones[n]??0)+w;
   }
 }
 for(const [y,b] of Object.entries(sums))console.log(y,b.minZ.toFixed(3),b.maxZ.toFixed(3),Object.entries(b.bones).sort((a,b)=>b[1]-a[1]).slice(0,7).map(([k,w])=>[k,(w/b.verts).toFixed(2)]));
 console.log('NECK_JOINTS', ['neck_01','neck_02','head'].map(n=>[n,rig.bones[n].getWorldPosition(new THREE.Vector3()).toArray()]));
 return;
}
if(restored){
  const original=JSON.parse(fs.readFileSync(path.join(root,'docs/characters/ignis/full-body.json')));
  skinSurfaces.arm.geometry=restoredGeometry(original);
}
function sceneFind(){
  character.scene.traverse(o=>{
    if(!o.isSkinnedMesh)return;
    const name=o.material.name;
    if(name.startsWith('MI_Face_Skin_Baked'))skinSurfaces.neck=o;
    if(name.startsWith('MI_Body_Baked'))skinSurfaces.arm=o;
  });
  if(!skinSurfaces.neck||!skinSurfaces.arm)throw new Error('MetaHuman skin surfaces are missing');
}
function surfaceTriangle(mesh,center,dir){
  const pos=mesh.geometry.attributes.position, ix=mesh.geometry.index;
  const ray=new THREE.Ray(center,dir),hit=new V(),a=new V(),b=new V(),c=new V(),bar=new V();
  let hitData,min=.25;
  for(let k=0;k<ix.count;k+=3){
    const tri=[ix.getX(k),ix.getX(k+1),ix.getX(k+2)];
    a.fromBufferAttribute(pos,tri[0]);b.fromBufferAttribute(pos,tri[1]);c.fromBufferAttribute(pos,tri[2]);
    if(restored&&((a.y>center.y&&b.y>center.y&&c.y>center.y)||(a.y<center.y&&b.y<center.y&&c.y<center.y))){
      if(Math.abs(dir.y)<.00001)continue;
    }
    if(!ray.intersectTriangle(a,b,c,false,hit))continue;
    const d=hit.distanceTo(center);
    if(d>.018&&d<min&&THREE.Triangle.getBarycoord(hit,a,b,c,bar)){
      min=d;hitData={tri,weights:bar.toArray(),mesh,dir:dir.clone(),r:d};
    }
  }
  return hitData;
}
const edges=Array.from({length:N},()=>[]);
for(let i=0;i<pat.sim.length;i+=3){
  for(const [a,b] of [[pat.sim[i],pat.sim[i+1]],[pat.sim[i+1],pat.sim[i+2]],[pat.sim[i+2],pat.sim[i]]]){
    const p=new V(...pat.rest[a]),q=new V(...pat.rest[b]),w=p.distanceTo(q);
    edges[a].push([b,w]);edges[b].push([a,w]);
  }
}
function ringFit(band){
  let key='neck_01', mesh=skinSurfaces.neck, extent=.074, margin=.009, origin,axis,front,up;
  if(band.tag.startsWith('sleeve')){
    const side=band.tag.slice(-1), sign=side==='l'?1:-1;key='upperarm_'+side;mesh=skinSurfaces.arm;extent=.085;margin=.010;
    origin=base[key].p.clone().add(new V(0,-rig.groundLift,0));
    axis=base['lowerarm_'+side].p.clone().sub(base[key].p).normalize();
    front=new V(0,0,1).addScaledVector(axis,-axis.z).normalize();
    up=new V().crossVectors(front,axis).multiplyScalar(sign);
  }
  const rings=band.row.map(i=>{
    const v=new V(...pat.rest[i]);
    let center,dir;
    if(origin){
      const along=v.clone().sub(origin).dot(axis);
      center=origin.clone().addScaledVector(axis,Math.max(.147,Math.min(along,.18))).addScaledVector(up,-.016).addScaledVector(front,-.006);
      dir=v.clone().sub(center).addScaledVector(axis,-v.clone().sub(center).dot(axis)).normalize();
    }else{
      const r=new V(v.x,0,v.z+.010).normalize(),f=r.z;
      // Use a clean, shallow crew-neck line rather than the old flair.
      const yy=1.603-.016*Math.max(0,f)+.016*Math.max(0,-f);
      center=new V(0,yy,-.011);dir=r;
    }
    const hit=surfaceTriangle(mesh,center,dir);
    return {i,hit,center,dir};
  });
  const hits=rings.filter(x=>x.hit).length;
  if(hits<rings.length*.90)throw new Error('Insufficient skin-section coverage: '+band.tag+' '+hits+'/'+rings.length);
  console.log('fitted',band.tag,hits+'/'+rings.length,'skin triangles');
  const rank=new Int32Array(N).fill(-1),dist=new Float64Array(N).fill(Infinity);
  for(let i=0;i<rings.length;i++){dist[rings[i].i]=0;rank[rings[i].i]=i;}
  // Small mesh; a bounded Dijkstra gives the falloff radius along the cloth.
  const seen=new Set();
  while(true){
    let u=-1,best=extent;
    for(let i=0;i<N;i++)if(!seen.has(i)&&dist[i]<best){u=i;best=dist[i];}
    if(u<0)break;
    seen.add(u);
    for(const [v,w] of edges[u])if(dist[v]>best+w){dist[v]=best+w;rank[v]=rank[u];}
  }
  return {rings,dist,rank,key,mesh,extent,margin};
}
const fits=pat.bands.filter(b=>b.tag!=='waist').map(ringFit);


const sleeveClear=[];
for(const [side,sign] of [['l',1],['r',-1]]){
  const key='upperarm_'+side;
  const start=base[key].p.clone().add(new V(0,-rig.groundLift,0));
  const axis=base['lowerarm_'+side].p.clone().sub(base[key].p).normalize();
  const front=new V(0,0,1).addScaledVector(axis,-axis.z).normalize(),up=new V().crossVectors(front,axis).multiplyScalar(sign);
  const rows=[];
  for(let i=0;i<N;i++){
    if(pat.arm[i]!==sign)continue;
    const v=new V(...pat.rest[i]),along=v.clone().sub(start).dot(axis);
    if(along<.087||along>.190)continue;
    const origin=start.clone().addScaledVector(axis,along).addScaledVector(up,-.016).addScaledVector(front,-.006);
    const dir=v.clone().sub(origin).addScaledVector(axis,-v.clone().sub(origin).dot(axis)).normalize();
    const hit=surfaceTriangle(skinSurfaces.arm,origin,dir);
    if(hit)rows.push({i,tri:hit.tri,weights:hit.weights,dir:dir.toArray()});
  }
  sleeveClear.push({key,restInv:base[key].q.toArray(),rows});
  console.log('arm contact surface',side,rows.length);
}
// Refit the draft and preserve clearance against the complete animated
// torso, rather than against the holes in the old pre-trimmed skin.
const trunkClear=[];
if(restored){
  const g=skinSurfaces.arm,fitGroups=new Map();
  const draft=Array.from({length:N},()=>new V());
  for(let i=0;i<N;i++){
    const [x,y,z]=pat.rest[i];
    if(pat.arm[i]||y<1.005||y>1.563||Math.abs(x)>.218)continue;
    const origin=new V(0,y,.024);
    const dir=new V(x,0,z-origin.z).normalize();
    const hit=surfaceTriangle(g,origin,dir);
    if(!hit||hit.r>.213)continue;
    const name=y>1.40?'spine_05':y>1.25?'spine_04':y>1.12?'spine_03':'spine_02';
    const rows=fitGroups.get(name)??[];
    rows.push({i,tri:hit.tri,weights:hit.weights,dir:dir.toArray()});
    fitGroups.set(name,rows);
    const gap=hit.r+.016-Math.hypot(x,z-origin.z);
    const correction=Math.max(0,Math.min(.032,gap));
    draft[i].addScaledVector(dir,correction*.75);
  }
  for(const [key,rows] of fitGroups)trunkClear.push({key,margin:.011,restInv:base[key].q.toArray(),rows});
  const yoke=new Map(),collarIds=new Set(pat.bands.find(b=>b.tag==='collar').row);
  for(let i=0;i<N;i++){
    const [x,y,z]=pat.rest[i];
    if(y<1.46||y>1.603||pat.arm[i]||collarIds.has(i)||Math.abs(x)>.218)continue;
    const origin=new V(x,1.365,z),dir=new V(0,1,0);
    const bh=surfaceTriangle(skinSurfaces.arm,origin,dir),fh=surfaceTriangle(skinSurfaces.neck,origin,dir);
    const h=(fh?.r??0)>(bh?.r??0)?fh:bh;
    if(!h||h.r>.214)continue;
    const mesh=h.mesh===skinSurfaces.neck?'neck':'arm';
    const name=mesh==='neck'||Math.abs(x)<.125?'spine_05':x>0?'clavicle_l':'clavicle_r';
    const group=name+':'+mesh;
    if(!yoke.has(group))yoke.set(group,{key:name,mesh,margin:.008,restInv:base[name].q.toArray(),rows:[]});
    yoke.get(group).rows.push({i,tri:h.tri,weights:h.weights,dir:dir.toArray()});
    const gap=origin.y+h.r+.010-y;
    draft[i].y=Math.max(0,Math.min(.018,gap*.42));
  }
  trunkClear.push(...yoke.values());
  // Blend the measured draft through the existing fabric grid; contact
  // varies smoothly between the shoulder cap, neck rib and sleeve panel.
  const neighborhoods=edges.map(es=>[...new Set(es.map(([i])=>i))]);
  let correction=draft;
  for(let j=0;j<4;j++)correction=correction.map((d,i)=>{
    const adjacent=neighborhoods[i],p=new V();
    for(const a of adjacent)p.add(correction[a]);
    if(collarIds.has(i)||!adjacent.length)return new V();
    return d.clone().lerp(p.multiplyScalar(1/adjacent.length),.56);
  });
  for(let i=0;i<N;i++)for(let n=0;n<3;n++)pat.rest[i][n]+=correction[i].getComponent(n);
  console.log('restored shoulder fit samples',[...yoke.values()].reduce((n,g)=>n+g.rows.length,0));
  if(trunkClear.reduce((n,g)=>n+g.rows.length,0)<450)throw new Error('Insufficient restored torso coverage');
  console.log('restored torso fit samples',trunkClear.reduce((n,g)=>n+g.rows.length,0));
  fs.writeFileSync(path.join(out,'tee-pattern.json'),JSON.stringify(pat));
}
fs.writeFileSync(path.join(out,'tee-sleeve-clear.json'),JSON.stringify([...sleeveClear,...trunkClear]));
fs.writeFileSync(path.join(out,'tee-edge-fit.json'),JSON.stringify(fits.map((f,k)=>({
  key:f.key,margin:f.margin,restInv:base[f.key].q.toArray(),mesh:k===0?'neck':'arm',
  rows:f.rings.map((x,i)=>({i:x.i,inner:pat.bands[k+1].inner[i],dir:x.dir.toArray(),tri:x.hit?.tri,weights:x.hit?.weights})),
  zone:Array.from(f.dist).flatMap((d,i)=>d<f.extent&&f.rank[i]>=0?[[i,f.rank[i],1-smooth(d,0,f.extent)]]:[]),
}))));
const skinPoint=new V(),tmpPoint=new V(),tmpDir=new V();
function followFit(fit,pose,positions){
  const {rings,rank,dist,key,mesh,extent,margin}=fit;
  const targets=rings.map(({i,hit,center,dir})=>{
    if(!hit){
      return center.clone().addScaledVector(dir,.062+margin).add(new V(0,rig.groundLift,0))
        .sub(base[key].p).applyQuaternion(pose[key].q).add(pose[key].p);
    }
    skinPoint.set(0,0,0);
    for(let k=0;k<3;k++){
      mesh.getVertexPosition(hit.tri[k],tmpPoint).applyMatrix4(mesh.matrixWorld);
      skinPoint.addScaledVector(tmpPoint,hit.weights[k]);
    }
    tmpDir.copy(dir).applyQuaternion(pose[key].q);
    return skinPoint.clone().addScaledVector(tmpDir,margin);
  });
  // Keep the edge round and absorb the tiny faceting of the skin's triangulation.
  const delta=targets.map((p,i)=>{
    const a=targets[(i+targets.length-1)%targets.length],b=targets[(i+1)%targets.length];
    const q=p.clone().multiplyScalar(.76).addScaledVector(a,.12).addScaledVector(b,.12);
    return q.sub(new V().fromArray(positions,rings[i].i*3));
  });
  for(let i=0;i<N;i++){
    const u=rank[i];if(u<0||dist[i]>=extent)continue;
    const w=1-smooth(dist[i],0,extent);
    const k=3*i;
    positions[k]+=w*delta[u].x;positions[k+1]+=w*delta[u].y;positions[k+2]+=w*delta[u].z;
  }
}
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
  for(const mesh of Object.values(skinSurfaces)){mesh.updateMatrixWorld(true);mesh.skeleton.update();}
  for(const fit of fits)followFit(fit,pose,positions);
  for(const {key,rows,margin,mesh='arm'} of trunkClear)for(const row of rows){
    skinPoint.set(0,0,0);
    for(let k=0;k<3;k++){
      skinSurfaces[mesh].getVertexPosition(row.tri[k],tmpPoint).applyMatrix4(skinSurfaces[mesh].matrixWorld);
      skinPoint.addScaledVector(tmpPoint,row.weights[k]);
    }
    tmpDir.fromArray(row.dir).applyQuaternion(pose[key].q);
    tmpPoint.fromArray(positions,row.i*3);
    const gap=margin-v.subVectors(tmpPoint,skinPoint).dot(tmpDir);
    if(gap>0&&row.dir[1]<.5)tmpPoint.addScaledVector(tmpDir,Math.min(.012,gap)*.65).toArray(positions,row.i*3);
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

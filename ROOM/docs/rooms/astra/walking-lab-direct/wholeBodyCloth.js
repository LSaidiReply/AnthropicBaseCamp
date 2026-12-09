import * as THREE from 'three';
import {MeshBVH} from 'three-mesh-bvh';
const V=()=>new THREE.Vector3(), sm=THREE.MathUtils.smoothstep;
function surface(mesh,indices=null){
 const g=new THREE.BufferGeometry(), p=mesh.geometry.attributes.position;
 g.setAttribute('position',new THREE.BufferAttribute(new Float32Array(p.array),3));
 g.setIndex(indices?new THREE.BufferAttribute(Uint32Array.from(indices),1):mesh.geometry.index.clone());
 const tree=new MeshBVH(g,{maxLeafTris:10});
 const q=g.attributes.position,I=g.index, pt=V(),a=V(),b=V(),c=V(),n=V(),v=V(),hit={point:V()};
 return {
  update(x=null,replacement=null,subset=null){
   for(let j=0;j<p.count;j++){
    if(subset&&!subset[j])continue;
    if(replacement)pt.fromArray(replacement,3*j);else mesh.getVertexPosition(j,pt);
    if(x)pt.applyMatrix4(x);
    pt.toArray(q.array,j*3);
   }
   tree.refit();
  },
  closest(world,d){
   const h=tree.closestPointToPoint(world,hit,0,d);if(!h)return null;
   const k=3*h.faceIndex;
   a.fromBufferAttribute(q,I.getX(k));b.fromBufferAttribute(q,I.getX(k+1));c.fromBufferAttribute(q,I.getX(k+2));
   n.crossVectors(b.sub(a),c.sub(a)).normalize();
   return {d:v.subVectors(world,h.point).dot(n),n};
  }
 };
}
function panel(mesh,name){
 const g=mesh.geometry,p=g.attributes.position,I=g.index;
 const offset=new THREE.BufferAttribute(new Float32Array(p.count*3),3).setUsage(THREE.DynamicDrawUsage);
 g.setAttribute('ignisClothEase',offset);
 if(!mesh.customDepthMaterial)mesh.customDepthMaterial=new THREE.MeshDepthMaterial({depthPacking:THREE.RGBADepthPacking});
 for(const m of [...(Array.isArray(mesh.material)?mesh.material:[mesh.material]),mesh.customDepthMaterial]){
  const old=m.onBeforeCompile.bind(m),key=m.customProgramCacheKey();
  m.onBeforeCompile=sh=>{
   old(sh);
   sh.vertexShader='attribute vec3 ignisClothEase;\n'+sh.vertexShader.replace(
    '#include <project_vertex>','transformed += ignisClothEase;\n#include <project_vertex>');
  };
  m.customProgramCacheKey=()=>key+'-ignis-cloth-'+name;
  if(m.isMeshStandardMaterial){m.roughness=Math.max(.84,m.roughness);m.metalness=0;}
  m.needsUpdate=true;
 }
 // Weld only displacement records, leaving UVs, thickness and seam normals intact.
 const groups=new Int32Array(p.count),reps=[],adj=[],dict=new Map();
 for(let j=0;j<p.count;j++){
  const k=[p.getX(j),p.getY(j),p.getZ(j)].map(x=>Math.round(x/0.00015)).join(',');
  let a=dict.get(k);
  if(a===undefined){a=reps.length;dict.set(k,a);reps.push(j);adj.push(new Set());}
  groups[j]=a;
 }
 for(let j=0;j<I.count;j+=3){
  const tri=[groups[I.getX(j)],groups[I.getX(j+1)],groups[I.getX(j+2)]];
  for(let k=0;k<3;k++)if(tri[k]!==tri[(k+1)%3]){adj[tri[k]].add(tri[(k+1)%3]);adj[tri[(k+1)%3]].add(tri[k]);}
 }
 return {mesh,p,groups,reps,adj:adj.map(a=>[...a]),offset,xyz:new Float32Array(3*reps.length),
  replacement:new Float32Array(3*p.count),delta:new Float32Array(3*reps.length),scratch:new Float32Array(3*reps.length),
  matrix:new THREE.Matrix4(),back:new THREE.Matrix3()};
}
export function attachWholeBodyCloth(body,shirt,pants){
 const S=panel(shirt,'tee'),P=panel(pants,'chino');
 const bp=body.geometry.attributes.position,tr=[],uses=new Uint8Array(P.p.count),I=pants.geometry.index;
 for(let j=0;j<I.count;j+=3){
  const a=I.getX(j),b=I.getX(j+1),c=I.getX(j+2);
  if(Math.min(P.p.getY(a),P.p.getY(b),P.p.getY(c))>.875){tr.push(a,b,c);uses[a]=uses[b]=uses[c]=1;}
 }
 if(!tr.length)throw Error('Missing waistband surface');
 const collider=surface(body),belt=surface(pants,tr);
 const inv=new THREE.Matrix4(),pt=V(),d=V(),test=V();
 let previous='',measurement={};
 const tracked=new Set(['pelvis','spine_03','spine_05','upperarm_l','upperarm_r','thigh_l','thigh_r','calf_l','calf_r','foot_l','foot_r']);
 const bones=body.skeleton.bones.filter(b=>tracked.has(b.name));
 function fit(c){
  const {mesh,p,groups,reps,adj,offset,xyz,delta,scratch}=c, tee=c===S;
  const stats={projected:0,waist:0,peakMM:0,insideBefore:0,insideAfter:0};
  c.matrix.multiplyMatrices(inv,mesh.matrixWorld);c.back.setFromMatrix4(c.matrix).invert();
  for(let j=0;j<reps.length;j++)mesh.getVertexPosition(reps[j],pt).applyMatrix4(c.matrix).toArray(xyz,3*j);
  delta.fill(0);
  for(let j=0;j<reps.length;j++){
   const k=reps[j];
   pt.fromArray(xyz,3*j);d.set(0,0,0);
   const edge=tee?sm(Math.abs(p.getX(k)),.080,.156)*(1-sm(Math.abs(p.getX(k)),.175,.235))*sm(p.getY(k),1.125,1.22)*(1-sm(p.getY(k),1.365,1.43)):0;
   const nearest=collider.closest(pt,.054),gap=tee?.005+edge*.011:.0048;
   if(nearest&&nearest.d<gap){
    if(nearest.d<-.001)stats.insideBefore++;
    d.addScaledVector(nearest.n,Math.min(tee?.033:.025,gap-nearest.d)*(tee?1:.86));
    stats.projected++;
   }
   const hem=tee?1-sm(p.getY(k),1.035,1.15):0;
   if(hem>.07&&Math.abs(p.getX(k))<.24){
    const y=belt.closest(test.copy(pt).add(d),.042);
    if(y&&y.d<.0055&&Math.abs(y.n.y)<.64){
     d.addScaledVector(y.n,Math.min(.032,.0055-y.d)*hem);stats.waist++;
    }
   }
   d.clampLength(0,.039).toArray(delta,3*j);
  }
  for(let pass=0;pass<2;pass++){
   for(let j=0;j<reps.length;j++)for(let k=0;k<3;k++){
    const edges=adj[j];let sum=0;
    for(const n of edges)sum+=delta[3*n+k];
    scratch[3*j+k]=edges.length?.84*delta[3*j+k]+.16*sum/edges.length:delta[3*j+k];
   }
   delta.set(scratch);
  }
  for(let j=0;j<reps.length;j++){
   d.fromArray(delta,3*j);
   if(d.lengthSq()>1e-8){
    const z=collider.closest(pt.fromArray(xyz,3*j).add(d),.025);
    if(z&&z.d<.002)d.addScaledVector(z.n,Math.min(.011,.002-z.d)*.78);
    d.clampLength(0,.044).toArray(delta,3*j);
    const h=collider.closest(pt.fromArray(xyz,3*j).add(d),.025);
    if(h&&h.d<-.001)stats.insideAfter++;
    stats.peakMM=Math.max(stats.peakMM,Math.round(1000*d.length()));
   }
  }
  for(let j=0;j<groups.length;j++){
   d.fromArray(delta,3*groups[j]).applyMatrix3(c.back).toArray(offset.array,3*j);
   if(!tee&&uses[j])mesh.getVertexPosition(j,pt).add(d).toArray(c.replacement,3*j);
  }
  offset.needsUpdate=true;
  if(!tee)belt.update(c.matrix,c.replacement,uses);
  return stats;
 }
 return {get measurement(){return measurement;},update(){
  const stamp=bones.map(b=>b.matrixWorld.elements.join(',')).join('|');
  if(stamp&&stamp===previous)return;
  previous=stamp;
  const t=performance.now();
  inv.copy(body.matrixWorld).invert();collider.update();
  const chinos=fit(P),tee=fit(S);
  measurement={bodyVertices:bp.count,waistTriangles:tr.length/3,ms:Math.round(performance.now()-t),tee,chinos};
 }};
}

// Dense full-surface solves are baked at uniform phases for the normal player.
// Drawing a frame only interpolates displacement; it never touches the rig.
export async function playbackWholeBodyCloth(body,shirt,pants,base="./"){
 const names=['shirt','pants'], meshes=[shirt,pants];
 const response=await fetch(base+'wardrobe-phases.json');
 if(!response.ok)throw Error('Missing fitted garment data');
 const meta=await response.json();
 const panels=meshes.map((mesh,i)=>panel(mesh,names[i]));
 const data=await Promise.all(names.map(async (n,i)=>{
  const response=await fetch(base+'wardrobe-'+n+'.i16');
  if(!response.ok)throw Error('Missing fitted mesh '+n);
  const a=new Int16Array(await response.arrayBuffer()), vertexCount=panels[i].p.count;
  if(a.length!==vertexCount*3*meta.frames*meta.clips.length)throw Error('Incorrect garment dimensions '+n);
  return a;
 }));
 let blend=[];
 return {
  get measurement(){return {method:'Whole-body/waistband pose cache',bodyVertices:body.geometry.attributes.position.count,framesPerClip:meta.frames};},
  update(actions,overlays){
   if(!actions)return;
   const overlay=Math.max(...Object.values(overlays||{}).map(v=>v.action.getEffectiveWeight()),0);
   blend.length=0;
   let all=0;
   for(let j=0;j<meta.clips.length;j++){
    const a=actions[meta.clips[j]].action,w=a.getEffectiveWeight();
    if(w<.001)continue;
    const phase=((a.time/a.getClip().duration)%1+1)%1*meta.frames;
    const f=Math.floor(phase);blend.push([(j*meta.frames+f),(j*meta.frames+(f+1)%meta.frames),phase-f,w]);
    all+=w;
   }
   const power=(1-.42*sm(overlay,.1,1))/Math.max(all,1);
   panels.forEach((p,i)=>{
    const dst=p.offset.array,src=data[i],n=dst.length;
    for(let k=0;k<n;k++){
     let sum=0;
     for(const [a,b,f,w] of blend){const x=src[a*n+k],y=src[b*n+k];sum+=(x+(y-x)*f)*w;}
     dst[k]=sum*meta.unit*power;
    }
    p.offset.needsUpdate=true;
   });
  }
 };
}
export function keepCoveredTorsoOpaque(body){
 const p=body.geometry.attributes.position,cover=body.geometry.attributes.coveredSkin;
 if(!cover)return;
 for(let j=0;j<p.count;j++){
   const h=p.getY(j),x=Math.abs(p.getX(j));
   // Only the permanently covered torso interior; preserve the neckline,
   // sleeve opening and every visible forearm. Collider is unchanged.
   const w=sm(h,1.145,1.19)*(1-sm(h,1.355,1.407))*(1-sm(x,.143,.173));
   const b=cover.getX(j);
   cover.setX(j,b+(Math.min(b,-.045)-b)*w);
 }
 cover.needsUpdate=true;
}
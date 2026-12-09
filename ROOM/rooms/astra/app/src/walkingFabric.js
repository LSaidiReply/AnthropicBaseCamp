
import * as THREE from 'three';
async function tryFetch(url){
 const r=await fetch(url);if(!r.ok)throw new Error('Missing cloth data: '+url);return r;
}

export function coverOpaqueSleeve(body,active){
 const g=body.geometry,p=g.attributes.position,inside=new Float32Array(p.count),ss=THREE.MathUtils.smoothstep;
 for(let i=0;i<p.count;i++){
  const x=Math.abs(p.getX(i)),y=p.getY(i),z=p.getZ(i);
  const along=(x-.179)*.607+(1.486-y)*.795;
  inside[i]=ss(x,.142,.185)*(1-ss(along,.162,.196))*ss(y,1.277,1.319)*(1-ss(y,1.50,1.54))*(1-ss(Math.abs(z),.12,.154));
 }
 g.setAttribute('opaqueSleeveSkin',new THREE.BufferAttribute(inside,1));
 for(const m of [body.material,body.customDepthMaterial]){
  if(!m)continue;
  const before=m.onBeforeCompile.bind(m),key=m.customProgramCacheKey();
  m.onBeforeCompile=sh=>{
   before(sh);sh.uniforms.clothActive=active;
   sh.vertexShader='attribute float opaqueSleeveSkin; varying float hiddenSleeveSkin;\n'+sh.vertexShader.replace('#include <project_vertex>','hiddenSleeveSkin=opaqueSleeveSkin;\n#include <project_vertex>');
   sh.fragmentShader='varying float hiddenSleeveSkin;uniform float clothActive;\n'+sh.fragmentShader.replace('#include <alphatest_fragment>','#include <alphatest_fragment>\nif(clothActive>.83 && hiddenSleeveSkin>.68)discard;');
  };
  m.customProgramCacheKey=()=>key+'-opaque-sleeve-underlay';
  m.needsUpdate=true;
 }
}

export async function buildWalkingFabric(shirt,pants,body){
 const query=new URLSearchParams(location.search);
 if(query.get('cloth')==='previous'||query.get('upper')==='previous'||query.get('hands')==='previous')return null;
 const meta=await tryFetch('./walk-cloth.json').then(r=>r.json()).catch(()=>null);
 if(!meta?.n||!meta.duration)return null;
 const list=[], active={value:0};
 for(const [name,mesh] of [['shirt',shirt],['pants',pants]]){
  const n=mesh.geometry.attributes.position.count;
  if(meta[name].vertices!==n)throw new Error('Walking cloth mesh mismatch: '+name);
  const bytes=new Int16Array(await tryFetch('./walk-cloth-'+name+'.i16').then(r=>r.arrayBuffer()));
  if(bytes.length!==n*6*meta.n)throw new Error('Walking cloth keyframe mismatch: '+name);
  const shift=new THREE.BufferAttribute(new Float32Array(n*3),3).setUsage(THREE.DynamicDrawUsage);
  const normal=new THREE.BufferAttribute(new Float32Array(n*3),3).setUsage(THREE.DynamicDrawUsage);
  mesh.geometry.setAttribute('walkingFabricOffset',shift);
  mesh.geometry.setAttribute('walkingFabricNormal',normal);
  const p=mesh.geometry.attributes.position,factor=new Float32Array(n);
  for(let i=0;i<n;i++){
   // Sleeve hems remain attached to the arm: let drape act on the torso
   // panels, not on both layers of the narrow rolled sleeve edge.
   factor[i]=name==='shirt'?1-THREE.MathUtils.smoothstep(Math.abs(p.getX(i)),.142,.203):1;
  }
  mesh.geometry.setAttribute('walkingFabricFactor',new THREE.BufferAttribute(factor,1));
  const mix={value:0};
  const paint=(m,depth)=>{
   if(!m)return;
   const before=m.onBeforeCompile.bind(m),key=m.customProgramCacheKey();
   m.onBeforeCompile=sh=>{
    before(sh);
    sh.uniforms.walkingFabricMix=mix;
    sh.vertexShader='attribute vec3 walkingFabricOffset; attribute vec3 walkingFabricNormal; attribute float walkingFabricFactor; uniform float walkingFabricMix;\n'+sh.vertexShader
      .replace('#include <project_vertex>','transformed += walkingFabricMix * walkingFabricFactor * walkingFabricOffset;\n#include <project_vertex>');
    if(!depth)sh.vertexShader=sh.vertexShader.replace('#include <defaultnormal_vertex>',
      'if(walkingFabricMix*walkingFabricFactor>.0001) objectNormal=normalize(mix(normalize(objectNormal),normalize(walkingFabricNormal),walkingFabricMix*walkingFabricFactor));\n#include <defaultnormal_vertex>');
   };
   m.customProgramCacheKey=()=>key+'-walking-fabric-'+name+'-'+depth;
   m.needsUpdate=true;
  };
  if(!mesh.customDepthMaterial)mesh.customDepthMaterial=new THREE.MeshDepthMaterial({depthPacking:THREE.RGBADepthPacking});
  for(const mat of Array.isArray(mesh.material)?mesh.material:[mesh.material])paint(mat,false);
  paint(mesh.customDepthMaterial,true);
  list.push({mesh,bytes,shift,normal,mix,n});
 }
 coverOpaqueSleeve(body,active);
 const ss=THREE.MathUtils.smoothstep;
 let last=-1,blend=0;
 return {
  info:meta,
  get blend(){return blend;},
  update(walk,phase,overlay){
   blend=ss(walk,.54,.995)*(1-ss(overlay,.01,.27));
   active.value=blend;
   for(const c of list)c.mix.value=blend;
   if(blend<1e-4)return;
   const f=((phase/meta.duration)%1+1)%1*meta.n;
   if(Math.abs(f-last)<.00001)return;
   last=f;
   const a=Math.floor(f),b=(a+1)%meta.n,t=f-a;
   for(const c of list){
    const {n,bytes,shift,normal}=c,s0=a*n*6,s1=b*n*6;
    for(let i=0;i<n;i++)for(let k=0;k<6;k++){
     const x=bytes[s0+i*6+k],y=bytes[s1+i*6+k];
     if(k<3)shift.array[i*3+k]=(x+(y-x)*t)*.00001;
     else normal.array[i*3+k-3]=(x+(y-x)*t)/30000;
    }
    shift.needsUpdate=true;normal.needsUpdate=true;
   }
  },
 };
}


import * as THREE from 'three';
import {GLTFLoader} from 'three/addons/loaders/GLTFLoader.js';
export function useUnrealWardrobe(){
 const p=new URLSearchParams(location.search);
 return !p.has('top')||p.get('top')==='unreal';
}
export async function loadUnrealWardrobe(dir){
 const l=new GLTFLoader();
 return Promise.all([...['unreal-body.glb','unreal-outfits.glb'].map(n=>l.loadAsync(dir+n)),fetch(dir+'unreal-join.json').then(r=>r.json())]);
}
function mesh(gltf,re){
 let mesh;gltf.scene.updateMatrixWorld(true);
 gltf.scene.traverse(o=>{if(o.isSkinnedMesh&&re.test(o.material.name))mesh=o;});
 if(!mesh)throw new Error('Unreal export missing '+re);
 return mesh;
}
function extendSkin(m,n,original){
 if(n<2){if(original)m.onBeforeCompile=original;return;}
 const d=[],v=[],t=[];
 for(let j=1;j<n;j++){
  d.push('attribute vec4 ueJoint'+j+';attribute vec4 ueWeight'+j+';');
  for(const a of 'xyzw'){
   const k='getBoneMatrix(ueJoint'+j+'.'+a+')',w='ueWeight'+j+'.'+a;
   v.push('skinned+='+k+'*skinVertex*'+w+';');
   t.push('skinMatrix+='+k+'*'+w+';');
  }
 }
 m.onBeforeCompile=sh=>{
  original?.(sh);
  const a='transformed = ( bindMatrixInverse * skinned ).xyz;',b='skinMatrix = bindMatrixInverse * skinMatrix * bindMatrix;';
  sh.vertexShader=d.join('\n')+'\n'+sh.vertexShader
   .replace('#include <skinning_vertex>',THREE.ShaderChunk.skinning_vertex.replace(a,v.join('\n')+'\n'+a))
   .replace('#include <skinnormal_vertex>',THREE.ShaderChunk.skinnormal_vertex.replace(b,t.join('\n')+'\n'+b));
 };
 m.customProgramCacheKey=()=> 'unreal-native-'+n+'-'+m.name;
}
function wrap(source,old,rig,name,material,original){
 const g=source.geometry.clone(),sourceWorld=source.matrixWorld.clone();
 sourceWorld.elements[13]+=rig.groundLift;
 g.applyMatrix4(old.matrixWorld.clone().invert().multiply(sourceWorld));
 const a=source.geometry.attributes,n=a.position.count;
 const sets=[[a.skinIndex,a.skinWeight],[a.joints_1,a.weights_1],[a.joints_2,a.weights_2]].filter(([i,w])=>i&&w);
 const indices=new Map(old.skeleton.bones.map((b,i)=>[rig.gltfName(b),i])),names=source.skeleton.bones.map(b=>b.name);
 const out=sets.map(()=>[new Uint16Array(n*4),new Float32Array(n*4)]);
 for(let i=0;i<n;i++){
  let sum=0;
  sets.forEach(([si,sw],j)=>{for(let k=0;k<4;k++){
   const w=sw.getComponent(i,k);if(!(w>0))continue;
   const bone=names[si.getComponent(i,k)],idx=indices.get(bone);
   if(idx===undefined)throw new Error('Unmapped Unreal bone '+bone);
   out[j][0][i*4+k]=idx;out[j][1][i*4+k]=w;sum+=w;
  }});
  if(!sum)throw new Error('Unweighted Unreal geometry '+name+' '+i);
  for(const [,w]of out)for(let k=0;k<4;k++)w[i*4+k]/=sum;
 }
 out.forEach(([a,b],j)=>{
  g.setAttribute(j?'ueJoint'+j:'skinIndex',new THREE.BufferAttribute(a,4));
  g.setAttribute(j?'ueWeight'+j:'skinWeight',new THREE.BufferAttribute(b,4));
 });
 const o=new THREE.SkinnedMesh(g,material);o.name=name;
 o.position.copy(old.position);o.quaternion.copy(old.quaternion);o.scale.copy(old.scale);
 o.bind(old.skeleton,old.bindMatrix);old.parent.add(o);o.updateMatrixWorld(true);
 o.castShadow=true;o.receiveShadow=true;o.frustumCulled=false;
 o.userData.influenceSets=sets.length;
 extendSkin(material,sets.length,original);
 o.customDepthMaterial=new THREE.MeshDepthMaterial({depthPacking:THREE.RGBADepthPacking});
 extendSkin(o.customDepthMaterial,sets.length);
 if(sets.length>1){
  const first=o.applyBoneTransform.bind(o),v=new THREE.Vector3(),tmp=new THREE.Vector3(),m=new THREE.Matrix4();
  o.applyBoneTransform=(i,p)=>{
   v.copy(p).applyMatrix4(o.bindMatrix);first(i,p);
   for(let j=1;j<out.length;j++)for(let k=0;k<4;k++){
    const w=out[j][1][i*4+k]; if(w===0)continue;
    const id=out[j][0][i*4+k],s=o.skeleton;
    m.multiplyMatrices(s.bones[id].matrixWorld,s.boneInverses[id]);
    p.addScaledVector(tmp.copy(v).applyMatrix4(m).applyMatrix4(o.bindMatrixInverse),w);
   }return p;
  };
 }
 return o;
}

function fitShirtSkin(shirt,body) {
 // Keep the Unreal garment mesh and UVs; drive it from the skin directly
 // under it so the exported preview clothing does not depend on UE cloth solvers.
 const P=body.geometry.attributes.position,S=shirt.geometry.attributes.position;
 const cell=.018,grid=new Map(),key=(x,y,z)=>x+','+y+','+z;
 for(let i=0;i<P.count;i++){
  const k=key(Math.floor(P.getX(i)/cell),Math.floor(P.getY(i)/cell),Math.floor(P.getZ(i)/cell));
  if(!grid.has(k))grid.set(k,[]);grid.get(k).push(i);
 }
 for(let i=0;i<S.count;i++){
  const px=S.getX(i),py=S.getY(i),pz=S.getZ(i),x=Math.floor(px/cell),y=Math.floor(py/cell),z=Math.floor(pz/cell);
  const hits=[];
  for(let dx=-3;dx<=3;dx++)for(let dy=-3;dy<=3;dy++)for(let dz=-3;dz<=3;dz++){
   for(const j of grid.get(key(x+dx,y+dy,z+dz))??[]){
    const d=(px-P.getX(j))**2+(py-P.getY(j))**2+(pz-P.getZ(j))**2;
    if(hits.length<4||d<hits.at(-1)[0]){hits.push([d,j]);hits.sort((a,b)=>a[0]-b[0]);if(hits.length>4)hits.pop();}
   }
  }
  if(!hits.length)continue;
  const inf=new Map();
  for(const [d,j] of hits)for(let g=0;g<3;g++){
   const ji=body.geometry.attributes[g?'ueJoint'+g:'skinIndex'],jw=body.geometry.attributes[g?'ueWeight'+g:'skinWeight'];
   if(!ji||!jw)continue;
   for(let q=0;q<4;q++){
    const bone=ji.getComponent(j,q), w=jw.getComponent(j,q)/Math.max(d,0.000016);
    if(w>0)inf.set(bone,(inf.get(bone)||0)+w);
   }
  }
  const weights=[...inf].sort((a,b)=>b[1]-a[1]).slice(0,12),sum=weights.reduce((v,k)=>v+k[1],0);
  for(let g=0;g<3;g++){
   const ji=shirt.geometry.attributes[g?'ueJoint'+g:'skinIndex'],jw=shirt.geometry.attributes[g?'ueWeight'+g:'skinWeight'];
   for(let k=0;k<4;k++){
    const [bone,w]=weights[g*4+k]??[0,0];ji.setComponent(i,k,bone);jw.setComponent(i,k,w/sum);
   }
  }
 }
}
function hideCoveredLowerSkin(body,rig) {
 const g=body.geometry,p=g.attributes.position,a=new Float32Array(p.count);
 const hand=body.skeleton.bones.map(b=>/^(upperarm|lowerarm|hand|(?:thumb|index|middle|ring|pinky)_)/.test(rig.gltfName(b)));
 for(let i=0;i<p.count;i++){
  let arm=0;
  for(let j=0;j<3;j++){
   const ids=g.attributes[j?'ueJoint'+j:'skinIndex'],w=g.attributes[j?'ueWeight'+j:'skinWeight'];
   if(ids&&w)for(let k=0;k<4;k++)if(hand[ids.getComponent(i,k)])arm+=w.getComponent(i,k);
  }
  a[i]=Math.max(arm-.35,p.getY(i)-1.10);
 }
 g.setAttribute('coveredSkin',new THREE.BufferAttribute(a,1));
 for(const m of [body.material,body.customDepthMaterial]){
  const h=m.onBeforeCompile,k=m.customProgramCacheKey();
  m.onBeforeCompile=sh=>{
   h(sh);
   sh.vertexShader='attribute float coveredSkin;varying float vCoveredSkin;\n'+sh.vertexShader.replace('#include <begin_vertex>','#include <begin_vertex>\nvCoveredSkin=coveredSkin;');
   sh.fragmentShader='varying float vCoveredSkin;\n'+sh.fragmentShader.replace('#include <alphatest_fragment>','#include <alphatest_fragment>\nif(vCoveredSkin<0.)discard;');
  };
  m.customProgramCacheKey=()=>k+'-opaque-lower-wardrobe';
 }
}


function useSourceSeam(body,face,rig,refs) {
 // Both UE parts share exactly the same weights on these boundary vertices.
 // Restore those weights to the existing ARKit-capable face after web export.
 const names=new Map(face.skeleton.bones.map((b,i)=>[rig.gltfName(b),i]));
 const src=body.geometry.attributes,n=face.geometry.attributes.position.count;
 face.geometry=face.geometry.clone();
 const g=face.geometry,a=g.attributes,arrays=[0,1,2].map(()=>[new Uint16Array(n*4),new Float32Array(n*4)]);
 for(let i=0;i<n;i++){
  let sum=0;for(let k=0;k<4;k++)sum+=a.skinWeight.getComponent(i,k);
  for(let k=0;k<4;k++){arrays[0][0][i*4+k]=a.skinIndex.getComponent(i,k);
   arrays[0][1][i*4+k]=a.skinWeight.getComponent(i,k)/(sum||1);}
 }
 refs.anchors.forEach(([bi,fi],j)=>{
  for(let g=0;g<3;g++)for(let k=0;k<4;k++){
   const ix=src[g?'ueJoint'+g:'skinIndex'],w=src[g?'ueWeight'+g:'skinWeight'].getComponent(bi,k);
   const name=rig.gltfName(body.skeleton.bones[ix.getComponent(bi,k)]),id=names.get(name);
   if(w>1e-6&&id===undefined)throw new Error('Unreal shared neck bone missing '+name);
   for(const i of new Set([fi,...refs.faceSeamCopies[j]])){
    arrays[g][0][i*4+k]=id??0;arrays[g][1][i*4+k]=w;
   }
  }
 });
 arrays.forEach(([i,w],j)=>{
  g.setAttribute(j?'ueJoint'+j:'skinIndex',new THREE.BufferAttribute(i,4));
  g.setAttribute(j?'ueWeight'+j:'skinWeight',new THREE.BufferAttribute(w,4));
 });
 const old=face.material;face.material=old.clone();
 extendSkin(face.material,3,old.onBeforeCompile.bind(old));
 face.customDepthMaterial=new THREE.MeshDepthMaterial({depthPacking:THREE.RGBADepthPacking});extendSkin(face.customDepthMaterial,3);
 const first=face.applyBoneTransform.bind(face),v=new THREE.Vector3(),tmp=new THREE.Vector3(),m=new THREE.Matrix4();
 face.applyBoneTransform=(i,p)=>{
  v.copy(p).applyMatrix4(face.bindMatrix);first(i,p);
  for(let j=1;j<3;j++)for(let k=0;k<4;k++){
   const w=arrays[j][1][i*4+k]; if(w===0)continue;
   const id=arrays[j][0][i*4+k],s=face.skeleton;
   m.multiplyMatrices(s.bones[id].matrixWorld,s.boneInverses[id]);
   p.addScaledVector(tmp.copy(v).applyMatrix4(m).applyMatrix4(face.bindMatrixInverse),w);
  }return p;
 };
}

function softenBakedLumbarFold(g) {
 // Weld only working coordinates for the filter, not the garment topology.
 // Keep the original stitch edges and silhouette; relax the stationary ridge
 // built into the back panel's exported depth.
 const p=g.attributes.position,index=g.index;
 const nodes=[],lookup=new Map(),vertex=[];
 for(let i=0;i<p.count;i++){
  const x=p.getX(i),y=p.getY(i),z=p.getZ(i),k=[x,y,z].map(n=>Math.round(n*1e5)).join(',');
  if(!lookup.has(k)){lookup.set(k,nodes.length);nodes.push({x,y,z,near:new Set(),ids:[]});}
  const j=lookup.get(k);vertex.push(j);nodes[j].ids.push(i);
 }
 for(let i=0;i<index.count;i+=3){
  const tri=[0,1,2].map(j=>vertex[index.getX(i+j)]);
  for(let j=0;j<3;j++){nodes[tri[j]].near.add(tri[(j+1)%3]);nodes[tri[(j+1)%3]].near.add(tri[j]);}
 }
 const ss=THREE.MathUtils.smoothstep;
 const mask=nodes.map(({x,y,z})=>ss(y,1.14,1.235)*(1-ss(y,1.325,1.386))*(1-ss(Math.abs(x),.135,.19))*(1-ss(z,-.06,.003)));
 let z=nodes.map(n=>n.z),next=z.slice();
 for(let it=0;it<56;it++){
  for(let j=0;j<nodes.length;j++){
   const k=mask[j],q=nodes[j];if(k<.0001||!q.near.size){next[j]=z[j];continue;}
   let sum=0,ws=0;
   for(const i of q.near){
    const t=nodes[i],w=1/Math.max(.000008,(t.x-q.x)**2+(t.y-q.y)**2+(t.z-q.z)**2);
    sum+=w*z[i];ws+=w;
   }
   next[j]=THREE.MathUtils.lerp(z[j],sum/ws,.62*k);
  }
  [z,next]=[next,z];
 }
 const before=g.attributes.normal.array.slice();
 nodes.forEach((v,j)=>{if(mask[j]>0)for(const i of v.ids)p.setZ(i,v.z+THREE.MathUtils.clamp(z[j]-v.z,-.012,0));});
 g.computeVertexNormals();
 const n=g.attributes.normal,v=new THREE.Vector3(),w=new THREE.Vector3();
 nodes.forEach((q,j)=>{
  // Average the normals of coincident UV-side copies only in this back panel.
  v.set(0,0,0);for(const i of q.ids)v.add(w.fromBufferAttribute(n,i));v.normalize();
  for(const i of q.ids){
   w.fromArray(before,i*3).lerp(v,Math.min(1,mask[j]*1.18)).normalize();n.setXYZ(i,w.x,w.y,w.z);
  }
 });
}

function easeNativeTee(shirt,rig){
 const g=shirt.geometry,p=g.attributes.position,n=g.attributes.normal;
 const wa=new Float32Array(p.count),bib=new Float32Array(p.count),rest=p.array.slice();
 const chest=shirt.skeleton.bones.indexOf(rig.bones.spine_05);
 const ss=THREE.MathUtils.smoothstep;
 const oldFit=new URLSearchParams(location.search).get('gait')==='previous';
 const backBones=['pelvis','spine_01','spine_02','spine_03','spine_04'].map(name=>shirt.skeleton.bones.indexOf(rig.bones[name]));
 for(let i=0;i<p.count;i++){
  const y=p.getY(i),x=Math.abs(p.getX(i)),z=p.getZ(i);
  const c=ss(y,1.43,1.55)*(1-ss(x,.085,.23));
  const rear=(1-ss(z,-.085,.020))*(1-ss(x,.12,.25));
  const drape=oldFit?0:.80*rear*(1-ss(y,1.35,1.47));
  const arr=new Map([[chest,c*.88]]);
  if(drape>0){
   // A continuous lumbar deformation field; avoid weight islands caught
   // on different hips when the pelvis twists below the shirt.
   const a=ss(y,1.095,1.238),b=ss(y,1.155,1.308),c=ss(y,1.205,1.39),d=ss(y,1.285,1.435);
   [1-a,a-b,b-c,c-d,d].forEach((w,j)=>{if(w>0)arr.set(backBones[j],drape*w);});
  }
  for(let j=0;j<3;j++){
   const ii=g.attributes[j?'ueJoint'+j:'skinIndex'],ww=g.attributes[j?'ueWeight'+j:'skinWeight'];
   for(let k=0;k<4;k++){
    const bone=ii.getComponent(i,k),w=ww.getComponent(i,k)*Math.max(0,1-c*.88-drape);
    if(w>0)arr.set(bone,(arr.get(bone)||0)+w);
   }
  }
  const weights=[...arr].sort((a,b)=>b[1]-a[1]).slice(0,12),sum=weights.reduce((v,k)=>v+k[1],0);
  for(let j=0;j<3;j++){
   const ii=g.attributes[j?'ueJoint'+j:'skinIndex'],ww=g.attributes[j?'ueWeight'+j:'skinWeight'];
   for(let k=0;k<4;k++){const [bone,w]=weights[j*4+k]??[0,0];ii.setComponent(i,k,bone);ww.setComponent(i,k,w/sum);}
  }
  const margin=.003+c*.006;
  rest[i*3]+=margin*n.getX(i);rest[i*3+1]+=margin*n.getY(i);rest[i*3+2]+=margin*n.getZ(i);
  wa[i]=(1-ss(y,1.115,oldFit?1.33:1.438))*(1-ss(z,-.072,.035));
  bib[i]=ss(z,.055,.13)*(1-ss(x,.045,.165))*ss(y,1.30,1.43)*(1-ss(y,1.52,1.59));
 }
 const torso=new THREE.Vector3(),pelvis=new THREE.Vector3(),head=new THREE.Vector3(),lat=new THREE.Vector3(),right=new THREE.Vector3();
 let prev=-1;
 return ()=>{
  rig.bones.spine_05.getWorldPosition(torso);rig.bones.pelvis.getWorldPosition(pelvis);
  rig.bones.upperarm_l.getWorldPosition(lat);rig.bones.upperarm_r.getWorldPosition(right);
  lat.sub(right).setY(0).normalize();head.set(0,1,0).cross(lat);
  torso.sub(pelvis).normalize();
  const amount=ss(-torso.dot(head),.20,.85)*(oldFit?.079:.068);
  if(Math.abs(prev-amount)<.00025)return;
  prev=amount;
  for(let i=0;i<p.count;i++)p.setXYZ(i,rest[3*i]+amount*wa[i]*n.getX(i)*.45,rest[3*i+1]-(oldFit?0:.32*amount*wa[i]),rest[3*i+2]-amount*wa[i]+.37*amount*bib[i]);
  p.needsUpdate=true;
 };
}

export function dressUnreal(root,[bodyAsset,outfitAsset,refs],rig){
 let old,face;root.traverse(o=>{
  if(!o.isSkinnedMesh)return;
  if(o.material.name.startsWith('MI_Body_Baked'))old=o;
  if(o.material.name.startsWith('MI_Face_Skin_Baked'))face=o;
  if(rig.gltfName(o)==='Garment_TShirt')o.visible=false;
 });
 const rawBody=mesh(bodyAsset,/^MI_Body/),rawShirt=mesh(outfitAsset,/_Shirt$/);
 const body=wrap(rawBody,old,rig,'Unreal_Original_Body',old.material.clone(),old.material.onBeforeCompile.bind(old.material));
 const shirt=wrap(rawShirt,old,rig,'Unreal_Original_Shirt',rawShirt.material.clone());
 useSourceSeam(body,face,rig,refs);
 if(new URLSearchParams(location.search).get('gait')!=='previous')softenBakedLumbarFold(shirt.geometry);
 fitShirtSkin(shirt,body);
 const sync=easeNativeTee(shirt,rig);
 hideCoveredLowerSkin(body,rig);
 old.visible=false;
 return {body,face,shirt,sync,inspect(){},source:true};
}

export function attachNativeLabWardrobe(legacy,assets,rig,native){
 let old,face;
 legacy.traverse(o=>{
  if(!o.isSkinnedMesh)return;
  if(o.material.name.startsWith('MI_Body_Baked'))old=o;
  if(o.material.name.startsWith('MI_Face_Skin_Baked'))face=o;
  if(rig.gltfName(o)==='Garment_TShirt')o.visible=false;
 });
 if(!old||!face)throw new Error('The rendered MetaHuman head or materials are missing');
 const [,outfit,refs]=assets;
 const rawShirt=meshForLab(outfit);
 const body=wrap(native,native,rig,'Unreal_Original_Body',old.material.clone(),old.material.onBeforeCompile.bind(old.material));
 const shirt=wrap(rawShirt,native,rig,'Unreal_Original_Shirt',rawShirt.material.clone());
 useSourceSeam(body,face,rig,refs);fitShirtSkin(shirt,body);
 const p=shirt.geometry.attributes.position,n=shirt.geometry.attributes.normal,ss=THREE.MathUtils.smoothstep;
 for(let i=0;i<p.count;i++){
  const y=p.getY(i),x=Math.abs(p.getX(i));
  const ease=.006*ss(x,.088,.14)*ss(y,1.31,1.395)*(1-ss(y,1.515,1.577));
  p.setXYZ(i,p.getX(i)+ease*n.getX(i),y+ease*n.getY(i),p.getZ(i)+ease*n.getZ(i));
 }
 const sync=easeNativeTee(shirt,rig);
 hideCoveredLowerSkin(body,rig);
 native.visible=false;old.visible=false;
 return {body,face,shirt,sync};
}
function meshForLab(gltf){return mesh(gltf,/_Shirt$/);}

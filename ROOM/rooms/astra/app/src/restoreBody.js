import * as THREE from 'three';

export function restoredGeometry(data) {
  const geo=new THREE.BufferGeometry();
  for(const [key,n,Type] of [['position',3,Float32Array],['normal',3,Float32Array],['uv',2,Float32Array],
    ['skinIndex',4,Uint16Array],['skinWeight',4,Float32Array]]) {
    geo.setAttribute(key,new THREE.BufferAttribute(new Type(data[key]),n));
  }
  geo.setIndex(new THREE.BufferAttribute(new Uint16Array(data.index),1));
  return geo;
}

export function restoreFullBody(root,data,rig,performer) {
  let old,face;
  root.traverse(o=>{
    if(!o.isSkinnedMesh)return;
    const name=o.material.name;
    if(name.startsWith('MI_Body_Baked'))old=o;
    if(name.startsWith('MI_Face_Skin_Baked'))face=o;
  });
  if(!old||!face)throw new Error('Full body requires the original face and body skeletons');
  const body=old.clone();
  body.name='Restored_MetaHuman_Body';
  body.geometry=restoredGeometry(data);
  body.userData.isRestoredBody=true;
  old.userData.supersededBody=true;
  old.visible=false;
  old.parent.add(body);

  const geom=body.geometry, patch=new THREE.BufferAttribute(new Float32Array(3*geom.attributes.position.count),3);
  patch.setUsage(THREE.DynamicDrawUsage);geom.setAttribute('neckContinuity',patch);
  const position=geom.attributes.position,cover=new Float32Array(position.count),skin=body.material;
  const joinNormals=new THREE.BufferAttribute(new Float32Array(3*position.count),3);
  joinNormals.setUsage(THREE.DynamicDrawUsage);geom.setAttribute('joinNormal',joinNormals);
  const bodyBlend=new Float32Array(position.count);
  for(const [i,,w] of data.seamZone)bodyBlend[i]=THREE.MathUtils.smoothstep(w,.49,1);
  geom.setAttribute('joinWeight',new THREE.BufferAttribute(bodyBlend,1));
  face.geometry=face.geometry.clone();
  const facePos=face.geometry.attributes.position,fps=new THREE.Vector3(),fns=new THREE.Vector3();
  // Integer weights on the face can sum to slightly less or more than one.
  // A tiny CPU/GPU affine-transform mismatch otherwise shows at the weld.
  const sourceFW=face.geometry.attributes.skinWeight,sourceFI=face.geometry.attributes.skinIndex;
  const normalizedFW=new Float32Array(facePos.count*4);
  for(let i=0;i<facePos.count;i++){
    let sum=0;for(let j=0;j<4;j++)sum+=sourceFW.getComponent(i,j);
    for(let j=0;j<4;j++)normalizedFW[4*i+j]=sum?sourceFW.getComponent(i,j)/sum:j===0?1:0;
  }
  for(const [a,ids] of (data.faceSeamCopies??[]).entries()){
    const src=data.anchors[a][1];
    for(const i of ids)for(let j=0;j<4;j++){
      normalizedFW[4*i+j]=normalizedFW[4*src+j];
      sourceFI.setComponent(i,j,sourceFI.getComponent(src,j));
    }
  }
  face.geometry.setAttribute('skinWeight',new THREE.BufferAttribute(normalizedFW,4));
  // Drive the lower facial neck and the top of the torso from the same
  // cervical chain. The converted facial rig lacks the original runtime
  // correctives that would otherwise maintain this volume as it bends.
  for(const mesh of [face,body]){
    const attrs=mesh.geometry.attributes,p=attrs.position,si=attrs.skinIndex,sw=attrs.skinWeight;
    const ids=['spine_05','neck_01','neck_02','head']
      .map(n=>mesh.skeleton.bones.findIndex(b=>rig.gltfName(b)===n));
    if(ids.some(i=>i<0))continue;
    const indices=new Uint16Array(p.count*4),weights=new Float32Array(p.count*4);
    for(let i=0;i<p.count;i++){
      const y=p.getY(i),x=Math.abs(p.getX(i)),z=p.getZ(i);
      const ss=THREE.MathUtils.smoothstep;
      // Preserve the jaw, throat and expression weights; the centre and
      // rear of the neck get a broader transition into the trapezius.
      const posterior=1-ss(z,-.016,.034);
      const blend=ss(y,1.525,1.602)*(1-ss(y,1.677,1.729))*
        (1-ss(x,.088,.149))*(.36+.64*posterior)*
        (1-ss(z,.055,.087)*ss(y,1.613,1.633));
      if(blend<1e-5){
        for(let k=0;k<4;k++){indices[4*i+k]=si.getComponent(i,k);weights[4*i+k]=sw.getComponent(i,k);}
        continue;
      }
      const low=ss(y,1.558,1.627),mid=ss(y,1.607,1.669),hi=ss(y,1.651,1.719);
      const w=new Map();
      for(let k=0;k<4;k++){
        const b=si.getComponent(i,k);
        w.set(b,(w.get(b)||0)+(1-blend)*sw.getComponent(i,k));
      }
      [1-low,low-mid,mid-hi,hi].forEach((value,k)=>w.set(ids[k],(w.get(ids[k])||0)+blend*Math.max(0,value)));
      const top=[...w].sort((a,b)=>b[1]-a[1]).slice(0,4);
      const sum=top.reduce((v,k)=>v+k[1],0);
      top.forEach(([b,v],k)=>{indices[4*i+k]=b;weights[4*i+k]=v/sum;});
    }
    mesh.geometry.setAttribute('skinIndex',new THREE.BufferAttribute(indices,4));
    mesh.geometry.setAttribute('skinWeight',new THREE.BufferAttribute(weights,4));
  }
  // The original seam sits on both UV-island boundaries. Filtered
  // sampling grabs dark pixels outside the islands at close range. Move
  // only the boundary samples a few texels inward, without remapping
  // the shoulders or covering a gap with another surface.
  function insetUv(uv,id,neighbors){
    if(!neighbors.length)return;
    const u=uv.getX(id),v=uv.getY(id);
    let du=0,dv=0,d=Infinity;
    for(const n of neighbors){
      const x=uv.getX(n)-u,y=uv.getY(n)-v,q=Math.hypot(x,y);
      if(q>1e-6&&q<d){du=x;dv=y;d=q;}
    }
    const w=Number.isFinite(d)?Math.min(.44,.0035/d):0;
    uv.setXY(id,u+du*w,v+dv*w);
  }
  const headUv=face.geometry.attributes.uv,bodyUv=geom.attributes.uv;
  for(let i=0;i<data.anchors.length;i++){
    const [bi,fi]=data.anchors[i],[bp,fp]=data.bridge[i];
    for(const id of data.faceSeamCopies[i])insetUv(headUv,id,fp);
    // Keep every duplicate of the body contour on the same anatomical join.
    for(const [id] of data.seam){
      if(Math.abs(position.getX(id)-position.getX(bi))<.000015 &&
         Math.abs(position.getY(id)-position.getY(bi))<.000015 &&
         Math.abs(position.getZ(id)-position.getZ(bi))<.000015)insetUv(bodyUv,id,bp);
    }
  }
  const seamFace=data.anchors.map(([,i])=>new THREE.Vector3().fromBufferAttribute(facePos,i));
  const faceBlend=new Float32Array(facePos.count);
  for(let i=0;i<faceBlend.length;i++){
    const y=facePos.getY(i);
    if(y<1.38||y>1.615)continue;
    fps.fromBufferAttribute(facePos,i);
    let d=.045;
    for(const f of seamFace)d=Math.min(d,fps.distanceTo(f));
    faceBlend[i]=1-THREE.MathUtils.smoothstep(d,.004,.046);
  }
  face.geometry.setAttribute('joinWeight',new THREE.BufferAttribute(faceBlend,1));
  const ci=geom.attributes.skinIndex,weights=geom.attributes.skinWeight;
  const joints=body.skeleton.bones.map(b=>/^(upperarm|lowerarm|hand|(?:thumb|index|middle|ring|pinky)_)/i.test(b.name));
  for(let i=0;i<cover.length;i++){
    const x=Math.abs(position.getX(i)),y=position.getY(i);
    const armAlong=(x-.179)*.607+(y-1.486)*(-.795);
    let armWeight=0;
    for(let k=0;k<4;k++)if(joints[ci.getComponent(i,k)])armWeight+=weights.getComponent(i,k);
    const exposedArm=Math.min((armWeight-.23)*.1,armAlong-.114);
    // Keep the entire anatomical surface. This render-only coverage hides
    // potential bleed under opaque clothing, and never modifies a vertex.
    cover[i]=exposedArm;
  }
  geom.setAttribute('wardrobeCoverage',new THREE.BufferAttribute(cover,1));
  const unclothed={value:false},material=skin.clone(),faceSource=face.material;
  const crewSpace={value:new THREE.Matrix4()},crewBasis=new THREE.Matrix4();
  const crewRadii={value:new Float32Array(64).fill(.089)},crewBackDrop={value:0},crewProfile={value:new THREE.Vector3(-.018,.037,.021)};
  const chest=new THREE.Quaternion(),origin=new THREE.Vector3();
  const restChest=performer.rt.restQ.spine_05.clone().invert();
  function shader(sh,previous,neck,depth=false){
    previous?.(sh);sh.uniforms.showBodyBase=unclothed;sh.uniforms.bodyCrewSpace=crewSpace;sh.uniforms.crewRadii=crewRadii;sh.uniforms.crewBackDrop=crewBackDrop;sh.uniforms.crewProfile=crewProfile;
    const bodyInputs=neck?'':'attribute vec3 joinNormal; attribute vec3 neckContinuity; attribute float wardrobeCoverage; varying float vWardrobeCoverage;\n';
    const poseCorrection=neck?'':'transformed+=neckContinuity; vWardrobeCoverage=wardrobeCoverage;\n';
    sh.vertexShader=bodyInputs+'varying float vUpperBody; attribute float joinWeight; varying float vJoinWeight; uniform mat4 bodyCrewSpace; varying vec3 vBodyCrew;\n'+sh.vertexShader
      .replace('#include <skinning_vertex>','#include <skinning_vertex>\n'+poseCorrection+
        'vBodyCrew=(bodyCrewSpace*modelMatrix*vec4(transformed,1.)).xyz; vJoinWeight=joinWeight; vUpperBody=position.y;');
    if(!neck)sh.vertexShader=sh.vertexShader.replace('#include <skinnormal_vertex>',
      '#include <skinnormal_vertex>\nif(joinWeight>.0001)objectNormal=normalize(mix(normalize(objectNormal),joinNormal,joinWeight));');
    const bodyVaryings=(neck?'':'varying float vWardrobeCoverage;\n')+'varying float vUpperBody;\n';
    const inside=neck?'':'if(vWardrobeCoverage<0. && !(vUpperBody>1.36 && radius<1.005 && vBodyCrew.y>edge-.026))discard;';
    const trim=neck?'if(vBodyCrew.y<edge-.026 || (radius>1.006 && vUpperBody<1.626 && vBodyCrew.y<edge+.016))discard;':'';
    sh.fragmentShader=bodyVaryings+'uniform bool showBodyBase; uniform float crewRadii[64]; uniform float crewBackDrop; uniform vec3 crewProfile; varying vec3 vBodyCrew; varying float vJoinWeight;\n'+sh.fragmentShader
      .replace('#include <normal_fragment_maps>','vec3 beforeJoinMap=normal;\n#include <normal_fragment_maps>\nnormal=normalize(mix(normal,beforeJoinMap,vJoinWeight));')
      .replace('#include <alphatest_fragment>',`#include <alphatest_fragment>
       if(!showBodyBase){
         // Coverage is a garment layer, not a cut in the source meshes.
         // Keep exposed skin inside the round opening or past the cuffs.
         vec2 nc=vec2(vBodyCrew.x,(vBodyCrew.z-.004));
         float localR=length(nc), az=nc.y/max(localR,.001);
         float crewSlot=mod(atan(nc.y,nc.x)*10.18591636+64.,64.);
         int slot=int(floor(crewSlot));
         float ring=mix(crewRadii[slot],crewRadii[(slot+1)%64],fract(crewSlot));
         float radius=localR/max(ring,.001);
         float edge=crewProfile.x-crewProfile.y*pow(max(0.,az),1.4)+(crewProfile.z-crewBackDrop)*max(0.,-az);
         ${inside}${trim}
       }`);
  }
  material.onBeforeCompile=sh=>shader(sh,skin.onBeforeCompile.bind(skin),false);
  material.customProgramCacheKey=()=> 'astra-original-body-v2';
  body.material=material;
  const neck=faceSource.clone();
  neck.onBeforeCompile=sh=>shader(sh,faceSource.onBeforeCompile.bind(faceSource),true);
  neck.customProgramCacheKey=()=> 'astra-original-head-v2';
  face.material=neck;
  for(const [part,isNeck] of [[body,false],[face,true]]){
    part.customDepthMaterial=new THREE.MeshDepthMaterial({depthPacking:THREE.RGBADepthPacking});
    part.customDepthMaterial.onBeforeCompile=sh=>shader(sh,null,isNeck,true);
    part.customDepthMaterial.customProgramCacheKey=()=> 'astra-original-depth-v2-'+isNeck;
  }
  body.updateWorldMatrix(true,false);

  const inverse=new THREE.Matrix4(),v=new THREE.Vector3(),f=new THREE.Vector3();
  const deltas=data.anchors.map(()=>new THREE.Vector3());
  const joinN=data.anchors.map(()=>new THREE.Vector3()),n0=new THREE.Vector3();
  const bindNormal=new THREE.Matrix3().setFromMatrix4(face.bindMatrix);
  const unbindNormal=new THREE.Matrix3(),worldNormal=new THREE.Matrix3(),skinNormal=new THREE.Matrix3(),skinMatrix=new THREE.Matrix4();
  const fn=face.geometry.attributes.normal,fi0=face.geometry.attributes.skinIndex,fw=face.geometry.attributes.skinWeight;
  const get=body.getVertexPosition.bind(body);
  // Only reconcile any pose-dependent difference at the original 92-point
  // interface. Face expressions remain on the existing face rig.
  function sync(){
    body.updateWorldMatrix(true,false);face.updateWorldMatrix(true,false);
    face.skeleton.update();body.skeleton.update();
    rig.bones.neck_01.getWorldPosition(origin);
    rig.bones.spine_05.getWorldQuaternion(chest).multiply(restChest);
    crewBasis.makeRotationFromQuaternion(chest).setPosition(origin);crewSpace.value.copy(crewBasis).invert();
    inverse.copy(body.matrixWorld).invert();
    unbindNormal.setFromMatrix4(face.bindMatrixInverse);
    worldNormal.getNormalMatrix(skinMatrix.multiplyMatrices(inverse,face.matrixWorld));
    data.anchors.forEach(([bi,fi],i)=>{
      face.getVertexPosition(fi,f).applyMatrix4(face.matrixWorld).applyMatrix4(inverse);
      deltas[i].copy(f).sub(get(bi,v));
      n0.fromBufferAttribute(fn,fi).applyMatrix3(bindNormal);
      const n=joinN[i].set(0,0,0);
      for(let k=0;k<4;k++){
        const w=fw.getComponent(fi,k),b=fi0.getComponent(fi,k);if(w<=0)continue;
        skinMatrix.fromArray(face.skeleton.boneMatrices,b*16);
        skinNormal.setFromMatrix4(skinMatrix);
        n.addScaledVector(fns.copy(n0).applyMatrix3(skinNormal),w);
      }
      n.applyMatrix3(unbindNormal).applyMatrix3(worldNormal).normalize();
    });
    for(const [i,j,w] of data.seamZone){
      v.copy(deltas[j]).multiplyScalar(w);
      patch.setXYZ(i,v.x,v.y,v.z);
      if(bodyBlend[i]){const n=joinN[j];joinNormals.setXYZ(i,n.x,n.y,n.z);}
    }
    patch.needsUpdate=true;joinNormals.needsUpdate=true;

  }
  body.getVertexPosition=(i,target)=>get(i,target).add(v.fromBufferAttribute(patch,i));
  return {body,face,seam:data.seam,sync,crewRadii:crewRadii.value,crewBackDrop,crewProfile:crewProfile.value, inspect(show){unclothed.value=!!show;}};
}


import * as THREE from 'three';
export async function loadJersey() {
  const params=new URLSearchParams(location.search);
  if (params.get('top') !== 'jersey') return null;
  const restored=params.get('fit')!=='previous'&&params.get('body')!=='trimmed';
  const stem=restored?(params.get('fabric')==='soft'?'jersey-restored-soft':params.get('fabric')==='original'?'jersey-restored':'jersey-tailored'):'jersey-knit';
  try {
    const [json,bin,original] = await Promise.all([
      fetch('./garments/'+stem+'.json'),fetch('./garments/'+stem+'.i16'),
      restored?fetch('../../characters/ignis/full-body.json'):null
    ]);
    if (!json.ok || !bin.ok || (restored&&!original?.ok))return null;
    const meta=await json.json(),data=new Int16Array(await bin.arrayBuffer());
    if(data.length!==meta.vertices*meta.samples*3)return null;
    const body=original?await original.json():null;
    if(body&&(body.anchors?.length!==92||body.position?.length!==97002))return null;
    return {meta,data,body,tailored:stem==='jersey-tailored'};
  }catch{return null;}
}
export function attachJersey(root, rig, cache, dress, performer = null, restored = null) {
  let old;
  root.traverse(o=>{if(o.isSkinnedMesh && rig.gltfName(o)==='Garment_TShirt')old=o;});
  if(!old)return null;
  old.visible=false;
  const surfaces=restored?{neck:restored.face,arm:restored.body}:{};
  const toChest=new THREE.Matrix4(),fromChest=new THREE.Matrix4(),chestBasis=new THREE.Matrix4(),chestBasisInv=new THREE.Matrix4();
  const neckToChest={value:toChest},chestToNeck={value:fromChest};
  if(!restored)root.traverse(skin=>{
    if(!skin.isSkinnedMesh || skin.userData.jerseyCoverage)return;
    const source=skin.material;
    const face=source.name.startsWith('MI_Face_Skin_Baked'),body=source.name.startsWith('MI_Body_Baked');
    if(!face&&!body)return;
    surfaces[face?'neck':'arm']=skin;
    skin.userData.jerseyCoverage=true;
    const g=skin.geometry.clone(),p=g.attributes.position,visible=new Float32Array(p.count);
    const si=g.attributes.skinIndex,sw=g.attributes.skinWeight;
    const armJoint=skin.skeleton.bones.map(b=>/^(upperarm|lowerarm|hand|(?:thumb|index|middle|ring|pinky)_)/i.test(rig.gltfName(b)));
    for(let i=0;i<p.count;i++){
      const x=Math.abs(p.getX(i)), y=p.getY(i),z=p.getZ(i);
      if(face){
        // The separate MetaHuman head includes a broad shoulder flange meant
        // to be hidden. Keep the actual neck, not the skin outside the collar.
        const radial=Math.hypot(x,z+.011);
        const f=(z+.011)/Math.max(radial,.001);
        const seam=1.603-.016*Math.max(0,f)+.016*Math.max(0,-f);
        if(performer){
          // A shallow crew neck exposes the upper chest. Keep that skin,
          // but still hide the head mesh's outlying shoulder flange.
          visible[i]=y-1.515;
          // Shape the nape in bind space only. The skull, facial animation
          // and bone lengths are not scaled; both ends of this patch fade out.
          const blend=THREE.MathUtils.smoothstep(y,1.568,1.623)*(1-THREE.MathUtils.smoothstep(y,1.658,1.716));
          const center=-.014+.16*(y-1.60);
          const dz=z-center;
          p.setX(i,p.getX(i)*(1-.105*blend));
          p.setZ(i,z-dz*blend*(dz<0?.19:.05));
        }else visible[i]=y-seam+.011;
      }else{
        const armAlong=(x-.179)*.607+(y-1.486)*(-.795);
        let armW=0;
        for(let k=0;k<4;k++)if(armJoint[si.getComponent(i,k)])armW+=sw.getComponent(i,k);
        const arm=Math.min((armW-.23)*.1,armAlong-.125);
        const oldMask=skin.userData.recutCoverage?Math.max(y-.926,x-.245):1;
        const shirtMask=Math.max(.967-y,arm);
        visible[i]=Math.min(oldMask,shirtMask);
      }
    }
    g.setAttribute('jerseySkinVisible',new THREE.BufferAttribute(visible,1));
    skin.geometry=g;
    const material=source.clone(),before=source.onBeforeCompile;
    material.onBeforeCompile=(sh,...args)=>{
      before.call(source,sh,...args);
      sh.vertexShader='attribute float jerseySkinVisible; varying float vJerseySkinVisible;\n'+sh.vertexShader
       .replace('#include <begin_vertex>','#include <begin_vertex>\nvJerseySkinVisible=jerseySkinVisible;');
      sh.fragmentShader='varying float vJerseySkinVisible;\n'+sh.fragmentShader
       .replace('#include <alphatest_fragment>','#include <alphatest_fragment>\nif(vJerseySkinVisible<0.0)discard;');
    };
    if(face&&performer){
      const cover=material.onBeforeCompile;
      material.onBeforeCompile=(sh,...args)=>{
        cover(sh,...args);
        sh.uniforms.neckToChest=neckToChest;sh.uniforms.chestToNeck=chestToNeck;
        sh.vertexShader='uniform mat4 neckToChest; uniform mat4 chestToNeck; varying float vCrewSkin;\n'+sh.vertexShader
          .replace('#include <skinning_vertex>',`#include <skinning_vertex>
            vec3 localNeck=(neckToChest*vec4(transformed,1.)).xyz;
            vec2 ellipse=vec2(localNeck.x/.089,(localNeck.z-.004)/.089);
            float rho=length(ellipse);
            float side=ellipse.y/max(rho,.001);
            float edge=-.018-.037*pow(max(0.,side),1.4)+.021*max(0.,-side);
            // Tuck the wide flange below the actual crew collar, rather than
            // chopping its visible transition with a hard fragment mask.
            float support=smoothstep(.86,1.08,rho)*(1.-smoothstep(edge+.024,edge+.061,localNeck.y));
            float under=edge-.016-.047*max(0.,rho-.91);
            localNeck.y=mix(localNeck.y,min(localNeck.y,under),support);
            vCrewSkin=mix(1.02-rho,1.,smoothstep(edge+.027,edge+.050,localNeck.y));
            vCrewSkin=min(vCrewSkin,localNeck.y-edge+.015);
            float underlap=.14*(1.-smoothstep(edge-.014,edge-.002,localNeck.y));
            localNeck.x*=1.-underlap;
            localNeck.z=mix(localNeck.z,.004,underlap);
            transformed=(chestToNeck*vec4(localNeck,1.)).xyz;`);
        sh.fragmentShader='varying float vCrewSkin;\n'+sh.fragmentShader.replace(
          'if(vJerseySkinVisible<0.0)discard;', 'if(vJerseySkinVisible<0.0||vCrewSkin<0.0)discard;');
      };
    }
    material.customProgramCacheKey=()=> face?(performer?'jersey-crew-skin-v2':'jersey-neck-skin'):'jersey-body-skin';
    skin.material=material;
  });
  const {meta:m,data}=cache,stride=3*m.vertices;
  const tailored=cache.tailored;
  const crewProfile=restored?.crewProfile??new THREE.Vector3(-.018,.037,.021);
  if(tailored)crewProfile.set(-.016,.031,.018);
  const g=new THREE.BufferGeometry(),pos=new THREE.BufferAttribute(new Float32Array(stride),3);
  pos.setUsage(THREE.DynamicDrawUsage);
  g.setAttribute('position',pos);
  g.setAttribute('uv',new THREE.BufferAttribute(new Float32Array(m.uv.flat()),2));
  g.setAttribute('jerseyBands',new THREE.BufferAttribute(new Float32Array(m.bands.flat()),3));
  g.setAttribute('jerseyRest',new THREE.BufferAttribute(new Float32Array(m.rest.flat()),3));
  g.setAttribute('jerseyArmhole',new THREE.BufferAttribute(new Float32Array(m.armhole??Array(m.vertices).fill(.1)),1));
  g.setIndex(m.indices);
  const weave=dress.weave.tee.nrm.clone();
  weave.repeat.set(3.2,3.8);
  const rough=dress.weave.tee.rough.clone(); rough.repeat.copy(weave.repeat);
  const material=new THREE.MeshPhysicalMaterial({
    color:new THREE.Color().setRGB(...(tailored?[.053,.052,.054]:[.044,.043,.045])),roughness:.94,
    normalMap:weave,roughnessMap:rough,side:THREE.DoubleSide,sheen:.37,sheenColor:new THREE.Color(.074,.071,.069),sheenRoughness:.88
  });
  material.normalScale.set(tailored?.41:.52,tailored?.41:.52);
  material.onBeforeCompile=sh=>{
    sh.vertexShader='attribute vec3 jerseyBands; attribute vec3 jerseyRest; attribute float jerseyArmhole; varying vec3 vBands; varying vec3 vRest; varying float vArmhole;\n'+sh.vertexShader
      .replace('#include <begin_vertex>','#include <begin_vertex>\nvBands=jerseyBands; vRest=jerseyRest; vArmhole=jerseyArmhole;');
    sh.fragmentShader='varying vec3 vBands; varying vec3 vRest; varying float vArmhole;\n'+sh.fragmentShader
      .replace('#include <color_fragment>', ['#include <color_fragment>',
       'float collar=1.0-smoothstep(.011,.016,vBands.x);',
       'float rib=.5+.5*sin(235.0*atan(vRest.x,vRest.z+.011));',
       'float cuff=1.0-smoothstep(.0008,.0021,abs(vBands.y-.009));',
       'float hem=1.0-smoothstep(.0008,.0024,abs(vBands.z-.011));',
       'float cotton=.5+.5*sin(vRest.y*510.)*sin(vRest.x*570.+vRest.z*270.);',
       'float seam=1.0-smoothstep(.0012,.0038,abs(vArmhole));',
       'float seamEdge=1.0-smoothstep(.0015,.0039,abs(vArmhole-.004));',
       'diffuseColor.rgb*=.983+.034*cotton+.15*collar-.145*collar*rib-.125*cuff-.10*hem-.085*seam+.043*seamEdge;'
      ].join('\n'));
  };
  material.customProgramCacheKey=()=> 'physical-jersey-knit-v1';
  const tee=new THREE.Mesh(g,material);
  tee.name='Recut_Jersey';tee.userData.sim=m.sim;tee.userData.fullBodyFit=!!restored;
  tee.castShadow=tee.receiveShadow=true;tee.frustumCulled=false;
  root.add(tee);
  const inv=new THREE.Matrix4(),v=new THREE.Vector3();
  const fit=(m.fit||[]).map(f=>({
    ...f,invRest:new THREE.Quaternion().fromArray(f.restInv),
    samples:f.rows.map(()=>new THREE.Vector3()),deltas:f.rows.map(()=>new THREE.Vector3())
  }));
  const sample=new THREE.Vector3(),v0=new THREE.Vector3(),radial=new THREE.Vector3(),rotation=new THREE.Quaternion();
  const chestOrigin=new THREE.Vector3(),chestQ=new THREE.Quaternion(),warped=new THREE.Vector3();
  const restChestInv=performer?.rt.restQ.spine_05.clone().invert();
  // Position in the neutral chest frame (not the turning head frame).
  // A continuous ellipse and a shallow scoop leave both sides level.
  const crewRing=fit.find(f=>f.mesh==='neck')?.rows.map(r=>{
    const [x,,z]=m.rest[r.i],a=Math.atan2((z+.009)/(z>=-.009?.068:.062),x/.073);
    const f=Math.sin(a);
    return new THREE.Vector3(.089*Math.cos(a),
      crewProfile.x-crewProfile.y*Math.max(0,f)**1.4+crewProfile.z*Math.max(0,-f),.004+.089*f);
  });
  const fittedRing=crewRing?.map(p=>p.clone());
  const collarSource=restored?[restored.face,restored.body].map(mesh=>{
    const ps=mesh.geometry.attributes.position,index=mesh.geometry.index,tri=[],ids=[],remap=new Map();
    for(let i=0;i<index.count;i+=3){
      const triple=[index.getX(i),index.getX(i+1),index.getX(i+2)];
      if(triple.some(j=>ps.getY(j)<1.405||ps.getY(j)>1.710||Math.abs(ps.getX(j))>.180))continue;
      for(const q of triple){
        if(!remap.has(q)){remap.set(q,ids.length);ids.push(q);}
        tri.push(remap.get(q));
      }
    }
    return {mesh,tri,ids,vertices:new Float32Array(3*ids.length)};
  }):null;
  const collarInverse=new THREE.Quaternion(),radii=new Float32Array(64);
  function fitCollarOnNeck(){
    // Measure the animated skin at the actual collar plane, not at a fixed
    // distance from the neck bone. That distinction matters at the nape.
    collarInverse.copy(chestQ).invert();
    // In a deep forward lean the back edge settles down over the shoulder
    // instead of retaining the standing collar height like a stiff hoop.
    const forward=warped.set(0,0,1).applyQuaternion(chestQ);
    const backDrop=.023*THREE.MathUtils.smoothstep(-forward.y,.24,.68);
    restored.crewBackDrop.value=backDrop;
    for(const entry of collarSource)entry.ids.forEach((id,j)=>{
      entry.mesh.getVertexPosition(id,warped).applyMatrix4(entry.mesh.matrixWorld)
        .sub(chestOrigin).applyQuaternion(collarInverse).toArray(entry.vertices,3*j);
    });
    for(let i=0;i<crewRing.length;i++){
      const p=crewRing[i],orig=Math.hypot(p.x,p.z-.004),dx=p.x/orig,dz=(p.z-.004)/orig;
      let reach=0;
      const sliceY=p.y-backDrop*Math.max(0,-dz);
      for(const {tri,vertices:v} of collarSource)for(let k=0;k<tri.length;k+=3){
        const a=3*tri[k],b=3*tri[k+1],c=3*tri[k+2];
        const constY=sliceY;
        if(Math.min(v[a+1],v[b+1],v[c+1])>constY||Math.max(v[a+1],v[b+1],v[c+1])<constY)continue;
        let x0=0,z0=0,x1=0,z1=0,n=0;
        for(let l=0;l<3;l++){
          const x=l===0?a:l===1?b:c,y=l===0?b:l===1?c:a;
          if((v[x+1]<=constY)===(v[y+1]<=constY))continue;
          const u=(constY-v[x+1])/(v[y+1]-v[x+1]);
          const ix=v[x]+u*(v[y]-v[x]),iz=v[x+2]+u*(v[y+2]-v[x+2])-.004;
          if(n++===0){x0=ix;z0=iz;}else{x1=ix;z1=iz;}
        }
        if(n!==2)continue;
        const ux=x1-x0,uz=z1-z0,den=dx*uz-dz*ux;
        if(Math.abs(den)<1e-8)continue;
        const ru=(x0*dz-z0*dx)/den,radial=(x0*uz-z0*ux)/den;
        if(ru>=0&&ru<=1&&radial>0&&radial<.155)reach=Math.max(reach,radial+.0022);
      }
      radii[i]=THREE.MathUtils.clamp(reach||orig,orig-(dz<-.22?.022:.012),orig+(dz<-.22?.021:.008));
    }
    for(let i=0;i<crewRing.length;i++){
      const p=crewRing[i],r=Math.hypot(p.x,p.z-.004);
      const n=crewRing.length,left=radii[(i+n-1)%n],right=radii[(i+1)%n];
      const width=.52*radii[i]+.18*(left+right)+.06*(radii[(i+n-2)%n]+radii[(i+2)%n]);
      restored.crewRadii[i]=width;
      fittedRing[i].set(p.x*width/r,p.y-backDrop*Math.max(0,(.004-p.z)/r),.004+(p.z-.004)*width/r);
    }
  }
  const guards=(m.clear||[]).map(g=>({...g,inverse:new THREE.Quaternion().fromArray(g.restInv)}));
  const c0=new THREE.Vector3(),c1=new THREE.Vector3(),rr=new THREE.Vector3(),pivot=new THREE.Vector3();
  const hemOffset=new Float32Array(m.vertices),hemWork=new Float32Array(m.vertices);
  const hemBand=restored?1.245:1.15;
  const hemDir=new Float32Array(m.vertices*3),hemAdj=Array.from({length:m.vertices},()=>new Set());
  for(let i=0;i<m.indices.length;i+=3){
    const tri=m.indices.slice(i,i+3);
    for(let k=0;k<3;k++){
      const a=tri[k],b=tri[(k+1)%3];
      if(m.rest[a][1]<hemBand+.01&&m.rest[b][1]<hemBand+.01){hemAdj[a].add(b);hemAdj[b].add(a);}
    }
  }
  const upperAdj=restored?Array.from({length:m.vertices},()=>new Set()):null;
  let shellPush,shellWork;
  if(upperAdj){
    shellPush=upperAdj.map(()=>new THREE.Vector3());shellWork=upperAdj.map(()=>new THREE.Vector3());
    for(let i=0;i<m.indices.length;i+=3)for(let k=0;k<3;k++){
      const a=m.indices[i+k],b=m.indices[i+(k+1)%3];
      if(m.rest[a][1]<1.07||m.rest[b][1]<1.07)continue;
      upperAdj[a].add(b);upperAdj[b].add(a);
    }
  }
  const hemFrame=new THREE.Quaternion(),hemInverse=new THREE.Quaternion(),hemIdentity=new THREE.Quaternion();
  const hemP=new THREE.Vector3(),hemQ=new THREE.Vector3();
  let waistIndices,shirtHem,prev=-1;
  function fitWaist(){
    const pant=root.getObjectByName('Recut_Chino');
    if(!pant)return;
    const pp=pant.geometry.attributes.position,rest=pant.geometry.attributes.patternRest,index=pant.geometry.index;
    if(!rest)return;
    if(!waistIndices){
      waistIndices=[];
      for(let j=0;j<index.count;j+=3){
        const ids=[index.getX(j),index.getX(j+1),index.getX(j+2)];
        if(ids.some(i=>rest.getY(i)>(restored?.813:.845)))waistIndices.push(ids);
      }
      shirtHem=m.rest.map((p,i)=>[p[1],i]).filter(([h])=>h<hemBand);
    }
    rig.bones.pelvis.getWorldPosition(pivot).applyMatrix4(inv);
    // Slice around the tilted lower torso, rather than at room-floor
    // heights. Near the seated transition a horizontal slice grazes the
    // waistband and misses its rear-facing surface behind the shirt.
    hemFrame.identity();
    let waistLean=0;
    if(restored){
      const tilt=hemP.set(0,0,1).applyQuaternion(chestQ).y;
      root.getWorldQuaternion(hemFrame).invert().multiply(chestQ);
      waistLean=THREE.MathUtils.smoothstep(-tilt,.14,.67);
      if(tilt<0)hemFrame.slerp(hemIdentity,1-.91*waistLean);
      else hemFrame.identity();
    }
    hemInverse.copy(hemFrame).invert();
    const local=(attribute,i)=>hemP.fromBufferAttribute(attribute,i).sub(pivot).applyQuaternion(hemInverse);
    // The trousers provide the obstacle. Slice their actual seated mesh at
    // the shirt hem, rather than matching two rest positions across garments.
    const S=restored?42:25,step=.008;
    let low=Infinity,high=-Infinity;
    for(const [,i] of shirtHem){const y=local(pos,i).y;low=Math.min(low,y);high=Math.max(high,y);}
    const pitch=Math.max(step,(high-low)/(S-2));
    low-=pitch*.5;
    const slices=Array.from({length:S},()=>[]);
    for(const tri of waistIndices){
      const ps=tri.map(i=>local(pp,i).toArray());
      const start=Math.max(0,Math.ceil((Math.min(ps[0][1],ps[1][1],ps[2][1])-low)/pitch));
      const end=Math.min(S-1,Math.floor((Math.max(ps[0][1],ps[1][1],ps[2][1])-low)/pitch));
      for(let slice=start;slice<=end;slice++){
        const y=low+slice*pitch,cut=[];
        for(let i=0;i<3;i++){
          const a=ps[i],b=ps[(i+1)%3];
          if((a[1]<=y)===(b[1]<=y))continue;
          const t=(y-a[1])/(b[1]-a[1]);
          cut.push(a[0]+(b[0]-a[0])*t,a[2]+(b[2]-a[2])*t);
        }
        if(cut.length===4)slices[slice].push(cut);
      }
    }
    function outer(s,x,z){
      let r=0;
      for(const [x0,z0,x1,z1] of s){
        const ax=x1-x0,az=z1-z0,den=x*az-z*ax;
        if(Math.abs(den)<1e-8)continue;
        const t=(x0*az-z0*ax)/den,u=(x0*z-z0*x)/den;
        if(u>=0&&u<=1&&t>r&&t<.34)r=t;
      }
      return r;
    }
    hemOffset.fill(0);
    for(const [h,i] of shirtHem){
      c0.copy(local(pos,i));
      const x=c0.x,z=c0.z,r=Math.hypot(x,z);
      if(r<.03)continue;
      const y=(c0.y-low)/pitch,j=Math.max(0,Math.min(S-2,Math.floor(y)));
      hemQ.set(x/r,0,z/r).applyQuaternion(hemFrame).toArray(hemDir,3*i);
      let radius=0;
      // The collision envelope covers neighbouring mesh rows as the two
      // garments have different tessellation and can meet between vertices.
      for(let k=Math.max(0,j-1);k<=Math.min(S-1,j+2);k++){
        const d=outer(slices[k],x/r,z/r);
        radius=Math.max(radius,d);
      }
      if(radius<=0)continue;
      const w=1-THREE.MathUtils.smoothstep(h,restored?1.182:1.112,hemBand);
      const rear=THREE.MathUtils.smoothstep(-z/r,.15,.65);
      const margin=restored?.018+.030*waistLean*rear:.023;
      hemOffset[i]=Math.min(restored?.14:.087,Math.max(0,radius+margin-r))*w;
    }
    for(let k=0;k<3;k++){
      for(const [,i] of shirtHem){
        let sum=0;for(const j of hemAdj[i])sum+=hemOffset[j];
        hemWork[i]=Math.max(hemOffset[i],.22*hemOffset[i]+.78*sum/Math.max(1,hemAdj[i].size));
      }
      for(const [,i] of shirtHem)hemOffset[i]=hemWork[i];
    }
    for(const [,i] of shirtHem){
      const push=hemOffset[i];if(push<=0)continue;
      pos.setXYZ(i,pos.getX(i)+push*hemDir[3*i],pos.getY(i)+push*hemDir[3*i+1],pos.getZ(i)+push*hemDir[3*i+2]);
    }
  }
  return time=>{
    const f=THREE.MathUtils.clamp(time/m.interval,0,m.samples-1);
    if(f===prev)return;
    prev=f;
    const i=Math.floor(f),j=Math.min(i+1,m.samples-1),a=f-i;
    root.updateWorldMatrix(true,false);inv.copy(root.matrixWorld).invert();
    if(performer){
      rig.bones.neck_01.getWorldPosition(chestOrigin);
      rig.bones.spine_05.getWorldQuaternion(chestQ).multiply(restChestInv);
      if(restored)fitCollarOnNeck();
      if(!restored&&surfaces.neck){
        surfaces.neck.updateWorldMatrix(true,false);
        chestBasis.makeRotationFromQuaternion(chestQ).setPosition(chestOrigin);
        chestBasisInv.copy(chestBasis).invert();
        toChest.multiplyMatrices(chestBasisInv,surfaces.neck.matrixWorld);
        fromChest.copy(toChest).invert();
      }
    }
    for(let n=0;n<m.vertices;n++){
      const k=n*3;v.set((data[i*stride+k]*(1-a)+data[j*stride+k]*a)*.001,
        (data[i*stride+k+1]*(1-a)+data[j*stride+k+1]*a)*.001,
        (data[i*stride+k+2]*(1-a)+data[j*stride+k+2]*a)*.001);
      if(performer) v.lerp(warped.copy(v).applyMatrix4(performer.jerseyChestDelta),
        THREE.MathUtils.smoothstep(m.rest[n][1],1.09,1.49));
      v.applyMatrix4(inv);
      pos.setXYZ(n,v.x,v.y,v.z);
    }
    // Match collar and sleeve contact to the live skin, including changes
    // caused by frame timing. The baked simulation still owns the loose cloth.
    for(const f of fit){
      const skin=surfaces[f.mesh];if(!skin)continue;
      skin.updateMatrixWorld(true);skin.skeleton.update();
      rig.bones[f.key].getWorldQuaternion(rotation).multiply(f.invRest);
      f.rows.forEach((r,i)=>{
        const dst=f.samples[i];
        if(performer&&f.mesh==='neck'){
          dst.copy(fittedRing[i]).applyQuaternion(chestQ).add(chestOrigin).applyMatrix4(inv);
          return;
        }
        if(!r.tri){dst.fromBufferAttribute(pos,r.i);return;}
        dst.set(0,0,0);
        for(let k=0;k<3;k++){
          skin.getVertexPosition(r.tri[k],sample).applyMatrix4(skin.matrixWorld);
          dst.addScaledVector(sample,r.weights[k]);
        }
        dst.addScaledVector(radial.fromArray(r.dir).applyQuaternion(rotation),f.margin).applyMatrix4(inv);
      });
      f.rows.forEach((r,i)=>{
        const dst=f.deltas[i],len=f.rows.length;
        dst.copy(f.samples[i]).multiplyScalar(.76)
          .addScaledVector(f.samples[(i+len-1)%len],.12)
          .addScaledVector(f.samples[(i+1)%len],.12)
          .sub(v0.fromBufferAttribute(pos,r.i));
      });
      for(const [i,k,w] of f.zone){
        v0.fromBufferAttribute(pos,i).addScaledVector(f.deltas[k],w);
        pos.setXYZ(i,v0.x,v0.y,v0.z);
      }
      f.rows.forEach((r,i)=>{
        if(performer&&f.mesh==='neck'){
          const tuck=restored?.987:.97;
          v0.set(fittedRing[i].x*tuck,fittedRing[i].y-(restored?.0045:.007),.004+(fittedRing[i].z-.004)*tuck)
            .applyQuaternion(chestQ).add(chestOrigin).applyMatrix4(inv);
        }else v0.fromBufferAttribute(pos,r.inner).add(f.deltas[i]);
        pos.setXYZ(r.inner,v0.x,v0.y,v0.z);
      });
    }
    if(shellPush)for(const d of shellPush)d.set(0,0,0);
    const arm=surfaces.arm;
    if(arm){
      arm.updateMatrixWorld(true);arm.skeleton.update();
      for(const g of guards){
        const measured=g.mesh==='neck'?surfaces.neck:arm;
        rig.bones[g.key].getWorldQuaternion(rotation).multiply(g.inverse);
        for(const r of g.rows){
          c0.set(0,0,0);
          for(let k=0;k<3;k++){
            measured.getVertexPosition(r.tri[k],sample).applyMatrix4(measured.matrixWorld);
            c0.addScaledVector(sample,r.weights[k]);
          }
          rr.fromArray(r.dir).applyQuaternion(rotation);
          c1.fromBufferAttribute(pos,r.i).applyMatrix4(root.matrixWorld);
          const clearance=c1.clone().sub(c0).dot(rr);
          const minimum=g.margin??.004;
          if(clearance>=minimum)continue;
          if(restored&&g.margin){
            const rim=THREE.MathUtils.smoothstep(m.bands[r.i][0],.014,.055);
            const max=r.dir[1]>.5?.022:.025;
            v0.copy(c1).addScaledVector(rr,Math.min(max,minimum-clearance)*rim).applyMatrix4(inv);
            v0.sub(v.fromBufferAttribute(pos,r.i));
            shellPush[r.i].addScaledVector(v0,.75).clampLength(0,.026);
          }else{
            c1.addScaledVector(rr,minimum-clearance).applyMatrix4(inv);
            pos.setXYZ(r.i,c1.x,c1.y,c1.z);
          }
        }
      }
    }
    if(upperAdj){
      for(let j=0;j<4;j++){
        for(let i=0;i<m.vertices;i++){
          const allowed=THREE.MathUtils.smoothstep(m.bands[i][0],.012,.037)*
                        THREE.MathUtils.smoothstep(m.bands[i][1],.010,.041);
          const out=shellWork[i].set(0,0,0),near=upperAdj[i];
          if(!near.size||allowed===0)continue;
          for(const k of near)out.add(shellPush[k]);
          out.multiplyScalar(.66/near.size).addScaledVector(shellPush[i],.34).multiplyScalar(allowed);
        }
        [shellPush,shellWork]=[shellWork,shellPush];
      }
      for(let i=0;i<m.vertices;i++)if(shellPush[i].lengthSq()>1e-10){
        v0.fromBufferAttribute(pos,i).add(shellPush[i]);pos.setXYZ(i,v0.x,v0.y,v0.z);
      }
    }
    if (collarSource) {
      // Let the yoke settle onto the upper torso. Only correct the cloth
      // between the sewn opening and the shoulder: the rim, sleeves and
      // loose panels keep their own shapes.
      for(let i=0;i<m.vertices;i++){
        const d=m.bands[i][0];
        if(d<.006||d>.069||Math.abs(m.rest[i][0])>.17)continue;
        v0.fromBufferAttribute(pos,i).applyMatrix4(root.matrixWorld).sub(chestOrigin).applyQuaternion(collarInverse);
        const x=v0.x,z=v0.z;
        let highest=-Infinity;
        for(const {tri,vertices:v} of collarSource)for(let k=0;k<tri.length;k+=3){
          const a=3*tri[k],b=3*tri[k+1],c=3*tri[k+2];
          if (x<Math.min(v[a],v[b],v[c])||x>Math.max(v[a],v[b],v[c])||z<Math.min(v[a+2],v[b+2],v[c+2])||z>Math.max(v[a+2],v[b+2],v[c+2]))continue;
          const bx=v[b]-v[a],bz=v[b+2]-v[a+2],cx=v[c]-v[a],cz=v[c+2]-v[a+2];
          const dx=x-v[a],dz=z-v[a+2],det=bx*cz-bz*cx;
          if(Math.abs(det)<1e-8)continue;
          const u=(dx*cz-dz*cx)/det,w=(bx*dz-bz*dx)/det;
          if(u<0||w<0||u+w>1)continue;
          const y=v[a+1]+u*(v[b+1]-v[a+1])+w*(v[c+1]-v[a+1]);
          if (y<v0.y+.025 && y>v0.y-.057)highest=Math.max(y,highest);
        }
        if(!Number.isFinite(highest))continue;
        const w=THREE.MathUtils.smoothstep(d,.006,.026)*(1-THREE.MathUtils.smoothstep(d,.048,.069));
        const f=THREE.MathUtils.clamp((highest+.010-v0.y)*.71,-.018,.017)*w;
        v0.y+=f;
        v0.applyQuaternion(chestQ).add(chestOrigin).applyMatrix4(inv);
        pos.setXYZ(i,v0.x,v0.y,v0.z);
      }
    }
    fitWaist();
    pos.needsUpdate=true;g.computeVertexNormals();
  };
}

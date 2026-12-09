import * as THREE from 'three';
export async function loadRecutChino({ useDefault = false } = {}) {
  const q = new URLSearchParams(location.search);
  if (!useDefault && q.get('cut') !== 'straight' && (q.has('cut') || (q.has('top') && q.get('top') !== 'unreal'))) return null;
  try {
    const [json,bin] = await Promise.all(['recut-chino.json','recut-chino.i16'].map(f=>fetch('./garments/'+f)));
    if (!json.ok || !bin.ok) return null;
    const meta=await json.json(), data=new Int16Array(await bin.arrayBuffer());
    if (data.length !== meta.vertices*meta.samples*3) return null;
    return {meta,data};
  } catch {return null;}
}
export function attachRecutChino(root, rig, cache, dress) {
  let old;
  root.traverse(o=>{if(o.isSkinnedMesh && rig.gltfName(o)==='Garment_Trousers')old=o;});
  if (!old) return null;
  old.visible=false;
  // The skin under the waistband is not part of the visible costume.
  // Leave the hands, arms and upper body intact.
  root.traverse((skin)=>{
    if(!skin.isSkinnedMesh || !skin.material.name.startsWith('MI_Body_Baked') || skin.userData.recutCoverage)return;
    const g=skin.geometry.clone(),p=g.attributes.position,cut=new Float32Array(p.count);
    for(let i=0;i<p.count;i++)cut[i]=Math.max(p.getY(i)-.926,Math.abs(p.getX(i))-.245);
    g.setAttribute('chinoCoverage',new THREE.BufferAttribute(cut,1));
    skin.geometry=g;
    skin.userData.recutCoverage=true;
    const mat=skin.material.clone(), hook=skin.material.onBeforeCompile;
    mat.onBeforeCompile=(sh,...args)=>{
      hook.call(skin.material,sh,...args);
      sh.vertexShader='attribute float chinoCoverage; varying float vChinoCoverage;\n'+sh.vertexShader
       .replace('#include <begin_vertex>','#include <begin_vertex>\nvChinoCoverage=chinoCoverage;');
      sh.fragmentShader='varying float vChinoCoverage;\n'+sh.fragmentShader
       .replace('#include <alphatest_fragment>','#include <alphatest_fragment>\nif(vChinoCoverage<0.0)discard;');
    };
    mat.customProgramCacheKey=()=> 'recut-body-coverage';
    skin.material=mat;
  });
  const {meta:m,data}=cache, stride=3*m.vertices;
  const g=new THREE.BufferGeometry();
  const pos=new THREE.BufferAttribute(new Float32Array(stride),3);
  pos.setUsage(THREE.DynamicDrawUsage);
  g.setAttribute('position',pos);
  g.setAttribute('uv',new THREE.BufferAttribute(new Float32Array(m.uv.flat()),2));
  g.setIndex(m.indices);
  g.setAttribute('patternRest',new THREE.BufferAttribute(new Float32Array(m.rest.flat()),3));
  g.setAttribute('panelSide',new THREE.BufferAttribute(new Float32Array(m.uv.map(([u])=>Math.sin(u*2*Math.PI/.45))),1));
  g.addGroup(0,m.startHemIndex,0);
  g.addGroup(m.startHemIndex,m.indices.length-m.startHemIndex,1);
  const weave=dress.weave.trousers.nrm.clone();
  weave.repeat.set(3.2,3.8);
  const outer=new THREE.MeshStandardMaterial({color:new THREE.Color().setRGB(.45,.388,.303), roughness:.94, normalMap:weave, side:THREE.DoubleSide});
  outer.normalScale.set(.46,.46);
  outer.onBeforeCompile=sh=>{
    sh.vertexShader='attribute vec3 patternRest; attribute float panelSide; varying vec3 vPattern; varying float vPanelSide;\n'+sh.vertexShader
      .replace('#include <begin_vertex>','#include <begin_vertex>\nvPattern=patternRest; vPanelSide=panelSide;');
    sh.fragmentShader='varying vec3 vPattern; varying float vPanelSide;\n'+sh.fragmentShader
      .replace('#include <color_fragment>','#include <color_fragment>\n'+`
        float a=abs(vPattern.x);
        float y=vPattern.y;
        float z=vPattern.z;
        float seam=(1.0-smoothstep(.013,.052,abs(vPanelSide))) *
          smoothstep(.074,.10,y) * (1.0-smoothstep(.88,.94,y));
        float hem=(1.0-smoothstep(.0012,.0038,abs(y-.079)));
        float slash=(1.0-smoothstep(.0015,.0044,abs(a-(.154+.17*(y-.90))))) *
          smoothstep(.872,.891,y)*(1.0-smoothstep(.982,1.005,y))*smoothstep(.038,.074,z);
        float fly=(1.0-smoothstep(.0008,.0032,abs(vPattern.x-.018))) *
          smoothstep(.794,.836,y)*(1.0-smoothstep(.982,1.01,y))*smoothstep(.089,.122,z);
        float cotton=0.024*sin(vPattern.x*55.0+vPattern.z*48.0+y*9.0);
        diffuseColor.rgb *= 1.0-.105*seam-.071*hem-.21*slash-.11*fly+cotton;
      `);
  };
  outer.customProgramCacheKey=()=> 'straight-cut-chino';
  const inner=outer.clone();
  inner.color.multiplyScalar(.90);
  const o=new THREE.Mesh(g,[outer,inner]);
  o.name='Recut_Chino';o.userData.sim=m.sim;
  o.castShadow=o.receiveShadow=true;o.frustumCulled=false;
  root.add(o);
  const inv=new THREE.Matrix4(),v=new THREE.Vector3(),q=new THREE.Vector3(),r=new THREE.Vector3(),h=new THREE.Vector3();
  const pattern=g.attributes.patternRest,ss=THREE.MathUtils.smoothstep;
  let prev=-1;
  return (time, performer, force=false) => {
    const f=THREE.MathUtils.clamp(time/m.interval,0,m.samples-1);
    const adjust=performer?.gaitEnabled&&time<performer.segs[0].len;
    if(f===prev&&!adjust&&!force)return;
    prev=f;
    const i=Math.floor(f),j=Math.min(i+1,m.samples-1),a=f-i;
    root.updateWorldMatrix(true,false);
    inv.copy(root.matrixWorld).invert();
    for(let n=0;n<m.vertices;n++) {
      const k=n*3;v.set((data[i*stride+k]*(1-a)+data[j*stride+k]*a)*.001,
        (data[i*stride+k+1]*(1-a)+data[j*stride+k+1]*a)*.001,
        (data[i*stride+k+2]*(1-a)+data[j*stride+k+2]*a)*.001);
      if(adjust){
        const m=performer.gaitCloth,y=pattern.getY(n),x=pattern.getX(n);
        const leg=(s,out)=>{
          const calf=1-ss(y,.43,.54), foot=(1-ss(y,.075,.19))*.35;
          out.copy(v).applyMatrix4(m['thigh_'+s]);
          out.lerp(h.copy(v).applyMatrix4(m['calf_'+s]),calf);
          return out.lerp(h.copy(v).applyMatrix4(m['foot_'+s]),foot);
        };
        leg('r',q);leg('l',r);
        q.lerp(r,ss(x,-.027,.027));
        q.lerp(h.copy(v).applyMatrix4(m.pelvis),ss(y,.72,.92));
        v.copy(q);
      }
      v.applyMatrix4(inv);
      pos.setXYZ(n,v.x,v.y,v.z);
    }
    pos.needsUpdate=true;
    g.computeVertexNormals();
  };
}

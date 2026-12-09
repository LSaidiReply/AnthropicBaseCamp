import * as THREE from 'three';

export async function loadTrouserCache(base = './garments/') {
  if (new URLSearchParams(location.search).get('cloth') === 'off') return null;
  try {
    const [meta, raw] = await Promise.all(['trouser-deltas.json','trouser-deltas.i16'].map(name=>fetch(base+name)));
    if (!meta.ok || !raw.ok) return null;
    const m=await meta.json(), values=new Int16Array(await raw.arrayBuffer());
    if (m.samples<2 || values.length!==m.samples*m.vertices*3) return null;
    return {m,values};
  } catch { return null; }
}

export function attachTrouserCache(root, rig, cache) {
  let original;
  root.traverse(o=>{if(o.isSkinnedMesh && rig.gltfName(o)==='Garment_Trousers') original=o;});
  if (!original || original.geometry.attributes.position.count !== cache.m.vertices) return null;
  const g=original.geometry.clone();
  g.morphAttributes={};
  g.deleteAttribute('skinIndex');
  g.deleteAttribute('skinWeight');
  g.deleteAttribute('tangent');
  const mesh=new THREE.Mesh(g,original.material);
  mesh.name='Blender_Simulated_Trousers';
  mesh.castShadow=mesh.receiveShadow=true;
  mesh.frustumCulled=false;
  original.parent.add(mesh);
  original.visible=false;
  original.morphTargetInfluences?.fill(0);
  const position=g.attributes.position, v=new THREE.Vector3(), local=new THREE.Matrix4();
  const {m,values}=cache, stride=3*m.vertices;
  let previousT=NaN;
  return (time) => {
    if (previousT===time) return;
    previousT=time;
    const q=THREE.MathUtils.clamp((time-m.first)/m.interval,0,m.samples-1);
    const i=Math.floor(q),j=Math.min(i+1,m.samples-1),t=q-i;
    original.updateWorldMatrix(true,false);
    original.skeleton.update();
    mesh.parent.updateWorldMatrix(true,false);
    local.copy(mesh.parent.matrixWorld).invert();
    for(let k=0;k<m.vertices;k++) {
      const o=3*k;
      original.getVertexPosition(k,v).applyMatrix4(original.matrixWorld);
      v.x+=(values[i*stride+o]*(1-t)+values[j*stride+o]*t)*0.001;
      v.y+=(values[i*stride+o+1]*(1-t)+values[j*stride+o+1]*t)*0.001;
      v.z+=(values[i*stride+o+2]*(1-t)+values[j*stride+o+2]*t)*0.001;
      v.applyMatrix4(local);
      position.setXYZ(k,v.x,v.y,v.z);
    }
    position.needsUpdate=true;
    g.computeVertexNormals();
  };
}

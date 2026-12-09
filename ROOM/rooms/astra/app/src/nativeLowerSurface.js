import * as THREE from 'three';
const V=THREE.Vector3;
const zero=()=>new V();

// Pattern points are attached to a triangle of the actual Unreal skin in bind
// pose. During animation we skin only the required native vertices (including
// UE extra influences), then recreate each tangent frame from their geometry.
export function bindLowerSurface(body, pattern) {
 const gp=body.geometry.getAttribute('position'), ix=body.geometry.index;
 if(!ix)throw Error('Astra body surface has no triangles');
 body.updateWorldMatrix(true,false);
 const bindWorld=body.matrixWorld.clone(), rest=[],adj=[], cells=new Map(), h=.045;
 const key=(x,y,z)=>x+','+y+','+z;
 for(let i=0;i<gp.count;i++){
  const p=new V().fromBufferAttribute(gp,i).applyMatrix4(bindWorld);
  rest.push(p);adj.push([]);
  if(p.y<.03||p.y>1.17||Math.abs(p.x)>.37)continue;
  const k=key(Math.floor(p.x/h),Math.floor(p.y/h),Math.floor(p.z/h));
  if(!cells.has(k))cells.set(k,[]);cells.get(k).push(i);
 }
 for(let i=0;i<ix.count;i+=3)for(let k=0;k<3;k++)adj[ix.getX(i+k)].push(i);
 const tri=new THREE.Triangle(), tmp=zero(), uvw=zero(), diff=zero(), bindings=[], required=new Set();
 const unique=new Map();
 function patch(i){
  if(unique.has(i))return unique.get(i);
  const a=ix.getX(i),b=ix.getX(i+1),c=ix.getX(i+2);
  const u=rest[b].clone().sub(rest[a]).normalize();
  const n=rest[b].clone().sub(rest[a]).cross(rest[c].clone().sub(rest[a])).normalize();
  const v=n.clone().cross(u);
  const out={a,b,c,u,v,n,du:zero(),dv:zero(),dn:zero()};unique.set(i,out);
  required.add(a);required.add(b);required.add(c);return out;
 }
 for(const v of pattern){
  const pt=new V(...v),cx=Math.floor(pt.x/h),cy=Math.floor(pt.y/h),cz=Math.floor(pt.z/h);
  const hits=[];
  for(let dx=-2;dx<=2;dx++)for(let dy=-2;dy<=2;dy++)for(let dz=-2;dz<=2;dz++){
   for(const id of cells.get(key(cx+dx,cy+dy,cz+dz))??[]){
    const d=rest[id].distanceToSquared(pt);
    if(hits.length<6||d<hits.at(-1)[0]){hits.push([d,id]);hits.sort((a,b)=>a[0]-b[0]);if(hits.length>6)hits.pop();}
   }
  }
  let best=-1,min=Infinity;
  for(const [_,id] of hits)for(const i of adj[id]){
   if(best===i)continue;
   tri.set(rest[ix.getX(i)],rest[ix.getX(i+1)],rest[ix.getX(i+2)]);
   if(tri.getArea()<1e-10)continue;
   const d=tri.closestPointToPoint(pt,tmp).distanceToSquared(pt);
   if(d<min){min=d;best=i;}
  }
  if(best<0)throw Error('Native body coverage missing around chino vertex '+bindings.length);
  const t=patch(best);
  tri.set(rest[t.a],rest[t.b],rest[t.c]);
  tri.closestPointToPoint(pt,tmp);tri.getBarycoord(tmp,uvw);diff.copy(pt).sub(tmp);
  bindings.push({t,x:uvw.x,y:uvw.y,z:uvw.z,u:diff.dot(t.u),v:diff.dot(t.v),n:diff.dot(t.n),
   d:Math.sqrt(min),y0:pt.y});
 }
 const posed=new Map([...required].map(i=>[i,zero()]));
 const anchor=zero(),world=zero(),local=zero(), offset=zero();
 const inv=new THREE.Matrix4();
 let smoothData=null;
 function connectivity(g){
  const keyOf=new Map(),group=[],members=[],links=[];
  for(let i=0;i<bindings.length;i++){
    const k=pattern[i].map(x=>Math.round(x*100000)).join(',');
    let n=keyOf.get(k);
    if(n===undefined){n=members.length;keyOf.set(k,n);members.push([]);links.push(new Set());}
    group[i]=n;members[n].push(i);
  }
  for(let i=0;i<g.index.count;i+=3){
    const tri=[0,1,2].map(j=>group[g.index.getX(i+j)]);
    for(let k=0;k<3;k++){
      const a=tri[k],b=tri[(k+1)%3];if(a!==b){links[a].add(b);links[b].add(a);}
    }
  }
  return {group,members,links:links.map(x=>[...x]),a:new Float32Array(members.length*3),b:new Float32Array(members.length*3)};
 }
 const stats={bodyVertices:gp.count,bodySurfaceSamples:posed.size,patches:unique.size,garmentVertices:bindings.length,adjusted:0,maxCorrection:0, minClearance:0};
 return {stats,apply(mesh,fit=0,baseMesh=null) {
  body.updateWorldMatrix(true,false);mesh.updateWorldMatrix(true,false);
  inv.copy(mesh.matrixWorld).invert();
  for(const [i,p] of posed)body.getVertexPosition(i,p).applyMatrix4(body.matrixWorld);
  for(const t of unique.values()){
   const a=posed.get(t.a),b=posed.get(t.b),c=posed.get(t.c);
   t.du.copy(b).sub(a).normalize();t.dn.copy(b).sub(a).cross(offset.copy(c).sub(a)).normalize();
   if(t.dn.lengthSq()<.5){t.dn.copy(t.n);t.du.copy(t.u);}
   t.dv.crossVectors(t.dn,t.du);
  }
  const pos=mesh.geometry.attributes.position;
  if(!smoothData)smoothData=connectivity(mesh.geometry);
  const {group,members,links,a,b}=smoothData;
  a.fill(0);
  if(baseMesh)baseMesh.updateWorldMatrix(true,false);
  const base=zero(),skinned=zero(),delta=zero();
  stats.adjusted=0;stats.maxCorrection=0;stats.minClearance=Infinity;
  for(let i=0;i<bindings.length;i++){
   const k=bindings[i],t=k.t;
   anchor.copy(posed.get(t.a)).multiplyScalar(k.x).addScaledVector(posed.get(t.b),k.y).addScaledVector(posed.get(t.c),k.z);
   base.fromBufferAttribute(pos,i).applyMatrix4(mesh.matrixWorld);
   if(baseMesh&&fit>0){
    baseMesh.getVertexPosition(i,skinned).applyMatrix4(baseMesh.matrixWorld);
    base.lerp(skinned,fit);
   }
   world.copy(base);
   if(fit>0){
    local.copy(anchor).addScaledVector(t.du,k.u).addScaledVector(t.dv,k.v).addScaledVector(t.dn,k.n);
    delta.copy(local).sub(base);
    // Two thighs meet at the crotch; a closest triangle there is not a
    // stable direct skin-wrap on its own. Preserve fabric allowance and
    // damp isolated patch changes while retaining the native knee contour.
    const crotch=THREE.MathUtils.smoothstep(k.y0,.65,.76)*(1-THREE.MathUtils.smoothstep(k.y0,.86,.97))*
      (1-THREE.MathUtils.smoothstep(Math.abs(pattern[i][0]),.043,.105));
    delta.clampLength(0,THREE.MathUtils.lerp(.056,.013,crotch));
    world.addScaledVector(delta,fit*THREE.MathUtils.lerp(.81,.26,crotch));
   }
   if(k.y0>.106&&k.y0<1.035&&k.d<.08){
    offset.copy(world).sub(anchor);
    const sd=offset.dot(t.dn),tangent=Math.max(0,offset.lengthSq()-sd*sd);
    // Keep the drape/cache where it clears the skin. Correct only local
    // intrusions at the actual knee/calf/buttock, not a rigid bone capsule.
    if(tangent<.055**2&&sd>-.075){
     const need=Math.min(.034,Math.max(0,.0045-sd))*THREE.MathUtils.smoothstep(sd,-.073,-.049);
     const smoothFit=fit*(1-THREE.MathUtils.smoothstep(k.y0,.64,.76)*
       (1-THREE.MathUtils.smoothstep(k.y0,.87,.94))*(1-THREE.MathUtils.smoothstep(Math.abs(pattern[i][0]),.045,.108))*.82);
     stats.minClearance=Math.min(stats.minClearance,sd+need);
     if(need>1e-5){world.addScaledVector(t.dn,need*(1-fit+smoothFit));stats.adjusted++;stats.maxCorrection=Math.max(stats.maxCorrection,need);}
    }
   }
   local.copy(base).applyMatrix4(inv);pos.setXYZ(i,local.x,local.y,local.z);
   delta.copy(world).applyMatrix4(inv).sub(local);
   const id=group[i],scale=1/members[id].length;
   a[3*id]+=delta.x*scale;a[3*id+1]+=delta.y*scale;a[3*id+2]+=delta.z*scale;
  }
  // Relax the displacement over the welded cloth topology, not the
  // silhouette itself. In particular, keep the pattern seams coincident.
  for(let pass=0;pass<4;pass++){
   const from=pass%2?b:a,to=pass%2?a:b;
   for(let i=0;i<links.length;i++)for(let k=0;k<3;k++){
    const j=i*3+k,ring=links[i];
    let x=0;for(const m of ring)x+=from[m*3+k];
    to[j]=ring.length?.52*from[j]+.48*x/ring.length:from[j];
   }
  }
  for(let i=0;i<bindings.length;i++){
   const j=group[i]*3;
   pos.setXYZ(i,pos.getX(i)+a[j],pos.getY(i)+a[j+1],pos.getZ(i)+a[j+2]);
  }
  pos.needsUpdate=true;mesh.geometry.computeVertexNormals();
 }};
}

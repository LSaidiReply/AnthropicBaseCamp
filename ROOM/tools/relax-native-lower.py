from pathlib import Path
src=Path(__file__).parent/'rooms/astra/app/src'
p=src/'nativeLowerSurface.js';s=p.read_text()
s=s.replace(" const pos=mesh.geometry.attributes.position;", " const pos=mesh.geometry.attributes.position;")
s=s.replace(" const stats={",''' let smoothData=null;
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
 const stats={''')
s=s.replace("return {stats,apply(mesh,fit=0)", "return {stats,apply(mesh,fit=0,baseMesh=null)")
s=s.replace("  const pos=mesh.geometry.attributes.position;",'''  const pos=mesh.geometry.attributes.position;
  if(!smoothData)smoothData=connectivity(mesh.geometry);
  const {group,members,links,a,b}=smoothData;
  a.fill(0);
  if(baseMesh)baseMesh.updateWorldMatrix(true,false);
  const base=zero(),skinned=zero(),delta=zero();''')
start=s.index('   if(fit>.999)')
end=s.index('   if(k.y0>.106',start)
s=s[:start]+'''   base.fromBufferAttribute(pos,i).applyMatrix4(mesh.matrixWorld);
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
''' +s[end:]
s=s.replace("     const need=Math.min(.028,Math.max(0,.0045-sd));","""     const need=Math.min(.034,Math.max(0,.0045-sd))*THREE.MathUtils.smoothstep(sd,-.073,-.049);
     const smoothFit=fit*(1-THREE.MathUtils.smoothstep(k.y0,.64,.76)*
       (1-THREE.MathUtils.smoothstep(k.y0,.87,.94))*(1-THREE.MathUtils.smoothstep(Math.abs(pattern[i][0]),.045,.108))*.82);""")
s=s.replace('if(need>1e-5){world.addScaledVector(t.dn,need);stats.adjusted++;stats.maxCorrection=Math.max(stats.maxCorrection,need);}',"if(need>1e-5){world.addScaledVector(t.dn,need*(1-fit+smoothFit));stats.adjusted++;stats.maxCorrection=Math.max(stats.maxCorrection,need);}")
s=s.replace('   local.copy(world).applyMatrix4(inv);pos.setXYZ(i,local.x,local.y,local.z);', '''   local.copy(base).applyMatrix4(inv);pos.setXYZ(i,local.x,local.y,local.z);
   delta.copy(world).applyMatrix4(inv).sub(local);
   const id=group[i],scale=1/members[id].length;
   a[3*id]+=delta.x*scale;a[3*id+1]+=delta.y*scale;a[3*id+2]+=delta.z*scale;''')
s=s.replace('  pos.needsUpdate=true;mesh.geometry.computeVertexNormals();', '''  // Relax the displacement over the welded cloth topology, not the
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
  pos.needsUpdate=true;mesh.geometry.computeVertexNormals();''')
p.write_text(s)
p=src/'RoomIgnis.jsx';s=p.read_text(encoding='utf-8')
s=s.replace("import { makeHands,adapter }","import { makeHands,adapter,fittedWalkingChino }")
s=s.replace("   const pantsMesh=legacy.scene","   const introGuide=cinematic?fittedWalkingChino(legacy.scene,look.body,rig,chino.meta):null;\n   if(introGuide)introGuide.visible=false;\n   const pantsMesh=legacy.scene")
s=s.replace("    if(fit<.999)pants(0,performer,true);\n    nativeLower.apply(pantsMesh,fit);","    pants(0,performer,true);\n    nativeLower.apply(pantsMesh,fit,introGuide);")
p.write_text(s,encoding='utf-8')
p=src/'AstraCamera.jsx';s=p.read_text()
s=s.replace("p('hand_l'),p('hand_r')];",'''p('hand_l'),p('hand_r')];
  for(const side of ['l','r']){
   const ball=p('ball_'+side),ankle=side==='l'?left:right;
   const f=ball.clone().sub(ankle).setY(0).normalize(),r=new V(f.z,0,-f.x);
   const toe=ball.clone().addScaledVector(f,.095).addScaledVector(up,-.075);
   points.push(toe.clone().addScaledVector(r,.054),toe.clone().addScaledVector(r,-.054));
   points.push(ankle.clone().addScaledVector(f,-.09).addScaledVector(up,-.115));
  }''')
p.write_text(s)
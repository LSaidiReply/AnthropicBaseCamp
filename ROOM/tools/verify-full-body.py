import functools, http.server, threading, json,sys
from pathlib import Path
from playwright.sync_api import sync_playwright
r=Path(__file__).resolve().parent
version=sys.argv[1] if len(sys.argv)>1 else 'nouveau'
mode=sys.argv[2] if len(sys.argv)>2 else 'baskets'
output=r/'captures-performance'
output.mkdir(exist_ok=True)
handler=functools.partial(http.server.SimpleHTTPRequestHandler,directory=(r.parent/'astra-revision' if version=='ancien' else r)/'docs')
server=http.server.ThreadingHTTPServer(('127.0.0.1',0),handler)
threading.Thread(target=server.serve_forever,daemon=True).start()
try:
 with sync_playwright() as pw:
  b=pw.chromium.launch(executable_path=r'C:\Program Files\Google\Chrome\Application\chrome.exe',headless=True,args=['--enable-unsafe-swiftshader','--disable-background-networking','--disable-crash-reporter'])
  page=b.new_page(viewport={'width':1280,'height':720})
  errors=[]
  page.on('pageerror',lambda e:errors.append(str(e)))
  page.on('console',lambda m:errors.append(m.text[:900]) if m.type=='error' and '404' not in m.text else None)
  url=f'http://127.0.0.1:{server.server_port}/rooms/astra/?t=3&still&cut=straight&cloth=off'+('&top=jersey' if version.startswith('jersey') else '')
  if '--soft' in sys.argv:url+='&fabric=soft'
  if '--tailored' in sys.argv:url+='&fabric=tailored'
  page.goto(url,wait_until='domcontentloaded',timeout=120000)
  page.wait_for_function('window.astra?.performer && document.querySelector(".ui span").textContent !== "loading"',timeout=120000)

  page.set_default_timeout(120000)
  result=page.evaluate('''async()=>{
    const a=window.astra,{THREE,rig,performer,physics}=a;
    const G=await (await fetch('./garments/'+(new URLSearchParams(location.search).get('fabric')==='tailored'?'jersey-tailored':'jersey-restored')+'.json')).json();
    const skins={};
    a.scene.traverse(o=>{
      if(!o.isSkinnedMesh)return;
      if(o.material.name.startsWith('MI_Face_Skin_Baked'))skins.neck=o;
      if(o.material.name.startsWith('MI_Body_Baked'))skins.arm=o;
    });
    const restoration=a.restoredBody;
    if(restoration?.body.geometry.attributes.position.count!==32334)throw new Error('Expected the entire Unreal body');
    if(restoration.seam.length!==96)throw new Error('Missing duplicates at the 92-point neckline loop');
    const seam={max:0,count:0},sv=new THREE.Vector3(),fv=new THREE.Vector3();
    const coverage=G.clear.filter(x=>x.key.startsWith('spine')).reduce((n,x)=>n+x.rows.length,0);
    if(coverage<1000)throw new Error('T-shirt is not fitted to restored torso');
    const tee=a.scene.getObjectByName('Recut_Jersey');
    if(!tee?.userData.sim||!tee?.userData.fullBodyFit||!a.fitJerseyAtCurrentPose||!skins.neck||!skins.arm)throw new Error('Testing wrong wardrobe variant');
    const v=new THREE.Vector3(),skinPt=new THREE.Vector3(),clothPt=new THREE.Vector3(),
      radial=new THREE.Vector3(),rot=new THREE.Quaternion();
    const results=G.fit.map(g=>({section:g.key,min:Infinity,bad:0,count:0,missing:g.rows.filter(r=>!r.tri).length}));
    const crew={minDepth:Infinity,maxDepth:0,section:'crew-neck',min:Infinity,max:0,bad:0,count:0,missing:0};
    const collar=G.fit[0].rows, chestInv=new THREE.Quaternion(),origin=new THREE.Vector3();
    const points=[0,16,32,48].map(()=>new THREE.Vector3());
    a.manualPhysics=true;performer.restart(0);
    for(let i=0;i<263;i++){
      performer.update(i?1/30:0);physics.step(i?1/30:0,performer.seatedness(performer.time));rig.finish(performer.time);
      a.fitJerseyAtCurrentPose();tee.updateMatrixWorld(true);
      for(const [bi,fi] of restoration.seam){
        restoration.body.getVertexPosition(bi,sv).applyMatrix4(restoration.body.matrixWorld);
        restoration.face.getVertexPosition(fi,fv).applyMatrix4(restoration.face.matrixWorld);
        seam.max=Math.max(seam.max,sv.distanceTo(fv));seam.count++;
      }
      rig.bones.neck_01.getWorldPosition(origin);
      rig.bones.spine_05.getWorldQuaternion(chestInv).multiply(performer.rt.restQ.spine_05.clone().invert()).invert();
      [0,16,32,48].forEach((r,j)=>points[j].fromBufferAttribute(tee.geometry.attributes.position,collar[r].i)
        .applyMatrix4(tee.matrixWorld).sub(origin).applyQuaternion(chestInv));
      const [left,front,right,back]=points;
      const drop=(left.y+right.y)*.5-front.y;
      const depth=front.z-back.z; crew.minDepth=Math.min(crew.minDepth,depth); crew.maxDepth=Math.max(crew.maxDepth,depth);
      crew.count++;crew.min=Math.min(crew.min,drop);crew.max=Math.max(crew.max,drop);
      if(!(drop>.025&&drop<.052&&Math.abs(left.y-right.y)<.005&&depth>.135&&depth<.205&&left.x-right.x>.155))crew.bad++;
      for(const [j,g] of G.fit.entries()){
        if(g.mesh==='neck')continue;  // the crew opening is no longer the old skin-contact slice
        const rr=results[j],mesh=skins[g.mesh];mesh.skeleton.update();
        rig.bones[g.key].getWorldQuaternion(rot).multiply(new THREE.Quaternion().fromArray(g.restInv));
        for(const row of g.rows){
          if(!row.tri)continue;
          skinPt.set(0,0,0);
          for(let k=0;k<3;k++){
            mesh.getVertexPosition(row.tri[k],v).applyMatrix4(mesh.matrixWorld);
            skinPt.addScaledVector(v,row.weights[k]);
          }
          clothPt.fromBufferAttribute(tee.geometry.attributes.position,row.i).applyMatrix4(tee.matrixWorld);
          radial.fromArray(row.dir).applyQuaternion(rot);
          const margin=clothPt.sub(skinPt).dot(radial);
          rr.min=Math.min(rr.min,margin);
          rr.count++;
          if(margin<-.0015)rr.bad++;
        }
      }
    }
    if(seam.max>.0003)throw new Error('Animated neckline opened: '+seam.max);
    return {seam,coverage,checks:[crew,...results.slice(1)]};
  }''')
  print('JERSEY_263_FRAME_EDGE_CHECK',json.dumps(result),flush=True)
  if any(k['bad'] or k['missing'] for k in result['checks']):raise RuntimeError('Collar shape or sleeve contact check failed')
  if '--metrics-only' in sys.argv:
   print('WEBGL_ERRORS',json.dumps(errors),flush=True)
   if errors: raise RuntimeError(errors)
   sys.exit(0)
  cam=page.evaluate('''() => ({ p:astra.r3f().camera.position.toArray(), at:astra.r3f().controls.target.toArray(), fov:astra.r3f().camera.fov })''')
  shots=[(3.1,'marche','jersey'),(6.48,'descente','jersey'),(8.7,'assis','jersey')]
  for t,name,mode in shots:
   metrics=page.evaluate('''({t,mode,cam})=>{
    const a=window.astra, {THREE,rig,performer,physics}=a;
    const V=THREE.Vector3; a.manualPhysics=true; performer.restart(0);
    for(let i=0;i<Math.floor(t*30);i++){performer.update(1/30);physics.step(i===0?0:1/30,performer.seatedness(performer.time));}
    rig.finish(performer.time);
    const st=a.r3f(), pel=rig.bones.pelvis.getWorldPosition(new V());
    const chair=performer.chairFwd;
    if(mode==='shoe'||mode==='cloth'||mode==='jersey'){
      if(mode==='cloth'||mode==='jersey'){
        const fw=t>4.5?chair.clone():new V().subVectors(performer.screen,pel).setY(0).normalize();
        const side=new V().crossVectors(fw,new V(0,1,0)).normalize();
        const chest=rig.bones.spine_05.getWorldPosition(new V());
        const center=pel.clone().lerp(chest,.79).add(new V(0,.075,0));
        st.camera.position.copy(center).addScaledVector(side,t>4.5?1.12:-1.34).addScaledVector(fw,t>4.5?.95:.70).add(new V(0,0.22,0));
        st.controls.target.copy(center);st.camera.fov=45;
      }
      let fill=st.scene.getObjectByName('wardrobe-check-fill');
      if(!fill){fill=new THREE.HemisphereLight(0xfffaf0,0x535766,1.32);fill.name='wardrobe-check-fill';st.scene.add(fill);}
      if(mode==='shoe'){
      const l=rig.bones.foot_l.getWorldPosition(new V()),q=rig.bones.foot_r.getWorldPosition(new V());
      const center=l.lerp(q,0.5).setY(0.17);
      const forward=t>4.5?chair.clone():new V().subVectors(performer.screen,pel).setY(0).normalize();
      const side=new V().crossVectors(forward,new V(0,1,0)).normalize();
      st.camera.position.copy(center).addScaledVector(side,t>4.5?0.83:-0.83).addScaledVector(forward,0.69).add(new V(0,0.22,0));
      st.controls.target.copy(center);st.camera.fov=39;
      }
    }else if(mode==='hero'){
      st.camera.position.fromArray(cam.p);st.controls.target.fromArray(cam.at);st.camera.fov=cam.fov;
    }else{
      const fw=t>4.5?chair.clone():new V().subVectors(performer.screen,pel).setY(0).normalize();
      const side=new V().crossVectors(fw,new V(0,1,0)).normalize();
      const center=pel.clone().setY(t>4.5?0.70:0.94);
      st.camera.position.copy(center).addScaledVector(side,t>4.5?1.12:-1.34).addScaledVector(fw,t>4.5?.95:.70).add(new V(0,0.34,0));
      st.controls.target.copy(center);st.camera.fov=t>4.5?58:62;
    }
    st.camera.updateProjectionMatrix();st.controls.update();
    document.querySelector('.ui').style.visibility='hidden';
    const look=new V(0,0,1).applyQuaternion(rig.bones.head.getWorldQuaternion(new THREE.Quaternion()).multiply(performer.rt.restQ.head.clone().invert()));
    const target=performer.screen.clone().sub(rig.bones.head.getWorldPosition(new V())).normalize();
    return {t:performer.time,jersey:a.scene.getObjectByName('Recut_Jersey')?.userData.sim??null,recut:a.scene.getObjectByName('Recut_Chino')?.userData.sim??null,simulated:!!a.scene.getObjectByName('Blender_Simulated_Trousers'),pel:pel.toArray(),gazeOffsetDegrees:THREE.MathUtils.radToDeg(look.angleTo(target)),sole:['l','r'].map(s=>performer.soleLow(s).d),contacts:physics.penetration().after};
   }''',{'t':t,'mode':mode,'cam':cam})
   page.evaluate('()=>new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(resolve)))')
   page.screenshot(path=str(output/(version+'-'+mode+'-'+name+'.jpg')),type='jpeg',quality=92,timeout=90000)
   print(name,metrics,flush=True)
  print('WEBGL_ERRORS',json.dumps(errors),flush=True)
  b.close()
finally:
 server.shutdown()

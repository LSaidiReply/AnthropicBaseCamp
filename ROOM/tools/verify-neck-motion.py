import functools,http.server,threading,sys,json
from pathlib import Path
from playwright.sync_api import sync_playwright
r=Path(__file__).resolve().parent
mode=sys.argv[1] if len(sys.argv)>1 else 'apres'
class Quiet(http.server.SimpleHTTPRequestHandler):
 def log_message(self,*a): pass
server=http.server.ThreadingHTTPServer(('127.0.0.1',0),functools.partial(Quiet,directory=r/'docs'))
threading.Thread(target=server.serve_forever,daemon=True).start()
try:
 with sync_playwright() as pw:
  b=pw.chromium.launch(executable_path=r'C:\Program Files\Google\Chrome\Application\chrome.exe',headless=True,args=['--enable-unsafe-swiftshader','--disable-background-networking','--disable-crash-reporter'])
  page=b.new_page(viewport={'width':1280,'height':720})
  errors=[]
  page.on('pageerror',lambda e:errors.append(str(e)))
  page.on('console',lambda m:errors.append(m.text[:900]) if m.type=='error' and '404' not in m.text else None)
  url=f'http://127.0.0.1:{server.server_port}/rooms/astra/?t=3&still&cut=straight&top=jersey'+('&fit=previous' if mode=='avant' else '&body=trimmed' if mode=='avant-corps' else '')
  if mode.startswith('jersey-'):url+='&fabric=soft'
  if mode.startswith('patron-'):url+='&fabric=tailored'
  if mode=='proportions-avant':url+='&proportions=previous'
  page.goto(url,wait_until='domcontentloaded',timeout=120000)
  page.wait_for_function('window.astra?.performer && document.querySelector(".ui span").textContent !== "loading"',timeout=120000)
  page.evaluate('''async()=>{const a=astra;a.manualPhysics=true;a.g=(await (await fetch('./garments/jersey-restored.json')).json());}''')
  times=[(3.1,'marche',['profil','dos']),(6.4666667,'descente',['profil','trois-quarts','dos']),(7.13,'transition',['profil','dos']),(8.7,'assis',['face','profil','dos'])]
  if '--proportions' in sys.argv:times=[(3.1,'marche',['profil']),(6.4666667,'descente',['trois-quarts','dos']),(8.7,'assis',['face','profil','dos'])]
  if '--waist' in sys.argv:times=[(6.23,'flexion',['dos']),(6.4666667,'descente',['trois-quarts','dos']),(6.73,'milieu',['dos']),(7.13,'transition',['profil','dos'])]
  checks=[]
  for t,name,angles in times:
   a=page.evaluate('''({t,angles})=>{
    const a=astra,{THREE,rig,performer,physics}=a,V=THREE.Vector3;
    performer.restart(0);
    for(let i=0;i<Math.round(t*30);i++){performer.update(1/30);physics.step(i===0?0:1/30,performer.seatedness(performer.time));}
    rig.finish(performer.time);a.fitJerseyAtCurrentPose();
    const st=a.r3f(),n=rig.bones;
    const pos=name=>n[name].getWorldPosition(new V());
    const lat=pos('upperarm_l').sub(pos('upperarm_r')).setY(0).normalize();
    const fw=new V().crossVectors(lat,new V(0,1,0)).normalize();
    const center=pos('neck_01').add(new V(0,.01,0));
    if(!st.scene.getObjectByName('wardrobe-check-fill')){const fill=new THREE.HemisphereLight(0xfffaf0,0x535766,1.32);fill.name='wardrobe-check-fill';st.scene.add(fill);}
    a.take=(view,frame)=>{
      const camDir=view==='face'?fw.clone():view==='profil'?lat.clone():fw.clone().addScaledVector(lat,.95).normalize();
      const aim=center.clone();
      if(view==='dos')camDir.copy(fw).negate().addScaledVector(lat,.21).normalize();
      if(view==='chevilles'){
        aim.copy(pos('foot_l')).lerp(pos('foot_r'),.5).setY(.16);
        camDir.copy(performer.chairFwd).addScaledVector(lat,.76).normalize();
      }
      const p=frame ? new V().fromArray(frame.p) : aim.clone().addScaledVector(camDir,view==='chevilles'?.93:1.58);
      if(view==='chevilles'&&!frame)p.y+=.13;
      st.camera.position.copy(p);st.controls.target.copy(frame ? new V().fromArray(frame.at) : aim);
      st.camera.fov=34;st.camera.updateProjectionMatrix();st.controls.update();
      document.querySelector('.ui').style.visibility='hidden';
      return {p:p.toArray(),at:st.controls.target.toArray()};
    };
    const jersey=a.scene.getObjectByName('Recut_Jersey'),pants=a.scene.getObjectByName('Recut_Chino');
    if(!jersey?.userData.sim||!pants?.userData.sim)throw new Error('Wrong wardrobe variant');
    const arr=jersey.geometry.attributes.position,pantsArr=pants.geometry.attributes.position.array;
    const chestRot=n.spine_05.getWorldQuaternion(new THREE.Quaternion()).multiply(performer.rt.restQ.spine_05.clone().invert());
    const ri=chestRot.clone().invert(),ring=a.g.fit[0].rows.map(r=>new V().fromBufferAttribute(arr,r.i).applyMatrix4(jersey.matrixWorld).sub(pos('neck_01')).applyQuaternion(ri));
    const at0=ring[0],atF=ring[16],at1=ring[32],atB=ring[48];
    const angle=(a,b)=>{const d=pos(a).sub(pos(b));return THREE.MathUtils.radToDeg(Math.atan2(d.dot(fw),d.y))};
    const ray=new THREE.Raycaster(), back=performer.chairFwd.clone().negate(), inChair=[];
    const candidates=[];a.room.traverse(o=>{if(o.isMesh&&/Eames_BackCushion/.test(o.name))candidates.push(o)});
    for(const dy of [-.24,-.19,-.14,-.09]){
      const origin=pos('neck_01').add(new V(0,dy,0));
      ray.set(origin,back); const hits=ray.intersectObjects(candidates,false).slice(0,2).map(x=>[x.object.name,Math.round(1000*x.distance)]);
      const world=Array.from({length:arr.count},(_,i)=>new V().fromBufferAttribute(arr,i).applyMatrix4(jersey.matrixWorld)).filter(p=>Math.abs(p.y-origin.y)<.022&&Math.abs(p.clone().sub(origin).dot(lat))<.055);
      inChair.push([dy,hits.length?hits[0]:[],Math.round(1000*Math.max(...world.map(p=>p.sub(origin).dot(back))))]);
    }
    const hash=()=>{let h=2166136261;for(const x of pantsArr)h=Math.imul(h^Math.round(x*1e5),16777619);return h>>>0;};
    return {t:performer.time,neck:{baseLength:performer.neckLength,ratio:performer.neckRatio,headToShoulders:pos("head").distanceTo(pos("upperarm_l").lerp(pos("upperarm_r"),.5)),trunk:angle('spine_05','pelvis'),angle:angle('head','neck_01'),base:angle('neck_02','neck_01'),upper:angle('head','neck_02'),scale:n.head.getWorldScale(new V()).toArray()},collar:{frontDrop:(at0.y+at1.y)*.5-atF.y,width:at0.x-at1.x,depth:atF.z-atB.z,sides:Math.abs(at0.y-at1.y)},inChair,pantsHash:hash(),sole:['l','r'].map(x=>performer.soleLow(x).d),contacts:physics.penetration().after};
   }''',{'t':t,'angles':angles})
   checks.append(a)
   print(name,json.dumps(a),flush=True)
   for view in angles:
    f=r/'captures-performance'/f'col-cam-{name}-{view}.json'
    cam=page.evaluate('({view,frame})=>astra.take(view,frame)',{'view':view,'frame':json.loads(f.read_text()) if f.is_file() else None})
    if mode=='reference-mouvement': f.write_text(json.dumps(cam))
    page.evaluate('()=>new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(resolve)))')
    page.screenshot(path=str(r/'captures-performance'/f'col-{name}-{view}-{mode}.jpg'),type='jpeg',quality=91,timeout=90000)
    if view=='face' and '--diagnostic-jaw' in sys.argv:
     page.evaluate('()=>{const f=astra.restoredBody.face;f.receiveShadow=false;f.material.needsUpdate=true;}')
     page.evaluate('()=>new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(resolve)))')
     page.screenshot(path=str(r/'captures-performance'/f'ombre-assis-{mode}.jpg'),type='jpeg',quality=92,timeout=90000)
    if view in ('profil','dos') and not any(k in sys.argv for k in ('--waist','--dressed')):
     page.evaluate("()=>{astra.restoredBody.inspect(true);astra.scene.getObjectByName('Recut_Jersey').visible=false;}")
     page.evaluate('()=>new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(resolve)))')
     page.screenshot(path=str(r/'captures-performance'/f'nuque-{name}-{view}-{mode}.jpg'),type='jpeg',quality=92,timeout=90000)
     page.evaluate("()=>{astra.restoredBody.inspect(false);astra.scene.getObjectByName('Recut_Jersey').visible=true;}")
  (r/'captures-performance'/f'col-mesures-{mode}.json').write_text(json.dumps(checks))
  print('WEBGL_ERRORS',errors,flush=True)
  assert not errors,errors
  if mode != 'reference-mouvement':
   prev=json.loads((r/'captures-performance'/'col-mesures-reference-mouvement.json').read_text())
   print('PANTS_HASH_AT_REPLAY',[x['pantsHash'] for x in checks])
  assert all(.022 < x['collar']['frontDrop'] < .069 and x['collar']['sides']<.011 for x in checks), 'Collar lacks a stable crew-neck curve'
  if mode in ('restaure','final-raccord'):
   page.evaluate('''() => {
     const a=astra, st=a.r3f(),V=a.THREE.Vector3;
     const center=a.rig.bones.pelvis.getWorldPosition(new V()).setY(.78);
     const f=a.performer.chairFwd;
     const l=new V().crossVectors(new V(0,1,0),f).normalize();
     st.controls.target.copy(center);
     st.camera.position.copy(center).addScaledVector(f,1.50).addScaledVector(l,1.66).add(new V(0,.27,0));
     st.camera.fov=52;st.camera.updateProjectionMatrix();st.controls.update();
   }''')
   page.evaluate('()=>new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(resolve)))')
   page.screenshot(path=str(r/'captures-performance'/'Astra-modele-entier-restaure.jpg'),type='jpeg',quality=92,timeout=90000)
   frame=json.loads((r/'captures-performance'/'col-cam-assis-trois-quarts.json').read_text())
   page.evaluate('''frame=>{
     astra.take('trois-quarts',frame);
     astra.restoredBody.inspect(true);
     astra.scene.getObjectByName('Recut_Jersey').visible=false;
   }''',frame)
   page.evaluate('()=>new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(resolve)))')
   page.screenshot(path=str(r/'captures-performance'/'Astra-raccord-restaure-sans-tshirt.jpg'),type='jpeg',quality=92,timeout=90000)
  b.close()
finally:
 server.shutdown()


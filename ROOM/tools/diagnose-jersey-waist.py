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
  page.goto(url,wait_until='domcontentloaded',timeout=120000)
  page.wait_for_function('window.astra?.performer && document.querySelector(".ui span").textContent !== "loading"',timeout=120000)
  cam=page.evaluate('''() => ({ p:astra.r3f().camera.position.toArray(), at:astra.r3f().controls.target.toArray(), fov:astra.r3f().camera.fov })''')
  shots=[(8.7,'assis','jersey')]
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

   print('LAYER AT WAIST',page.evaluate('''() => {
      const a=window.astra,{THREE}=a,cam=a.r3f().camera,ray=new THREE.Raycaster();cam.updateMatrixWorld(true);
      const ok=o=>{for(let p=o;p;p=p.parent)if(!p.visible)return false;return true};
      const pts=[[648,583],[667,573],[703,559],[724,555],[735,551],[635,610],[673,600],[580,390]];
      return pts.map(([x,y])=>{
        ray.setFromCamera(new THREE.Vector2(x/640-1,1-y/360),cam);
        return [x,y,ray.intersectObjects(a.scene.children,true).filter(h=>ok(h.object)).slice(0,6).map(h=>
           [h.object.name,(h.distance).toFixed(4),h.point.toArray()])];
      });
   }'''),flush=True)
   page.screenshot(path=str(output/(version+'-'+mode+'-'+name+'.jpg')),type='jpeg',quality=92,timeout=90000)
   print(name,metrics,flush=True)
  print('WEBGL_ERRORS',json.dumps(errors),flush=True)
  b.close()
finally:
 server.shutdown()

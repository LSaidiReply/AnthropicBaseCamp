import functools, http.server, threading, json
from pathlib import Path
from playwright.sync_api import sync_playwright
r=Path(__file__).resolve().parent
output=r/'captures-performance'
output.mkdir(exist_ok=True)
handler=functools.partial(http.server.SimpleHTTPRequestHandler,directory=r/'docs')
server=http.server.ThreadingHTTPServer(('127.0.0.1',0),handler)
threading.Thread(target=server.serve_forever,daemon=True).start()
try:
 with sync_playwright() as pw:
  b=pw.chromium.launch(executable_path=r'C:\Program Files\Google\Chrome\Application\chrome.exe',headless=True,args=['--enable-unsafe-swiftshader','--disable-background-networking','--disable-crash-reporter'])
  page=b.new_page(viewport={'width':1280,'height':720})
  errors=[]
  page.on('pageerror',lambda e:errors.append(str(e)))
  page.on('console',lambda m:errors.append(m.text[:900]) if m.type=='error' and '404' not in m.text else None)
  url=f'http://127.0.0.1:{server.server_port}/rooms/astra/?t=3&still'
  page.goto(url,wait_until='domcontentloaded',timeout=120000)
  page.wait_for_function('window.astra?.performer && document.querySelector(".ui span").textContent !== "loading"',timeout=120000)
  cam=page.evaluate('''() => ({ p:astra.r3f().camera.position.toArray(), at:astra.r3f().controls.target.toArray(), fov:astra.r3f().camera.fov })''')
  for t,name,mode in [(3.1,'01-marche','side'),(6.48,'02-asseoir','side'),(8.7,'03-assis','side'),(8.7,'04-plan-large','hero')]:
   metrics=page.evaluate('''({t,mode,cam})=>{
    const a=window.astra, {THREE,rig,performer,physics}=a;
    const V=THREE.Vector3; a.manualPhysics=true; performer.restart(0);
    for(let i=0;i<Math.floor(t*30);i++){performer.update(1/30);physics.step(i===0?0:1/30,performer.seatedness(performer.time));}
    rig.finish(performer.time);
    const st=a.r3f(), pel=rig.bones.pelvis.getWorldPosition(new V());
    const chair=performer.chairFwd;
    if(mode==='hero'){
      st.camera.position.fromArray(cam.p);st.controls.target.fromArray(cam.at);st.camera.fov=cam.fov;
    }else{
      const fw=t>4.5?chair.clone():new V().subVectors(performer.screen,pel).setY(0).normalize();
      const side=new V().crossVectors(fw,new V(0,1,0)).normalize();
      const center=pel.clone().setY(t>4.5?0.70:0.94);
      st.camera.position.copy(center).addScaledVector(side,t>4.5?1.38:-1.64).addScaledVector(fw,t>4.5?1.15:0.87).add(new V(0,0.34,0));
      st.controls.target.copy(center);st.camera.fov=t>4.5?58:62;
    }
    st.camera.updateProjectionMatrix();st.controls.update();
    document.querySelector('.ui').style.visibility='hidden';
    const look=new V(0,0,1).applyQuaternion(rig.bones.head.getWorldQuaternion(new THREE.Quaternion()).multiply(performer.rt.restQ.head.clone().invert()));
    const target=performer.screen.clone().sub(rig.bones.head.getWorldPosition(new V())).normalize();
    return {t:performer.time,pel:pel.toArray(),gazeOffsetDegrees:THREE.MathUtils.radToDeg(look.angleTo(target)),sole:['l','r'].map(s=>performer.soleLow(s).d),contacts:physics.penetration().after};
   }''',{'t':t,'mode':mode,'cam':cam})
   page.evaluate('()=>new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(resolve)))')
   page.screenshot(path=str(output/(name+'.jpg')),type='jpeg',quality=92,timeout=90000)
   print(name,metrics,flush=True)
  print('WEBGL_ERRORS',json.dumps(errors),flush=True)
  b.close()
finally:
 server.shutdown()

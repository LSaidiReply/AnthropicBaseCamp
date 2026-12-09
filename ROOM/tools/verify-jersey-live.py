import time
from pathlib import Path
from playwright.sync_api import sync_playwright
d=Path(__file__).parent/'captures-performance'
with sync_playwright() as pw:
 b=pw.chromium.launch(executable_path=r'C:\Program Files\Google\Chrome\Application\chrome.exe',headless=True,args=['--enable-unsafe-swiftshader','--disable-background-networking','--disable-crash-reporter'])
 p=b.new_page(viewport={'width':1280,'height':720})
 errors=[]; caches=[]
 p.on('pageerror',lambda e:errors.append(str(e)))
 p.on('console',lambda m:errors.append(m.text[:900]) if m.type=='error' and '404' not in m.text else None)
 p.on('response',lambda r:caches.append((r.url,r.status)) if 'jersey-tailored' in r.url else None)
 url='http://127.0.0.1:8877/rooms/astra/?cut=straight&top=jersey'
 assert p.goto(url,wait_until='domcontentloaded',timeout=120000).ok
 p.wait_for_function('window.astra?.performer',timeout=120000)
 p.wait_for_function('astra.performer.time>8.66',timeout=120000)
 p.evaluate('()=>{astra.speed=0}')
 p.evaluate('''() => {
   const a=astra, st=a.r3f(), V=a.THREE.Vector3;
   const f=a.performer.chairFwd;
   const l=new V().crossVectors(new V(0,1,0),f).normalize();
   const center=a.rig.bones.pelvis.getWorldPosition(new V()).setY(.86);
   st.controls.target.copy(center);
   st.camera.position.copy(center).addScaledVector(f,2.0).addScaledVector(l,1.52).add(new V(0,.27,0));
   st.camera.fov=52;st.camera.updateProjectionMatrix();st.controls.update();
 }''')
 # Playback was verified before setting the camera.
 p.evaluate("()=>{astra.speed=0;document.querySelector('.ui').style.visibility='hidden';}")
 p.evaluate('()=>new Promise(r=>requestAnimationFrame(()=>requestAnimationFrame(r)))')
 p.screenshot(path=str(d/'Astra-nouveau-patron-dans-la-scene.jpg'),type='jpeg',quality=92,timeout=90000)
 print('LIVE',p.evaluate('''()=>({time:astra.performer.time,tee:!!astra.scene.getObjectByName('Recut_Jersey')?.userData.fullBodyFit,pants:!!astra.scene.getObjectByName('Recut_Chino')?.userData.sim})'''),caches,'errors',errors,flush=True)
 assert len(caches)==2 and all(r[1]==200 for r in caches) and not errors

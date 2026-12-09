
import json,sys,base64,subprocess,math
from pathlib import Path
from playwright.sync_api import sync_playwright
d=Path(__file__).parent/'captures-performance';cache=d/'film-astra-realisme';cache.mkdir(exist_ok=True)
URL='http://127.0.0.1:8877/rooms/astra/?t=0&still&look=blender'
fps=24
init='''()=>{
 const a=astra,{THREE,rig,performer:k,physics}=a,V=THREE.Vector3;
 const st=a.r3f();st.setFrameloop('never');a.manualPhysics=true;a.manualCamera=false;
 const p=n=>rig.bones[n].getWorldPosition(new V());
 a.capturePrologue=(time,withImage)=>{
  const phase=a.cueUpdate(time);
  if(withImage)st.advance(performance.now(),true);
  const c=a.cinema, hip=p('pelvis'),head=p('head');
  const direction=new V(0,0,1).applyQuaternion(rig.bones.head.getWorldQuaternion(new THREE.Quaternion()).multiply(k.rt.restQ.head.clone().invert()));
  const data={time,phase,c:{...c},hip:hip.toArray(),head:head.toArray(),
   camera:st.camera.position.toArray(),target:st.controls.target.toArray(),fov:st.camera.fov,
   gap:['l','r'].map(s=>k.soleLow(s).d*1000),seat:k.seatedness(k.time),seatError:hip.distanceTo(k.pelvisSeat),
   gaze:THREE.MathUtils.radToDeg(direction.angleTo(k.screen.clone().sub(head).normalize())),
   rig:a.nativeSkeleton?.bones.length,body:a.restoredBody.body.geometry.attributes.position.count,shirt:a.restoredBody.shirt.geometry.attributes.position.count,
   lights:st.scene.children.filter(c=>c.isLight).length,
   exposure:st.gl.toneMappingExposure,projection:a.room.getObjectByName('Screen')?.material?.emissiveIntensity};
  if(withImage)data.jpeg=st.gl.domElement.toDataURL('image/jpeg',.91).split(',')[1];
  return data;
 };
 return a.introDuration;
}''';
with sync_playwright() as pw:
 br=pw.chromium.launch(executable_path=r'C:\Program Files\Google\Chrome\Application\chrome.exe',args=['--enable-unsafe-swiftshader','--disable-background-networking'])
 pg=br.new_page(viewport={'width':960,'height':540});err=[]
 pg.on('pageerror',lambda e:(err.append(str(e)),print('PAGE',e,flush=True)))
 pg.on('console',lambda m:(err.append(m.text[:900]),print('CONSOLE',m.text[:900],flush=True)) if m.type=='error' and '404' not in m.text else None)
 pg.goto(URL,wait_until='domcontentloaded',timeout=120000);pg.wait_for_function('window.astra?.nativeRoom&&window.astra?.cinema',timeout=120000)
 pg.wait_for_function('astra.r3f().scene.children.filter(o=>o.isLight).length>=8',timeout=20000)
 pg.wait_for_timeout(6500)
 intro=pg.evaluate(init)
 m=pg.evaluate('''() => Array.from({length:189},(_,i)=>astra.capturePrologue(i/15,false))''')
 (d/'Astra-realisme-mesures.json').write_text(json.dumps(m,indent=2))
 touch=min((r for r in m if 1.8<r['time']<2.8),key=lambda r:r['c']['tipGap'])
 print('contact',touch['time'],touch['c']['tipGap'],'pressed',touch['c']['pressed'],'end seat',m[-1]['seatError'],'gaze',m[-1]['gaze'],flush=True)
 for time,label in [(0.55,'01-entree'),(1.59,'02-penombre'),(2.38,'03-interrupteur'),(3.14,'04-allumage'),(5.41,'05-marche'),(8.76,'06-virage'),(10.21,'07-descente'),(12.3,'08-projection')]:
  r=pg.evaluate('t=>astra.capturePrologue(t,true)',time)
  (d/f'Astra-realisme-{label}.jpg').write_bytes(base64.b64decode(r.pop('jpeg')))
  print(label,round(r['exposure'],2),[round(x,2) for x in r['camera']],r['projection'],flush=True)
 assert not err,err
 assert m[-1]['lights']>=8,m[-1]
 assert m[0]['c']['main']==m[0]['c']['screen']==0
 assert m[-1]['c']['main']==m[-1]['c']['screen']==1 and m[-1]['seat']>.98
 assert touch['c']['tipGap']<.027,touch
 if '--film' in sys.argv:
  for i in range(math.ceil(12.65*fps)):
   r=pg.evaluate('t=>astra.capturePrologue(t,true)',i/fps)
   (cache/f'{i:04d}.jpg').write_bytes(base64.b64decode(r['jpeg']))
   if i%48==0:print('movie',i,flush=True)
  assert not err,err
 br.close()
if '--film' in sys.argv:
 out=d/'Astra-Ignis-piece-remodelee.mp4'
 subprocess.run(['ffmpeg','-hide_banner','-y','-loglevel','error','-framerate',str(fps),'-i',str(cache/'%04d.jpg'),'-frames:v',str(math.ceil(12.65*fps)),'-c:v','libx264','-preset','medium','-crf','20','-pix_fmt','yuv420p','-movflags','+faststart',str(out)],check=True)
 subprocess.run(['ffprobe','-v','error','-show_entries','format=duration,size:stream=codec_name,width,height','-of','json',str(out)],check=True)

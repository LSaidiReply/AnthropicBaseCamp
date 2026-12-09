
import sys,json,base64,functools,http.server,threading,subprocess
from pathlib import Path
from PIL import Image,ImageDraw,ImageFont
from playwright.sync_api import sync_playwright
r=Path(__file__).parent; d=r/'captures-performance'; frames=d/'film-marche';frames.mkdir(exist_ok=True)
class Quiet(http.server.SimpleHTTPRequestHandler):
 def log_message(self,*a):pass
server=http.server.ThreadingHTTPServer(('127.0.0.1',0),functools.partial(Quiet,directory=r/'docs'))
threading.Thread(target=server.serve_forever,daemon=True).start()
fps=24
shots=[('profil',.66,4.52,1),('appui',2.30,3.83,.5),('dos',2.25,4.00,1)]
frame_script='''({t,view})=>{
 const a=window.astra,{THREE,rig,performer:k,physics}=a,V=THREE.Vector3;const st=a.r3f(),sc=st.scene;
 if(!a.filmSetup){
  a.manualPhysics=true;st.setFrameloop('never');
  const g=new THREE.PlaneGeometry(200,200),plane=new THREE.Mesh(g,new THREE.MeshStandardMaterial({color:0x565c63,roughness:.93}));
  plane.rotation.x=-Math.PI/2;plane.position.y=-.001;plane.receiveShadow=true;plane.name='film-floor';sc.add(plane);
  const grid=new THREE.GridHelper(25,250,0x645e58,0x6c7076);grid.position.y=-.0002;grid.name='film-grid';sc.add(grid);
  const h=new THREE.HemisphereLight(0xfff9f0,0x818893,1.30);sc.add(h);
  for(const light of sc.children) if(light.isSpotLight) light.shadow.normalBias=.004;
  for(const o of sc.children)if(o.isGroup&&!o.getObjectByName('Unreal_Original_Body')&&o.children.some(c=>/Eames|Shadow/.test(c.name)))o.visible=false;
  sc.background=new THREE.Color(0x303743);
  a.filmSetup=true;a.filmFrame=-1;
 }
 const frame=Math.round(t*120);
 if(a.filmFrame<0||frame<a.filmFrame){
  k.restart(0);k.update(0);physics.step(0,k.seatedness(0));a.filmFrame=0;
 }
 for(let i=a.filmFrame+1;i<=frame;i++){k.update(1/120);physics.step(1/120,k.seatedness(k.time));}
 a.filmFrame=frame;rig.finish(k.time);a.fitJerseyAtCurrentPose();
 const pos=n=>rig.bones[n].getWorldPosition(new V()),p=pos('pelvis'),l=pos('upperarm_l').sub(pos('upperarm_r')).setY(0).normalize(),f=l.clone().cross(new V(0,1,0));
 const lv=pos('foot_l'),rv=pos('foot_r'),center=lv.clone().lerp(rv,.5), close=view==='appui',at=close?center.clone().setY(.21):p.clone().setY(.96);
 const span=close?.80:2.29,dist=close?1.42:1.75,ang={profil:81,dos:165,appui:77}[view]*Math.PI/180;
 const c=new THREE.PerspectiveCamera(THREE.MathUtils.radToDeg(2*Math.atan(span/(2*dist))),st.size.width/st.size.height,.03,30);
 c.position.copy(at).addScaledVector(f,dist*Math.cos(ang)).addScaledVector(l,dist*Math.sin(ang));c.position.y+=close?.14:.18;c.lookAt(at);c.updateMatrixWorld(true);
 const ground=k.floorAt(center.x,center.z);
 sc.getObjectByName('film-floor').position.y=ground-.001;
 sc.getObjectByName('film-grid').position.y=ground-.0002;
 st.gl.clear();st.gl.render(sc,c);
 return st.gl.domElement.toDataURL('image/jpeg',.85).split(',')[1];
}'''
try:
 with sync_playwright() as pw:
  browser=pw.chromium.launch(executable_path=r'C:\Program Files\Google\Chrome\Application\chrome.exe',args=['--enable-unsafe-swiftshader','--disable-background-networking','--disable-crash-reporter'])
  for variant in (('apres',) if '--reuse-before' in sys.argv else ('avant','apres')):
   page=browser.new_page(viewport={'width':560,'height':368});errors=[]
   page.on('pageerror',lambda e:(errors.append(str(e)),print('PAGE ERROR',e,flush=True)))
   page.on('console',lambda m:errors.append(m.text[:900]) if m.type=='error' and '404' not in m.text else None)
   page.goto(f'http://127.0.0.1:{server.server_port}/rooms/astra/?t=0&still'+('&gait=previous' if variant=='avant' else ''),wait_until='domcontentloaded',timeout=120000)
   page.wait_for_function('window.astra?.restoredBody?.source',timeout=120000)
   mode=page.evaluate('()=>astra.performer.gaitEnabled')
   assert mode==(variant=='apres'),(mode,variant)
   for view,a,b,speed in shots:
    dst=frames/f'{variant}-{view}';dst.mkdir(exist_ok=True)
    ct=round((b-a)*fps/speed)
    for i in range(ct):
     f=dst/f'{i:05d}.jpg'
     data=page.evaluate(frame_script,{'t':a+i*speed/fps,'view':view})
     f.write_bytes(base64.b64decode(data))
    print(variant,view,ct,flush=True)
   if errors:raise RuntimeError(errors)
   page.close()
  browser.close()
finally:server.shutdown()

out=frames/'composite';out.mkdir(exist_ok=True)
font=lambda n,b=False:ImageFont.truetype(r'C:\Windows\Fonts\segoe'+('uib' if b else 'ui')+'.ttf',n)
labels={'profil':'Corps entier  /  vitesse réelle','appui':'Appuis au sol  /  ralenti ×0,5','dos':'Vue arrière  /  vitesse réelle'}
j=0
for view,a,b,speed in shots:
 for i in range(round((b-a)*fps/speed)):
  im=Image.new('RGB',(1152,468),'#111620');dr=ImageDraw.Draw(im)
  dr.text((12,8),'ASTRA    /    '+labels[view],font=font(23,True),fill='#f3f5fa')
  dr.text((12,46),'AVANT',font=font(15,True),fill='#adb9ca')
  dr.text((580,46),'APRÈS  /  appuis et orientation corrigés',font=font(15,True),fill='#a1d3f6')
  dr.text((12,442),f'Même capture de mouvement   •   {(a+i*speed/fps):.2f} s',font=font(15),fill='#adb9ca')
  for x,v in [(12,'avant'),(580,'apres')]:
   pic=Image.open(frames/f'{v}-{view}'/f'{i:05d}.jpg').convert('RGB')
   im.paste(pic,(x,67))
  im.save(out/f'{j:05d}.jpg',quality=90);j+=1
target=d/'Astra-marche-appuis-stabilises.mp4'
subprocess.run(['ffmpeg','-hide_banner','-y','-loglevel','warning','-framerate',str(fps),'-i',str(out/'%05d.jpg'),'-frames:v',str(j),'-c:v','libx264','-preset','medium','-crf','20','-pix_fmt','yuv420p','-movflags','+faststart',str(target)],check=True)
subprocess.run(['ffprobe','-v','error','-show_entries','format=duration,size:stream=codec_name,width,height,avg_frame_rate','-of','json',str(target)],check=True)

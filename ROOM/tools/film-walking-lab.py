
import subprocess,base64,json
from pathlib import Path
from PIL import Image,ImageDraw,ImageFont
from playwright.sync_api import sync_playwright
d=Path(__file__).parent/'captures-performance';cache=d/'film-walking-lab';cache.mkdir(exist_ok=True)
url='http://127.0.0.1:8877/rooms/astra/walking-lab/?action=walk'
fps=24;n=96
with sync_playwright() as pw:
 b=pw.chromium.launch(executable_path=r'C:\Program Files\Google\Chrome\Application\chrome.exe',args=['--enable-unsafe-swiftshader','--disable-background-networking'])
 for tag in ('xbot','ignis'):
  folder=cache/tag;folder.mkdir(exist_ok=True)
  p=b.new_page(viewport={'width':560,'height':416});errs=[]
  p.on('pageerror',lambda e:errs.append(str(e)))
  p.on('console',lambda m:errs.append(m.text[:900]) if m.type=='error' and '404' not in m.text else None)
  p.goto(url+('&model=xbot' if tag=='xbot' else ''),wait_until='domcontentloaded',timeout=120000)
  p.wait_for_function('window.walkingLab',timeout=120000)
  p.evaluate('''() => {
   const a=walkingLab;a.renderer.setAnimationLoop(null);
   Object.entries(a.baseActions).forEach(([n,z])=>z.action.reset().play().setEffectiveWeight(n==='walk'?1:0));
   Object.values(a.additiveActions).forEach(z=>z.action.setEffectiveWeight(0));
   a.step(0);
  }''')
  for i in range(n):
   result=p.evaluate('''({i,fps})=>{
    const a=walkingLab;a.camera.position.set(i<48?-2.07:3.72,1.34,i<48?3.16:.75);
    a.camera.lookAt(0,.92,0);
    // Same clip timestamp in each copy, preserving the original in-place loop.
    a.baseActions.walk.action.time=(i/fps)%a.baseActions.walk.action.getClip().duration;
    a.step(0);
    return a.renderer.domElement.toDataURL('image/jpeg',.90).split(',')[1];
   }''',{'i':i,'fps':fps})
   (folder/f'{i:04d}.jpg').write_bytes(base64.b64decode(result))
  if tag=='ignis':
   p.set_viewport_size({'width':1100,'height':780})
   p.evaluate('''()=>{const a=walkingLab;a.camera.position.set(-1.9,1.42,3.54);a.camera.lookAt(0,.92,0);a.renderer.setAnimationLoop(()=>a.step(1/24));}''')
   p.evaluate('()=>new Promise(r=>requestAnimationFrame(()=>requestAnimationFrame(r)))')
   p.screenshot(path=str(d/'Astra-demo-Threejs-commandes.jpg'),type='jpeg',quality=94)
  assert not errs,errs
  print(tag,n,flush=True)
  p.close()
 b.close()
out=cache/'comparatif';out.mkdir(exist_ok=True)
def f(sz,b=False):return ImageFont.truetype(r'C:\Windows\Fonts\segoe'+('uib' if b else 'ui')+'.ttf',sz)
for i in range(n):
 I=Image.new('RGB',(1144,512),'#111620');D=ImageDraw.Draw(I)
 D.text((8,7),'THREE.JS  /  même cycle Walk',font=f(25,True),fill='#f4f6fb')
 D.text((8,41),'Xbot / démo originale',font=f(17,True),fill='#b6c1d0')
 D.text((576,41),'Ignis / squelette Unreal natif',font=f(17,True),fill='#9dcef8')
 for x,tag in [(8,'xbot'),(576,'ignis')]:I.paste(Image.open(cache/tag/f'{i:04d}.jpg'),(x,64))
 D.text((8,486),('Trois-quarts' if i<48 else 'Profil')+'  •  Marche sur place  •  Vitesse réelle',font=f(15),fill='#b6c1d0')
 I.save(out/f'{i:04d}.jpg',quality=91)
mp4=d/'Astra-demo-Threejs-Xbot-MetaHuman.mp4'
subprocess.run(['ffmpeg','-hide_banner','-y','-loglevel','error','-framerate',str(fps),'-i',str(out/'%04d.jpg'),'-frames:v',str(n),'-c:v','libx264','-preset','medium','-crf','20','-pix_fmt','yuv420p','-movflags','+faststart',str(mp4)],check=True)
subprocess.run(['ffprobe','-v','error','-show_entries','format=duration,size:stream=codec_name,width,height','-of','json',str(mp4)],check=True)

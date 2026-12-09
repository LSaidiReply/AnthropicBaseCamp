from pathlib import Path
import math,io,base64,json,statistics,subprocess
from PIL import Image,ImageDraw,ImageFont
from playwright.sync_api import sync_playwright
p=Path(__file__).parent
d=p/'captures-performance';o=d/'ignis-clothes-angles-film';o.mkdir(exist_ok=True)
font=ImageFont.truetype(r'C:\Windows\Fonts\segoeuib.ttf',16)
views=[('Front + left',[1.18,1.24,2.77]),('Side',[-2.98,1.21,.40]),('Rear + right',[-1.40,1.22,-2.62]),('Opposite side',[2.94,1.14,-.38])]
before=json.loads((d/'ignis-clothes-before-angles.json').read_text())
after=json.loads((d/'ignis-clothes-after-angles.json').read_text())
assert len(before)==len(after)==20
err=max(abs(a-b) for x,y in zip(before,after) for A,B in zip(x['pose'],y['pose']) for a,b in zip(A,B))
assert err<1e-10,err
assert all(x.get('cloth',{}).get('bodyVertices',0)==32334 for x in after)
print('MOTION_UNCHANGED',err,flush=True)
phases=[('idle',24),('walk',36),('run',30)]
with sync_playwright() as pw:
 br=pw.chromium.launch(executable_path=r'C:\Program Files\Google\Chrome\Application\chrome.exe',args=['--enable-unsafe-swiftshader','--disable-background-networking'])
 page=br.new_page(viewport={'width':390,'height':350});errors=[]
 page.on('pageerror',lambda e:errors.append(str(e)))
 page.goto('http://127.0.0.1:8877/rooms/astra/walking-lab-direct/?action=walk',wait_until='domcontentloaded',timeout=120000)
 page.wait_for_function('window.xbotDirect && window.xbotDirect.ignis.cloth',timeout=60000)
 page.evaluate('xbotDirect.renderer.setAnimationLoop(null)')
 idx=0
 for n,count in phases:
  for i in range(count):
   results=page.evaluate('''({n,i,views})=>{
    const d=xbotDirect, a=d.baseActions[n].action;
    for(const [name,v] of Object.entries(d.baseActions))v.action.reset().play().setEffectiveTimeScale(1).setEffectiveWeight(name===n?1:0);
    for(const v of Object.values(d.additiveActions))v.action.setEffectiveWeight(0);
    a.time=(i/24)%a.getClip().duration;d.mixer.update(0);
    return views.map(([_,pos])=>{
      d.camera.position.set(...pos);d.camera.lookAt(0,.92,0);
      d.draw();return d.renderer.domElement.toDataURL('image/jpeg',.9).split(',')[1];
    });
   }''',{'n':n,'i':i,'views':views})
   im=Image.new('RGB',(780,756),'#26313b')
   draw=ImageDraw.Draw(im)
   for k,x in enumerate(results):
    a=Image.open(io.BytesIO(base64.b64decode(x)))
    j,y=390*(k%2),378*(k//2)
    draw.text((j+11,y+4),f'{n.upper()} | {views[k][0]}',font=font,fill='white')
    im.paste(a,(j,y+28))
   im.save(o/f'{idx:04d}.jpg',quality=92);idx+=1
  print('FILMED',n,flush=True)
 assert not errors,errors
 br.close()
v=d/'Ignis-Clothing-All-Angles.mp4'
subprocess.run(['ffmpeg','-y','-hide_banner','-loglevel','error','-stream_loop','1','-framerate','24','-i',str(o/'%04d.jpg'),'-frames:v','180','-map_metadata','-1','-c:v','libx264','-preset','medium','-crf','20','-pix_fmt','yuv420p','-movflags','+faststart',str(v)],check=True)
subprocess.run(['ffmpeg','-xerror','-v','error','-i',str(v),'-f','null','-'],check=True)
print(v,v.stat().st_size,flush=True)
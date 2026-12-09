
import sys,json,base64,subprocess
from pathlib import Path
from PIL import Image,ImageDraw,ImageFont
from playwright.sync_api import sync_playwright
d=Path(__file__).parent/'captures-performance';cache=d/'film-tenue-marche';cache.mkdir(exist_ok=True)
root='http://127.0.0.1:8877/rooms/astra/walking-lab/?action=walk'
view=(620,430);fps=24
parts=[('dos',40,.61),('jambes',40,.61),('entier',46,1)]
frame='''({i,rate,mode})=>{
 const a=walkingLab, {THREE}=a,V=THREE.Vector3;
 const b=a.target.rig.bones, act=a.baseActions.walk.action;
 act.time=(i*rate/24)%act.getClip().duration; a.step(0);
 const wp=x=>x.getWorldPosition(new V()),p=n=>wp(b[n]);
 const at=mode==='dos'?p('spine_03').setY(1.34):mode==='jambes'?new V(0,.52,0):new V(0,.96,0);
 const dir=mode==='dos'?new V(.38,.095,-1):mode==='jambes'?new V(-1,.11,.73):new V(-1,.10,1.30);
 a.camera.position.copy(at).add(dir.normalize().multiplyScalar(mode==='dos'?1.43:mode==='jambes'?1.75:3.58));
 a.camera.near=.04;a.camera.fov=mode==='dos'?34:mode==='jambes'?40:43;a.camera.updateProjectionMatrix();a.camera.lookAt(at);
 a.renderer.render(a.scene,a.camera);
 const image=a.renderer.domElement.toDataURL('image/jpeg',.92).split(',')[1];
 const data=a.target.fabric;
 return {image,mix:data?.blend??0,rig:a.target.rig.nativeSkeleton.bones.length,feet:p('foot_l').toArray(),hand:p('hand_l').toArray()};
}'''
job=sys.argv[1] if len(sys.argv)>1 else 'both'
metrics={}
with sync_playwright() as pw:
 w=pw.chromium.launch(executable_path=r'C:\Program Files\Google\Chrome\Application\chrome.exe',args=['--enable-unsafe-swiftshader','--disable-background-networking'])
 for variant in ('avant','apres'):
  if job!='both' and job!=variant:continue
  page=w.new_page(viewport={'width':view[0],'height':view[1]})
  err=[];page.on('pageerror',lambda e:(err.append(str(e)),print('PAGE',e,flush=True)))
  page.on('console',lambda m:(err.append(m.text[:1200]),print(m.text[:1200],flush=True)) if m.type=='error' and '404' not in m.text else None)
  page.goto(root+('&cloth=previous' if variant=='avant' else ''),wait_until='domcontentloaded',timeout=120000)
  page.wait_for_function('window.walkingLab?.target',timeout=120000)
  page.evaluate('''() => {
   const a=walkingLab;a.renderer.setAnimationLoop(null);
   Object.entries(a.baseActions).forEach(([n,z])=>z.action.reset().play().setEffectiveWeight(n==='walk'?1:0));
   Object.values(a.additiveActions).forEach(z=>z.action.setEffectiveWeight(0));
   a.step(0);
  }''')
  stats=[]
  for mode,n,rate in parts:
   for i in range(n):
    v=page.evaluate(frame,dict(i=i,rate=rate,mode=mode))
    assert v['rig']==342 and abs(v['mix']-(1 if variant=='apres' else 0))<.001,v['mix']
    (cache/f'{variant}-{mode}-{i:03d}.jpg').write_bytes(base64.b64decode(v.pop('image')))
    stats.append(v)
   print(variant,mode,n,flush=True)
  if variant=='apres':
   p=page.evaluate('''() => {
    const a=walkingLab;
    a.baseActions.walk.action.setEffectiveWeight(.2);a.baseActions.run.action.setEffectiveWeight(.80);a.step(1/12);
    const run=a.target.fabric.blend;
    a.baseActions.run.action.setEffectiveWeight(0);a.baseActions.walk.action.setEffectiveWeight(1);a.additiveActions.sneak_pose.action.setEffectiveWeight(.8);a.step(1/12);
    return [run,a.target.fabric.blend,a.target.fabric.info];
   }''')
   assert p[0]==p[1]==0,p
   print('cache blend guards validated',p,flush=True)
  assert not err,err
  (cache/f'{variant}.json').write_text(json.dumps(stats))
  page.close()
 w.close()
if job=='avant':sys.exit(0)
a,b=[json.loads((cache/f'{v}.json').read_text()) for v in ('avant','apres')]
assert all(x['feet']==y['feet'] and x['hand']==y['hand'] for x,y in zip(a,b))
out=cache/'comparatif';out.mkdir(exist_ok=True)
def f(sz,b=False):return ImageFont.truetype(r'C:\Windows\Fonts\segoe'+('uib' if b else 'ui')+'.ttf',sz)
def header(title,desc,W=1264,H=526):
 im=Image.new('RGB',(W,H),'#131924'); draw=ImageDraw.Draw(im)
 draw.text((8,7),title,font=f(25,True),fill='#f4f6fb')
 draw.text((8,42),'AVANT / tissu entraîné par les os',font=f(16,True),fill='#b4c0d0')
 draw.text((636,42),'APRÈS / tissu simulé sur le corps',font=f(16,True),fill='#a5d6ff')
 draw.text((8,500),desc,font=f(15),fill='#b4c0d0')
 return im
j=0
for mode,n,rate in parts:
 for i in range(n):
  I=header('IGNIS  /  le tissu en mouvement',{'dos':'T-shirt de dos   •   Même pas au ralenti','jambes':'Genoux et ourlets   •   Même pas au ralenti','entier':'Corps entier   •   Vitesse réelle'}[mode])
  for x,k in [(8,'avant'),(636,'apres')]:I.paste(Image.open(cache/f'{k}-{mode}-{i:03d}.jpg'),(x,65))
  I.save(out/f'{j:04d}.jpg',quality=91);j+=1
I=header('IGNIS  /  le pantalon pendant l’appui','Même caméra, même éclairage, même temps : 0,46 s du cycle Walk.')
for x,k in [(8,'avant'),(636,'apres')]:I.paste(Image.open(cache/f'{k}-jambes-018.jpg'),(x,65))
I.save(d/'Astra-tenue-marche-avant-apres.jpg',quality=94)
mp4=d/'Astra-tenue-marche-avant-apres.mp4'
subprocess.run(['ffmpeg','-hide_banner','-y','-loglevel','error','-framerate',str(fps),'-i',str(out/'%04d.jpg'),'-frames:v',str(j),'-c:v','libx264','-preset','medium','-crf','20','-pix_fmt','yuv420p','-movflags','+faststart',str(mp4)],check=True)
subprocess.run(['ffprobe','-v','error','-show_entries','format=duration,size:stream=codec_name,width,height','-of','json',str(mp4)],check=True)

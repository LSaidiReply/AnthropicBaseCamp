
import json,base64,subprocess
from pathlib import Path
from PIL import Image,ImageDraw,ImageFont
from playwright.sync_api import sync_playwright
d=Path(__file__).parent/'captures-performance';cache=d/'film-epaules';cache.mkdir(exist_ok=True)
root='http://127.0.0.1:8877/rooms/astra/walking-lab/?action=walk'
view=(620,430);fps=24
parts=[('trois-quarts',48,.72),('dos',48,.72),('entier',48,1)]
script='''({i,rate,mode})=>{
 const a=walkingLab, {THREE}=a,V=THREE.Vector3;
 const b=a.target.rig.bones, act=a.baseActions.walk.action;
 act.time=(i*rate/24)%act.getClip().duration; a.step(0);
 const wp=x=>x.getWorldPosition(new V()),p=n=>wp(b[n]);
 const close=mode!=='entier';
 const at=close?p('spine_03').setY(1.40):new V(0,.97,0);
 const dir=mode==='dos'?new V(.61,.11,-1):new V(-1,.15,1.05);
 a.camera.position.copy(at).add(dir.normalize().multiplyScalar(close?1.56:3.55));
 a.camera.near=.04;a.camera.fov=close?37:43;a.camera.updateProjectionMatrix();a.camera.lookAt(at);
 a.renderer.render(a.scene,a.camera);
 const image=a.renderer.domElement.toDataURL('image/jpeg',.92).split(',')[1];
 const angle=(a,b)=>THREE.MathUtils.radToDeg(a.angleTo(b));
 const rows=[];
 for(const g of a.target.transfer.hands.groups){
  const wrist=g.w,side=g.side,digits=g.items;
  const f=p('middle_01_'+side).sub(wp(wrist)).normalize(),x=p('index_01_'+side).sub(p('pinky_01_'+side));
  x.addScaledVector(f,-x.dot(f)).normalize();
  const native=new THREE.Quaternion().setFromRotationMatrix(new THREE.Matrix4().makeBasis(x,f,x.clone().cross(f).normalize()));
  const palm=angle(native,g.sourcePalm());
  const digitsError=digits.filter(j=>j.level<3).map(j=>angle(j.localDir.clone().applyQuaternion(j.bone.getWorldQuaternion(new THREE.Quaternion())),wp(j.to).sub(wp(j.from)).normalize()));
  rows.push({side,palm,digitsError,hand:[...wp(wrist).toArray()]});
 }return {image,rows,upper:a.target.transfer.upperOn,rig:a.target.rig.nativeSkeleton.bones.length};
}'''
with sync_playwright() as pw:
 w=pw.chromium.launch(executable_path=r'C:\Program Files\Google\Chrome\Application\chrome.exe',args=['--enable-unsafe-swiftshader','--disable-background-networking'])
 metrics={}
 for variant in ('avant','apres'):
  if variant=='avant' and all((cache/f'avant-{m}-{n-1:03d}.jpg').exists() for m,n,_ in parts):
   continue
  page=w.new_page(viewport={'width':view[0],'height':view[1]})
  err=[];page.on('pageerror',lambda e:err.append(str(e)))
  page.on('console',lambda m:err.append(m.text[:1200]) if m.type=='error' and '404' not in m.text else None)
  page.goto(root+('&upper=previous' if variant=='avant' else ''),wait_until='domcontentloaded',timeout=120000)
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
    r=page.evaluate(script,dict(i=i,rate=rate,mode=mode))
    assert r['upper']==(variant=='apres') and r['rig']==342
    (cache/f'{variant}-{mode}-{i:03d}.jpg').write_bytes(base64.b64decode(r['image']))
    if mode=='trois-quarts':stats+=r['rows']
   print(variant,mode,n,flush=True)
  metrics[variant]=stats
  assert not err,err
  page.close()
 w.close()
(d/'Astra-epaules-film-mesures.json').write_text(json.dumps(metrics,indent=2))
for k,vs in metrics.items():
 print(k,'palm error mean°',sum(r['palm'] for r in vs)/len(vs),'fingers mean°',
       sum(sum(r['digitsError'])/len(r['digitsError']) for r in vs)/len(vs),flush=True)

out=cache/'comparatif';out.mkdir(exist_ok=True)
def f(sz,b=False):return ImageFont.truetype(r'C:\Windows\Fonts\segoe'+('uib' if b else 'ui')+'.ttf',sz)
def header(title,desc,W=1264,H=526):
 im=Image.new('RGB',(W,H),'#131924'); draw=ImageDraw.Draw(im)
 draw.text((8,7),title,font=f(25,True),fill='#f4f6fb')
 draw.text((8,42),'AVANT / mouvement initial',font=f(16,True),fill='#b4c0d0')
 draw.text((636,42),'APRÈS / thorax et omoplates suivent le pas',font=f(16,True),fill='#a5d6ff')
 draw.text((8,500),desc,font=f(15),fill='#b4c0d0')
 return im
j=0
for mode,n,rate in parts:
 for i in range(n):
  I=header('IGNIS  /  le haut du corps pendant la marche','Même cycle Walk   •   '+({'trois-quarts':'Trois-quarts, légèrement ralenti','dos':'Vue arrière, légèrement ralentie','entier':'Corps entier à vitesse réelle'}[mode]))
  for x,k in [(8,'avant'),(636,'apres')]:I.paste(Image.open(cache/f'{k}-{mode}-{i:03d}.jpg'),(x,65))
  I.save(out/f'{j:04d}.jpg',quality=91);j+=1
I=header('IGNIS  /  épaules et thorax','Même caméra, même éclairage, même temps : 0,54 s du cycle Walk.')
for x,k in [(8,'avant'),(636,'apres')]:I.paste(Image.open(cache/f'{k}-trois-quarts-018.jpg'),(x,65))
I.save(d/'Astra-epaules-avant-apres.jpg',quality=94)
mp4=d/'Astra-epaules-marche-avant-apres.mp4'
subprocess.run(['ffmpeg','-hide_banner','-y','-loglevel','error','-framerate',str(fps),'-i',str(out/'%04d.jpg'),'-frames:v',str(j),'-c:v','libx264','-preset','medium','-crf','20','-pix_fmt','yuv420p','-movflags','+faststart',str(mp4)],check=True)
subprocess.run(['ffprobe','-v','error','-show_entries','format=duration,size:stream=codec_name,width,height','-of','json',str(mp4)],check=True)

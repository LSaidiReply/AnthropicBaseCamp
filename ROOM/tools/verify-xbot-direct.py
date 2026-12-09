from pathlib import Path
import base64,io,json,math,subprocess
from PIL import Image,ImageDraw,ImageFont
from playwright.sync_api import sync_playwright
p=Path(__file__).parent
out=p/'captures-performance'
frames=out/'xbot-direct-comparison-frames'
frames.mkdir(exist_ok=True)
base='http://127.0.0.1:8877/rooms/astra/walking-lab-direct/?action=walk'
chrome=r'C:\Program Files\Google\Chrome\Application\chrome.exe'
font=ImageFont.truetype(r'C:\Windows\Fonts\segoeuib.ttf',16)
errs=[]
setup='''() => {
 const d=xbotDirect;d.renderer.setAnimationLoop(null);
 d.mixer.timeScale=1;
 Object.entries(d.baseActions).forEach(([n,z])=>z.action.reset().play().setEffectiveTimeScale(1).setEffectiveWeight(n==='walk'?1:0));
 Object.values(d.additiveActions).forEach(z=>z.action.setEffectiveWeight(0));
 d.mixer.update(0);d.draw();
 return Object.fromEntries(Object.entries(d.baseActions).map(([k,v])=>[k,v.action.getClip().duration]));
}'''
sample='''({i,position})=>{
 const d=xbotDirect,a=d.baseActions.walk.action,phase=(i/24)%a.getClip().duration;
 d.camera.position.set(...position);d.camera.lookAt(0,.94,0);
 a.time=phase;d.mixer.update(0);d.draw();
 const src=[],dst=[];
 d.model.traverse(o=>{if(o.isBone&&/Hips|UpLeg|LeftFoot|RightFoot|ForeArm/.test(o.name))src.push(...o.quaternion.toArray());});
 if(d.ignis)for(const n of ['pelvis','thigh_l','calf_l','foot_l','upperarm_l','lowerarm_l'])dst.push(...d.ignis.rig.bones[n].quaternion.toArray());
 return {phase,time:a.time,weight:a.getEffectiveWeight(),scale:d.mixer.timeScale,src,dst,count:d.ignis?.transfer.count||0,img:d.renderer.domElement.toDataURL('image/jpeg',.90).split(',')[1]};
}'''
with sync_playwright() as pw:
 br=pw.chromium.launch(executable_path=chrome,args=['--enable-unsafe-swiftshader','--disable-background-networking'])
 pages=[]
 for name,suffix in [('xbot','&model=xbot'),('ignis','')]:
  page=br.new_page(viewport={'width':480,'height':408})
  page.on('pageerror',lambda e:errs.append(str(e)))
  page.goto(base+suffix,wait_until='domcontentloaded',timeout=120000)
  page.wait_for_function('window.xbotDirect',timeout=120000)
  durations=page.evaluate(setup)
  print(name,durations,flush=True)
  pages.append((name,page,durations))
 assert pages[0][2]==pages[1][2],pages
 assert .94<pages[0][2]['walk']<1.01
 logs=[]
 for i in range(52):
  ims=[]
  results=[]
  for name,page,_ in pages:
   f=page.evaluate(sample,{'i':i,'position':[-2.65,1.30,3.55] if i<26 else [-4.3,1.30,.50]})
   ims.append(Image.open(io.BytesIO(base64.b64decode(f.pop('img')))).convert('RGB'))
   results.append(f)
  ref,tgt=results
  assert abs(ref['time']-tgt['time'])<1e-10 and ref['time']==ref['phase'] and ref['src']==tgt['src']
  assert tgt['weight']==1 and tgt['scale']==1 and tgt['count']>=50 and len(tgt['dst'])==24
  logs.append({'frame':i,**tgt})
  canvas=Image.new('RGB',(960,440),(40,47,51))
  canvas.paste(ims[0],(0,32));canvas.paste(ims[1],(480,32))
  draw=ImageDraw.Draw(canvas)
  draw.text((13,6),'Xbot  /  original Three.js clip',fill=(245,244,237),font=font)
  draw.text((493,6),'Ignis  /  original clip, native Unreal rig',fill=(245,244,237),font=font)
  canvas.save(frames/f'{i:04d}.jpg',quality=91)
  if i==8:canvas.save(out/'Xbot-Ignis-Direct-Comparison.jpg',quality=94)
 assert logs[3]['dst']!=logs[14]['dst']
 for _,page,_ in pages:page.close()
 br.close()
assert not errs,errs
(out/'Xbot-Ignis-Direct-Verification.json').write_text(json.dumps({'identicalSourcePoseEveryFrame':True,'steps':logs}))
print('verified all',len(logs),'same timestamps and source transforms',flush=True)
video=out/'Xbot-Ignis-Direct-Comparison.mp4'
subprocess.run(['ffmpeg','-y','-hide_banner','-loglevel','error','-stream_loop','1','-framerate','24','-i',str(frames/'%04d.jpg'),'-frames:v','104','-map_metadata','-1','-c:v','libx264','-preset','medium','-crf','20','-pix_fmt','yuv420p','-movflags','+faststart',str(video)],check=True)
subprocess.run(['ffmpeg','-xerror','-v','error','-i',str(video),'-f','null','-'],check=True)
print(video,video.stat().st_size,flush=True)
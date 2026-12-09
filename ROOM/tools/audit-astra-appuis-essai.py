from pathlib import Path
import math,json,base64,statistics as st,sys,subprocess
from playwright.sync_api import sync_playwright
root=Path(__file__).parent
out=root/'captures-performance'/'motion-audit'
out.mkdir(parents=True,exist_ok=True)
URL='http://127.0.0.1:8877/rooms/astra/?t=0&still&look=blender'
with sync_playwright() as pw:
 br=pw.chromium.launch(executable_path=r'C:\Program Files\Google\Chrome\Application\chrome.exe',args=['--enable-unsafe-swiftshader','--disable-background-networking'])
 pg=br.new_page(viewport={'width':960,'height':540})
 pg.on('pageerror',lambda e: print('PAGE',e,flush=True))
 pg.route('**/astra-revision.js',lambda route:route.fulfill(path=str(root/'docs/rooms/astra/assets/astra-support-candidate.js'),content_type='text/javascript'))
 pg.goto(URL,wait_until='domcontentloaded',timeout=80000)
 pg.wait_for_function('window.astra?.nativeRoom&&window.astra?.cinema&&astra.r3f().scene.children.filter(o=>o.isLight).length>=8',timeout=90000)
 pg.evaluate('''() => {
  const a=astra,st=a.r3f(),{THREE,rig,performer:k}=a,V=THREE.Vector3,Q=THREE.Quaternion;
  st.setFrameloop('never');a.manualPhysics=true;a.manualCamera=true;
  const pos=n=>rig.bones[n].getWorldPosition(new V());
  const fwd=n=>new V(0,0,1).applyQuaternion(rig.bones[n].getWorldQuaternion(new Q()).multiply(k.rt.restQ[n].clone().invert()));
  const sole=(s,section)=>{
   const bone=rig.bones[section+'_'+s];bone.updateWorldMatrix(true,false);
   const candidates=k.sole[s][section].map(p=>p.clone().applyMatrix4(bone.matrixWorld)).sort((a,b)=>(a.y-k.floorAt(a.x,a.z))-(b.y-k.floorAt(b.x,b.z)));
   const low=candidates[0], pivot=candidates.find(x=>x.y-low.y<.001);
   const middle=candidates.reduce((v,p)=>v.add(p),new V()).multiplyScalar(1/candidates.length);
   return {d:low.y-k.floorAt(low.x,low.z),p:middle.toArray(),actual:pivot.toArray()};
  };
  a.captureAudit=(time,draw)=>{
   a.cueUpdate(time);
   if(draw){
    const c=st.camera;c.position.set(-1.51,1.30,-2.36);c.fov=52;c.updateProjectionMatrix();c.lookAt(.35,.91,-1.07);c.updateMatrixWorld(true);
    st.advance(performance.now(),true);
   }
   const o={time,action:k.time,seat:k.seatedness(k.time),hip:pos('pelvis').toArray(),seatTarget:k.pelvisSeat.toArray(),
     orient:Object.fromEntries(['head','spine_05','pelvis'].map(n=>[n,fwd(n).toArray()])),
     feet:Object.fromEntries(['l','r'].map(s=>[s,{heel:sole(s,'foot'),toe:sole(s,'ball'),
      ankle:pos('foot_'+s).toArray(),plant:k.legDbg[s]?.planted,lock:k.legDbg[s]?.lockW}]))};
   if(draw)o.jpg=st.gl.domElement.toDataURL('image/jpeg',.91).split(',')[1];
   return o;
  };
 }''')
 options={'essai-appuis':{}}
 for name,flags in options.items():
  pg.evaluate('flags=>{window.astraNoLegs=false;window.astraNoGaze=false;Object.assign(window,flags);astra.replay(0);}',flags)
  data=[]
  for start in range(0,730,90):
   data.extend(pg.evaluate('([start,n])=>Array.from({length:n},(_,i)=>astra.captureAudit((start+i)/60,false))',[start,min(90,730-start)]))
  (out/(name+'.json')).write_text(json.dumps(data))
  print(name,len(data),flush=True)
 if '--film' in sys.argv:
  for name in ('essai-appuis',):
   pg.evaluate('mute=>{window.astraNoLegs=false;window.astraNoGaze=mute;astra.replay(0);}',name=='sans-regard')
   dest=out/name;dest.mkdir(exist_ok=True)
   for i in range(70):
    r=pg.evaluate('t=>astra.captureAudit(t,true)',6.7+i/15)
    (dest/f'{i:04d}.jpg').write_bytes(base64.b64decode(r['jpg']))
 br.close()
def angle(a,b):return math.degrees(math.acos(max(-1,min(1,sum(x*y for x,y in zip(a,b))))))
for name in options:
 rows=json.loads((out/(name+'.json')).read_text())
 for a,b in [(0,1.86),(3.72,7.88),(7.88,9.73),(9.73,11.3)]:
  part=[r for r in rows if a<=r['time']<b]; summary=[]
  for s in ('l','r'):
   for section in ('heel','toe'):
    windows=[];w=[]
    for r in part:
     f=r['feet'][s][section]
     if abs(f['d'])<.010:w.append(f['p'])
     else:
      if len(w)>=6:windows.append(w)
      w=[]
    if len(w)>=6:windows.append(w)
    travel=[round(max(math.hypot(p[0]-q[0],p[2]-q[2]) for p in w for q in w)*1000,1) for w in windows]
    summary.append((s,section,travel))
  motion=[]
  for n in ('head','spine_05','pelvis'):
   motion.append((n,round(max(angle(x['orient'][n],y['orient'][n])*60 for x,y in zip(part,part[1:])),1)))
  print(name,a,b,summary,motion,flush=True)

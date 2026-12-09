
import sys,json,math,base64
from pathlib import Path
from playwright.sync_api import sync_playwright
d=Path(__file__).parent/'captures-performance';mode=sys.argv[1]
url='http://127.0.0.1:8877/rooms/astra/walking-lab/?action=walk'+('&upper=previous' if mode=='avant' else '')
with sync_playwright() as pw:
 b=pw.chromium.launch(executable_path=r'C:\Program Files\Google\Chrome\Application\chrome.exe',args=['--enable-unsafe-swiftshader','--disable-background-networking'])
 p=b.new_page(viewport={'width':960,'height':650});err=[]
 p.on('pageerror',lambda e:(err.append(str(e)),print('PAGE',e,flush=True)))
 p.on('console',lambda m:err.append(m.text[:900]) if m.type=='error' and '404' not in m.text else None)
 p.goto(url,wait_until='domcontentloaded',timeout=120000);p.wait_for_function('window.walkingLab?.target',timeout=120000)
 data=p.evaluate('''() => {
  const a=walkingLab,{THREE,target}=a,V=THREE.Vector3;
  a.renderer.setAnimationLoop(null);
  Object.entries(a.baseActions).forEach(([n,z])=>z.action.reset().play().setEffectiveWeight(n==='walk'?1:0));
  Object.values(a.additiveActions).forEach(z=>z.action.setEffectiveWeight(0));
  const cb=target.rig.bones;
  const sb=Object.fromEntries(target.transfer.src.bones.map(b=>[b.name.replace(/[^A-Za-z0-9]/g,'').replace(/^mixamorig/i,''),b]));
  const pos=(b,n)=>b[n].getWorldPosition(new V());
  const rad=THREE.MathUtils.radToDeg;
  const yaw=(r,l)=>{const a=l.clone().sub(r);return rad(Math.atan2(-a.z,a.x));};
  const tilt=(r,l)=>{const a=l.clone().sub(r);return rad(Math.atan2(a.y,Math.hypot(a.x,a.z)));};
  const dp=(a,b)=>a.clone().sub(b).normalize();
  const values=(b,k)=>{
   const [pel,top,sl,sr,hl,hr,el,er,wl,wr]=k.map(n=>pos(b,n));
   const span=sl.distanceTo(sr), torso=top.clone().sub(pel), left=dp(sl,sr),up=torso.clone().normalize(),f=left.clone().cross(up).normalize();
   return {shoulderYaw:yaw(sr,sl),shoulderRoll:tilt(sr,sl),hipYaw:yaw(hr,hl),hipRoll:tilt(hr,hl),height:torso.y,
    chestSide:rad(Math.atan2(torso.x,torso.y)),chestForward:rad(Math.atan2(torso.z,torso.y)),
    armL:rad(Math.asin(dp(el,sl).dot(f))),armR:rad(Math.asin(dp(er,sr).dot(f))),
    wristZL:wl.clone().sub(sl).dot(f)/span,wristZR:wr.clone().sub(sr).dot(f)/span,
    elbowL:rad(dp(el,sl).angleTo(dp(wl,el))),elbowR:rad(dp(er,sr).angleTo(dp(wr,er))),
    relYaw:yaw(sr,sl)-yaw(hr,hl), clElev:(sl.y-sr.y)/span};
  };
  const tracks=[];
  for(let i=0;i<60;i++){
   let t=i*a.baseActions.walk.action.getClip().duration/60;a.baseActions.walk.action.time=t;a.step(0);
   tracks.push({t,xbot:values(sb,['Hips','Spine2','LeftArm','RightArm','LeftUpLeg','RightUpLeg','LeftForeArm','RightForeArm','LeftHand','RightHand']),
    ignis:values(cb,['pelvis','spine_05','upperarm_l','upperarm_r','thigh_l','thigh_r','lowerarm_l','lowerarm_r','hand_l','hand_r'])});
  }
  return tracks;
 }''')
 (d/f'Astra-epaules-{mode}.json').write_text(json.dumps(data,indent=2))
 for k in ('xbot','ignis'):
  print(k,flush=True)
  for n in data[0][k]:
   vals=[r[k][n] for r in data];print(n,round(min(vals),3),round(max(vals),3),'range',round(max(vals)-min(vals),3),flush=True)
   if n in ('relYaw','shoulderYaw','shoulderRoll','armL','armR'): print('   ',[round(x,2) for x in vals[::10]])
 assert not err,err
 b.close()

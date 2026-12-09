
import json
from pathlib import Path
from playwright.sync_api import sync_playwright
d=Path(__file__).parent/'captures-performance'
root='http://127.0.0.1:8877/rooms/astra/walking-lab/'
with sync_playwright() as pw:
 b=pw.chromium.launch(executable_path=r'C:\Program Files\Google\Chrome\Application\chrome.exe',args=['--enable-unsafe-swiftshader','--disable-background-networking'])
 out={}
 for name,query in [('xbot','?model=xbot&action=walk'),('ignis','?action=walk')]:
  p=b.new_page(viewport={'width':1050,'height':725});err=[]
  p.on('pageerror',lambda e:(err.append(str(e)),print('PAGE',e,flush=True)))
  p.on('console',lambda m:(err.append(m.text),print(m.text[:1600],flush=True)) if m.type=='error' and '404' not in m.text else None)
  p.goto(root+query,wait_until='domcontentloaded',timeout=120000);p.wait_for_function('window.walkingLab',timeout=120000)
  r=p.evaluate('''() => {
   const a=walkingLab; a.renderer.setAnimationLoop(null);
   const v=n=>a.target?.rig.bones[n].getWorldPosition(new a.THREE.Vector3()).toArray()||null;
   const source=a.target?.transfer.src.bones[0]||null;
   const before=v('foot_l');for(let i=0;i<36;i++)a.step(1/60);
   const after=v('foot_l');
   const weight=a.baseActions.walk.action.getEffectiveWeight();
   const clips=Object.keys(a.baseActions).concat(Object.keys(a.additiveActions));
   return {before,after,weight,clips,src:a.target?.transfer.src.bones.length,
    native:a.target?.rig.nativeSkeleton.bones.length,retargeted:a.target?.transfer.count,
    direct:a.target?.skins.body.skeleton===a.target?.rig.nativeSkeleton,
    contact:a.target?.contact,walkSec:a.baseActions.walk.action.getClip().duration,
    bindScale:a.target?.transfer.hipScale,origin:source?.name};
  }''')
  p.get_by_role('button',name='run',exact=True).click()
  dist=p.evaluate('''() => {
    const a=walkingLab;for(let i=0;i<220;i++)a.step(1/60);
    const run=a.baseActions.run.action.getEffectiveWeight();
    a.additiveActions.agree.action.setEffectiveWeight(.7);
    for(let i=0;i<10;i++)a.step(1/60);
    return [run,a.additiveActions.agree.action.getEffectiveWeight()];
  }''')
  assert dist[0]>.95 and abs(dist[1]-.7)<.01,dist
  for i,t in enumerate((.17,.54,.91)):
   p.evaluate('''t=>{
    const a=walkingLab;Object.entries(a.baseActions).forEach(([n,z])=>z.action.reset().play().setEffectiveWeight(n==='walk'?1:0));
    Object.values(a.additiveActions).forEach(z=>z.action.setEffectiveWeight(0));
    a.baseActions.walk.action.time=t;a.step(0);
    a.camera.position.set(iLookX(t),1.42,3.35);
    function iLookX(t){return t>.8?2.45:-1.6}
    a.camera.lookAt(0,.96,0);a.renderer.render(a.scene,a.camera);
   }''',t)
   import base64
   cap=p.evaluate('''() => {const a=walkingLab;a.renderer.render(a.scene,a.camera);return a.renderer.domElement.toDataURL('image/jpeg',.93).split(',')[1]}''')
   (d/f'walking-lab-{name}-{i}.jpg').write_bytes(base64.b64decode(cap))
  if name=='ignis':assert r['native']==342 and r['src']==67 and r['direct'] and r['before']!=r['after'] and abs(r['contact'])<.30 and .65<r['bindScale']<1.6 and max(abs(i) for i in r['after'])<2,r
  assert r['weight']>.95 and not err,(r,err)
  out[name]=r;print(name,json.dumps(r),flush=True);p.close()
 b.close()
(d/'walking-lab-test.json').write_text(json.dumps(out,indent=2))

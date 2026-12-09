from pathlib import Path
import math,json
from playwright.sync_api import sync_playwright
d=Path(__file__).parent/'captures-performance'/'motion-audit'
d.mkdir(exist_ok=True)
with sync_playwright() as pw:
 br=pw.chromium.launch(executable_path=r'C:\Program Files\Google\Chrome\Application\chrome.exe',args=['--enable-unsafe-swiftshader','--disable-background-networking'])
 p=br.new_page(viewport={'width':960,'height':540})
 p.goto('http://127.0.0.1:8877/rooms/astra/walking-lab/?action=walk',wait_until='domcontentloaded',timeout=80000)
 p.wait_for_function('window.walkingLab?.target?.rig',timeout=90000)
 result=p.evaluate('''() => {
  const a=walkingLab,V=a.THREE.Vector3; a.renderer.setAnimationLoop(null);
  const clip=a.baseActions.walk.action.getClip(), act=a.baseActions.walk.action;
  Object.entries(a.baseActions).forEach(([n,z])=>z.action.reset().play().setEffectiveWeight(n==='walk'?1:0));
  return {duration:clip.duration,rig:a.target.rig.nativeSkeleton.bones.length,
   frames:Array.from({length:Math.floor(clip.duration*120)},(_,i)=>{
    a.step(1/120);
    const at=n=>a.target.rig.bones[n].getWorldPosition(new V()).toArray();
    return {t:i/120,hip:at('pelvis'),foot:[at('foot_l'),at('foot_r')],ball:[at('ball_l'),at('ball_r')]};
   })};
 }''')
 (d/'lab.json').write_text(json.dumps(result)); print('Lab',result['duration'],result['rig'],len(result['frames']),flush=True)
 br.close()

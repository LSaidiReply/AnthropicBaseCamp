from pathlib import Path
import base64
from playwright.sync_api import sync_playwright
d=Path(__file__).parent/'captures-performance'
with sync_playwright() as pw:
 br=pw.chromium.launch(executable_path=r'C:\Program Files\Google\Chrome\Application\chrome.exe',args=['--enable-unsafe-swiftshader'])
 for mode in ('baseline','wardrobe','wardrobe-hidden-skin'):
  page=br.new_page(viewport={'width':600,'height':500});errors=[]
  page.on('pageerror',lambda e:errors.append(str(e)))
  page.goto('http://127.0.0.1:8877/rooms/astra/walking-lab-direct/?action=walk'+('&clothes=baseline' if mode=='baseline' else ''),wait_until='domcontentloaded',timeout=120000)
  page.wait_for_function('window.xbotDirect',timeout=60000)
  img=page.evaluate('''(mode)=>{
    const d=xbotDirect;d.renderer.setAnimationLoop(null);
    const a=d.baseActions.walk.action;
    for(const [k,v] of Object.entries(d.baseActions))v.action.reset().play().setEffectiveTimeScale(1).setEffectiveWeight(k==='walk'?1:0);
    for(const v of Object.values(d.additiveActions))v.action.setEffectiveWeight(0);
    a.time=a.getClip().duration*.12;d.mixer.update(0);
    d.camera.position.set(-1.35,1.30,0);d.camera.lookAt(0,1.27,0);
    if(mode==='wardrobe-hidden-skin')d.ignis.skins.body.visible=false;
    d.draw();return d.renderer.domElement.toDataURL('image/jpeg',.95).split(',')[1];
  }''',mode)
  (d/f'ignis-cloth-close-{mode}.jpg').write_bytes(base64.b64decode(img));page.close()
 br.close()
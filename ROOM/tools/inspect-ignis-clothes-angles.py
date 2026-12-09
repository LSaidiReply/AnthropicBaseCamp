from pathlib import Path
import base64,io,json,sys
from PIL import Image,ImageDraw,ImageFont
from playwright.sync_api import sync_playwright
p=Path(__file__).parent
out=p/'captures-performance'
variant=sys.argv[1] if len(sys.argv)>1 else 'before'
u='http://127.0.0.1:8877/rooms/astra/walking-lab-direct/?action=walk'+('&clothes=baseline' if variant=='before' else '')
cfg=[('front',[0,1.05,3.10]),('left',[-3.10,1.04,0]),('back',[0,1.06,-3.10]),('right',[3.10,1.04,0])]
acts=[('idle',.32),('walk',.12),('walk',.54),('run',.11),('run',.51)]
font=ImageFont.truetype(r'C:\Windows\Fonts\segoeui.ttf',16)
logs=[]
with sync_playwright() as pw:
 br=pw.chromium.launch(executable_path=r'C:\Program Files\Google\Chrome\Application\chrome.exe',args=['--enable-unsafe-swiftshader','--disable-background-networking'])
 page=br.new_page(viewport={'width':300,'height':320});errs=[]
 page.on('pageerror',lambda e:errs.append(str(e)))
 page.on('console',lambda m:print(m.text,flush=True) if m.type=='error' and '404' not in m.text else None)
 page.goto(u,wait_until='domcontentloaded',timeout=120000)
 page.wait_for_function('window.xbotDirect',timeout=60000)
 page.evaluate('xbotDirect.renderer.setAnimationLoop(null)')
 sheet=Image.new('RGB',(1200,5*350),'#242c36')
 for row,(act,phase) in enumerate(acts):
  for col,(label,xyz) in enumerate(cfg):
   d=page.evaluate('''({act,phase,xyz})=>{
    const d=xbotDirect; let a=d.baseActions[act].action;
    for(const [k,v] of Object.entries(d.baseActions)){v.action.reset().play().setEffectiveTimeScale(1).setEffectiveWeight(k===act?1:0);}
    for(const v of Object.values(d.additiveActions)){v.action.setEffectiveWeight(0);}
    a.time=a.getClip().duration*phase;d.mixer.update(0);
    d.camera.position.set(...xyz);d.camera.lookAt(0,.94,0);
    d.draw();
    const ign=d.ignis;
    const pose=['pelvis','spine_05','thigh_l','calf_l','foot_l','upperarm_l','upperarm_r'].map(n=>ign.rig.bones[n].matrixWorld.toArray());
    return {image:d.renderer.domElement.toDataURL('image/jpeg',.91).split(',')[1],phase:a.time,pose,cloth:ign.cloth?.measurement||null,body:ign.skins.body.geometry.attributes.position.count}
   }''',{'act':act,'phase':phase,'xyz':xyz})
   im=Image.open(io.BytesIO(base64.b64decode(d.pop('image'))))
   sheet.paste(im,(col*300,row*350+30))
   ImageDraw.Draw(sheet).text((col*300+12,row*350+5),f'{act.upper()} {phase:.2f} | {label}',font=font,fill='white')
   logs.append({'action':act,'position':label,**d})
  print('CAPTURED',variant,act,phase,flush=True)
 assert not errs,errs
 br.close()
sheet.save(out/f'Ignis-Clothing-{variant.title()}-Angles.jpg',quality=92)
(out/f'ignis-clothes-{variant}-angles.json').write_text(json.dumps(logs))
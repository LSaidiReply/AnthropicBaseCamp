from playwright.sync_api import sync_playwright
from PIL import Image,ImageDraw
from pathlib import Path
import json,base64
out=Path('captures-performance')
with sync_playwright() as pw:
 b=pw.chromium.launch(executable_path=r'C:\Program Files\Google\Chrome\Application\chrome.exe',args=['--enable-unsafe-swiftshader'])
 p=b.new_page(viewport={'width':320,'height':240})
 p.on('pageerror',lambda e: print(e,flush=True))
 sheet=Image.new('RGB',(960,6*250),'#1b2430'); draw=ImageDraw.Draw(sheet)
 results={}
 for ix,k in enumerate(['original','fixed']):
  p.goto('http://127.0.0.1:8877/rooms/astra/walking-lab-direct/?action=walk&hands='+k)
  p.wait_for_function('window.xbotDirect',timeout=120000)
  p.evaluate('xbotDirect.renderer.setAnimationLoop(null)')
  d=p.evaluate("""()=>{let d=xbotDirect,bs=d.ignis.rig.bones,V=d.camera.position.constructor;
    const p=(n)=>bs[n].getWorldPosition(new V()), out={};
    for(const act of ['idle','walk','run']){
     const a=d.baseActions[act].action;
     for(const [k,v] of Object.entries(d.baseActions))v.action.reset().play().setEffectiveTimeScale(1).setEffectiveWeight(k===act?1:0);
     out[act]=Array.from({length:60},(_,i)=>{
      a.time=a.getClip().duration*i/60;d.mixer.update(0);d.ignis.update(d.baseActions,d.additiveActions);
      return ['l','r'].map(s=>{
       let w=p('hand_'+s), e=p('lowerarm_'+s), m=p('middle_01_'+s);
       let angle=w.clone().sub(e).angleTo(m.sub(w))*180/Math.PI;
       return [angle,p('foot_'+s).toArray(),p('ball_'+s).toArray(),w.toArray(),p('middle_03_'+s).toArray()];
      })
     })
    }return out}""")
  results[k]=d
  for i,act in enumerate(['idle','walk','run']):
   for j,(s,phase,eye) in enumerate([('l',.23,[.64,.04,.68]),('r',.52,[-.62,.08,.54]),('l',.81,[.54,.12,-.56])]):
    im=p.evaluate("""({act,s,phase,eye})=>{
     let d=xbotDirect,a=d.baseActions[act].action;
     for(const [k,v] of Object.entries(d.baseActions))v.action.reset().play().setEffectiveTimeScale(1).setEffectiveWeight(k===act?1:0);
     a.time=a.getClip().duration*phase;d.mixer.update(0);d.ignis.update(d.baseActions,d.additiveActions);
     const bs=d.ignis.rig.bones;let w=bs['hand_'+s].getWorldPosition(d.camera.position.clone());w.lerp(bs['middle_03_'+s].getWorldPosition(w.clone()),.49); d.camera.position.copy(w).add(w.clone().set(...eye));d.camera.near=.04;d.camera.fov=26;d.camera.updateProjectionMatrix();d.camera.lookAt(w);d.draw();return d.renderer.domElement.toDataURL();
    }""",dict(act=act,s=s,phase=phase,eye=eye))
    f=out/f'hands-tour-{k}-{act}-{j}.png';f.write_bytes(base64.b64decode(im.split(',')[1]))
    y=(i*2+ix)*250;sheet.paste(Image.open(f),(j*320,y));draw.text((j*320+8,y+7),f'{act} / {k} / {s.upper()} {phase:.0%}',fill='white')
 sheet.save(out/'Ignis-Hands-Before-After.jpg',quality=91)
 (out/'ignis-hands-tour.json').write_text(json.dumps(results))
 for k,d in results.items():
  for a,items in d.items():
   angles=[row[0] for frame in items for row in frame]
   print(k,a,round(min(angles),2),round(max(angles),2),flush=True)
 for s in [0,1]:
  f=results['fixed']['walk']
  print('left/right',s,[(i,round(f[i][s][1][1],3),round(f[i][s][1][2],3),round(f[i][s][2][1],3),round(f[i][s][2][2],3)) for i in range(0,60,3)],flush=True)




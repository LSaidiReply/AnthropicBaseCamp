from pathlib import Path
import base64,json,statistics,sys
from playwright.sync_api import sync_playwright
p=Path(__file__).parent
d=p/'docs/rooms/astra/walking-lab-direct'
clips=['idle','walk','run']
frames=36
records=[];parts={'shirt':[],'pants':[]}
def phased(n,i):return [n,i/frames]
with sync_playwright() as pw:
 br=pw.chromium.launch(executable_path=r'C:\Program Files\Google\Chrome\Application\chrome.exe',args=['--enable-unsafe-swiftshader','--disable-background-networking'])
 page=br.new_page(viewport={'width':320,'height':320});errs=[]
 page.on('pageerror',lambda e:errs.append(str(e)))
 page.goto('http://127.0.0.1:8877/rooms/astra/walking-lab-direct/?clothes=bake',wait_until='domcontentloaded',timeout=120000)
 page.wait_for_function('window.xbotDirect && window.xbotDirect.ignis.cloth',timeout=70000)
 page.evaluate('xbotDirect.renderer.setAnimationLoop(null)')
 for n in clips:
  for i in range(frames):
   x=page.evaluate('''([name,phase])=>{
    const d=xbotDirect, a=d.baseActions[name].action;
    for(const [k,v] of Object.entries(d.baseActions))v.action.reset().play().setEffectiveTimeScale(1).setEffectiveWeight(k===name?1:0);
    for(const v of Object.values(d.additiveActions))v.action.setEffectiveWeight(0);
    a.time=a.getClip().duration*phase;
    d.mixer.update(0);d.draw();
    const t=d.ignis;
    function encode(mesh){
     const x=mesh.geometry.attributes.ignisClothEase.array, y=Int16Array.from(x,v=>Math.round(v/.00005));
     const bytes=new Uint8Array(y.buffer);let str='';
     for(let i=0;i<bytes.length;i+=16000)str+=String.fromCharCode(...bytes.slice(i,i+16000));
     return btoa(str);
    }
    return {measure:t.cloth.measurement,shirt:encode(t.skins.shirt),pants:encode(t.pants)};
   }''',phased(n,i))
   records.append({'clip':n,'phase':i/frames,'measurement':x['measure']})
   for k in parts:parts[k].append(base64.b64decode(x[k]))
  print('BAKED',n,frames,flush=True)
 assert not errs,errs
 br.close()
for k,x in parts.items():
 assert len(x)==frames*len(clips) and all(len(z)==len(x[0]) for z in x)
 (d/f'wardrobe-{k}.i16').write_bytes(b''.join(x))
(d/'wardrobe-phases.json').write_text(json.dumps({'frames':frames,'clips':clips,'unit':.00005}))
(p/'captures-performance'/'ignis-clothes-whole-surface-solve.json').write_text(json.dumps(records))
for k in ('tee','chinos'):
 a=[r['measurement'][k] for r in records]
 print(k,'penetrating vertices median',statistics.median(v['insideBefore'] for v in a),'->',statistics.median(v['insideAfter'] for v in a),flush=True)
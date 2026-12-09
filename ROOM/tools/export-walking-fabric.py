
import json,base64,os,sys,struct
from pathlib import Path
from playwright.sync_api import sync_playwright
r=Path(__file__).parent
d=r/'wardrobe'/'walking-fabric';d.mkdir(exist_ok=True)
URL='http://127.0.0.1:8877/rooms/astra/walking-lab/?action=walk&cloth=previous'
with sync_playwright() as pw:
 br=pw.chromium.launch(executable_path=r'C:\Program Files\Google\Chrome\Application\chrome.exe',args=['--enable-unsafe-swiftshader','--disable-background-networking'])
 pg=br.new_page(viewport={'width':480,'height':360});errs=[]
 pg.on('pageerror',lambda e:(errs.append(str(e)),print('PAGE',e,flush=True)))
 pg.goto(URL,wait_until='domcontentloaded',timeout=120000);pg.wait_for_function('window.walkingLab?.target',timeout=120000)
 m=pg.evaluate('''() => {
  const a=walkingLab;a.renderer.setAnimationLoop(null);
  Object.entries(a.baseActions).forEach(([n,z])=>z.action.reset().play().setEffectiveWeight(n==='walk'?1:0));
  Object.values(a.additiveActions).forEach(z=>z.action.setEffectiveWeight(0));
  const {target:t}=a,{THREE}=a;const V=THREE.Vector3;
  const shoes=[];t.root.traverse(o=>{if(o.isSkinnedMesh&&o.parent?.name?.startsWith('Sneaker_')&&o.visible){
   if(/Cupsole|Gum_Tread|Upper/i.test(o.material.name))shoes.push(o);
  }});
  a.clothExport={shirt:t.skins.shirt,pants:t.pants,body:t.skins.body,...Object.fromEntries(shoes.map((o,i)=>['shoe'+i,o]))};
  const out={duration:a.baseActions.walk.action.getClip().duration,n:48,items:{}};
  for(const [name,o] of Object.entries(a.clothExport)){
    o.updateWorldMatrix(true,false);
    const p=o.geometry.attributes.position,rest=[];
    for(let i=0;i<p.count;i++)rest.push(...new V().fromBufferAttribute(p,i).applyMatrix4(o.matrixWorld).toArray());
    const inv=new THREE.Matrix3().setFromMatrix4(o.matrixWorld.clone().invert());
    out.items[name]={n:p.count,rest,faces:o.geometry.index?Array.from(o.geometry.index.array):Array.from({length:p.count},(_,i)=>i),inverseLinear:inv.toArray()};
  } return out;
 }''')
 (d/'meta.json').write_text(json.dumps(m))
 print({k:x['n'] for k,x in m['items'].items()},flush=True)
 f={k:(d/f'{k}.f32').open('wb') for k in m['items']}
 try:
  for i in range(m['n']):
   batch=pg.evaluate('''({i,count})=>{
    const a=walkingLab; const action=a.baseActions.walk.action;
    action.time=i/count*action.getClip().duration;a.step(0);
    const v=new a.THREE.Vector3(),result={};
    for(const [name,o] of Object.entries(a.clothExport)){
     o.updateWorldMatrix(true,false);o.skeleton.update();
     const n=o.geometry.attributes.position.count, p=new Float32Array(n*3);
     for(let j=0;j<n;j++){o.getVertexPosition(j,v).applyMatrix4(o.matrixWorld).toArray(p,j*3);}
     const bytes=new Uint8Array(p.buffer);let seq='';
     for(let j=0;j<bytes.length;j+=32768)seq+=String.fromCharCode(...bytes.subarray(j,j+32768));
     result[name]=btoa(seq);
    }
    return result;
   }''',{'i':i,'count':m['n']})
   for k,v in batch.items():f[k].write(base64.b64decode(v))
   if i%12==0:print('pose',i,flush=True)
 finally:
  for f0 in f.values():f0.close()
 assert not errs,errs
 br.close()

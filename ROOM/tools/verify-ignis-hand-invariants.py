from playwright.sync_api import sync_playwright
import math
url='http://127.0.0.1:8877/rooms/astra/walking-lab-direct/?action=walk'
with sync_playwright() as pw:
 br=pw.chromium.launch(executable_path=r'C:\Program Files\Google\Chrome\Application\chrome.exe',args=['--enable-unsafe-swiftshader'])
 page=br.new_page(viewport={'width':480,'height':280})
 results={}
 for k in ['original','fixed']:
  page.goto(url+'&hands='+k,wait_until='domcontentloaded')
  page.wait_for_function('window.xbotDirect',timeout=120000)
  results[k]=page.evaluate("""()=>{
   const d=xbotDirect,b=d.ignis.rig.bones,V=d.camera.position.constructor;
   const result={};d.renderer.setAnimationLoop(null);
   const get=(n)=>b[n].getWorldPosition(new V());
   function samples(vals){return vals.map(w=>{
    for(const [k,{action:a}] of Object.entries(d.baseActions)){a.reset().play().setEffectiveWeight(w[k]??0);a.time=a.getClip().duration*w.phase;}
    d.mixer.update(0);d.ignis.update(d.baseActions,d.additiveActions);
    const unaffected=['pelvis','spine_05','head','upperarm_l','upperarm_r','lowerarm_l','lowerarm_r','foot_l','foot_r'].flatMap(n=>[...b[n].quaternion.toArray(),...b[n].position.toArray()]);
    const arms=['l','r'].map(s=>{
     const h=get('hand_'+s),f=h.clone().sub(get('lowerarm_'+s)),m=get('middle_01_'+s).sub(h);
     return f.angleTo(m)*180/Math.PI;});
    return {unaffected,arms};
   })}
   for(const k of ['idle','walk','run'])result[k]=samples(Array.from({length:36},(_,i)=>({[k]:1,phase:i/36})));
   result.blends=samples(Array.from({length:19},(_,i)=>({idle:Math.max(0,1-i/9),walk:i<=9?i/9:1-(i-9)/9,run:Math.max(0,(i-9)/9),phase:i/19})));
   return result;
  }""")
 for k,d in results['fixed'].items():
  original=results['original'][k]
  assert all(q['unaffected']==p['unaffected'] for q,p in zip(d,original)),k
  a=max(max(q['arms']) for q in d)
  assert a<18,k
  print(k,len(d),'untouched body transforms; max wrist deflection',round(a,2),flush=True)
 print('HAND_INVARIANTS_OK')

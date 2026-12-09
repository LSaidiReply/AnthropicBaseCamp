
import base64,json,sys
from pathlib import Path
from playwright.sync_api import sync_playwright
d=Path(__file__).parent/'captures-performance'
angles=[('face',0),('profil',90),('dos',168)]
url='http://127.0.0.1:8877/rooms/astra/?t=3&still'
with sync_playwright() as pw:
 b=pw.chromium.launch(executable_path=r'C:\Program Files\Google\Chrome\Application\chrome.exe',args=['--enable-unsafe-swiftshader','--disable-background-networking'])
 data={}
 for variant in ('natif',):
  page=b.new_page(viewport={'width':960,'height':820});errs=[]
  page.on('pageerror',lambda e:(errs.append(str(e)),print('PAGE',e,flush=True)))
  page.on('console',lambda m:(errs.append(m.text),print(m.text[:2400],flush=True)) if m.type=='error' and '404' not in m.text else None)
  page.goto(url+('&proportions=previous' if variant=='unreal' else ''),wait_until='domcontentloaded',timeout=120000)
  page.wait_for_function('window.astra?.restoredBody && document.querySelector(".ui span").textContent !== "loading"',timeout=100000)
  page.evaluate('''() => {const a=astra;a.manualPhysics=true;a.r3f().setFrameloop('never')}''')
  data[variant]={}
  for label,t in [('marche',3.1),('flexion',6.4666667),('assis',8.7)]:
   data[variant][label]=page.evaluate('''t=>{
    const a=astra,{THREE,rig,performer,physics}=a,V=THREE.Vector3;performer.restart(0);
    for(let i=0;i<Math.round(t*30);i++){performer.update(1/30);physics.step(i===0?0:1/30,performer.seatedness(performer.time));}
    rig.finish(performer.time);a.fitJerseyAtCurrentPose();
    const st=a.r3f();
    if(!st.scene.getObjectByName('unreal-study-fill')){
     const l=new THREE.HemisphereLight(0xfffaf0,0x535766,1.28);l.name='unreal-study-fill';st.scene.add(l);
    }
    const p=n=>rig.bones[n].getWorldPosition(new V()),q=p('upperarm_l').lerp(p('upperarm_r'),.5);
    const lat=p('upperarm_l').sub(p('upperarm_r')).setY(0).normalize(),fw=new V().crossVectors(lat,new V(0,1,0)).normalize();
    const angle=(a,b)=>{const d=p(a).sub(p(b));return THREE.MathUtils.radToDeg(Math.atan2(d.dot(fw),d.y))};
    const pants=a.scene.getObjectByName('Recut_Chino'),arr=pants.geometry.attributes.position.array;
    let h=2166136261;for(const x of arr)h=Math.imul(h^Math.round(x*1e5),16777619);
    const face=a.restoredBody.face,body=a.restoredBody.body;
    const s=face.geometry.attributes.position.count;
    let top=-Infinity;face.skeleton.update();for(let i=0;i<s;i++)top=Math.max(top,face.getVertexPosition(i,new V()).applyMatrix4(face.matrixWorld).y);
    return {fw:fw.toArray(),lat:lat.toArray(),upper:q.toArray(),pelvis:p('pelvis').toArray(),
     head:p('head').toArray(),headTop:top,neckMM:1000*(p('head').distanceTo(p('neck_02'))+p('neck_02').distanceTo(p('neck_01'))),
     headShouldersMM:1000*p('head').distanceTo(q),trunk:angle('spine_05','pelvis'),neck:angle('head','neck_01'),pantsHash:h>>>0,bodyVertices:body.geometry.attributes.position.count,shirtVertices:a.restoredBody.shirt.geometry.attributes.position.count,sets:[body.userData.influenceSets,a.restoredBody.shirt.userData.influenceSets]};
   }''',t)
   ref=data['natif'][label]
   views=[('entier',90)]
   for key,ang in views:
    content=page.evaluate('''({ref,key,ang})=>{
     const a=astra,{THREE}=a,V=THREE.Vector3,st=a.r3f();
     const frame=key==='entier'?2.40:.76, ratio=st.size.width/st.size.height;
     const distance=1.60;
     const c=new THREE.PerspectiveCamera(THREE.MathUtils.radToDeg(2*Math.atan(frame/(2*distance))),ratio,.03,50);
     const f=new V().fromArray(ref.fw),l=new V().fromArray(ref.lat),p=new V().fromArray(ref.upper);
     if(key==='entier')p.fromArray(ref.pelvis).setY(.83);else p.y+=.21;
     const n=ang*Math.PI/180;
     c.position.copy(p).addScaledVector(f,distance*Math.cos(n)).addScaledVector(l,distance*Math.sin(n));
     if(key==='entier')c.position.y+=.21;
     c.lookAt(p);c.updateMatrixWorld(true);
     st.camera.position.copy(c.position);st.camera.fov=c.fov;st.camera.updateProjectionMatrix();
     st.controls.target.copy(p);st.controls.update();
     if(key==='entier'){const bg=st.scene.background;st.scene.background=new THREE.Color(0x282e37);st.gl.clear();st.gl.render(st.scene,c);st.scene.background=bg;}
     else st.advance(performance.now(),true);
     return st.gl.domElement.toDataURL('image/jpeg',.91).split(',')[1];
    }''',dict(ref=ref,key=key,ang=ang))
    (d/f'sources-astra-{variant}-{label}-{key}.jpg').write_bytes(base64.b64decode(content))
  assert not errs,errs
  assert all(x['bodyVertices']==32334 and x['shirtVertices']==10282 and abs(x['neckMM']-115.025)<.03 for x in data[variant].values()),data
  old=json.loads((d/'sources-astra-mesures.json').read_text())['unreal']
  assert all(x['pantsHash']==old[k]['pantsHash'] for k,x in data[variant].items()),'The approved pants changed'
  page.close()
 b.close()
(d/'sources-astra-natif-mesures.json').write_text(json.dumps(data,indent=2))
print(json.dumps(data))

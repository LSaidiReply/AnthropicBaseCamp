from playwright.sync_api import sync_playwright
from PIL import Image,ImageDraw,ImageFont
from pathlib import Path
import math,json,base64,io,sys
out=Path('captures-performance')
base='http://127.0.0.1:8877/rooms/astra/'
with sync_playwright() as pw:
 br=pw.chromium.launch(executable_path=r'C:\Program Files\Google\Chrome\Application\chrome.exe',args=['--enable-unsafe-swiftshader','--disable-background-networking'])
 pg=br.new_page(viewport={'width':960,'height':540},device_scale_factor=1)
 errors=[]; bad=[]
 pg.on('pageerror',lambda e: errors.append(str(e)))
 pg.on('console',lambda m: print(m.text,flush=True) if m.type=='error' else None)
 pg.on('requestfailed',lambda r: print('request failed',r.url,flush=True))
 pg.on('response',lambda r: bad.append((r.status,r.url)) if r.status>=400 else None)
 pg.goto(base+'?still&look=blender&capture',wait_until='domcontentloaded')
 pg.wait_for_function('window.astra?.tour?.t!==undefined',timeout=120000)
 pg.evaluate('astra.r3f().advance(0,true)')
 print('ROOM_READY',pg.url,flush=True)
 report=pg.evaluate("""()=>{
  const {THREE:T,room,rig,tour:a}=astra;
  const boxes=['LoungeChair','SideTableWood','Sideboard','FloorLamp','FloorPlant'].map(n=>[n,new T.Box3().setFromObject(room.getObjectByName(n))]);
  const check=['pelvis','hand_l','hand_r','lowerarm_l','lowerarm_r','foot_l','foot_r','ball_l','ball_r','calf_l','calf_r'];
  const b=rig.bones,p=(n)=>b[n].getWorldPosition(new T.Vector3()), rows=[];
  for(let i=0;i<=Math.ceil((a.end+2.7)*12);i++){
   const t=i/12;astra.cueUpdate(t);astra.sampleCamera();const ca=astra.cameraAudit;
   const hit=[];
   for(const name of check){
    const w=p(name);
    for(const [f,box] of boxes)if(box.containsPoint(w))hit.push([name,f]);
   }
   const contact=['l','r'].map(side=>['foot','ball'].map(k=>a.shoe.samples[side][k]?.d??1));
   const stance=['l','r'].map(side=>['foot','ball'].map(k=>a.shoe.samples[side][k]?.at?.toArray()??[]));
   rows.push({t,root:a.at.toArray(),face:a.faceWeights,hit,contact,stance,
    heading:a.heading.toArray(),phase:a.plantPhase,dist:a.d,correction:a.floorCorrection,shot:ca.shot,blocked:ca.blocked,bound:Math.max(...ca.frame.flatMap(x=>[Math.abs(x[0]),Math.abs(x[1])]))});
  }
  return {rows,lap:a.lap,end:a.end,faceParts:a.face.parts.length,mesh:astra.avatar.skins.body.geometry.attributes.position.count,rig:astra.nativeSkeleton.bones.length}
 }""")
 rows=report['rows'];print('length',report['lap'],'end',report['end'],'rows',len(rows),'rig',report['rig'],'mesh',report['mesh'],'face parts',report['faceParts'],flush=True)
 print('contacts range',min(min(map(min,r['contact'])) for r in rows),max(min(map(min,r['contact'])) for r in rows),'y offset',min(r['correction'] for r in rows),max(r['correction'] for r in rows),flush=True)
 print('max frame',max(r['bound'] for r in rows),'blocked',[(r['t'],r['blocked']) for r in rows if r['blocked']][:25],flush=True)
 print('objects overlap',[(round(r['t'],2),r['hit']) for r in rows if r['hit']][:30],flush=True)
 print('blink',max(r['face']['eyeBlinkLeft'] for r in rows),'eyes',max(r['face']['eyeLookOutLeft'] for r in rows),flush=True)
 (out/'ignis-room-tour-audit.json').write_text(json.dumps(report))
 snap=pg.evaluate
 sheet=Image.new('RGB',(960,4*290),'#141821');draw=ImageDraw.Draw(sheet);font=ImageFont.truetype(r'C:\Windows\Fonts\segoeui.ttf',16)
 js="""({t,close})=>{
  astra.cueUpdate(t);astra.sampleCamera();const {gl,camera}=astra.r3f();
  if(close){const {tour:a,THREE:T}=astra,h=astra.rig.bones.head.getWorldPosition(new T.Vector3());
   let d=a.heading.clone().multiplyScalar(.78).add(new T.Vector3(a.heading.z,.08,-a.heading.x).multiplyScalar(.35));camera.position.copy(h).add(d);camera.fov=36;camera.updateProjectionMatrix();camera.lookAt(h.clone().add(new T.Vector3(0,-.055,0)));camera.updateMatrixWorld(true);}
  astra.manualCamera=true;astra.r3f().advance(t*1000,true);
  astra.manualCamera=false;
  return gl.domElement.toDataURL('image/jpeg',.94);
 }"""
 for i,t in enumerate([.35,2.1,3.8,5.4,6.8,8.35,10.3,report['end']+1.01]):
  jpg=snap(js,dict(t=t,close=i>=6))
  im=Image.open(io.BytesIO(base64.b64decode(jpg.split(',')[1])))
  x,y=(i%2)*480,(i//2)*290
  sheet.paste(im.resize((480,270)),(x,y));draw.text((x+10,y+270),f"{t:.2f} s  "+('Face inspection' if i>=6 else 'Room tracking'),font=font,fill='white')
 sheet.save(out/'Ignis-Astra-Route-Angles.jpg',quality=92)
 assert not errors,errors
 assert not [x for x in bad if not x[1].endswith('favicon.ico')],bad
 assert report['rig']==342 and report['mesh']>32000 and report['faceParts']>=5
 assert report['lap']>10 and rows[-1]['dist']>20 and rows[-1]['face']['mouthSmileLeft']>=0
 assert max(r['face']['eyeBlinkLeft'] for r in rows)>.8
 print('TOUR_SMOKE_OK',flush=True)



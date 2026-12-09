
import json,sys,base64,subprocess,math
from pathlib import Path
from PIL import Image,ImageDraw,ImageFont
from playwright.sync_api import sync_playwright
d=Path(__file__).parent/'captures-performance';cache=d/'film-scenario-ignis';cache.mkdir(exist_ok=True)
root='http://127.0.0.1:8877/rooms/astra/?t=0&still'
fps=24
init='''()=>{
 const a=astra;const {THREE,rig,performer:k,physics}=a,st=a.r3f();
 st.setFrameloop('never');a.manualPhysics=true;
 const hero={pos:st.camera.position.toArray(),target:st.controls.target.toArray(),fov:st.camera.fov};
 const V=THREE.Vector3;const v=()=>new V(), p=n=>rig.bones[n].getWorldPosition(v());
 const shoe=[];
 a.scene.traverse(o=>{if(o.isSkinnedMesh&&o.userData.supportSole)shoe.push(o)});
 if(!shoe.length)throw Error('Missing calibrated shoes');
 const all=[p('foot_l'),p('foot_r')];
 const low={l:[],r:[]};
 for(const o of shoe){
  const n=o.geometry.attributes.position.count,side=o.parent.name.endsWith('L')?'l':'r';
  const step=Math.max(1,Math.floor(n/220));
  low[side].push({o,ids:Array.from({length:Math.ceil(n/step)},(_,i)=>i*step)});
 }
 function advance(t){
  const j=Math.round(120*t);
  if(a.captureIndex==null||j<a.captureIndex){
   k.restart(0);k.update(0);physics.step(0,k.seatedness(0));a.captureIndex=0;
  }
  for(let i=a.captureIndex+1;i<=j;i++){k.update(1/120);physics.step(1/120,k.seatedness(k.time));}
  a.captureIndex=j; a.fitJerseyAtCurrentPose();
 }
 a.captureNative=(t,view,withImage=true)=>{
  advance(t);
  const target=p('pelvis'),foots={};
  for(const s of ['l','r']){
   const z=v();let gap=Infinity;
   for(const {o,ids} of low[s]){
    o.skeleton.update();
    for(const i of ids){o.getVertexPosition(i,z).applyMatrix4(o.matrixWorld);gap=Math.min(gap,z.y-k.floorAt(z.x,z.z));}
   }
   foots[s]={gap:1000*gap,authored:k.soleLow(s).d*1000,xyz:p('foot_'+s).toArray()};
  }
  const pos=p('head'),neck=p('neck_01'),headQ=rig.bones.head.getWorldQuaternion(new THREE.Quaternion()).multiply(k.rt.restQ.head.clone().invert());
  const gaze=new V(0,0,1).applyQuaternion(headQ);
  const look=k.screen.clone().sub(pos).normalize();
  const hand={l:p('hand_l').toArray(),r:p('hand_r').toArray()};
  const phase=k.segs.find(s=>t<s.start+s.len)?.role??'seated';
  const data={t,phase,foots,hip:target.toArray(),head:pos.toArray(),neck:neck.toArray(),hand,
   gazeOffsetDeg:THREE.MathUtils.radToDeg(gaze.angleTo(look)),seat:k.seatedness(t),
   seatError:target.distanceTo(k.pelvisSeat),rig:a.nativeSkeleton?.bones.length,
   onNativeRig:a.restoredBody.body.skeleton===a.nativeSkeleton,shirt:a.restoredBody.shirt.geometry.attributes.position.count,
   body:a.restoredBody.body.geometry.attributes.position.count,contact:physics.penetration().after};
  if(withImage){
   const c=st.camera,focus=target.clone().setY(.95);
   if(view==='hero'){
    c.position.fromArray(hero.pos);st.controls.target.fromArray(hero.target);c.fov=hero.fov;
   }else{
    const f=t<4.2?k.screen.clone().sub(target).setY(0).normalize():k.chairFwd;
    const lat=v().crossVectors(new V(0,1,0),f).normalize();
    if(t>5.6)focus.y=.74;
    c.position.copy(focus).addScaledVector(lat,t<4.2?1.52:1.55).addScaledVector(f,t<4.2?1.08:1.51).add(new V(0,.27,0));
    st.controls.target.copy(focus);c.fov=56;
   }
   c.updateProjectionMatrix();st.controls.update();st.advance(performance.now(),true);
   data.image=st.gl.domElement.toDataURL('image/jpeg',.91).split(',')[1];
  }
  return data;
 };
 return {hero, native:a.nativeRoom,duration:k.total,start:a.captureIndex};
}'''
with sync_playwright() as pw:
 br=pw.chromium.launch(executable_path=r'C:\Program Files\Google\Chrome\Application\chrome.exe',args=['--enable-unsafe-swiftshader','--disable-background-networking'])
 pg=br.new_page(viewport={'width':960,'height':540});err=[]
 pg.on('pageerror',lambda e:(err.append(str(e)),print('PAGE',e,flush=True)))
 pg.on('console',lambda m:(err.append(m.text[:900]),print('CONSOLE',m.text[:900],flush=True)) if m.type=='error' and '404' not in m.text else None)
 pg.goto(root,wait_until='domcontentloaded',timeout=120000);pg.wait_for_function('window.astra?.nativeRoom',timeout=120000)
 report=pg.evaluate(init);print(report,flush=True)
 samples=pg.evaluate('''() => Array.from({length:135},(_,i)=>astra.captureNative(i/15,'hero',false))''')
 (d/'Astra-scenario-Ignis-mesures.json').write_text(json.dumps(samples,indent=2))
 assert all(r['onNativeRig'] and r['rig']==342 and r['body']==32334 for r in samples)
 assert max(s['seat'] for s in samples)>.98
 standing=[r for r in samples if .8<=r['t']<=4.45]
 gap=max(min(r['foots'][s]['gap'] for s in 'lr') for r in standing)
 print('standing gap max mm',round(gap,2),'seat distance M',round(samples[-1]['seatError'],3),'gaze angle',round(samples[-1]['gazeOffsetDeg'],1),flush=True)
 for time,label in [(1.1,'entree'),(3.08,'marche'),(5.31,'virage'),(6.48,'descente'),(8.7,'assis')]:
  view='hero' if time<1.5 or time>8 else 'side'
  r=pg.evaluate('({t,v})=>astra.captureNative(t,v)',dict(t=time,v=view));(d/f'Astra-Ignis-{label}.jpg').write_bytes(base64.b64decode(r.pop('image')))
 assert not err,err
 if '--film' in sys.argv:
  for i in range(math.ceil(9.1*fps)):
   r=pg.evaluate('t=>astra.captureNative(t,"hero")',i/fps)
   (cache/f'{i:04d}.jpg').write_bytes(base64.b64decode(r['image']))
   if i%48==0:print('movie',i,flush=True)
  assert not err,err
 br.close()
if '--film' in sys.argv:
 out=d/'Astra-Ignis-scenario-complet.mp4'
 subprocess.run(['ffmpeg','-hide_banner','-y','-loglevel','error','-framerate',str(fps),'-i',str(cache/'%04d.jpg'),'-frames:v',str(math.ceil(9.1*fps)),'-c:v','libx264','-preset','medium','-crf','20','-pix_fmt','yuv420p','-movflags','+faststart',str(out)],check=True)
 subprocess.run(['ffprobe','-v','error','-show_entries','format=duration,size:stream=codec_name,width,height','-of','json',str(out)],check=True)

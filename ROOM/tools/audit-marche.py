
import sys,json,base64,functools,http.server,threading
from pathlib import Path
from playwright.sync_api import sync_playwright
r=Path(__file__).parent; d=r/'captures-performance'; mode=sys.argv[1]
server=http.server.ThreadingHTTPServer(('127.0.0.1',0),functools.partial(http.server.SimpleHTTPRequestHandler,directory=r/'docs'))
threading.Thread(target=server.serve_forever,daemon=True).start()
try:
 with sync_playwright() as pw:
  b=pw.chromium.launch(executable_path=r'C:\Program Files\Google\Chrome\Application\chrome.exe',args=['--enable-unsafe-swiftshader','--disable-background-networking'])
  p=b.new_page(viewport={'width':960,'height':650});errors=[]
  p.on('pageerror',lambda e:(errors.append(str(e)),print('PAGE ERROR',e,flush=True)))
  p.on('console',lambda m:errors.append(m.text[:600]) if m.type=='error' and '404' not in m.text else None)
  p.goto(f'http://127.0.0.1:{server.server_port}/rooms/astra/?t=0&still'+('&gait=previous' if mode=='avant' else ''),wait_until='domcontentloaded',timeout=120000)
  p.wait_for_function('window.astra?.restoredBody?.source',timeout=120000)
  frames=p.evaluate('''() => {
   const a=astra,{THREE,rig,performer:k,physics}=a,V=THREE.Vector3,Q=THREE.Quaternion;
   const st=a.r3f();st.setFrameloop('never');a.manualPhysics=true;
   const p=n=>rig.bones[n].getWorldPosition(new V()), out=[];
   const shoes={};for(const s of ['l','r']){
    const soles=[];a.scene.getObjectByName('Sneaker_'+s.toUpperCase()).traverse(o=>{if(o.isSkinnedMesh&&o.userData.supportSole)soles.push(o)});
    shoes[s]=soles;
   }
   const actual=s=>{
    let d=Infinity,z=new V();
    for(const o of shoes[s]){
     o.updateWorldMatrix(true,false);o.skeleton.update();
     for(let i=0;i<o.geometry.attributes.position.count;i++){
      o.getVertexPosition(i,z).applyMatrix4(o.matrixWorld);
      d=Math.min(d,z.y-k.floorAt(z.x,z.z));
     }
    }return d;
   };
   const deg=THREE.MathUtils.radToDeg;
   function sample(){
    const t=k.time,pel=p('pelvis'),span=p('upperarm_l').sub(p('upperarm_r')).setY(0).normalize(),fw=span.clone().cross(new V(0,1,0));
    const at={},mm={};
    for(const s of ['l','r']){
     const f=rig.bones['foot_'+s], q=f.getWorldQuaternion(new Q()).multiply(k.rt.restQ['foot_'+s].clone().invert());
     const z=new V(0,0,1).applyQuaternion(q),v=new V(0,1,0).applyQuaternion(q), ankle=p('foot_'+s),sole=k.soleLow(s);
     at[s]={gap:1000*sole.d,actual:1000*actual(s),heel:1000*k.soleLow(s,['foot']).d,toe:1000*k.soleLow(s,['ball']).d,
      place:sole.at?.toArray(),ankle:ankle.toArray(),pitch:deg(Math.atan2(z.y,Math.hypot(z.x,z.z))),
      yaw:deg(Math.atan2(z.dot(span),z.dot(fw))),roll:deg(Math.asin(v.dot(span))),plant:k.legDbg[s].planted,lock:k.legDbg[s].lockW,dbg:{...k.legDbg[s]}};
    }
    out.push({t,pel:pel.toArray(),fw:fw.toArray(),feet:at});
   }
   k.restart(0);for(let i=0;i<=Math.ceil((k.segs.find(s=>s.role==='walk').len+.1)*60);i++){
    k.update(i?1/60:0);physics.step(i?1/60:0,k.seatedness(k.time));rig.finish(k.time);sample();
   }
   return out;
  }''')
  (d/f'marche-{mode}.json').write_text(json.dumps(frames,indent=2))
  print('metrics',len(frames),flush=True)
  times=[2.17,2.43,2.65,2.93,3.10,3.33,3.65,4.0,6.4666667]
  if len(sys.argv)>2:times=list(map(float,sys.argv[2:]))
  for t in times:
   views=['profil','face','dos','appui'] if t<5 else ['dos','profil']
   for key in views:
    content=p.evaluate('''({t,key})=>{
     const a=astra,{THREE,rig,performer:k,physics}=a,V=THREE.Vector3,st=a.r3f();
     k.restart(0);for(let i=0;i<=Math.round(t*60);i++){k.update(i?1/60:0);physics.step(i?1/60:0,k.seatedness(k.time));}
     rig.finish(k.time);a.fitJerseyAtCurrentPose();
     const bones=a.scene;
     const p=n=>rig.bones[n].getWorldPosition(new V()),lat=p('upperarm_l').sub(p('upperarm_r')).setY(0).normalize(),fw=lat.clone().cross(new V(0,1,0));
     const pelvis=p('pelvis'), foot=p('foot_l').lerp(p('foot_r'),.5), close=key==='appui';
     const at=close?foot.clone().setY(.22):pelvis.clone().setY(t>5?.85:.91);
     const span=close?.69:2.17, dist=close?1.27:1.75,ang={profil:90,face:18,dos:165,appui:75}[key]*Math.PI/180;
     const c=new THREE.PerspectiveCamera(THREE.MathUtils.radToDeg(2*Math.atan(span/(2*dist))),st.size.width/st.size.height,.03,30);
     c.position.copy(at).addScaledVector(fw,dist*Math.cos(ang)).addScaledVector(lat,dist*Math.sin(ang));c.position.y+=close?.08:.09;
     c.lookAt(at);c.updateMatrixWorld(true);
     const audit='gait-review-floor',sc=st.scene;
     if(!sc.getObjectByName(audit)){
      const plane=new THREE.Mesh(new THREE.PlaneGeometry(200,200),new THREE.MeshStandardMaterial({color:0x545b64,roughness:.94}));
      plane.rotation.x=-Math.PI/2;plane.position.y=-.001;plane.receiveShadow=true;plane.name=audit;sc.add(plane);
      const grid=new THREE.GridHelper(16,160,0x645e58,0x686f77);grid.position.y=-.0002;sc.add(grid);
      const fill=new THREE.HemisphereLight(0xfff9f0,0x818893,1.30);sc.add(fill);
      // Isolated diagnostic render: remove real-time duplicate furniture that would occlude the feet.
      sc.children.filter(o=>o.isGroup&&!o.getObjectByName('Unreal_Original_Body')).forEach(o=>{if(o.children.some(c=>/Eames|Shadow/.test(c.name)))o.visible=false;});
     }
     sc.getObjectByName(audit).position.y=k.floorAt(foot.x,foot.z)-.001;
     for(const o of sc.children)if(o.type==='GridHelper')o.position.y=k.floorAt(foot.x,foot.z)-.0002;
     sc.background=new THREE.Color(0x303743);
     st.gl.clear();st.gl.render(sc,c);
     return st.gl.domElement.toDataURL('image/jpeg',.91).split(',')[1];
    }''',dict(t=t,key=key))
    (d/f'marche-{mode}-{round(t*100):04d}-{key}.jpg').write_bytes(base64.b64decode(content))
   print('captures',t,flush=True)
  b.close()
  assert not errors,errors
finally:server.shutdown()

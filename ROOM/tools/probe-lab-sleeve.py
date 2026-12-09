
import json
from playwright.sync_api import sync_playwright
with sync_playwright() as pw:
 br=pw.chromium.launch(executable_path=r'C:\Program Files\Google\Chrome\Application\chrome.exe',args=['--enable-unsafe-swiftshader'])
 p=br.new_page(viewport={'width':620,'height':430})
 p.goto('http://127.0.0.1:8877/rooms/astra/walking-lab/?action=walk',wait_until='domcontentloaded');p.wait_for_function('window.walkingLab?.target',timeout=120000)
 print(p.evaluate('''() => {
 const a=walkingLab,{THREE,target:t}=a,V=THREE.Vector3;
 a.renderer.setAnimationLoop(null);
 Object.entries(a.baseActions).forEach(([n,z])=>z.action.reset().play().setEffectiveWeight(n==='walk'?1:0));
 const out=[];
 for(const [i,x,y] of [[25,411,220],[33,412,214],[33,407,229],[25,405,232]]){
  a.baseActions.walk.action.time=i*.61/24;a.step(0);
  const at=t.rig.bones.spine_03.getWorldPosition(new V()).setY(1.34);
  a.camera.position.copy(at).add(new V(.38,.095,-1).normalize().multiplyScalar(1.43));
  a.camera.near=.04;a.camera.fov=34;a.camera.updateProjectionMatrix();a.camera.lookAt(at);a.camera.updateMatrixWorld(true);
  const ray=new THREE.Raycaster();ray.setFromCamera(new THREE.Vector2(x/620*2-1,-y/430*2+1),a.camera);
  const row=[];
  for(const name of ['body','shirt']){
   const o=t.skins[name],h=ray.intersectObject(o,false)[0];
   if(!h?.face){row.push(null);continue;}
   const coords=o.geometry.attributes.position, ixs=[h.face.a,h.face.b,h.face.c];
   row.push({name,dist:h.distance,pts:ixs.map(j=>new V().fromBufferAttribute(coords,j).toArray()), mask:ixs.map(j=>o.geometry.attributes.opaqueSleeveSkin?.getX(j))});
  }out.push(row);
 }return out;
 }'''))
 br.close()

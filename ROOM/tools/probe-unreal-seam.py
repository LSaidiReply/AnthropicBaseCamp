
import json
from pathlib import Path
from playwright.sync_api import sync_playwright
with sync_playwright() as pw:
 b=pw.chromium.launch(executable_path=r'C:\Program Files\Google\Chrome\Application\chrome.exe',args=['--enable-unsafe-swiftshader'])
 p=b.new_page(viewport={'width':480,'height':360});p.goto('http://127.0.0.1:8877/rooms/astra/?t=3&still');p.wait_for_function('window.astra?.restoredBody?.source')
 print(p.evaluate('''async()=>{
 const a=astra,{THREE,rig,performer,physics}=a,V=THREE.Vector3;
 const {body,face,shirt}=a.restoredBody;
 const {anchors,faceSeamCopies}=await (await fetch('../../characters/ignis/full-body.json')).json();
 a.manualPhysics=true;a.r3f().setFrameloop('never');
 const stats=a=>{a.sort((a,b)=>a-b);return [a[0],a[46],a[87],a.at(-1)]};
 const out={};
 for(const [key,t] of [['walk',3.1],['bend',6.4666667],['seat',8.7]]){
  performer.restart(0);for(let i=0;i<Math.round(t*30);i++){performer.update(1/30);physics.step(i===0?0:1/30,performer.seatedness(performer.time));}rig.finish(performer.time);
  const x=new V(),y=new V();
  out[key]=stats(anchors.map(([bi,fi])=>1000*body.getVertexPosition(bi,x).applyMatrix4(body.matrixWorld).distanceTo(face.getVertexPosition(fi,y).applyMatrix4(face.matrixWorld))));
 }
 return out;
 }'''))
 b.close()

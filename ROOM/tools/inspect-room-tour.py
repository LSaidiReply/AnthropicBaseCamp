from playwright.sync_api import sync_playwright
with sync_playwright() as pw:
 b=pw.chromium.launch(executable_path=r'C:\Program Files\Google\Chrome\Application\chrome.exe',args=['--enable-unsafe-swiftshader'])
 p=b.new_page(viewport={'width':960,'height':650})
 p.on('pageerror',lambda e: print(e,flush=True))
 p.goto('http://127.0.0.1:8877/rooms/astra/?look=blender&still')
 p.wait_for_function('window.astra?.rig',timeout=90000)
 print(p.evaluate("""()=>{let {room,THREE:T,rig,scene}=astra;let d={};room.children.forEach(o=>{if(!o.isLight){let b=new T.Box3().setFromObject(o);d[o.name]=[b.min,b.max].map(x=>x.toArray().map(n=>+n.toFixed(2)))}});let faces=[];scene.traverse(o=>{if(o.morphTargetDictionary)faces.push([o.name,Object.keys(o.morphTargetDictionary).slice(0,100)])});return {d,faces,eye:Object.keys(rig.bones).filter(k=>k.toLowerCase().includes('eye'))}}"""))

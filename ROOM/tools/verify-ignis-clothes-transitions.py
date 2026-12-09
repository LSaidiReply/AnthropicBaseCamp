from pathlib import Path
import base64,io,json
from PIL import Image,ImageDraw,ImageFont
from playwright.sync_api import sync_playwright
d=Path(__file__).parent/'captures-performance'
m=(('idle','walk'),('walk','run'))
views=[[1.27,1.18,2.77],[-2.8,1.20,-.94]]
with sync_playwright() as pw:
 br=pw.chromium.launch(executable_path=r'C:\Program Files\Google\Chrome\Application\chrome.exe',args=['--enable-unsafe-swiftshader'])
 page=br.new_page(viewport={'width':404,'height':389})
 page.goto('http://127.0.0.1:8877/rooms/astra/walking-lab-direct/?action=walk',wait_until='domcontentloaded',timeout=120000)
 page.wait_for_function('window.xbotDirect && window.xbotDirect.ignis.cloth',timeout=60000)
 page.evaluate('xbotDirect.renderer.setAnimationLoop(null)')
 sheet=Image.new('RGB',(808,836),'#242c36')
 font=ImageFont.truetype(r'C:\Windows\Fonts\segoeui.ttf',16)
 for i,clips in enumerate(m):
  for j,view in enumerate(views):
   r=page.evaluate('''({clips,view})=>{
     const d=xbotDirect;d.camera.position.set(...view);d.camera.lookAt(0,.92,0);
     for(const [n,v] of Object.entries(d.baseActions)){v.action.reset().play().setEffectiveTimeScale(1).setEffectiveWeight(clips.includes(n)?.5:0);v.action.time=.44*v.action.getClip().duration;}
     for(const v of Object.values(d.additiveActions))v.action.setEffectiveWeight(0);
     d.mixer.update(0);d.draw();
     const attrs=[d.ignis.skins.shirt,d.ignis.pants].map(m=>m.geometry.attributes.ignisClothEase.array);
     if(!attrs.every(arr=>arr.every(Number.isFinite)))throw Error('Nonfinite wardrobe deformation');
     return d.renderer.domElement.toDataURL('image/jpeg',.91).split(',')[1];
   }''',{'clips':list(clips),'view':view})
   x,y=404*j,418*i
   sheet.paste(Image.open(io.BytesIO(base64.b64decode(r))),(x,y+29))
   ImageDraw.Draw(sheet).text((x+10,y+5),clips[0]+' to '+clips[1],fill='white',font=font)
 br.close()
sheet.save(d/'Ignis-Clothing-Transitions.jpg',quality=92)
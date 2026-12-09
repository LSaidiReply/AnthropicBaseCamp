from playwright.sync_api import sync_playwright
from pathlib import Path
import math,base64,subprocess
out=Path('captures-performance')
frames=out/'ignis-room-tour-frames';frames.mkdir(exist_ok=True)
fps=24
with sync_playwright() as pw:
 br=pw.chromium.launch(executable_path=r'C:\Program Files\Google\Chrome\Application\chrome.exe',args=['--enable-unsafe-swiftshader','--disable-background-networking'])
 pg=br.new_page(viewport={'width':704,'height':396},device_scale_factor=1)
 err=[];pg.on('pageerror',lambda e:err.append(str(e)))
 pg.goto('http://127.0.0.1:8877/rooms/astra/?look=blender&still&capture',wait_until='domcontentloaded')
 pg.wait_for_function('window.astra?.tour?.t!==undefined',timeout=200000)
 pg.evaluate('astra.r3f().advance(0,true)')
 end=pg.evaluate('astra.tour.end')
 print('FILM_READY',end,flush=True)
 total=int((end+1.6)*fps)
 for i in range(total):
  img=pg.evaluate("""(t)=>{
   astra.cueUpdate(t);astra.r3f().advance(t*1000,true);
   return astra.r3f().gl.domElement.toDataURL('image/jpeg',.89).split(',')[1];
  }""",i/fps)
  (frames/f'{i:05d}.jpg').write_bytes(base64.b64decode(img))
  if i%48==0:print('frame',i,'/',total,flush=True)
 assert not err,err
 f=out/'Ignis-Astra-Long-Walk.mp4'
 subprocess.run(['ffmpeg','-y','-loglevel','error','-framerate',str(fps),'-i',str(frames/'%05d.jpg'),'-frames:v',str(total),'-map_metadata','-1','-c:v','libx264','-preset','medium','-crf','21','-pix_fmt','yuv420p','-movflags','+faststart',str(f)],check=True)
 subprocess.run(['ffmpeg','-xerror','-v','error','-i',str(f),'-f','null','-'],check=True)
 print('FILM_VERIFIED',total,f.stat().st_size,flush=True)

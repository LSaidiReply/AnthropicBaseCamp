from playwright.sync_api import sync_playwright
with sync_playwright() as pw:
 br=pw.chromium.launch(executable_path=r'C:\Program Files\Google\Chrome\Application\chrome.exe',args=['--enable-unsafe-swiftshader'])
 p=br.new_page(viewport={'width':480,'height':280})
 p.on('pageerror',lambda e: print('ERROR',e,flush=True))
 p.on('console',lambda m: print(m.type,m.text[:400],flush=True) if m.type in ['error','warning'] else None)
 p.on('response',lambda r:print(r.status,r.url.split('/')[-1],flush=True))
 p.goto('http://127.0.0.1:8877/rooms/astra/?still&look=blender',wait_until='domcontentloaded')
 for x in range(10):
  print(p.evaluate("()=>[document.querySelector('.ui')?.textContent,Object.keys(window.astra??{}),window.astra?.tour?.t,window.astra?.tour?.cue?.phase,window.astra?.cameraAudit?.shot]"),flush=True)
  if p.evaluate('!!window.astra?.cameraAudit'):
   p.screenshot(path='captures-performance/room-tour-probe.jpg');break
  p.wait_for_timeout(3000)

from playwright.sync_api import sync_playwright
base='http://127.0.0.1:8877/rooms/astra/'
with sync_playwright() as pw:
 br=pw.chromium.launch(executable_path=r'C:\Program Files\Google\Chrome\Application\chrome.exe',args=['--enable-unsafe-swiftshader','--disable-background-networking'])
 p=br.new_page(viewport={'width':480,'height':280})
 errs=[];p.on('pageerror',lambda e:errs.append(str(e)))
 p.goto(base,wait_until='domcontentloaded')
 p.wait_for_function('window.astra?.tour?.d>.60',timeout=200000)
 first=p.evaluate('astra.tour.d');print('AUTOPLAY_DISTANCE',first,flush=True)
 p.get_by_role('button',name='Rejouer').click()
 p.wait_for_function(f'window.astra?.tour?.d<{first/3}',timeout=15000)
 print('REPLAY_RESET',p.evaluate('astra.tour.d'),flush=True)
 assert not errs,errs
 original=p.get_by_role('link',name='Original scenario').get_attribute('href')
 p.goto(base+original+'&still&capture&t=12',wait_until='domcontentloaded')
 p.wait_for_function('window.astra?.nativeRoom && window.astra?.performer',timeout=200000)
 p.evaluate('astra.r3f().advance(0,true)')
 print('ORIGINAL_SCENARIO_OK',p.evaluate('astra.nativeSkeleton.bones.length'),flush=True)
 assert not errs,errs

from playwright.sync_api import sync_playwright
base='http://127.0.0.1:8877/rooms/astra/walking-lab-direct/?action=walk'
with sync_playwright() as pw:
 br=pw.chromium.launch(executable_path=r'C:\Program Files\Google\Chrome\Application\chrome.exe',args=['--enable-unsafe-swiftshader','--disable-background-networking'])
 for suffix in ['&model=xbot','']:
  p=br.new_page()
  p.on('console',lambda m:print(m.type,m.text,flush=True) if m.type in ('warning','error') else None)
  p.on('pageerror',lambda e:print('PAGEERROR',e,flush=True))
  p.on('requestfailed',lambda e:print('REQFAIL',e.url,e.failure,flush=True))
  p.on('response',lambda r:print('RESP',r.status,r.url,flush=True) if r.status>=400 else None)
  p.goto(base+suffix,wait_until='domcontentloaded',timeout=20000)
  try:p.wait_for_function('window.xbotDirect',timeout=15000)
  except Exception as e:print(e,flush=True)
  print('READY',suffix,p.locator('#actor').inner_text(),p.evaluate("!!window.xbotDirect"),flush=True)
  p.close()
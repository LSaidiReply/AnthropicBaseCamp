import base64,sys
from pathlib import Path
from playwright.sync_api import sync_playwright
d=Path(__file__).parent/'captures-performance'
mode=sys.argv[1]
after=sys.argv[2]
neck=mode in ('nuque','proportions')
baseline='chaine-commune' if mode=='proportions' else 'jersey-finition' if mode=='tshirt-coupe' else 'reference-mouvement'
rows=[('Marche, profil','marche-profil',420,120,520,317),('Descente vers le fauteuil, profil','descente-profil',350,155,520,317),('Assis, dos','assis-dos',380,114,520,317)] if neck else [('Descente, dos','descente-dos',345,205,610,440),('Descente, trois quarts','descente-trois-quarts',410,165,610,440),('Assis, face','assis-face',360,160,610,440)]
label='Proportions tête-épaules : avant / après' if mode=='proportions' else 'Nuque : avant / après' if neck else 'T-shirt : avant / après'
html=f'<style>html{{background:#17191d;color:#eef0f3;font:15px system-ui}}body{{margin:20px}}h1{{font-size:23px;margin:0 0 6px}}h2{{font-size:15px;margin:12px 0 5px}}.grid{{display:flex;gap:12px}}.tile{{position:relative;overflow:hidden;border:1px solid #494b52}}img{{position:absolute;max-width:none}}.text{{position:absolute;top:8px;left:8px;background:#17191ee8;padding:5px 8px;border-radius:4px}}</style><h1>{label}</h1><p>Scène Astra · même pose et même caméra</p>'
if mode=='proportions':rows=[('Marche, profil','marche-profil',420,120,520,317),('Assis, profil','assis-profil',455,116,520,330),('Assis, dos','assis-dos',380,114,520,317)]
for name,key,x,y,w,h in rows:
 html+=f'<h2>{name}</h2><div class="grid">'
 for q,suffix in [('Avant',baseline),('Après',after)]:
  data=base64.b64encode((d/f'{"nuque" if neck else "col"}-{key}-{suffix}.jpg').read_bytes()).decode()
  html+=f'<div class="tile" style="width:{w}px;height:{h}px"><img style="left:-{x}px;top:-{y}px" src="data:image/jpeg;base64,{data}"><div class="text">{q}</div></div>'
 html+='</div>'
with sync_playwright() as pw:
 b=pw.chromium.launch(executable_path=r'C:\Program Files\Google\Chrome\Application\chrome.exe',headless=True)
 p=b.new_page(viewport={'width':max(r[4] for r in rows)*2+54,'height':750})
 p.set_content(html,wait_until='load')
 p.screenshot(path=str(d/f'Astra-{mode}-avant-apres.png'),full_page=True)

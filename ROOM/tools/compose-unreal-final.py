
from PIL import Image,ImageDraw,ImageFont,ImageOps
from pathlib import Path
p=Path(__file__).parent/'captures-performance'
def font(size,b=False):return ImageFont.truetype(r'C:\Windows\Fonts\segoe'+('uib' if b else 'ui')+'.ttf',size)
def board(name,title,subtitle,specs):
 out=Image.new('RGB',(1492,770),'#111620');d=ImageDraw.Draw(out)
 d.text((29,21),title,font=font(36,True),fill='#f4f6fb')
 d.text((29,72),subtitle,font=font(21),fill='#acb9cb')
 for j,(label,pose,view,at) in enumerate(specs):
  x=29+j*483
  d.text((x,119),label,font=font(22,True),fill='#9dcef8')
  im=Image.open(p/f'sources-astra-natif-{pose}-{view}.jpg').convert('RGB')
  im=ImageOps.fit(im,(466,582),centering=(at,.5))
  out.paste(im,(x,154))
 out.save(p/(name+'.jpg'),quality=94)
board('Astra-Unreal-corps-entier','Astra / corps et t-shirt Unreal','Captures du modèle animé. Pantalon validé et chaussures Astra conservés.',[
 ('Marche  •  3,10 s','marche','entier',.47),('Flexion  •  6,47 s','flexion','entier',.43),('Assis  •  8,70 s','assis','entier',.44)])
board('Astra-Unreal-nuque-et-col','Astra / raccord tête, nuque et col','Proportions Unreal, sans raccourcissement du cou.',[
 ('Marche  •  profil','marche','profil',.47),('Flexion  •  dos','flexion','dos',.48),('Assis  •  profil','assis','profil',.44)])

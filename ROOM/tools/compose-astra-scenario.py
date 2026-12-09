
from PIL import Image,ImageDraw,ImageFont,ImageOps
from pathlib import Path
p=Path(__file__).parent/'captures-performance'
F=lambda s,b=False:ImageFont.truetype(r'C:\Windows\Fonts\segoe'+('uib' if b else 'ui')+'.ttf',s)
im=Image.new('RGB',(1490,1046),'#111622');d=ImageDraw.Draw(im)
d.text((20,13),'ASTRA / de l’entrée à la projection',font=F(36,True),fill='#f4f6fb')
d.text((20,65),'Ignis, squelette Unreal natif. Captures du scénario dans la pièce.',font=F(22),fill='#b9c5d5')
views=[('02-penombre','01   Entrée dans la pénombre'),('03-interrupteur','02   Contact avec l’interrupteur'),('04-allumage','03   Allumage progressif'),('05-marche','04   Vers le fauteuil'),('07-descente','05   Il s’assoit'),('08-projection','06   Regard vers la projection')]
for i,(k,label) in enumerate(views):
 x=20+(i%2)*736;y=115+(i//2)*306
 d.text((x,y),label,font=F(21,True),fill='#a6cee8')
 a=Image.open(p/f'Astra-film-{k}.jpg').convert('RGB')
 a=ImageOps.contain(a,(712,266))
 im.paste(a,(x+(712-a.width)//2,y+32))
im.save(p/'Astra-Ignis-planche-scenario.jpg',quality=94)


from PIL import Image,ImageDraw,ImageFont
from pathlib import Path
p=Path(__file__).parent/'captures-performance'/'film-tenue-marche'
q=p.parent
f=lambda n,b=False:ImageFont.truetype(r'C:\Windows\Fonts\segoe'+('uib' if b else 'ui')+'.ttf',n)
I=Image.new('RGB',(1264,1014),'#131924');d=ImageDraw.Draw(I)
d.text((12,8),'IGNIS / t-shirt et chino sur le même pas',font=f(29,True),fill='#f4f6fb')
d.text((12,47),'Avant : tissu guidé par les os',font=f(17,True),fill='#bac7d3')
d.text((640,47),'Après : simulation sur le corps Unreal',font=f(17,True),fill='#a5d6ff')
for r,(view,frame,caption) in enumerate([('dos',25,'Dos et manches'),('jambes',18,'Genou, ourlet et chaussure')]):
 y=75+462*r
 for x,k in [(12,'avant'),(640,'apres')]:
  I.paste(Image.open(p/f'{k}-{view}-{frame:03d}.jpg'),(x,y))
 d.text((12,y+437),caption,font=f(17),fill='#bac7d3')
I.save(q/'Astra-tenue-dos-et-pantalon.jpg',quality=93)

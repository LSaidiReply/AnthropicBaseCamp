from PIL import Image,ImageOps,ImageDraw,ImageFont
from pathlib import Path
p=Path(__file__).parent/'captures-performance'
F=lambda s,b=False:ImageFont.truetype('arialbd.ttf' if b else 'arial.ttf',s)
out=Image.new('RGB',(1496,1100),'#111520');d=ImageDraw.Draw(out)
d.text((24,16),'ASTRA / Cadrage, regard et appuis',font=F(40,1),fill='#f3f5f8')
d.text((25,72),'Six captures de la scène Three.js; le corps natif Unreal pilote le volume sous le pantalon.',font=F(22),fill='#bdcbd5')
for i,(k,label) in enumerate((
 ('01-entree','01  Entrée en pied'),
 ('03-interrupteur','02  Regard vers la main'),
 ('05-marche','03  Suivi latéral pendant la marche'),
 ('06-virage','04  Virage avant le fauteuil'),
 ('07-descente','05  Flexion des jambes à l’assise'),
 ('08-projection','06  Regard vers la projection'))):
 x=24+(i%2)*733;y=118+(i//2)*321
 d.text((x,y),label,font=F(22,1),fill='#a8c9de')
 im=Image.open(p/('Astra-cadrage-'+k+'.jpg')).convert('RGB')
 im=ImageOps.contain(im,(700,282))
 out.paste(im,(x+(700-im.width)//2,y+29))
out.save(p/'Astra-cadrage-regard-appuis.jpg',quality=94,subsampling=0)

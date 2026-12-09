
from PIL import Image,ImageDraw,ImageFont,ImageOps
from pathlib import Path
p=Path(__file__).parent/'captures-performance'
def f(n,b=False):return ImageFont.truetype(r'C:\Windows\Fonts\segoe'+('uib' if b else 'ui')+'.ttf',n)
I=Image.new('RGB',(1260,790),'#111620');D=ImageDraw.Draw(I)
D.text((18,17),'Astra / d’où vient le pli du bas du dos',font=f(34,True),fill='#f4f6fb')
D.text((18,64),'À gauche : source Unreal au repos. Au centre et à droite : même pas à 3,10 s.',font=f(21),fill='#b3bfd0')
for i,(label,name,box) in enumerate([
 ('Export Unreal','sources-tenue-dos.png',None),
 ('Avant / en marche','marche-avant-0310-dos.jpg',(335,69,627,385)),
 ('Après / en marche','marche-apres-0310-dos.jpg',(335,69,627,385)),
 ]):
 x=18+414*i;
 D.text((x,119),label,font=f(22,True),fill='#9dcef8')
 P=Image.open(p/name).convert('RGB')
 if box:P=P.crop(box)
 P=ImageOps.contain(P,(390,534))
 I.paste(P,(x+(390-P.width)//2,162+(534-P.height)//2))
D.text((18,736),'Même coupe : le relief du panneau arrière a été atténué, pas effacé.',font=f(20),fill='#b3bfd0')
I.save(p/'Astra-pli-lombaire-comparaison.jpg',quality=94)

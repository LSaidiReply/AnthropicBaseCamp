
import sys
from pathlib import Path
from PIL import Image,ImageDraw,ImageFont,ImageOps
d=Path(__file__).parent/'captures-performance'
def f(n,b=False):return ImageFont.truetype(r'C:\Windows\Fonts\segoe'+('uib' if b else 'ui')+'.ttf',n)
def board(name,title,sub,rows):
 im=Image.new('RGB',(1400,1120),'#111620');dr=ImageDraw.Draw(im)
 dr.text((25,18),title,fill='#f4f6fb',font=f(34,True))
 dr.text((25,69),sub,fill='#b3bfd0',font=f(20))
 for i,(label,file) in enumerate(rows):
  x=25+(i%2)*687;y=110+(i//2)*497
  dr.text((x,y),label,fill='#9dcef8',font=f(22,True))
  src=ImageOps.fit(Image.open(d/(file+'.jpg')).convert('RGB'),(663,449))
  im.paste(src,(x,y+34))
 im.save(d/(name+'.jpg'),quality=94)
if sys.argv[1]=='avant':
 board('Astra-marche-diagnostic','Astra / ce qui ne va pas dans la marche','Captures du modèle animé sur un sol quadrillé. Distances mesurées sous les semelles.',[
  ('Face  /  2,65 s','marche-avant-0265-face'),('Profil  /  3,10 s','marche-avant-0310-profil'),
  ('Dos  /  3,10 s','marche-avant-0310-dos'),('Appuis  /  3,33 s','marche-avant-0333-appui')])
else:
 board('Astra-marche-avant-apres','Astra / la marche avant et après','Même animation source et mêmes instants. Gauche : avant. Droite : après.',[
  ('Avant  /  profil  /  3,10 s','marche-avant-0310-profil'),('Après  /  profil  /  3,10 s','marche-apres-0310-profil'),
  ('Avant  /  appuis  /  3,33 s','marche-avant-0333-appui'),('Après  /  appuis  /  3,33 s','marche-apres-0333-appui')])
 board('Astra-marche-angles-et-dos','Astra / marche corrigée et flexion','Face, dos et profil. Aucun changement de coupe du pantalon ni des proportions Unreal.',[
  ('Face  /  2,65 s','marche-apres-0265-face'),('Dos  /  3,10 s','marche-apres-0310-dos'),
  ('Flexion avant  /  6,47 s','marche-avant-0647-dos'),('Flexion après  /  6,47 s','marche-apres-0647-dos')])

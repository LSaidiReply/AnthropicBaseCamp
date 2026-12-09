
from PIL import Image,ImageDraw,ImageFont,ImageOps
from pathlib import Path
p=Path(__file__).parent/'captures-performance'
F=lambda size,b=False:ImageFont.truetype(r'C:\Windows\Fonts\segoe'+('uib' if b else 'ui')+'.ttf',size)
bg='#111620'; fg='#f4f6fb'; muted='#acb9cb'; accent='#9dcef8'
def board(title,sub,cols,out,foot,sources='png'):
 W=1502;H=800; X=32;w=466;g=20
 im=Image.new('RGB',(W,H),bg); d=ImageDraw.Draw(im)
 d.text((X,19),title,font=F(36,True),fill=fg);d.text((X,69),sub,font=F(21),fill=muted)
 for j,(heading,note,f) in enumerate(cols):
  x=X+j*(w+g);d.text((x,117),heading,fill=fg,font=F(23,True));d.text((x,151),note,fill=accent,font=F(17))
  src=Image.open(p/(f+'.'+sources)).convert('RGB'); sz=(w,552)
  src=ImageOps.fit(src,sz,centering=(.5,.5)) if sources=='jpg' else ImageOps.contain(src,sz)
  im.paste(src,(x+(w-src.width)//2,183+(552-src.height)//2))
 d.text((X,754),foot,fill=muted,font=F(18))
 im.save(p/(out+'.jpg'),quality=94)
board('MetaHuman Ignis / de la source à Astra','Maille réelle, pose de repos, caméra orthographique, éclairage technique.',
 [('Source Unreal 5.8','Corps complet : 32 334 sommets','sources-unreal-profil'),
  ('GLB de base d’Astra','Corps découpé : 16 830 sommets','sources-glb-profil'),
  ('Astra 8877 / corps restauré','Maillage complet, au repos','sources-restaure-profil')],
 'Astra-comparaison-des-trois-corps','Même échelle sur les trois profils. La troisième vue compare le maillage au repos, sans les déformations du mouvement.')
if (p/'sources-astra-mesures.json').exists():
 board('Astra / la longueur du cou à pose identique','Profils assis a 8,7 s : meme cadrage et memes vetements.',
 [('Astra actuel','Cou raccourci de 26 mm','sources-astra-court-assis-profil'),
  ('Astra / longueur Unreal','Longueur d’origine ; même animation','sources-astra-unreal-assis-profil'),
  ('Astra actuel / corps entier','En marche, à 3,1 s','sources-astra-court-marche-entier')],
 'Astra-comparaison-cou-en-mouvement','Il ne s’agit pas d’une animation Unreal : les deux variantes utilisent la pose et le regard d’Astra.',sources='jpg')

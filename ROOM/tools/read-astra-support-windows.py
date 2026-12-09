from pathlib import Path
import math,json
p=Path(__file__).parent/'captures-performance'/'motion-audit'
r=json.loads((p/'room.json').read_text())
for s in ('l','r'):
 for section in ('heel','toe'):
  w=[];rows=[]
  for t in r+[{'time':15}]:
   if 7.6<t['time']<11.38 and abs(t['feet'][s][section]['d'])<.010:
    w.append(t)
   else:
    if len(w)>=6:
     p0=w[0]['feet'][s][section]['p']
     d=max(math.hypot(f['feet'][s][section]['p'][0]-p0[0],f['feet'][s][section]['p'][2]-p0[2]) for f in w)
     rows.append([round(w[0]['time'],2),round(w[-1]['time'],2),round(d*1000),[round(x,3) for x in p0]])
    w=[]
  print(s,section,rows)
for i in range(469,675,8):
 t=r[i];v=(r[i+1]['hip'][1]-r[i-1]['hip'][1])*30
 print(round(t['time'],2),round(t['seat'],2),[round(p,3) for p in t['hip']],round(v,3),[[round(t['feet'][s][z]['d']*1000) for z in ('heel','toe')] for s in ('l','r')])

from pathlib import Path
import math,json
p=Path(__file__).parent/'captures-performance'/'motion-audit'
for tag in ('room','essai-appuis'):
 f=p/(tag+'.json')
 if not f.exists():continue
 r=json.loads(f.read_text());print(tag)
 for start,end in ((0,1.86),(3.72,7.88),(7.88,9.73),(9.73,11.3)):
  rows=[t for t in r if start<=t['time']<=end]
  for s in ('l','r'):
   w=[];windows=[]
   for z in rows+[None]:
    if z and all(abs(z['feet'][s][k]['d'])<.010 for k in ('heel','toe')):w.append(z)
    else:
     if len(w)>=6:
      def span(k):
       a=[t['feet'][s][k]['p'] for t in w];return max(math.hypot(p[0]-q[0],p[2]-q[2]) for p in a for q in a)*1000
      windows.append((round(w[0]['time'],2),round(w[-1]['time'],2),round(span('heel'),1),round(span('toe'),1)))
     w=[]
   print(start,end,s,windows)

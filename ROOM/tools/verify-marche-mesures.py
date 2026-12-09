
import json,sys,math,statistics
from pathlib import Path
p=Path(sys.argv[1])
holds=[('l',.93,1.18),('r',1.64,1.83),('l',2.24,2.52),('r',2.96,3.16),('l',3.59,3.86),('r',4.26,4.42)]
for f in ('avant','apres'):
 a=json.loads((p/f'marche-{f}.json').read_text())
 a=[r for r in a if .8<=r['t']<=4.45]
 gap=[min(r['feet'][s]['actual'] for s in 'lr') for r in a]
 plant=[x for r in a for x in r['feet'].values() if x['plant'] and x['lock']>.88 and abs(x['pitch'])<5]
 print(f,len(a),'air >10mm:',sum(x>10 for x in gap),'p95 closest mm:',round(statistics.quantiles(gap,n=20)[18],2),'max closest mm:',round(max(gap),2),'roll flat avg:',round(statistics.mean(abs(x['roll']) for x in plant),2),'yaw flat abs p95:',round(statistics.quantiles([abs(x['yaw']) for x in plant],n=20)[18],2))
 for s,start,end in holds:
  q=[r['feet'][s] for r in a if start<=r['t']<=end]
  if not q:continue
  dist=max(math.hypot(u['ankle'][0]-v['ankle'][0],u['ankle'][2]-v['ankle'][2])*1000 for u in q for v in q)
  print(s, start,end,'planted ankle move mm',round(dist,2),'yaw min max',round(min(x['yaw'] for x in q),1),round(max(x['yaw'] for x in q),1))
 if f=='apres':
  assert max(gap)<8, max(gap)
  assert statistics.mean(abs(x['roll']) for x in plant)<4
  assert statistics.quantiles([abs(x['yaw']) for x in plant],n=20)[18]<32

from pathlib import Path
import math,json,statistics as st
p=Path(__file__).parent/'captures-performance'/'motion-audit'
lab=json.loads((p/'lab.json').read_text()); f=lab['frames']; room=json.loads((p/'room.json').read_text())
for side in range(2):
 low=min(x['ball'][side][1] for x in f);print('lab floor ball',side,round(low,3))
 contact=[];current=[]
 for q in f+[{'ball':[[0,99,0],[0,99,0]]}]:
  if q['ball'][side][1]<low+.012:current.append(q)
  else:
   if len(current)>=8:contact.append(current)
   current=[]
 for w in contact:
  q0,q1=w[0],w[-1]
  scale=(q1['ball'][side][2]-q0['ball'][side][2])/(q1['t']-q0['t'])
  print('flat ball sampled',side,round(q0['t'],3),round(q1['t'],3),'z velocity m/s',round(scale,3),'range mm',round(1000*(max(q['ball'][side][2] for q in w)-min(q['ball'][side][2] for q in w))))
print('root velocity m/s across entry',[(round(room[i]['time'],2),round((room[i+1]['hip'][2]-room[i-1]['hip'][2])*30,2)) for i in range(12,112,10)])

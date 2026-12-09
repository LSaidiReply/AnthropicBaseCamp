
import json,math
from pathlib import Path
p=Path(__file__).parent/'captures-performance'
a,b=[json.loads((p/f'Astra-epaules-{m}.json').read_text()) for m in ['avant','apres']]
assert len(a)==len(b)==60
def rmse(rows,key):
 return math.sqrt(sum((r['xbot'][key]-r['ignis'][key])**2 for r in rows)/len(rows))
out={k:[rmse(a,k),rmse(b,k)] for k in ('chestForward','chestSide','shoulderRoll','shoulderYaw','relYaw','armL','armR')}
changes={k:max(abs(x['ignis'][k]-y['ignis'][k]) for x,y in zip(a,b)) for k in ('hipYaw','hipRoll','elbowL','elbowR')}
for k in ('chestForward','chestSide','shoulderRoll','shoulderYaw','armL','armR'):assert out[k][1]<out[k][0],(k,out[k])
assert max(changes.values())<.005,changes
print(json.dumps({'degreesRMSEvsXbot':out,'preservedMaximumDegrees':changes},indent=2))


import sys,json,math,statistics
from pathlib import Path
p=Path(sys.argv[1])
a=json.loads(p.read_text())
for s in ('l','r'):
 print(s)
 for row in a[::6]:
  t=row['t']
  if not 0.8<t<4.7:continue
  f=row['feet'][s]
  print(f"{t:4.2f} {f['actual']:5.1f} (sol:{f['gap']:5.1f} h:{f['heel']:5.1f} t:{f['toe']:5.1f}) yaw:{f['yaw']:4.0f} p:{f['pitch']:4.0f} r:{f['roll']:4.0f} lock:{f['lock']:.2f} x/z:"+' '.join(f'{v:.2f}' for v in f['ankle'][::2]))
print('both gap>10mm',[(round(r['t'],2),[round(r['feet'][s]['actual']) for s in ('l','r')]) for r in a[::3] if all(r['feet'][s]['actual']>10 for s in ('l','r'))])


import sys,json,struct
from pathlib import Path
for f in sys.argv[1:]:
 a=Path(f).read_bytes();j=json.loads(a[20:20+struct.unpack_from('<I',a,12)[0]])
 print(f, 'skin:',[len(s['joints']) for s in j.get('skins',[])])
 print('animations',[(a.get('name'),len(a['channels'])) for a in j.get('animations',[])])
 for s in j.get('skins',[])[:1]: print([j['nodes'][i]['name'] for i in s['joints']][:100])
 print('position tracks',[(a.get('name'),[j['nodes'][c['target']['node']]['name'] for c in a['channels'] if c['target']['path']=='translation'][:12]) for a in j.get('animations',[])])

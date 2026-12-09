"""Pack Blender offsets relative to the matching Astra baseline; store millimetres."""
from pathlib import Path
import json,sys,numpy as np
r=Path(__file__).resolve().parent
variant=sys.argv[1] if len(sys.argv)>1 else 'guided'
m=json.loads((r/f'trouser-{variant}.json').read_text())
N=m['vertices']; F=m['frames']; start=m['start']
raw=np.memmap(r/'trouser-targets.f32',dtype='<f4',mode='r',shape=(F+start,N,3))[start:]
cloth=np.memmap(r/f'trouser-{variant}.f32',dtype='<f4',mode='r',shape=(F,N,3))
diff=cloth-raw
norm=np.linalg.norm(diff,axis=2)
stats=dict(mean=float(norm.mean()),p95=float(np.quantile(norm,.95)),p99=float(np.quantile(norm,.99)),max=float(norm.max()),
          minFloor=float(cloth[:,:,1].min()))
print(stats,flush=True)
if not np.isfinite(diff).all() or stats['p95']>.15 or stats['max']>.38 or stats['minFloor']<-.06:
    raise SystemExit('Cloth sanity gate failed; simulation was not published')
# Spatially smooth simulated offsets along the source surface, not the
# silhouette itself. Keep waist registration and reduce knee-pocket inflation
# when the person is seated; retain the physical motion at the cuffs.
geometry=json.loads((r/'trouser-geometry.json').read_text())
rest=np.asarray(geometry['rest'],np.float32).reshape(N,3)
tri=np.asarray(geometry['indices'],np.int32).reshape(-1,3)
edge=np.concatenate([tri[:,[0,1]],tri[:,[1,2]],tri[:,[2,0]]])
edge=np.unique(np.concatenate([edge,edge[:,::-1]]),axis=0)
a,b=edge.T
count=np.maximum(1,np.bincount(a,minlength=N))[:,None]
data=diff[::2].copy()
def smooth(x):
 x=np.clip(x,0,1);return x*x*(3-2*x)
h=rest[:,1]
for i,d in enumerate(data):
    for k in range(3):
        q=np.zeros_like(d); np.add.at(q,a,d[b]); d[:]=d*0.52+(q/count)*0.48
    t=(start+2*i)/m['fps']
    seat=smooth((t-5.8)/1.0)
    waist=1-0.91*smooth((h-0.82)/0.23)
    knee=np.exp(-0.5*((h-0.53)/0.18)**2)
    gain=waist*(0.89-seat*0.46*knee)
    d*=gain[:,None]
    lim=0.084-seat*knee*0.043
    direction=np.linalg.norm(d,axis=1)
    d*=np.minimum(1,lim/np.maximum(0.001,direction))[:,None]
m['first']=start/m['fps'];m['interval']=2/m['fps'];m['samples']=len(diff[::2]);m['stats']=stats
out=r.parent/'docs/rooms/astra/garments'
(np.round(data*1000).astype('<i2')).tofile(out/'trouser-deltas.i16')
(out/'trouser-deltas.json').write_text(json.dumps(m))

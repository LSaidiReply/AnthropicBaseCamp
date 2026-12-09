"""Pack the new cut, preserving its sewn hem and stable articulated volume."""
from pathlib import Path
import numpy as np,json,sys
r=Path(__file__).resolve().parent
p=json.loads((r/'recut-pattern.json').read_text())
m=json.loads((r/'recut-geometry.json').read_text())
N=m['n'];F=m['frames']
base=np.memmap(r/'recut-targets.f32',dtype='<f4',mode='r',shape=(F,N,3))
simfile=r/'recut-blender.json'
sim=(simfile.is_file() and '--fit-only' not in sys.argv)
if sim:
    s=np.memmap(r/'recut-blender.f32',dtype='<f4',mode='r',shape=(F,N,3))
    diff=s-base
    dist=np.linalg.norm(diff,axis=2)
    print('raw sim',float(np.percentile(dist,95)),float(dist.max()))
    if not np.isfinite(s).all() or np.percentile(dist,95)>.22 or dist.max()>.58:
        raise SystemExit('Sim diverged; source fit not overwritten')
else:
    diff=np.zeros((1,N,3),np.float32)
rest=np.asarray(p['rest'],np.float32)
h=rest[:N,1]
tri=np.asarray(p['sim'],np.int32).reshape(-1,3)
edge=np.concatenate([tri[:,[0,1]],tri[:,[1,2]],tri[:,[2,0]]])
edge=np.unique(np.concatenate([edge,edge[:,::-1]]),axis=0)
a,b=edge.T
n=np.maximum(1,np.bincount(a,minlength=N))[:,None]
def ease(x):
    x=np.clip(x,0,1)
    return x*x*(3-2*x)
out=np.empty(((F+1)//2,len(rest),3),dtype='<i2')
hem=np.asarray(p['hemSource'],np.int32)
for t,i in enumerate(range(0,F,2)):
    d=diff[i if sim else 0].copy()
    for _ in range(3):
        q=np.zeros_like(d); np.add.at(q,a,d[b]); d=d*.57+(q/n)*.43
    time=i/m['fps']
    seat=ease((time-5.8)/1.1)
    knee=np.exp(-.5*((h-.51)/.15)**2)
    ankle=1-ease((h-.078)/.08)
    waist=ease((h-.9)/.18)
    amp=(1-.84*waist)*(1-.29*ankle)*(.93-.25*seat*knee)
    d*=amp[:,None]
    lim=.049-.016*seat*knee-.019*ankle
    d*=np.minimum(1,lim/np.maximum(np.linalg.norm(d,axis=1),.001))[:,None]
    v=base[i]+d
    # The turned fabric edge follows the physically solved rim, not the
    # laces or the ankle bone. Keep a slim rounded return inside it.
    src=v[hem].reshape(2,-1,3)
    ystep=v[np.asarray([x+48 for x in hem],np.int32)].reshape(2,-1,3)-src
    rdir=src.mean(axis=1,keepdims=True)-src
    rdir/=np.maximum(.001,np.linalg.norm(rdir,axis=2,keepdims=True))
    ystep/=np.maximum(.001,np.linalg.norm(ystep,axis=2,keepdims=True))
    inner=(src+.004*rdir+.008*ystep).reshape(-1,3)
    full=np.concatenate([v,inner])
    if not np.isfinite(full).all() or np.abs(full).max()>10:raise ValueError('bad frame')
    out[t]=np.round(full*1000).astype('<i2')
folder=r.parent/'docs/rooms/astra/garments'
out.tofile(folder/'recut-chino.i16')
meta=dict(indices=p['render'],uv=p['uv'],vertices=len(rest),samples=len(out),interval=2/m['fps'],sim=sim,
          startHemIndex=len(p['sim']),rest=p['rest'])
(folder/'recut-chino.json').write_text(json.dumps(meta,separators=(',',':')),'utf-8')
print('recut prototype',sim,'samples',out.shape)

from pathlib import Path
import numpy as np,json,sys,heapq
r=Path(__file__).resolve().parent
root=r.parent
restored="--restored" in sys.argv
soft="--soft" in sys.argv
blender="tee-blender-soft" if soft else "tee-blender"
tailored="--tailored" in sys.argv
if tailored:r=r/"tailored"
elif restored:r=r/"restored"
p=json.loads((r/'tee-pattern.json').read_text())
m=json.loads((r/'tee-geometry.json').read_text())
N=m['n'];F=m['frames']
base=np.memmap(r/'tee-targets.f32',dtype='<f4',mode='r',shape=(F,N,3))
sim=(r/(blender+'.json')).is_file() and '--fit-only' not in sys.argv
rest=np.array(p['rest'],np.float32)
h=rest[:N,1]; side=np.abs(rest[:N,0])
if sim:
 q=np.memmap(r/(blender+'.f32'),dtype='<f4',mode='r',shape=(F,N,3))
 diff=q-base
 d=np.linalg.norm(diff,axis=2)
 print('jersey simulation p95/max',np.percentile(d,95),d.max())
 if not np.isfinite(q).all() or np.percentile(d,95)>.17 or d.max()>.48:raise SystemExit('Rejected unstable jersey solve')
else:diff=np.zeros((1,N,3),np.float32)
tri=np.asarray(p['sim'],np.int32).reshape(-1,3)
edge=np.concatenate([tri[:,[0,1]],tri[:,[1,2]],tri[:,[2,0]]])
edge=np.unique(np.concatenate([edge,edge[:,::-1]]),axis=0)
a,b=edge.T;num=np.maximum(1,np.bincount(a,minlength=N))[:,None]
adj=[[] for _ in rest]
for k,l in edge:adj[k].append((l,float(np.linalg.norm(rest[k]-rest[l]))))
def distances(seed):
 d=np.full(len(rest),999.); fifo=[]
 for i in seed:d[i]=0;heapq.heappush(fifo,(0,i))
 while fifo:
  q,k=heapq.heappop(fifo)
  if q!=d[k] or q>.08:continue
  for l,w in adj[k]:
   m=q+w
   if m<d[l]:d[l]=m;heapq.heappush(fifo,(m,l))
 return np.minimum(.10,d)
# Signed distance to the sewn sleeve/torso boundary. Use the sewn pattern
# (not a line painted in world space) so the seam follows the arm.
arm=p['arm']
armhole=distances([i for i in range(N) if not arm[i] and any(arm[j] for j,_ in adj[i])])
armhole=np.where(np.asarray(arm)!=0,-armhole,armhole)
bands=p['bands']
bd=np.stack([distances(bands[1]['row']),distances(bands[2]['row']+bands[3]['row']),distances(bands[0]['row'])],1)
for k,band in enumerate(bands):
 for i in band['inner']:bd[i]=[0 if j==(2 if k==0 else 0 if k==1 else 1) else .10 for j in range(3)]
bandlinks=[]
for band in bands:
 row=np.array(band['row'],np.int32);inner=np.array(band['inner'],np.int32)
 # Along the pattern surface, the adjacent row gives the direction back under the band.
 allR=set(row)
 linked=[]
 for i in row:
  lookup=[(j,d) for j,d in adj[i] if j not in allR]
  linked.append(min(lookup,key=lambda x:x[1])[0])
 bandlinks.append((row,inner,np.array(linked,np.int32)))
res=np.empty(((F+1)//2,len(rest),3),dtype='<i2')
def ease(x):
 x=np.clip(x,0,1)
 return x*x*(3-2*x)
for k,i in enumerate(range(0,F,2)):
 d=diff[i if sim else 0].copy()
 for j in range(2 if soft else 3):
  v=np.zeros_like(d); np.add.at(v,a,d[b]); d=d*.57+v/num*.43
 nape=ease((h-1.47)/.106)*(1-ease((side-.073)/.12))
 cuff=np.array([bool(z) for z in p['arm'][:N]])
 low=1-ease((h-1.02)/.24)
 edgeDist=np.minimum(bd[:N,0],bd[:N,1])
 w=(.95-.28*nape-.09*cuff)*(.04+.96*ease((edgeDist-.003)/.031))
 # The physical solver owns the panels, not the measured sewn contact line.
 d[edgeDist<.005]=0
 cap=.034+.015*low-.012*nape
 d*=np.minimum(w,cap/np.maximum(np.linalg.norm(d,axis=1),.001))[:,None]
 v=base[i]+d
 frame=np.empty_like(rest);frame[:N]=v
 for row,inner,linked in bandlinks:
  rim=v[row];near=v[linked];direction=near-rim
  direction/=np.maximum(.001,np.linalg.norm(direction,axis=1,keepdims=True))
  rd=rim.mean(0)-rim
  rd/=np.maximum(.001,np.linalg.norm(rd,axis=1,keepdims=True))
  frame[inner]=rim+.003*rd+.006*direction
 if not np.isfinite(frame).all() or np.max(np.abs(frame))>10:raise ValueError('bad frame')
 res[k]=np.round(frame*1000).astype('<i2')
out=root/'docs/rooms/astra/garments'
stem='jersey-tailored' if tailored else 'jersey-restored-soft' if soft else 'jersey-restored' if restored else 'jersey-knit'
res.tofile(out/(stem+'.i16'))
(out/(stem+'.json')).write_text(json.dumps(dict(indices=p['render'],uv=p['uv'],rest=p['rest'],clear=json.loads((r/'tee-sleeve-clear.json').read_text()),bands=bd.round(5).tolist(),armhole=armhole.round(5).tolist(),vertices=len(rest),samples=len(res),interval=2/m['fps'],sim=sim,fit=json.loads((r/'tee-edge-fit.json').read_text())),separators=(',',':')),'utf-8')
print('Jersey',sim,res.shape)

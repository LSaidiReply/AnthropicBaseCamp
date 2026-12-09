
"""Guided position-based cloth bake against the posed Unreal skin in Blender.
The source gait/skeleton is never edited. Coordinates here use Three's Y-up."""
import json,sys,time
from pathlib import Path
import numpy as np
from mathutils import Vector
from mathutils.bvhtree import BVHTree
root=Path(sys.argv[sys.argv.index('--')+1]);D=root/'wardrobe'/'walking-fabric'
out=root/'docs'/'rooms'/'astra'/'walking-lab'
data=json.loads((D/'meta.json').read_text())
N=data['n']; items=data['items'];dt=data['duration']/N
def pose(k):return np.memmap(D/(k+'.f32'),mode='r',dtype='<f4',shape=(N,items[k]['n'],3))
def faces(k):return np.asarray(items[k]['faces'],np.int32).reshape(-1,3)
body=pose('body'); body_faces=faces('body').tolist()
shoes=[(pose(k),faces(k).tolist()) for k in items if k.startswith('shoe')]
bounds=np.asarray(items['body']['rest']).reshape(-1,3)
print('Building',N,'body collision poses',body.shape,'shoe meshes',len(shoes),flush=True)
trees=[];shoeTrees=[]
for f in range(N):
 trees.append(BVHTree.FromPolygons(body[f].tolist(),body_faces,all_triangles=True))
 shoeTrees.append([BVHTree.FromPolygons(a[f].tolist(),i,all_triangles=True) for a,i in shoes])
def ease(x,lo,hi):
 q=np.clip((x-lo)/(hi-lo),0,1);return q*q*(3-2*q)
def lengths(p,e):
 return np.maximum(1e-5,np.linalg.norm(p[e[:,1]]-p[e[:,0]],axis=1))
def normals(p,tri):
 a,b,c=np.transpose(p[tri],(1,0,2));n=np.cross(b-a,c-a)
 out=np.zeros_like(p)
 for k in range(3):np.add.at(out,tri[:,k],n)
 return out/np.maximum(np.linalg.norm(out,axis=1,keepdims=True),1e-10)
def evaluate(name):
 info=items[name];tri=faces(name);positions=pose(name)
 rest=np.asarray(info['rest'],np.float32).reshape(-1,3)
 _,ids,mapping=np.unique(np.round(rest*10000).astype(np.int32),axis=0,return_index=True,return_inverse=True)
 mapping=mapping.flatten()
 p=rest[ids];x,y,z=p.T;top=y.max()
 f=mapping[tri]
 f=f[(f[:,0]!=f[:,1])&(f[:,1]!=f[:,2])&(f[:,0]!=f[:,2])]
 _,unique=np.unique(np.sort(f,axis=1),axis=0,return_index=True)
 f=f[np.sort(unique)]
 edges=np.unique(np.sort(np.concatenate([f[:,[0,1]],f[:,[1,2]],f[:,[2,0]]]),axis=1),axis=0)
 # This set of opposite vertices is a modest resistance to sharp hinge creases.
 ee={}
 for row in f:
  for i0,i1,i2 in ((0,1,2),(1,2,0),(2,0,1)):
   a,b,c=row[i0],row[i1],row[i2]
   e=(min(a,b),max(a,b))
   ee.setdefault(e,[]).append(c)
 bends=np.asarray([u for u in ee.values() if len(u)==2 and u[0]!=u[1]],np.int32)
 sl=lengths(p,edges);bl=lengths(p,bends)
 degree=np.bincount(edges.ravel(),minlength=len(p)).astype(np.float32)
 bdegree=np.bincount(bends.ravel(),minlength=len(p)).astype(np.float32)
 if name=='pants':
  w=ease(y,top-.12,top-.018)
  guide=.095+.61*w+.08*(1-ease(y,.07,.17))
  max_offset=.026-.019*w
  active=np.flatnonzero(y<top-.009)
  settle_g=4.5;friction=.76;shear=.31
 else:
  collar=ease(y,1.35,1.61)*(1-ease(np.abs(x),.083,.165))
  cuffs=.16*ease(np.abs(x),.19,.32)
  upper=.14*ease(y,1.37,1.55)
  guide=.105+.55*collar+cuffs+upper
  max_offset=.022-.013*collar
  active=np.arange(len(p))
  settle_g=3.0;friction=.73;shear=.23
 targets=positions[:,ids,:]
 P=targets[0].copy();last=P.copy()
 cache=np.zeros_like(targets)
 comparisons=np.zeros((N,2),np.float32)
 def solve(edges,length,degree,k):
  u,v=edges.T
  axis=P[v]-P[u];dist=np.maximum(.00001,np.linalg.norm(axis,axis=1))
  diff=axis*((dist-length)*k/dist)[:,None]
  c=np.zeros_like(P)
  np.add.at(c,u,diff);np.add.at(c,v,-diff)
  P[:]+=c/np.maximum(1.,degree[:,None]*.6)
 def collide(chosen,tree,margin,maxmove=.024):
  # Nearest point and oriented face normal on the actual deforming skin.
  # Keep a narrow search shell so the open neck/arm outlines cannot catch
  # cloth on the far side of the torso.
  for idx in chosen:
   loc,norm,face,_=tree.find_nearest(Vector(P[idx]),.045)
   if loc is None:continue
   n=np.asarray(norm);hit=np.asarray(loc);penetration=margin-float(np.dot(P[idx]-hit,n))
   if penetration>0:P[idx]+=n*min(maxmove,penetration)
 def check(pts,tree):
  samples=active[::4]
  count=0
  for i in samples:
   loc,norm,_,dist=tree.find_nearest(Vector(pts[i]),.028)
   if loc is not None and np.dot(pts[i]-np.asarray(loc),np.asarray(norm))<-.0025:count+=1
  return count
 for i in range(N*4):
  f=i%N; tg=targets[f]; tree=trees[f]
  vel=(P-last)*friction
  last=P.copy();P+=vel
  P[:,1]-=settle_g*dt*dt
  P+=(tg-P)*(guide*.46)[:,None]
  for j in range(6):
   solve(edges,sl,degree,.32)
   if j%2==0:solve(bends,bl,bdegree,shear*.28)
   P+=(tg-P)*(guide*.28)[:,None]
   if j in (1,4,5):collide(active,tree,.0032,.019)
   if name=='pants' and j in (1,4,5):
    inds=np.flatnonzero(y<.154)
    for sh in shoeTrees[f]:collide(inds,sh,.0029,.008)
  delta=P-tg;sz=np.linalg.norm(delta,axis=1)
  P[:]=tg+delta*np.minimum(1,max_offset/np.maximum(.00001,sz))[:,None]
  # Collision wins over the softness clamp at the visible panel boundary.
  collide(active,tree,.0024,.019)
  if i>=N*3:
   cache[f]=P
   comparisons[f]=[check(tg,tree),check(P,tree)]
  if i%48==0:print(name,i,'vertex',len(ids),'speed',round(float(np.max(np.linalg.norm(vel,axis=1))),4),flush=True)
 # Small periodic smoothing of the correction, not the underlying animation.
 delta=cache-targets
 delta=.70*delta+.15*np.roll(delta,1,axis=0)+.15*np.roll(delta,-1,axis=0)
 rev=np.asarray(info['inverseLinear'],np.float32).reshape(3,3).T
 arr=np.empty((N,info['n'],6),np.int16)
 peak=0
 for f in range(N):
  P[:]=targets[f]+delta[f]
  collide(active,trees[f],.0023,.019)
  if name=='pants':
   inds=np.flatnonzero(y<.154)
   for sh in shoeTrees[f]:collide(inds,sh,.0026,.008)
  final=P[mapping]
  d=(final-positions[f])@rev.T
  # Source wrapper's normal is in object coordinates, not in world axes.
  n=normals(final,tri)@rev.T
  n/=np.maximum(np.linalg.norm(n,axis=1,keepdims=True),1e-10)
  arr[f,:,:3]=np.clip(np.rint(d*100000),-32767,32767)
  arr[f,:,3:]=np.clip(np.rint(n*30000),-32767,32767)
  peak=max(peak,float(np.max(np.linalg.norm(d,axis=1))))
  comparisons[f]=[check(targets[f],trees[f]),check(P,trees[f])]
 assert np.isfinite(peak) and peak<.095,(name,peak)
 arr.astype('<i2').tofile(out/f'walk-cloth-{name}.i16')
 print(name,'peak mm',round(peak*1000,1),'sampled penetrations',comparisons.sum(axis=0).tolist(),flush=True)
 return {'vertices':info['n'],'peak':peak,'screenedCrossings':comparisons.sum(axis=0).tolist()}
out.mkdir(exist_ok=True)
report={'duration':data['duration'],'n':N,'shirt':evaluate('shirt'),'pants':evaluate('pants')}
(out/'walk-cloth.json').write_text(json.dumps(report,indent=2))
print(json.dumps(report),flush=True)

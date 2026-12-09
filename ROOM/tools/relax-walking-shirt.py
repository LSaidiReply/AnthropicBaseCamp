
"""Reduce the fixed lumbar crease left in the original mesh after the solve."""
import sys,json,shutil
from pathlib import Path
import numpy as np
from mathutils import Vector
from mathutils.kdtree import KDTree
from mathutils.bvhtree import BVHTree
root=Path(sys.argv[sys.argv.index('--')+1]);D=root/'wardrobe'/'walking-fabric'
out=root/'docs'/'rooms'/'astra'/'walking-lab'
data=json.loads((D/'meta.json').read_text())
cache=out/'walk-cloth-shirt.i16'; before=D/'walk-cloth-shirt-before-relax.i16'
if not before.exists():shutil.copyfile(cache,before)
info=data['items']['shirt']; n=info['n']; count=data['n']
pose=np.memmap(D/'shirt.f32',dtype='<f4',mode='r',shape=(count,n,3))
body=np.memmap(D/'body.f32',dtype='<f4',mode='r',shape=(count,data['items']['body']['n'],3))
bodyfaces=np.asarray(data['items']['body']['faces']).reshape(-1,3).tolist()
s=np.fromfile(before,dtype='<i2').reshape(count,n,6)
rest=np.asarray(info['rest'],np.float32).reshape(-1,3);x,y,z=rest.T
rev=np.asarray(info['inverseLinear'],np.float32).reshape(3,3).T
toWorld=np.linalg.inv(rev)
def smooth(v,l,h):
 x=np.clip((v-l)/(h-l),0,1);return x*x*(3-2*x)
# Untuck the static lumbar crease without changing hem, pattern or side seams.
weight=smooth(y,1.145,1.22)*(1-smooth(y,1.34,1.415))*(1-smooth(np.abs(x),.125,.19))*(1-smooth(z,-.053,-.021))
rear=np.flatnonzero((z<-.031)&(y>1.125)&(y<1.46)&(np.abs(x)<.20))
kd=KDTree(len(rear))
for i in rear:kd.insert((float(x[i]),float(y[i]),0),int(i))
kd.balance()
edit=np.flatnonzero(weight>0.004)
neighbors=[]; factors=[]
for i in edit:
 vals=kd.find_range((float(x[i]),float(y[i]),0),.078)
 nearest=sorted(vals,key=lambda v:v[2])[:100]
 ids=np.array([v[1] for v in nearest],np.int32)
 w=np.exp(-.5*(np.asarray([v[2] for v in nearest])/.036)**2)
 w=w/w.sum()
 neighbors.append(ids);factors.append(w)
tri=np.asarray(info['faces'],np.int32).reshape(-1,3)

# Mesh-topology relaxation of the high curvature sleeve collision rim.
# Smooth the simulation correction, not the original cut/stitch geometry.
band=smooth(np.abs(x),.169,.245)*smooth(y,1.235,1.338)*(1-smooth(y,1.48,1.56))
seams=np.unique(np.sort(np.concatenate([tri[:,[0,1]],tri[:,[1,2]],tri[:,[2,0]]]),axis=1),axis=0)
_,weld=np.unique(np.round(rest*10000).astype(np.int32),axis=0,return_inverse=True)
weld=weld.flatten();nw=int(weld.max()+1);cnt=np.bincount(weld,minlength=nw)
e=np.unique(np.sort(weld[seams],axis=1),axis=0);e=e[e[:,0]!=e[:,1]]
ea,eb=e.T; deg=np.maximum(1,np.bincount(e.ravel(),minlength=nw))
armZone=(np.abs(x)>.174)&(y<1.515)&(y>1.23)
armpits=smooth(np.abs(x),.155,.259)*smooth(y,1.249,1.369)*(1-smooth(y,1.49,1.56))
def laplace_sleeve(delta,passes=10):
 q=np.zeros((nw,3),np.float32);np.add.at(q,weld,delta)
 q/=cnt[:,None]
 strength=np.zeros(nw,np.float32);np.maximum.at(strength,weld,np.maximum(band,armpits))
 for k in range(passes):
  c=np.zeros_like(q);np.add.at(c,ea,q[eb]);np.add.at(c,eb,q[ea])
  q+=(c/deg[:,None]-q)*(.73*strength)[:,None]
 return q[weld]

def norms(p):
 a,b,c=np.transpose(p[tri],(1,0,2));n=np.cross(b-a,c-a);v=np.zeros_like(p)
 for k in range(3):np.add.at(v,tri[:,k],n)
 return v/np.maximum(np.linalg.norm(v,axis=1,keepdims=True),1e-10)
a=s.copy(); corrections=[];remaining=0
for f in range(count):
 raw=(s[f,:,:3].astype(np.float32)/100000)@toWorld.T
 p=pose[f]+laplace_sleeve(raw,16)
 target=np.asarray([np.dot(p[js,2],w) for js,w in zip(neighbors,factors)])
 depth=np.clip((target-p[edit,2])*weight[edit]*1.17,-.022,.010)
 p[edit,2]+=depth
 tree=BVHTree.FromPolygons(body[f].tolist(),bodyfaces,all_triangles=True)
 for i in edit:
  hit,no,_,_=tree.find_nearest(Vector(p[i]),.033)
  if hit is None:continue
  nrm=np.asarray(no);d=.0023-float(np.dot(p[i]-np.asarray(hit),nrm))
  if d>0:p[i]+=nrm*min(d,.022)
  hit,no,_,_=tree.find_nearest(Vector(p[i]),.028)
  if hit is not None and np.dot(p[i]-np.asarray(hit),np.asarray(no))<-.0025:remaining+=1
 # After topology relaxation, do a limited collision projection in
 # the sleeve band; one extra soft pass keeps hard little islands away.
 for i in np.flatnonzero(armZone):
  hit,no,_,_=tree.find_nearest(Vector(p[i]),.029)
  if hit is None:continue
  nrm=np.asarray(no);dep=.0020-float(np.dot(p[i]-np.asarray(hit),nrm))
  if dep>0:p[i]+=nrm*min(dep,.013)
 smoothed=laplace_sleeve(p-pose[f],2)
 p[armZone]=pose[f][armZone]+smoothed[armZone]
 delta=(p-pose[f])@rev.T
 normal=norms(p)@rev.T
 normal/=np.maximum(np.linalg.norm(normal,axis=1,keepdims=True),1e-10)
 a[f,:,:3]=np.clip(np.rint(delta*100000),-32767,32767)
 a[f,:,3:]=np.clip(np.rint(normal*30000),-32767,32767)
 corrections.extend(np.abs(depth).tolist())
a.astype('<i2').tofile(cache)
print('back adjustments mm median/p95/max:',np.percentile(corrections,[50,95,100])*1000,'penetrations in checked modified zone:',remaining,flush=True)

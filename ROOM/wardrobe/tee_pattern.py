"""Fitted crew neck jersey: actual collar, armholes and turned bands."""
import json,math,sys
from pathlib import Path
import numpy as np
from collections import defaultdict,deque
r=Path(__file__).resolve().parent
info=json.loads((r/'tee-reference.json').read_text())
tailored='--tailored' in sys.argv
ref=info['rest']; lift=info['lift'];M=64
P=[]; A=[]; UV=[]; T=[]; H=[]
def point(pos,arm=0,uv=None):
 x,y,z=pos
 P.append((float(x),float(y),float(z)));A.append(arm)
 UV.append((float(x)*.8,float(y)) if uv is None else uv)
 return len(P)-1
def quad(a,b,c,d):
 T.extend([(a,b,c),(a,c,d)])
def advance(a,b,skip=lambda i:False):
 for i in range(len(a)):
  j=(i+1)%len(a)
  if not skip(i):quad(a[i],a[j],b[j],b[i])
# y, half width, negative and positive depth; torso measured separately from arms.
levels=[(.990,.204,-.116,.165),(1.004,.205,-.119,.165),(1.019,.203,-.121,.164),(1.044,.200,-.120,.163),
 (1.072,.194,-.115,.160),(1.100,.190,-.113,.159),(1.127,.187,-.114,.159),(1.155,.187,-.115,.158),
 (1.184,.187,-.117,.157),(1.212,.188,-.120,.158),(1.242,.190,-.121,.158),(1.273,.193,-.123,.155),
 (1.304,.197,-.125,.149),(1.330,.201,-.126,.139),(1.354,.207,-.127,.130),
 (1.380,.215,-.129,.123),(1.410,.219,-.129,.119),(1.439,.219,-.126,.110),(1.470,.214,-.121,.102),
 (1.493,.208,-.111,.091),(1.513,.193,-.103,.084)]
W=6;j0=14;j1=20
grid=[]
for k,(y,rx,bk,fr) in enumerate(levels):
 row=[]
 for i in range(M):
  a=i*2*math.pi/M;u=math.cos(a);f=math.sin(a)
  yy=y-(.013+.006*max(0,f))*(1-min(1,(y-.99)/.13))
  z=bk+(fr-bk)*(f+1)*.5
  z+=.0023*math.sin(4*a+.24)*max(0,1-(y-1.0)*2.1)
  if tailored:
   taper=max(0,1-(y-.99)/.35)
   z=(z-.018)*(1-.038*taper)+.018; rxLocal=rx*(1-.056*taper)
  else:rxLocal=rx
  row.append(point((rxLocal*u,yy,z),uv=(i/M*.96,y)))
 grid.append(row)
def band(i,k):
 d=(i+.5-k+M/2)%M-M/2
 return abs(d)<W
for j in range(len(grid)-1):
 advance(grid[j],grid[j+1],lambda i: j0<=j<j1 and (band(i,0) or band(i,M//2)))
# Shoulder yoke flows into a round neckline: lower at front, higher at nape.
rim=[]
for k,(t,rx) in enumerate([(0.25,.164),(.5,.126),(.72,.096),(.88,.080),(1.0,.073)]):
 row=[]
 for i in range(M):
  a=i*2*math.pi/M;u=math.cos(a);f=math.sin(a)
  target_y=1.586-.027*max(0,f)**1.25+.026*max(0,-f)
  target_z=-.009+(.068 if f>=0 else .062)*f
  z0=-.103+(.084+.103)*(f+1)*.5
  row.append(point((rx*u,(1-t)*1.513+t*target_y,(1-t)*z0+t*target_z),uv=(i/M*.96,1.513+t*.09)))
 advance(grid[-1] if not rim else rim[-1],row);rim.append(row)
sleeves=[]
for sign,center in [(1,0),(-1,M//2)]:
 side='l' if sign==1 else 'r'
 p=np.array(ref['upperarm_'+side]['p']);p[1]-=lift
 e=np.array(ref['lowerarm_'+side]['p']);e[1]-=lift
 axis=(e-p)/np.linalg.norm(e-p)
 fwd=np.array([0.,0.,1.]);fwd-=fwd.dot(axis)*axis;fwd/=np.linalg.norm(fwd)
 up=np.cross(fwd,axis)*sign
 # The body quadrilateral hole becomes the sewn sleeve's exact boundary.
 cols=[(center+i)%M for i in range(-W,W+1)]
 hole= [grid[j0][c] for c in cols]
 hole.extend(grid[j][cols[-1]] for j in range(j0+1,j1+1))
 hole.extend(grid[j1][c] for c in cols[-2::-1])
 hole.extend(grid[j][cols[0]] for j in range(j1-1,j0,-1))
 raw=np.array([P[i] for i in hole])
 if tailored:
  # Round the actual sewn hole, not just its printed seam. Ease the
  # deformation into the adjoining torso panel before sewing the sleeve.
  smooth=raw.copy()
  for _ in range(4):smooth=.50*smooth+.25*(np.roll(smooth,1,axis=0)+np.roll(smooth,-1,axis=0))
  boundary=set(hole)
  d=smooth-raw
  for i,q in enumerate(P):
   if i in boundary or abs(q[0])<.093 or q[1]<1.32 or q[0]*sign<0:continue
   distances=np.linalg.norm(raw-q,axis=1);k=np.argmin(distances)
   weight=.67*max(0,1-distances[k]/.055)**2
   P[i]=tuple(np.array(q)+d[k]*weight)
  for i,q in zip(hole,smooth):P[i]=tuple(q)
  raw=smooth
 uvcenter=raw.mean(0)
 angles=[math.atan2((a-uvcenter).dot(fwd),(a-uvcenter).dot(up)) for a in raw]
 prior=hole
 for t in [.14,.27,.39,.51,.63,.75,.86,.94,1.0]:
  row=[]
  for i,a in enumerate(angles):
   f=math.sin(a);u=math.cos(a)
   reach=(.158 if tailored else .166)-(max(0,-u)*.007)
   pt=p+axis*reach+up*(.063*u-.016)+fwd*(.061*f-.006)
   q=(1-t)*raw[i]+t*pt
   q+=axis*(-.012*math.sin(math.pi*t))
   row.append(point(q,sign,uv=((math.atan2(f,u)/(2*math.pi)+.5)*.4,1.32+t*.19)))
  advance(prior,row);prior=row
 sleeves.append(prior)
# Retain a true open sheet for the solver. Add sewn returns only for display.
skin_count=len(P); sim=list(T)
bands=[]
for tag,row in [('waist',grid[0]),('collar',rim[-1]),('sleeve_l',sleeves[0]),('sleeve_r',sleeves[1])]:
 center=np.mean([P[i] for i in row],axis=0)
 inner=[]
 for i in row:
  q=np.array(P[i]);delta=center-q
  axis=np.array([0.,1.,0.])
  if tag.startswith('sleeve'):
   side=tag[-1];axis=np.array(ref['upperarm_'+side]['p'])-np.array(ref['lowerarm_'+side]['p']);axis/=np.linalg.norm(axis)
  elif tag=='collar':axis=-axis
  d=delta/ max(.001,np.linalg.norm(delta))
  inner.append(point(q+.003*d+.007*axis,A[i],UV[i]))
 H.extend(row);bands.append(dict(tag=tag,row=row,inner=inner))
 advance(row,inner)
# Orient every seam from an outward torso face. All boundaries are actual garment openings.
def orient(f):
 e=defaultdict(list)
 for i,(a,b,c) in enumerate(f):
  for x,y in [(a,b),(b,c),(c,a)]:
   e[tuple(sorted((x,y)))].append((i,x<y))
 adj=defaultdict(list)
 for es in e.values():
  if len(es)==2:
   (a,d),(b,h)=es;adj[a].append((b,d==h));adj[b].append((a,d==h))
 assert max(map(len,e.values()))<=2
 flip={0:1};q=deque([0])
 while q:
  a=q.popleft()
  for b,same in adj[a]:
   val=flip[a]^int(same)
   if b not in flip:flip[b]=val;q.append(b)
   else:assert flip[b]==val
 assert len(flip)==len(f)
 return [(a,c,b) if flip[i] else (a,b,c) for i,(a,b,c) in enumerate(f)],sum(len(x)==1 for x in e.values())
f,edges=orient(sim);full,_=orient(T)
used=sorted(set(sum((list(t) for t in f),[])))
extra=sorted(set(sum((list(t) for t in full),[]))-set(used))
order=used+extra
remap={old:i for i,old in enumerate(order)}
P=[P[i] for i in order];UV=[UV[i] for i in order];A=[A[i] for i in order]
f=[tuple(remap[i] for i in t) for t in f]
full=[tuple(remap[i] for i in t) for t in full]
for band in bands:
 for k in ('row','inner'):band[k]=[remap[i] for i in band[k]]
skin_count=len(used)
print('jersey pattern',len(P),skin_count,len(f),'triangles',edges,'open garment edge spans')
(r/('tee-pattern-tailored.json' if tailored else 'tee-pattern.json')).write_text(json.dumps(dict(rest=P,uv=UV,arm=A,sim=np.asarray(f).ravel().tolist(),render=np.asarray(full).ravel().tolist(),simCount=skin_count,bands=bands),separators=(',',':')),'utf-8')

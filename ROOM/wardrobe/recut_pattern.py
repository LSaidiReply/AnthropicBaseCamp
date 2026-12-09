"""Clean chino pattern: two tapered legs, joined rise, open hems and waistband."""
import json, math
from pathlib import Path
import numpy as np
r=Path(__file__).resolve().parent
P=[]; UV=[]; S=[]; T=[]; lookup={}
M=48
rings=46
y_sections=[.063,.09,.16,.25,.36,.48,.56,.67,.735]
width=[.069,.070,.075,.080,.088,.090,.094,.102,.107]
depth=[.067,.073,.080,.088,.092,.096,.102,.111,.117]
centers=[.171,.169,.162,.151,.139,.129,.125,.121,.121]
front=[-.037,-.031,-.025,-.017,-.008,.001,.012,.020,.023]
def val(y,v):return np.interp(y,y_sections,v)
def vertex(x,y,z,uv,leg):
    key=tuple(round(float(a),6) for a in (x,y,z))
    if key not in lookup:
        lookup[key]=len(P);P.append(key);UV.append(uv);S.append(leg)
    return lookup[key]
def quad(a,b,c,d):
    for t in [(a,b,c),(a,c,d)]:
        if len(set(t))==3:T.append(t)
def phase(i):return 2*math.pi*i/M
low=[]; top=[]
for side in [-1,1]:
    seq=[]
    ys=np.r_[.060,.064,.071,np.linspace(.078,.735,rings-3)]
    for y in ys:
        row=[]
        for i in range(M):
            a=phase(i);sn,cs=math.sin(a),math.cos(a)
            hem=max(0,1-abs(y-.065)/.013)
            # Round profile with a single quiet break over the front of the shoe.
            yy=y+(.010*max(0,sn)-.002*max(0,-sn))*max(0,(.125-y)/.065)
            x=side*(val(y,centers)+(val(y,width)+.0017*hem)*cs)
            z=val(y,front)+(val(y,depth)+.0017*hem)*sn
            row.append(vertex(x,yy,z,[i/M*.45,y],side))
        seq.append(row)
    low.append(seq[0])
    def section(a,t):
        sn,cs=math.sin(a),math.cos(a);inner=cs<0
        y=.88 if not inner else .760+.120*abs(sn)**2
        x=side*(.205*max(0,cs))
        z=.019+(.127 if sn>=0 else .109)*sn
        return x,y,z
    for v in [.22,.44,.66,.83,1.0]:
        row=[]
        for i in range(M):
            a=phase(i);sn,cs=math.sin(a),math.cos(a)
            x,y,z=section(a,v)
            src=(side*(centers[-1]+width[-1]*cs),.735,front[-1]+depth[-1]*sn)
            xx,yy,zz=[(1-v)*k+v*l for k,l in zip(src,(x,y,z))]
            row.append(vertex(xx,yy,zz,[i/M*.45,yy],side))
        seq.append(row)
    for a,b in zip(seq,seq[1:]):
        for i in range(M):
            j=(i+1)%M
            quad(a[i],a[j],b[j],b[i]) if side==1 else quad(a[j],a[i],b[i],b[j])
    # Outer half of each leg joins the shared front/back at the rise line.
    seqtop=[seq[-1]]
    for y,rx,rf,rr in [(.915,.202,.131,.112),(.95,.194,.126,.112),(.988,.184,.119,.110),(1.025,.175,.112,.105),(1.059,.168,.104,.101),(1.080,.166,.101,.099),(1.098,.164,.099,.098)]:
        row=seqtop[-1].copy()
        for i in list(range(0,13))+list(range(36,48)):
            a=phase(i);sn,cs=math.sin(a),math.cos(a)
            x=side*rx*max(0,cs);z=.018+(rf if sn>=0 else rr)*sn
            row[i]=vertex(x,y,z,[i/M*.45,y],side)
        for i in list(range(0,12))+list(range(36,48)):
            j=(i+1)%M; old=seqtop[-1]
            quad(old[i],old[j],row[j],row[i]) if side==1 else quad(old[j],old[i],row[i],row[j])
        seqtop.append(row)
    top.append(seqtop[-1])
# Add the turned hem as a narrow ring only in the render mesh.
sim_count=len(P); sim_index=[list(t) for t in T]
for side,edge in zip([-1,1],low):
  inner=[]
  for i,a in enumerate(edge):
    x,y,z=P[a];cx=side*centers[0];cz=front[0]
    inner.append(vertex(cx+(x-cx)*.948,y+.010,cz+(z-cz)*.948,UV[a],side))
  for i in range(M):
    j=(i+1)%M
    quad(edge[j],edge[i],inner[i],inner[j]) if side==1 else quad(edge[i],edge[j],inner[j],inner[i])
# Check watertight sides; only the real leg and waist openings are free.
e={}
for a,b,c in sim_index:
  for x,y in [(a,b),(b,c),(c,a)]:
    z=tuple(sorted((x,y)));e[z]=e.get(z,0)+1
odd=[k for k,n in e.items() if n==1]
assert max(e.values())<=2, 'Non manifold pattern'
assert all(all(P[i][1]<.082 or P[i][1]>1.09 for i in edge) for edge in odd)
print(len(P),sim_count,len(T),'tris',len(odd),'real opening edges')
(r/'recut-pattern.json').write_text(json.dumps(dict(rest=P,uv=UV,side=S,render=np.asarray(T).ravel().tolist(),sim=np.asarray(sim_index).ravel().tolist(),simCount=sim_count,hemSource=sum(low,[])),separators=(',',':')))

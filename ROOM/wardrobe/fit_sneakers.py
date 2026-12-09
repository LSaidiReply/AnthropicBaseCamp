"""Fit court sneakers to Ignis rest space, keeping materials and a localized flex zone."""
import copy,json,math,struct
from pathlib import Path
r=Path(__file__).resolve().parent
def glb(p):
    data=p.read_bytes()
    sig,ver,n,jl,tag=struct.unpack_from('<4sIIII',data)
    assert sig==b'glTF' and ver==2 and n==len(data) and tag==0x4e4f534a
    return json.loads(data[20:20+jl]),bytearray(data[28+jl:])
j,b=glb(r/'court-source.glb')
old,ob=glb(r.parent/'docs/characters/ignis/sneakers.glb')
def unpack(doc,data,i):
    a=doc['accessors'][i];v=doc['bufferViews'][a['bufferView']]
    p=struct.Struct('<'+{'VEC3':'3f'}[a['type']])
    o=v.get('byteOffset',0)+a.get('byteOffset',0)
    return [p.unpack_from(data,o+k*v.get('byteStride',p.size)) for k in range(a['count'])]
def append(values,fmt,tp,ct,bounds=False):
    while len(b)%4:b.append(0)
    o=len(b)
    p=struct.Struct('<'+fmt)
    for row in values:b.extend(p.pack(*row))
    v=len(j['bufferViews']);j['bufferViews'].append(dict(buffer=0,byteOffset=o,byteLength=len(b)-o,target=34962))
    a=dict(bufferView=v,componentType=ct,count=len(values),type=tp)
    if bounds:
        a['min']=[min(c) for c in zip(*values)];a['max']=[max(c) for c in zip(*values)]
    i=len(j['accessors']);j['accessors'].append(a)
    return i
def sm(t):
    t=min(1,max(0,t))
    return t*t*(3-2*t)
for i,n in enumerate(j['nodes']):
    side='LR'[i]
    n['name']='Sneaker_'+side; n.pop('translation',None);n.pop('rotation',None)
    m=j['meshes'][n['mesh']]
    src=old['meshes'][i]['primitives'][0]['attributes']['POSITION']
    pp=unpack(old,ob,src)
    old_min=min(p[1] for p in pp)
    zmin,zmax=min(p[2] for p in pp),max(p[2] for p in pp)
    # Fit the heel axis and forefoot centerline on the old bind-space outline.
    def center(ps):
        return (min(ps)+max(ps))/2
    hx=center([x for x,y,z in pp if z<zmin+0.078])
    tx=center([x for x,y,z in pp if z>zmax-0.058])
    sx,sy,sz=1.09,1.115,1.018
    for p in m['primitives']:
        at=p['attributes']
        pos=unpack(j,b,at['POSITION']);nor=unpack(j,b,at['NORMAL'])
        xyzn=[];weights=[]
        for x,y,z in pos:
            lx=hx+(tx-hx)*(z+0.1332)/0.2929
            xyzn.append((lx+x*sx,old_min+y*sy,zmin+(z+0.1332)*sz))
            # Compact transition around the actual forefoot; heel and shank are rigid.
            w=sm((z-0.032)/0.073)
            weights.append((1-w,w,0,0))
        normals=[]
        for x,y,z in nor:
            x,y,z=x/sx,y/sy,z/sz
            l=math.sqrt(x*x+y*y+z*z) or 1
            normals.append((x/l,y/l,z/l))
        at['POSITION']=append(xyzn,'3f','VEC3',5126,True)
        at['NORMAL']=append(normals,'3f','VEC3',5126)
        at['JOINTS_0']=append([(284+33*i,287+33*i,0,0)]*len(pos),'4H','VEC4',5123)
        at['WEIGHTS_0']=append(weights,'4f','VEC4',5126)
        # Recompute tangents on import if needed, rather than keep stale scaled tangents.
        at.pop('TANGENT',None)
# Use the model's existing material breakup, with a warm off-white palette.
for m in j['materials']:
    f=m['pbrMetallicRoughness']
    if m['name']=='Leather_Green':
        f['baseColorFactor']=[0.49,0.50,0.47,1]
    elif m['name']=='Cupsole':
        f['baseColorFactor']=[0.78,0.76,0.71,1]
while len(b)%4:b.append(0)
j['buffers'][0]['byteLength']=len(b)
js=json.dumps(j,separators=(',',':')).encode();js+=b' '*(-len(js)%4)
out=r.parent/'docs/characters/ignis/sneakers-court.glb'
out.write_bytes(struct.pack('<4sIIII',b'glTF',2,28+len(js)+len(b),len(js),0x4e4f534a)+js+struct.pack('<II',len(b),0x4e4942)+b)
print(out,out.stat().st_size)

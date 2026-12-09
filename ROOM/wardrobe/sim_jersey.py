"""Simulate the jersey T-shirt with Blender Cloth on the exported Astra sequence."""
import bpy, json, math, sys, time
from pathlib import Path
import numpy as np
from mathutils import Vector
r=Path(__file__).resolve().parent
if "tailored" in sys.argv:r=r/"tailored"
elif "restored" in sys.argv:r=r/"restored"
soft="jersey-soft" in sys.argv
stem="tee-blender-soft" if soft else "tee-blender"
info=json.loads((r/'tee-geometry.json').read_text())
N=info['n']; T=info['frames']; warm=14
start=max(0,int(sys.argv[-1])) if '--' in sys.argv and sys.argv[-1].isdigit() else 0
T=min(T,start+264)
targets=np.memmap(r/'tee-targets.f32',dtype='<f4',mode='r',shape=(T,N,3))
rest=np.asarray(info['rest'],np.float32).reshape(N,3)
body=np.asarray(info['samples'],np.float32)
# Weld duplicate UV vertices for physical continuity. Keep a render-index remap.
unique, ids, rev=np.unique(np.round(rest*1500).astype(np.int32),axis=0,return_index=True,return_inverse=True)
rev=rev.reshape(-1)
f=rev[np.asarray(info['indices']).reshape(-1,3)]
f=f[(f[:,0]!=f[:,1])&(f[:,1]!=f[:,2])&(f[:,2]!=f[:,0])]
_,keep=np.unique(np.sort(f,axis=1),axis=0,return_index=True)
f=f[np.sort(keep)]
def bcoords(v):
    return v[:,[0,2,1]]*np.array([1,-1,1],np.float32)
def v(v):
    return Vector((float(v[0]),-float(v[2]),float(v[1])))
def smooth01(x):
    x=np.clip(x,0,1)
    return x*x*(3-2*x)
rst=rest[ids]
# Tailoring, not a fold: slightly taper the lower leg and raise the hem to avoid burying the sneaker.
def tailored(frame):
    return bcoords(np.array(targets[frame,ids],copy=True))
initial=tailored(start)
bpy.ops.object.select_all(action='SELECT')
bpy.ops.object.delete(use_global=False)
def mesh(name,verts,faces):
    m=bpy.data.meshes.new(name);m.from_pydata(verts,[],faces);m.update()
    o=bpy.data.objects.new(name,m);bpy.context.scene.collection.objects.link(o)
    return o
def collide(o):
    o.modifiers.new('Collision','COLLISION')
    o.collision.thickness_outer=0.004
    o.collision.cloth_friction=5
    return o
scene=bpy.context.scene;scene.render.fps=info['fps'];scene.frame_start=1;scene.frame_end=T-start+warm
o=mesh('Jersey simulation mesh',initial.tolist(),f.tolist())
o.shape_key_add(name='Basis')
keys=o.data.shape_keys
keys.use_relative=False
pin=o.vertex_groups.new(name='Waist pins')
h= rst[:,1]
top=np.max(h)
arm=np.abs(np.asarray(info['arm'])[ids])>0
colPin=smooth01((h-1.487)/.087)*(1-smooth01((np.abs(rst[:,0])-.075)/.102))
yoke=.34*np.exp(-0.5*((h-1.492)/.083)**2)
cuff=arm*(.13+.18*smooth01((np.abs(rst[:,0])-.198)/.102))
waist=.13*(1-smooth01((h-1.015)/.14))
if soft:
    yoke*=.87; waist*=.78
pinWeight=np.maximum.reduce([colPin,yoke,cuff,waist])
for i,w in enumerate(pinWeight):
    if w>0.04:pin.add([i],float(w),'REPLACE')
fixed=np.flatnonzero(pinWeight>0.04)
print('Welded simulation vertices',len(ids),'faces',len(f),'pinned',len(fixed),'height',float(h.min()),float(top),flush=True)
cloth=o.modifiers.new('Woven cloth','CLOTH');c=cloth.settings
c.quality=5;c.mass=0.19;c.air_damping=2
c.tension_stiffness=17;c.compression_stiffness=13;c.shear_stiffness=9;c.bending_stiffness=0.052 if soft else 0.075
c.tension_damping=5;c.compression_damping=5;c.shear_damping=5;c.bending_damping=0.55
c.vertex_group_mass=pin.name;c.pin_stiffness=24
c.use_dynamic_mesh=False
col=cloth.collision_settings
col.distance_min=0.004; col.collision_quality=3
col.use_self_collision=True;col.self_distance_min=0.0025;col.self_friction=5
cloth.point_cache.frame_start=1;cloth.point_cache.frame_end=scene.frame_end
def sphere(name):
    bpy.ops.mesh.primitive_uv_sphere_add(segments=16,ring_count=10)
    obj=bpy.context.object;obj.name=name;collide(obj);return obj
def segment(obj,pa,pb,r1,r2,extra=0.07):
    a,b=v(pa),v(pb);d=b-a
    obj.location=(a+b)*0.5
    obj.rotation_mode='QUATERNION'
    obj.rotation_quaternion=d.to_track_quat('Z','Y')
    obj.scale=(r1,r2,max(0.03,d.length*0.5+extra))
parts={tag:sphere(tag) for tag in ['l','r','belly','chest','neck'] }
forward=np.array(info['forward']);side3=np.cross(forward,[0,1,0])
seat=np.array(info['seat'])
# The top is below hip joint height; leave room for the leather cushion to compress.
cen=seat+0.12*forward;cen[1]=0.27
verts=[v(cen+side3*x+forward*z+np.array([0,y,0])) for x,y,z in
       [(-.28,-.091,-.24),(.28,-.091,-.24),(.28,.093,-.24),(-.28,.093,-.24),
        (-.28,-.091,.23),(.28,-.091,.23),(.28,.093,.23),(-.28,.093,.23)]]
seatbox=mesh('Seat cushion collision volume',verts,[(3,2,1,0),(4,5,6,7),(0,1,5,4),(1,2,6,5),(2,3,7,6),(3,0,4,7)])
seatbox.hide_render=True
bpy.ops.mesh.primitive_plane_add(size=20)
floor=bpy.context.object;floor.name='Floor'; floor.location.z=0.005;collide(floor)
frame_coord=initial.copy()
cache=np.memmap(r/(stem+'.f32'),dtype='<f4',mode='w+',shape=(T-start,N,3))
P=np.empty((len(ids),3),np.float32)
lo,total,max_dev=0.,0.,0.
t0=time.time()
# Animate the input instead of editing mesh data during playback, which
# invalidates Blender's cloth point cache every frame.
for fi in range(start+1,T):
    sk=o.shape_key_add(name=f'Waist {fi:03d}',from_mix=False)
    sk.interpolation='KEY_LINEAR'
    frame_coord[fixed]=tailored(fi)[fixed]
    sk.data.foreach_set('co',frame_coord.ravel())
keys.eval_time=0;keys.keyframe_insert(data_path='eval_time',frame=1)
keys.eval_time=0;keys.keyframe_insert(data_path='eval_time',frame=warm+1)
keys.eval_time=(T-start-1)*10;keys.keyframe_insert(data_path='eval_time',frame=scene.frame_end)
# Default Blender interpolation rounds keyframe edges. Dense samples can use
# linear interpolation all the way through the animated input interval.
def linear(id):
    action=id.animation_data.action if id.animation_data else None
    if not action:return
    for layer in action.layers:
        for st in layer.strips:
            for bag in st.channelbags:
                for fc in bag.fcurves:
                    for kp in fc.keyframe_points:kp.interpolation='LINEAR'
linear(keys)
for k in range(1,scene.frame_end+1):
    frame=max(start,k-1-warm+start)
    b=body[frame]
    segment(parts['belly'],b[0],b[3],.157,.101,.060)
    segment(parts['chest'],b[3],b[5],.171,.100,.066)
    segment(parts['neck'],b[6]-.035*(b[7]-b[6])/.055,b[7],.052,.048,.024)
    for i,side in enumerate(['l','r']):
        shoulder,elbow=b[10+i],b[12+i]
        segment(parts[side],shoulder+.035*(elbow-shoulder),elbow,.046,.048,.033)
    for obj in parts.values():
        for prop in ['location','rotation_quaternion','scale']:obj.keyframe_insert(data_path=prop,frame=k)
for obj in parts.values():linear(obj)
for k in range(1,scene.frame_end+1):
    frame=max(start,k-1-warm+start)
    scene.frame_set(k)
    deps=bpy.context.evaluated_depsgraph_get()
    obj=o.evaluated_get(deps); obj.data.vertices.foreach_get('co',P.ravel())
    if not np.all(np.isfinite(P)):
        raise ValueError(f'nonfinite frame {frame}')
    if k>=warm+1:
        q=P[rev][:,[0,2,1]]*np.array([1,1,-1],np.float32)
        cache[frame-start]=q
        lo=min(lo,float(q[:,1].min()))
        dev=np.linalg.norm(P-tailored(frame),axis=1)
        max_dev=max(max_dev,float(np.max(dev)))
    if k%30==0:print('cloth',k,'/',scene.frame_end,'height',float(np.min(P[:,2])),'max deviation',max_dev,flush=True)
cache.flush()
meta=dict(frames=T-start,start=start,vertices=N,fps=info['fps'],minFloor=lo,maxDeviation=max_dev,seconds=time.time()-t0)
(r/(stem+'.json')).write_text(json.dumps(meta))
print(meta,flush=True)


import json,sys,bpy,math
from pathlib import Path
from mathutils import Vector
a=Path(sys.argv[sys.argv.index('--')+1]);out=a/'captures-performance'
base=Path(r'C:\metahuman-to-glb\5.8\native-glb\characters\ignis\01-glb')
bpy.ops.object.select_all(action='SELECT');bpy.ops.object.delete(use_global=False)
src=json.loads((out/'sources-unreal-maillages.json').read_text())
meas=json.loads((out/'sources-unreal-mesures.json').read_text())['measure']
st=bpy.context.scene
st.render.engine='BLENDER_WORKBENCH'
st.render.resolution_x=530;st.render.resolution_y=670;st.render.resolution_percentage=100
st.render.image_settings.file_format='PNG'
sh=st.display.shading;sh.light='STUDIO';sh.studiolight_rotate_z=0.1
sh.color_type='OBJECT';sh.show_cavity=True;sh.cavity_type='BOTH';sh.curvature_ridge_factor=.72;sh.curvature_valley_factor=.55
sh.background_type='WORLD';st.world.color=(.082,.09,.11)
st.view_settings.view_transform='Standard'
def mesh(label,d,color,dy=0):
 v=d['vertices'];n=d['normals'];t=d['tri']
 co=[(v[i],-v[i+2],v[i+1]-dy) for i in range(0,len(v),3)]
 ns=[(n[i],-n[i+2],n[i+1]) for i in range(0,len(n),3)]
 f=[t[i:i+3] for i in range(0,len(t),3)]
 me=bpy.data.meshes.new(label);me.from_pydata(co,[],f);me.update()
 for p in me.polygons:p.use_smooth=True
 me.normals_split_custom_set_from_vertices(ns)
 ob=bpy.data.objects.new(label,me);st.collection.objects.link(ob);ob.color=(*color,1)
 return ob
color=(.60,.53,.45)
raw=[mesh('Unreal '+k,v,color) for k,v in src['raw'].items()]
web=[mesh('GLB web '+k,v,color,meas['web']['crown'][1]-meas['raw']['crown'][1]) for k,v in src['web'].items()]
before=set(bpy.data.objects)
bpy.ops.import_scene.gltf(filepath=str(base/'NewMetaHumanCharacter_Outfits.glb'))
outfit=[o for o in bpy.data.objects if o not in before and o.type=='MESH']
for o in outfit:
 isshirt=any('Shirt' in m.name for m in o.data.materials if m)
 o.color=(.34,.43,.52,1) if isshirt else (.22,.254,.32,1)
 if len(outfit)==1:
  m=o.data.materials
  for i,s in enumerate(m):
   s.diffuse_color=(.34,.43,.52,1) if 'Shirt' in s.name else (.22,.254,.32,1)
restored=[mesh('Corps restaure '+k,v,color,meas['web']['crown'][1]-meas['raw']['crown'][1]) for k,v in src['restored'].items()]
allmeshes=raw+web+outfit+restored
cd=bpy.data.cameras.new('Match camera');cam=bpy.data.objects.new('Match camera',cd);st.collection.objects.link(cam);st.camera=cam;cd.type='ORTHO'
def render(key,objs,angle,z,scale):
 for o in allmeshes:o.hide_render=o not in objs
 cd.ortho_scale=scale
 rad=math.radians(angle);focus=Vector((0,0,z))
 cam.location=focus+Vector((math.sin(rad),-math.cos(rad),0))*5
 cam.rotation_euler=(focus-cam.location).to_track_quat('-Z','Y').to_euler()
 st.render.filepath=str(out/('sources-'+key+'.png'))
 bpy.ops.render.render(write_still=True)
for label,objs in [('unreal',raw),('glb',web),('restaure',restored)]:
 for key,angle in [('profil',90),('dos',168),('face',0)]:
  render(label+'-'+key,objs,angle,1.635,.60)
assert outfit
for key,angle in [('face',0),('profil',90),('dos',168)]:
 render('tenue-'+key,raw+outfit,angle,.94,2.13)

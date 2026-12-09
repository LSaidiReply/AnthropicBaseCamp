import {useFrame,useThree} from '@react-three/fiber';
import * as T from 'three';
import {MeshBVH,acceleratedRaycast} from 'three-mesh-bvh';
const v=(x=0,y=0,z=0)=>new T.Vector3(x,y,z),probe=new T.PerspectiveCamera(),ray=new T.Raycaster();
const caches=new WeakMap();
const s=T.MathUtils.smoothstep;
function props(room){
 if(!caches.has(room)){
  const meshes=[];
  for(const g of room.children)if(/^(Walls|Astra_Entry_(Left|Right|Head|Header|Transom)|LoungeChair|SideTableWood|Sideboard|FloorPlant|FloorLamp)/.test(g.name)){
   g.traverse(o=>{if(o.isMesh){o.geometry.computeBoundingBox();const box=o.geometry.boundingBox.clone().applyMatrix4(o.matrixWorld);meshes.push({o,box});}});
  }
  caches.set(room,meshes);
 }
 return caches.get(room);
}
const p=b=>b.getWorldPosition(v());
function blocked(eye,to,list){
 const d=to.clone().sub(eye);ray.near=.04;ray.far=d.length()-.05;ray.set(eye,d.normalize());
 for(const {o,box} of list){
  if(!ray.ray.intersectsBox(box))continue;
  if(!o.geometry.boundsTree){o.geometry.boundsTree=new MeshBVH(o.geometry,{indirect:true});}
  o.raycast=acceleratedRaycast;ray.firstHitOnly=true;
  if(ray.intersectObject(o,false).length)return true;
 }
 return false;
}
const shots=[
 {origin:[-1.10,1.30,.65],left:-1.6,right:1.55,near:-.8,far:2.33},
 {origin:[-.28,1.28,-2.36],left:-1.60,right:1.50,near:-2.57,far:.40},
 {origin:[.30,1.33,.23],left:-1.50,right:1.54,near:-1.92,far:2.34},
 {origin:[.77,1.30,1.17],left:-1.50,right:1.52,near:-1.95,far:2.40},
];
function lens(eye,aim,aspect,points,base){
 probe.aspect=aspect;probe.position.copy(eye);probe.lookAt(aim);probe.updateMatrixWorld(true);
 let scale=0;
 for(const p of points){
  const u=p.clone().applyMatrix4(probe.matrixWorldInverse);
  if(u.z>-.04)return 90;
  scale=Math.max(scale,Math.abs(u.y)/(-u.z*.81),Math.abs(u.x)/(-u.z*.85*aspect));
 }
 return Math.max(base,T.MathUtils.radToDeg(2*Math.atan(scale)));
}
export default function AstraTourCamera(){
 const get=useThree(x=>x.get);
 function draw(){
  const a=window.astra;if(!a?.tour||a.manualCamera)return;
  const {camera,controls}=get(), {tour}=a,b=a.rig.bones,t=tour.t;
  const hip=p(b.pelvis),head=p(b.head),crown=head.clone().add(v(0,.15));
  const l=p(b.foot_l).add(v(0,-.12)),r=p(b.foot_r).add(v(0,-.12));
  const sole=l.clone().lerp(r,.5).setY(.014),aim=sole.clone().lerp(crown,.51);
  const pts=[crown,l,r,p(b.ball_l).add(v(0,-.09,.06)),p(b.ball_r).add(v(0,-.09,.06)),p(b.hand_l),p(b.hand_r)];
  const u=(tour.d/tour.lap+.000001)%1;
  const shot=u<.145||u>.93?0:u<.40?1:u<.66?2:3;
  const look=tour.heading,right=v(look.z,0,-look.x),cfg=shots[shot];
  const eye=v(...cfg.origin);
  eye.x+=.22*(hip.x-eye.x);eye.z+=.17*(hip.z-eye.z);
  const candidate=[eye,
   ...[[1.46,1.5],[-1.52,1.45],[1.68,-1.2],[-1.68,-1.22],[.88,2.38],[-.92,2.38]].map(([x,z])=>v(x,1.33,z)),
   ...[1,-1].map(side=>aim.clone().addScaledVector(right,1.8*side).addScaledVector(look,1.43).setY(1.37))];
  const list=props(a.room);
  if(t>tour.end+.34){
   const f=tour.heading.clone().applyAxisAngle(v(0,1,0),tour.gaze*.68);
   const tight=head.clone().addScaledVector(f,1.14).addScaledVector(right,-.26).add(v(0,.035));
   const target=head.clone().add(v(0,-.085));
   if(!blocked(tight,head,list)&&Math.abs(tight.x)<2.13&&tight.z<2.58){
    camera.position.copy(tight);camera.fov=36;camera.updateProjectionMatrix();camera.lookAt(target);camera.updateMatrixWorld(true);
    a.sampleCamera=draw;a.cameraAudit={shot:'face',blocked:0,frame:[head,crown].map(x=>x.clone().project(camera).toArray()),fov:36};
    return;
   }
  }
  const points=[head,hip,l,r];
  const full=(e)=>lens(e,aim,camera.aspect,pts,40);
  const visible=e=>points.filter(to=>blocked(e,to,list)).length;
  const score=e=>{
   if(Math.abs(e.x)>2.12||e.z>2.58||e.z< -2.72)return 100;
   const box=visible(e);
   return 100*box+2.3*e.distanceTo(eye)+.11*Math.max(0,full(e)-44);
  };
  let safe=eye,bestScore=score(eye); if(bestScore>1.3){for(const e of candidate.slice(1)){const grade=score(e);if(grade<bestScore){safe=e;bestScore=grade;}}}
  camera.position.copy(safe);
  camera.fov=full(safe);
  camera.updateProjectionMatrix();camera.lookAt(aim);camera.updateMatrixWorld(true);
  if(controls)controls.target.copy(aim);
  a.sampleCamera=draw;
  a.cameraAudit={shot,blocked:visible(safe),frame:pts.map(x=>x.clone().project(camera).toArray()),fov:camera.fov};
 }
 useFrame(draw,.50);
 return null;
}

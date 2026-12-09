import * as T from 'three';
const v=()=>new T.Vector3(), q=()=>new T.Quaternion(), matrix=()=>new T.Matrix4();
const p=b=>b.getWorldPosition(v()), r=b=>b.getWorldQuaternion(q());
const dir=(a,b)=>p(b).sub(p(a)).normalize();
function basis(w,i,m,k){
 const y=dir(w,m), x=p(i).sub(p(k));x.addScaledVector(y,-x.dot(y)).normalize();
 return q().setFromRotationMatrix(matrix().makeBasis(x,y,x.clone().cross(y)));
}
function turn(a,b,limit){
 const d=q().setFromUnitVectors(a,b), angle=a.angleTo(b);
 return angle>limit?q().slerp(d,limit/angle):d;
}
function set(b,world){b.quaternion.copy(r(b.parent).invert().multiply(world));b.updateWorldMatrix(false,false);}
const digits={thumb:'Thumb',index:'Index',middle:'Middle',ring:'Ring',pinky:'Pinky'};

export function createIgnisHands(source,b){
 const s={};
 source.traverse(o=>{if(o.isBone)s[o.name.replace(/[^A-Za-z0-9]/g,'').replace(/^mixamorig/i,'')]=o;});
 source.updateMatrixWorld(true);
 const groups=['l','r'].map((side,i)=>{
  const label=i===0?'Left':'Right', w=b['hand_'+side], sw=s[label+'Hand'];
  const n=(f,j)=>b[f+'_0'+j+'_'+side], x=(f,j)=>s[label+'Hand'+digits[f]+j];
  const nativePalm=r(w).invert().multiply(basis(w,n('index',1),n('middle',1),n('pinky',1)));
  const items=[];
  for(const f of Object.keys(digits))for(let j=1;j<=3;j++){
   const bone=n(f,j),src=x(f,j),srcEnd=x(f,j+1);
   if(!bone||!src||!srcEnd)continue;
   const next=n(f,j+1),prev=n(f,j-1);
   const ref=(next?dir(bone,next):dir(prev,bone)).applyQuaternion(r(bone).invert());
   items.push({bone,src,srcEnd,ref,rest:bone.quaternion.clone(),f,j});
  }
  return {w,sw,n,x,items,nativePalm,el:b['lowerarm_'+side],se:s[label+'ForeArm']};
 });
 return {
  groups,
  apply(weights,actorQ=q()){
   const run=weights?.run?.action?.getEffectiveWeight()??0;
   const walk=weights?.walk?.action?.getEffectiveWeight()??0;
   for(const g of groups){
    const from=dir(g.se,g.sw).applyQuaternion(actorQ), forearm=dir(g.el,g.w);
    const alignment=turn(from,forearm,Math.PI).multiply(actorQ);
    const palm=basis(g.sw,g.x('index',1),g.x('middle',1),g.x('pinky',1)).premultiply(alignment);
    const phalanx=v().set(0,1,0).applyQuaternion(palm);
    const wrist=palm.clone().premultiply(turn(phalanx,forearm,Math.max(0,phalanx.angleTo(forearm)-(.19+.04*walk+.08*run))));
    const toWrist=wrist.clone().multiply(palm.clone().invert());
    set(g.w,wrist.multiply(g.nativePalm.clone().invert()));
    const fingerMotion=toWrist.multiply(alignment);
    for(const {bone,src,srcEnd,ref,rest,f,j} of g.items){
     bone.quaternion.copy(rest);
     bone.updateWorldMatrix(true,false);
     const current=r(bone), a=ref.clone().applyQuaternion(current);
     const goal=dir(src,srcEnd).applyQuaternion(fingerMotion);
     const limit=f==='thumb'?[.43,.67,.73][j-1]:[.86,1.10,1.00][j-1];
     const amount=f==='thumb'?.76:.84+.08*run;
     set(bone,q().slerp(turn(a,goal,limit),amount).multiply(current));
    }
   }
  },
 };
}

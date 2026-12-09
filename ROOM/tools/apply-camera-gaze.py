from pathlib import Path
src=Path(__file__).parent/'rooms/astra/app/src'
p=src/'performer.js'; s=p.read_text(encoding='utf-8')
target='  // ---- hands: fingers'
i=s.index(target)
s=s[:i]+'''  // Resolve a target in the moving torso frame. Smooth local angles, not
  // world rotations: on a turn the head must not lag behind the entire torso.
  let localGaze=null;
  function nativeGaze(target, weight=1, dt=0, preparing=false) {
    const chest=wquat('spine_05').multiply(rt.restQ.spine_05.clone().invert());
    const inv=chest.clone().invert();
    const head=wpos('head',new V());
    const raw=wquat('head').multiply(rt.restQ.head.clone().invert());
    const natural=new THREE.Euler().setFromQuaternion(inv.clone().multiply(raw),'YXZ');
    const direction=target.clone().sub(head).normalize().applyQuaternion(inv);
    const yaw0=Math.atan2(direction.x,direction.z);
    const pitch0=-Math.atan2(direction.y,Math.hypot(direction.x,direction.z));
    const limit=THREE.MathUtils.clamp;
    const available=1-smooth((Math.abs(yaw0)-1.33)/1.62);
    const blend=weight*available;
    const yaw=limit(yaw0,-.96,.96)*blend+limit(natural.y,-.32,.32)*.37*(1-blend);
    const pitch=limit(pitch0,-.37,.59)*blend+limit(natural.x,-.20,.20)*.50*(1-blend);
    const roll=limit(natural.z,-.12,.12)*.28;
    let u=[yaw,pitch,roll];
    if(!preparing){
      if(localGaze&&dt>0){
        const alpha=1-Math.exp(-dt*12.5);
        u=u.map((value,i)=>localGaze[i]+limit((value-localGaze[i])*alpha,-1.85*dt,1.85*dt));
      }
      localGaze=u;
    }
    const relative=new Q().setFromEuler(new THREE.Euler(u[1],u[0],u[2],'YXZ'));
    const desired=chest.clone().multiply(relative);
    // Keep the cervical line continuous and cap how much bend the skull alone carries.
    const influence=[['neck_01',.25],['neck_02',.57],['head',1]];
    const poses=influence.map(([name,part])=>chest.clone().slerp(desired,part).multiply(rt.restQ[name]));
    influence.forEach(([n],i)=>setWorldQ(bones[n],poses[i]));
    return {fwd:FWD.clone().applyQuaternion(desired),target};
  }

'''+s[i:]
s=s.replace('return {\\n    jerseyChestDelta','return {\\n    nativeGaze, jerseyChestDelta')
s=s.replace('previousGaze = null; rig.restartBlinks(offset)','previousGaze = null; localGaze=null; rig.restartBlinks(offset)')
s=s.replace("      if (!globalThis.astraNoGaze) gaze(g.at, g.w, dt);   // debug switch: the clip head",'''      if (!globalThis.astraNoGaze) {
        if(rig.nativeSkeleton){
          const h=wpos('head',new V()),p=wpos('pelvis',new V());
          const follow=evaluate(Math.min(total,t+.37)).pelvis.clone();
          const forward=follow.sub(p).setY(0);
          const base=FWD.clone().applyQuaternion(wquat('spine_05').multiply(rt.restQ.spine_05.clone().invert())).setY(0).normalize();
          const moving=forward.lengthSq()>.005&&forward.normalize().dot(base)>.20;
          const ahead=h.clone().addScaledVector(moving?forward:base,1.4);
          const settle=seatedness(t);
          // Glance down while finding the seat, without turning around on a backward step.
          const checkSeat=smooth((t-sitSeg.start)/.7)*(1-smooth((t-sitDown-.28)/.80));
          ahead.y-=.34*checkSeat;
          if(settle>0)ahead.lerp(g.at,smooth((settle-.25)/.72));
          nativeGaze(ahead,.94,dt);
        }else gaze(g.at,g.w,dt);
      }''')
p.write_text(s,encoding='utf-8')
p=src/'astraCinema.js';s=p.read_text(encoding='utf-8')
s=s.replace("  const reach=s(time,1.75",'''  const glance=s(time,1.54,2.13)*(1-s(time,2.54,3.55));
  const skull=p(b.head),turn=p(b.spine_01);
  if(glance>.001){
   const f=new V(0,0,1).applyQuaternion(wq(b.spine_05).multiply(performer.rt.restQ.spine_05.clone().invert())).setY(0).normalize();
   const toward=set.fingerTarget.clone().sub(skull).setY(0).normalize();
   const theta=Math.atan2(new V().crossVectors(f,toward).y,f.dot(toward));
   // Let the shoulders participate in the sideways task; arm IK then recalculates.
   setQ(b.spine_01,q().setFromAxisAngle(up,clamp(theta*.40,-.48,.48)*glance).multiply(wq(b.spine_01)));
  }
  const reach=s(time,1.75''')
s=s.replace("  cue.tipGap=tip.distanceTo(set.fingerTarget);",'''  cue.tipGap=tip.distanceTo(set.fingerTarget);
  const h=p(b.head),walkAhead=h.clone().add(new V(0,-.065,-1.6));
  const introBlend=1-s(time,3.24,INTRO_END);
  if(introBlend>.001){
   const baseForward=new V(0,0,1).applyQuaternion(wq(b.spine_05).multiply(performer.rt.restQ.spine_05.clone().invert())).setY(0).normalize();
   const aim=walkAhead.lerp(h.clone().addScaledVector(baseForward,1.6),s(time,1.25,1.86));
   const aimed=aim.lerp(set.fingerTarget,glance);
   if(!globalThis.astraNoGaze)performer.nativeGaze(aimed,introBlend,0,true);
  }
  cue.switchLook=new V(0,0,1).applyQuaternion(wq(b.head).multiply(performer.rt.restQ.head.clone().invert()))
   .angleTo(set.fingerTarget.clone().sub(p(b.head)).normalize());''')
s=s.replace('const skull=p(b.head),turn=p(b.spine_01);','const skull=p(b.head);')
p.write_text(s,encoding='utf-8')
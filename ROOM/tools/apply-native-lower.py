from pathlib import Path
src=Path(__file__).parent/'rooms/astra/app/src'
p=src/'RoomIgnis.jsx';s=p.read_text(encoding="utf-8")
s=s.replace("import { makeHands,adapter,fittedWalkingChino } from './walkingLab.js';","import { makeHands,adapter } from './walkingLab.js';\nimport {bindLowerSurface} from './nativeLowerSurface.js';")
s=s.replace("   const performer=makePerformer", "   const nativeLower=bindLowerSurface(look.body,chino.meta.rest);\n   const performer=makePerformer")
a=s.index('   const introPants=')
b=s.index('   const state={performer',a)
s=s[:a]+'''   const pantsMesh=legacy.scene.getObjectByName('Recut_Chino');
   function finishScenario(){
    const time=performer.time;gestures(time);rig.finish(time);
    look.sync();pants(time,performer,true);nativeLower.apply(pantsMesh);shadows.update();
   }
   function finishIntro(t){
    cinematic.performIntro(t);rig.finish(0);look.sync();shadows.update();
    const fit=1-ss(t,3.37,INTRO_END);
    if(fit<.999)pants(0,performer,true);
    nativeLower.apply(pantsMesh,fit);
   }
'''+s[b:]
s=s.replace('    if(introPants)introPants.visible=false;if(pantsMesh)pantsMesh.visible=true;\n','')
s=s.replace('nativeRoom:true,nativeSkeleton:native.skeleton','nativeRoom:true,lowerSurface:nativeLower.stats,nativeSkeleton:native.skeleton')
p.write_text(s,encoding="utf-8")
p=src/'recutChino.js';s=p.read_text(encoding="utf-8").replace('return (time, performer) => {','return (time, performer, force=false) => {').replace('if(f===prev&&!adjust)return;','if(f===prev&&!adjust&&!force)return;')
p.write_text(s,encoding="utf-8")
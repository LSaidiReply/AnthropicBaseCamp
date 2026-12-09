const fs=require('fs'),p=require('path');
const root=process.argv[2],deps=process.argv[3],app=p.join(root,'rooms/astra/app');
const outfile=p.join(root,'docs/rooms/astra/assets/astra-support-candidate-v2.js');
const match="      target.lerp(seatedFeet[L.s].ankle, seatWeight);";
require(p.join(deps,'esbuild')).build({
 entryPoints:[p.join(app,'src/main.jsx')],bundle:true,format:'esm',platform:'browser',target:'es2022',jsx:'automatic',
 outfile,minify:true,nodePaths:[deps],alias:{'@viewer':p.join(root,'stages/04-webview-build/templates/viewer.js')},
 define:{'process.env.NODE_ENV':'"production"'},
 plugins:[{name:'seat-contact-draft',setup(build){build.onLoad({filter:/performer\.js$/},args=>{
 const s=fs.readFileSync(args.path,'utf8');
 if(!s.includes(match))return null;
 return {loader:'js',contents:s.replace(match,
 "      const tIn=sitSeg.start+(L.s==='l'?.75:.93), tOut=sitSeg.start+(L.s==='l'?1.13:1.26);\n"+
 "      const phase=THREE.MathUtils.clamp((t-tIn)/(tOut-tIn),0,1);\n"+
 "      const support=smooth(phase);\n"+
 "      target.lerp(seatedFeet[L.s].ankle,support);\n"+
 "      const gather=.044*Math.sin(Math.PI*phase)**2;target.y+=gather;")
 .replace("footQ.clone().slerp(seatedFeet[L.s].q, seatWeight)","footQ.clone().slerp(seatedFeet[L.s].q, support)")
 .replace("const minClearance = 0.012 * smooth((speed - 0.85) / 0.85) * (1 - L.lockW) * (1 - seatWeight);","const minClearance = phase>0 ? gather : 0.012 * smooth((speed - 0.85) / 0.85) * (1 - L.lockW) * (1 - seatWeight);")
 .replace("const settle = Math.max(L.lockW, seatWeight);","const settle = phase>0 ? Number(phase>=1) : Math.max(L.lockW,seatWeight);")};
 });  build.onLoad({filter:/astraCinema\.js$/},args=>{const s=fs.readFileSync(args.path,'utf8');return {loader:'js',contents:s.replace('((time*.94+.12)%clip.duration)','((.12+(start.z-end.z)*enterPhase/1.76)%clip.duration)')};});
 }}]
}).then(()=>console.log(outfile)).catch(()=>process.exitCode=1);

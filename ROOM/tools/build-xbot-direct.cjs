const fs=require('node:fs'),path=require('node:path');
const root=process.argv[2],app=path.join(root,'rooms/astra/app/src');
const served=path.join(root,'docs/rooms/astra'), ref=path.join(served,'walking-lab'), dst=path.join(served,'walking-lab-direct');
const modules=path.join(root,'blender-realism/xbot-demo-build-deps/node_modules');
const {build}=require(path.join(modules,'esbuild'));
fs.mkdirSync(dst,{recursive:true});
const read=f=>fs.readFileSync(f,'utf8').replace(/\r\n/g,'\n');
const replace=(s,a,b)=>{if(!s.includes(a))throw Error('Missing source anchor: '+a);return s.replace(a,b);};
const html=read(path.join(ref,'upstream.html'));
const src=html.match(/<script type="module">([\s\S]*?)<\/script>/)[1];
let main=src;
const hook=`
import { createMetaHumanLab } from './ignisRigAdapter.js';
const query=new URLSearchParams(location.search);
const showSource=query.get('model')==='xbot';
let ignis;
`;
main=replace(main,"import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';","import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';"+hook);
main=replace(main,"loader.load( 'models/gltf/Xbot.glb', function ( gltf ) {","loader.load( '../walking-lab/Xbot.glb', async function ( gltf ) { try {");
main=replace(main,'scene.add( model );',`if(showSource) scene.add(model);
                    else { ignis=await createMetaHumanLab(gltf,renderer);scene.add(ignis.root); }
                    document.getElementById('actor').textContent=showSource?'Xbot / reference':'Ignis / native Unreal rig';`);
main=replace(main,'new THREE.SkeletonHelper( model )','new THREE.SkeletonHelper( ignis?.helper || model )');
main=replace(main,'createPanel();',`createPanel();
                    if(baseActions[query.get('action')]) panelSettings[query.get('action')]();
                    window.xbotDirect={model,ignis,mixer,renderer,scene,camera,baseActions,additiveActions,panelSettings,
                        draw(){ignis?.update(baseActions,additiveActions);renderer.render(scene,camera);}};
                    `);
main=replace(main,'renderer.setAnimationLoop( animate );','renderer.setAnimationLoop( animate );\n} catch(e){document.getElementById("actor").textContent=e.message;console.error(e);}');
main=replace(main,'mixer.update( mixerUpdateDelta );','mixer.update( mixerUpdateDelta );\n                ignis?.update(baseActions,additiveActions);');
const adapter=read(path.join(app,'ignisRigAdapter.js'));
const output=html.replace(/<script type="importmap">[\s\S]*?<\/script>/,'')
 .replace(/<script type="module">[\s\S]*?<\/script>/,'<script type="module" src="./demo.js"></script>')
 .replace('href="main.css"','href="../walking-lab/main.css"')
 .replace(' (model from',' (model from')
 .replace('</a>)<br/>','</a>)<br/><strong id="actor">Loading...</strong> &nbsp; <a href="?action=walk">Ignis</a> &nbsp; <a href="?model=xbot&action=walk">Xbot reference</a>');
fs.writeFileSync(path.join(dst,'index.html'),output);
fs.writeFileSync(path.join(dst,'upstream-with-rig-hook.js'),main);
fs.writeFileSync(path.join(dst,'ignisRigAdapter.js'),adapter);
fs.copyFileSync(path.join(ref,'THREE-LICENSE.txt'),path.join(dst,'THREE-LICENSE.txt'));
build({stdin:{contents:main,sourcefile:'upstream-with-rig-hook.js',resolveDir:app},outfile:path.join(dst,'demo.js'),
 format:'esm',target:'es2022',platform:'browser',bundle:true,nodePaths:[modules],
 alias:{'@viewer':path.join(root,'stages/04-webview-build/templates/viewer.js')},
 plugins:[{name:'rig-attachment',setup(b){
  b.onResolve({filter:/^\.\/ignisRigAdapter\.js$/},()=>({path:'ignis-rig-attachment',namespace:'direct'}));
  b.onResolve({filter:/wholeBodyCloth[.]js/},()=>({path:path.join(dst,'wholeBodyCloth.js')}));
  b.onLoad({filter:/.*/,namespace:'direct'},()=>({contents:adapter,resolveDir:app,loader:'js'}));
 }}]}).then(()=>console.log('DIRECT_DEMO_READY',dst)).catch(()=>process.exitCode=1);
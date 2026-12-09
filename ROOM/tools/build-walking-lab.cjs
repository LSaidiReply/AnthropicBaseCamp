
const path=require('path'),fs=require('fs');
const root=process.argv[2], deps=process.argv[3];
const app=path.join(root,'rooms/astra/app/src');
const dst=path.join(root,'docs/rooms/astra/walking-lab');
require(path.join(deps,'esbuild')).buildSync({
 entryPoints:[path.join(app,'walkingLabUpstream.js')],outfile:path.join(dst,'walking-lab.js'),
 format:'esm',target:'es2022',platform:'browser',bundle:true,minify:true,nodePaths:[deps],
 alias:{'@viewer':path.join(root,'stages/04-webview-build/templates/viewer.js')}
});
console.log(fs.statSync(path.join(dst,'walking-lab.js')).size);

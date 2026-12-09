const path = require('path');
const fs = require('fs');
const root = process.argv[2];
const deps = process.argv[3];
const out = path.join(root,'docs/rooms/astra');
const app = path.join(root,'rooms/astra/app');
const filename = 'assets/astra-revision.js';
require(path.join(deps,'esbuild')).buildSync({
  entryPoints:[path.join(app,'src/main.jsx')], bundle:true, format:'esm', platform:'browser',
  target:'es2022', jsx:'automatic', minify:true, outfile:path.join(out,filename),
  nodePaths:[deps], alias:{
    '@viewer':path.join(root,'stages/04-webview-build/templates/viewer.js'),
    react:path.join(deps,'react'),
    'react-dom':path.join(deps,'react-dom'),
  },
  define:{'process.env.NODE_ENV':'"production"'}
});
const html=fs.readFileSync(path.join(app,'index.html'),'utf8').replace('/src/main.jsx','./'+filename);
fs.writeFileSync(path.join(out,'index.html'),html);
console.log(fs.statSync(path.join(out,filename)).size);

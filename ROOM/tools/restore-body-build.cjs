const path=require('path'); const root=process.argv[2],deps=process.argv[3];
require(path.join(deps,'esbuild')).buildSync({entryPoints:[path.join(root,'restore-body.mjs')],outfile:path.join(root,'restore-body.cjs'),platform:'node',format:'cjs',bundle:true,nodePaths:[deps],alias:{draco3d:path.join(deps,'draco3d')},plugins:[],external:[path.join(deps,'draco3d')]});

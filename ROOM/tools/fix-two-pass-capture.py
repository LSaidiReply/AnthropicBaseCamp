from pathlib import Path
src=Path(__file__).parent/'rooms/astra/app/src'
p=src/'Room.jsx';s=p.read_text()
s=s.replace('    gl.render(baked, camera);\n    gl.render(scene, camera);','    gl.render(baked, camera);\n    // Draw the live pass with a fresh WebGL state cache; keep baked depth.\n    gl.resetState();\n    gl.autoClear = false;\n    gl.render(scene, camera);')
p.write_text(s)
p=Path(__file__).parent/'verify-astra-cadrage.py';s=p.read_text()
s=s.replace(" intro=pg.evaluate(init)\n m=",""" intro=pg.evaluate(init)
 diagnostic=pg.evaluate('''() => {
   const a=astra,st=a.r3f(),gl=st.gl.getContext(),V=a.THREE.Vector3;
   a.capturePrologue(2.38,true);a.capturePrologue(2.38,true);
   const p=a.rig.bones.spine_04.getWorldPosition(new V()).project(st.camera);
   const pix=new Uint8Array(4),result=[];
   for(let dy=-9;dy<=9;dy+=3){
    gl.readPixels(Math.round((p.x+1)*gl.drawingBufferWidth/2)+4,
       Math.round((p.y+1)*gl.drawingBufferHeight/2)+dy,1,1,gl.RGBA,gl.UNSIGNED_BYTE,pix);
    result.push([...pix]);
   }
   const ext=gl.getExtension('WEBGL_debug_renderer_info');
   return {p:p.toArray(),pix:result, gpu:ext?gl.getParameter(ext.UNMASKED_RENDERER_WEBGL):gl.getParameter(gl.RENDERER),
    intensities:st.scene.children.filter(c=>c.isLight).map(l=>[l.type,l.intensity])};
 }''')
 print('Preview lighting',diagnostic,flush=True)
 assert max(max(rgb[:3]) for rgb in diagnostic['pix'])>36, diagnostic
 m=""")
p.write_text(s)
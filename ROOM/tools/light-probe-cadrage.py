from pathlib import Path
p=Path(__file__).parent/'verify-astra-cadrage.py';s=p.read_text()
s=s.replace(" br=pw.chromium.launch(executable_path=", " angle=['--use-angle='+sys.argv[sys.argv.index('--angle')+1]] if '--angle' in sys.argv else []\n br=pw.chromium.launch(executable_path=")
s=s.replace("'--disable-background-networking'])", "'--disable-background-networking']+angle)")
s=s.replace(" assert max(max(rgb[:3])", " if '--probe' in sys.argv:\n  t=pg.evaluate('astra.capturePrologue(2.38,true)');(d/('Astra-light-probe-'+(angle[0].split('=')[-1] if angle else 'native')+'.jpg')).write_bytes(base64.b64decode(t['jpeg']));br.close();sys.exit(0)\n assert max(max(rgb[:3])")
s=s.replace("   const ext=gl.getExtension", """   st.gl.autoClear=true;
   st.gl.render(st.scene,st.camera);
   gl.readPixels(Math.round((p.x+1)*gl.drawingBufferWidth/2)+4,
       Math.round((p.y+1)*gl.drawingBufferHeight/2),1,1,gl.RGBA,gl.UNSIGNED_BYTE,pix);
   const single=[...pix];st.gl.autoClear=false;
   const ext=gl.getExtension""")
s=s.replace("return {p:p.toArray(),pix:result,", "return {p:p.toArray(),pix:result,single,")
p.write_text(s)
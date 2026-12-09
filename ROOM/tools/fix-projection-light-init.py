from pathlib import Path
src=Path(__file__).parent/'rooms/astra/app/src'
p=src/'Room.jsx';s=p.read_text()
s=s.replace("          screens.push({m,emissive:m.emissiveIntensity,color:m.color?.clone()});", """          m.userData.astraProjectionBase??=m.emissiveIntensity;
          screens.push({m,emissive:m.userData.astraProjectionBase,color:m.color?.clone()});""")
s=s.replace("    // Draw the live pass with a fresh WebGL state cache; keep baked depth.\n    gl.resetState();\n    gl.autoClear = false;\n","")
p.write_text(s)
p=src/'Lights.jsx';s=p.read_text()
s=s.replace("const glow = mat.emissive.clone().multiplyScalar(mat.emissiveIntensity);", """// Room starts drawing before this component mounts. Its first frame
      // can already dim the screen material to zero; use the authored value
      // or 0/0 will put NaNs in the real-time light's color.
      const source=mat.userData.astraProjectionBase??mat.emissiveIntensity;
      const glow = mat.emissive.clone().multiplyScalar(source);""")
s=s.replace("""      const a = new THREE.RectAreaLight(glow.multiplyScalar(1 / lum), lum, size.x, size.y);
      a.userData.cue="screen";
      a.position.set(mid.x, mid.y, box.max.z + 0.01);
      a.lookAt(mid.x, mid.y, 1);
      out.push(a);""", """      if(Number.isFinite(lum)&&lum>1e-6&&size.x>0&&size.y>0){
        const a = new THREE.RectAreaLight(glow.multiplyScalar(1/lum),lum,size.x,size.y);
        a.userData.cue="screen";
        a.position.set(mid.x,mid.y,box.max.z+.01);
        a.lookAt(mid.x,mid.y,1);
        out.push(a);
      }""")
p.write_text(s)
p=src/'App.jsx';s=p.read_text().replace('gl={{ antialias: true, powerPreference: "high-performance" }}','gl={{ antialias: true }}')
p.write_text(s)
p=Path(__file__).parent/'verify-astra-cadrage.py';s=p.read_text()
s=s.replace("map(l=>[l.type,l.intensity])","map(l=>[l.type,l.intensity,l.color.toArray()])")
s=s.replace(" assert max(max(rgb[:3])", " assert all(all(component is not None for component in light[2]) for light in diagnostic['intensities']),diagnostic\n assert max(max(rgb[:3])")
s=s.replace("cache=d/'film-astra-regard-final'","cache=d/'film-astra-regard-lightfixed'")
p.write_text(s)
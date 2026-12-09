from pathlib import Path
src=Path(__file__).parent/'rooms/astra/app/src'
p=src/'astraCinema.js';s=p.read_text()
s=s.replace('b.position.copy(b.parent.worldToLocal(g));','b.position.copy(b.parent.worldToLocal(g.clone()));')
s=s.replace('if(walking>.001&&Number.isFinite(gap))setP(b.pelvis,pos.addScaledVector(up,-gap*walking));','if(walking>.001&&Number.isFinite(gap))setP(b.pelvis,pos.clone().addScaledVector(up,.001-gap));')
p.write_text(s)
p=src/'AstraCamera.jsx';s=p.read_text()
s=s.replace(' useFrame(()=>{',' function frame(){')
s=s.replace("  a.cameraAudit={","  a.sampleCamera=frame;\n  a.cameraAudit={")
s=s.replace(' },.5);',' }\n useFrame(frame,.5);')
p.write_text(s)
p=Path(__file__).parent/'verify-astra-cadrage.py';s=p.read_text()
s=s.replace(" if(withImage)st.advance(performance.now(),true);"," if(withImage)st.advance(performance.now(),true);\n  else a.sampleCamera?.();")
s=s.replace('m=pg.evaluate(\'\'\'() => Array.from({length:189},(_,i)=>astra.capturePrologue(i/15,false))\'\'\')','m=pg.evaluate(\'\'\'() => Array.from({length:305},(_,i)=>astra.capturePrologue(i/24,false))\'\'\')')
s=s.replace(" assert touch['c']['tipGap']<.027,touch",""" assert touch['c']['tipGap']<.027,touch
 assert touch['c']['switchLook']<.28,touch
 assert m[-1]['gaze']<5,m[-1]
 frames=[z for z in m if z.get('cameraAudit')]
 pts=[p for z in frames for p in z['cameraAudit']['frame']]
 hidden=[(round(z['time'],3),z['cameraAudit']['blocked']) for z in frames if z['cameraAudit']['blocked']]
 missed=[z for z in frames if any(abs(q[0])>1 or abs(q[1])>1 for q in z['cameraAudit']['frame'])]
 print('frames',len(frames),'hidden',hidden[:30],'cut',[(round(z['time'],3),z['cameraAudit']['shot']) for z in missed[:16]],
       'max screen xy',round(max(max(abs(q[0]),abs(q[1])) for q in pts),3),'entry support',
       [round(min(min(z['gap']) for z in m if z['time']<1.88),2),round(max(min(z['gap']) for z in m if z['time']<1.88),2)],
       flush=True)
 assert len(frames)==305 and not missed and not hidden
 assert max(abs(min(z['gap'])) for z in m if z['time']<1.88)<4""")
s=s.replace("cache=d/'film-astra-cadrage'","cache=d/'film-astra-regard-final'")
p.write_text(s)

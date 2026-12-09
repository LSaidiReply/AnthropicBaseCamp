from pathlib import Path
p=Path(__file__).parent
a=(p/'audit-astra-appuis-comparatif.py').read_text()
a=a.replace(" pg.goto(URL,", """ pg.route('**/astra-revision.js',lambda route:route.fulfill(path=str(root/'docs/rooms/astra/assets/astra-support-candidate.js'),content_type='text/javascript'))
 pg.goto(URL,""")
a=a.replace("options={'room':{},'sans-contraintes':{'astraNoLegs':True},'sans-regard':{'astraNoGaze':True}}","options={'essai-appuis':{}}").replace("for name in ('room','sans-regard'):","for name in ('essai-appuis',):").replace("tOut","tOut")
(p/'audit-astra-appuis-essai.py').write_text(a)

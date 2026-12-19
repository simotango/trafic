import sys,json,time,os,re
from pathlib import Path
root=Path(__file__).resolve().parent/'build'
folder=root/'payload'
sys.path[0:0]=[str(folder),str(folder/'jobs')]
from traffic import *
from direct import infer
from local import html
import numpy as np
data=json.loads((folder/'out/Chicago.html').read_text(encoding='utf8').split('const D=')[1].split(';\nconst $=')[0])
model=data['model']; model.update(features=FEATURES)
out=root/'fixtures'
out.mkdir(exist_ok=True)
data['mode']='spark';data['version']='fixture';data['cube']=[dict(street='Western',hour=8,n=3927,avg_speed=25.4,slow=1332)]
data['states']=data['states'][:51]
(out/'web.html').write_text(html(data),encoding='utf8')
for idx in range(3):
    edges=read_roads()[1]
    t=1202+idx
    pkt=dict(step=t,ids=[e['id'] for e in edges],speeds=panel(edges,t).tolist(),run='fixture')
    frame=infer(pkt,model,edges)
    if idx==0:assert frame['prediction']==data['states'][-1]['prediction']
    frame.update(offset=idx+1200,published=time.time(),session='test')
    (out/f'packet{idx}.json').write_text(json.dumps(frame,allow_nan=False))
    pkt['speeds'][10]=float('nan')
    try:infer(pkt,model,edges)
    except ValueError:pass
    else:raise AssertionError('Vitesse invalide non écartée')
print('Trois trames de 1 000 vitesses, prévision de référence et rejets validés.')


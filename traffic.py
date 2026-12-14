"""Réseau, génération et routage. Aucun service externe nécessaire."""
import csv, json, math, heapq, statistics, datetime as dt
from pathlib import Path
from collections import defaultdict, Counter

ROOT=Path(__file__).resolve().parent
START=dt.datetime(2025,10,6)  # lundi, repère calendaire du banc d'essai
STEPS=144
FEATURES=['speed','baseline','peak','next_peak','rush_speed','weekend','east_west']
def read_roads(path=ROOT/'data/chicago.csv'):
    with open(path,encoding='utf-8-sig',newline='') as f:
        raw=list(csv.DictReader(f))
    samples=defaultdict(list)
    for r in raw:
        if float(r['_traffic'])>0:
            samples[r['street']].append(float(r['_traffic'])*1.609344)
    median=statistics.median(x for v in samples.values() for x in v)
    # Snap des extrémités proches, sans créer de liens sur un simple croisement.
    nodes={}; edges=[]; grid=defaultdict(list); names=defaultdict(list)
    def snap(x,y,label):
        a=int(x*82800//75); b=int(y*111100//75)
        choices=[(math.hypot((x-nodes[n]['x'])*82800,(y-nodes[n]['y'])*111100),n)
                 for i in range(a-1,a+2) for j in range(b-1,b+2) for n in grid[i,j]]
        dist,key=min(choices,default=(math.inf,''))
        if dist>75:
            key=str(len(nodes)+1)
            nodes[key]=dict(x=round(x,6),y=round(y,6))
            grid[a,b].append(key)
        names[key].append(label)
        return key
    for r in sorted(raw,key=lambda v:int(v['segmentid'])):
        st=r['street']; obs=float(r['_traffic'])*1.609344
        u=snap(float(r['start_lon']),float(r['_lif_lat']),st+' / '+r['_fromst'])
        v=snap(float(r['_lit_lon']),float(r['_lit_lat']),st+' / '+r['_tost'])
        if u==v: continue
        base=statistics.median(samples.get(st) or [median])
        edges.append(dict(id=int(r['segmentid']),u=u,v=v,street=st,direction=r['_direction'],
                          km=round(float(r['_length'])*1.609344,5),base=round(base,3),
                          obs=round(obs,3) if obs>0 else None))
    for n,d in nodes.items(): d['name']=Counter(names[n]).most_common(1)[0][0]
    return nodes,edges

def core(edges):
    """Plus grande composante fortement connexe (Kosaraju)."""
    f=defaultdict(list); r=defaultdict(list)
    for e in edges: f[e['u']].append(e['v']); r[e['v']].append(e['u'])
    order=[]; seen=set()
    def walk(x):
        if x in seen:return
        seen.add(x)
        for y in f[x]:walk(y)
        order.append(x)
    for x in list(f):walk(x)
    seen.clear(); best=set()
    for x in reversed(order):
        if x in seen:continue
        comp=set(); todo=[x]
        while todo:
            z=todo.pop()
            if z in comp or z in seen: continue
            comp.add(z); todo.extend(r[z])
        seen.update(comp)
        if len(comp)>len(best): best=comp
    return best

def route(edges,start,end,speeds,metric='time',blocked=frozenset()):
    if metric not in ('time','distance'):raise ValueError(metric)
    adj=defaultdict(list)
    for e in edges:
        s=speeds.get(e['id'])
        if e['id'] in blocked or not s or not math.isfinite(s) or s<=0:continue
        minutes=60*e['km']/s
        adj[e['u']].append((e['v'],e,minutes))
    cost={start:0}; prev={}; q=[(0,start)]
    while q:
        c,u=heapq.heappop(q)
        if c>cost[u]:continue
        if u==end:break
        for v,e,t in adj[u]:
            nc=c+(t if metric=='time' else e['km'])
            if nc<cost.get(v,math.inf):
                prev[v]=(u,e,t);cost[v]=nc;heapq.heappush(q,(nc,v))
    if end not in cost:return None
    x=end; path=[]; mins=km=0.
    while x!=start:
        x,e,t=prev[x]; path.append(e['id']); km+=e['km'];mins+=t
    return dict(ids=path[::-1],km=km,minutes=mins)

def peak(i):
    hour=(i%STEPS)/6
    return (0.48 if (i//STEPS)%7>=5 else 1.)*(
        math.exp(-((hour-8.25)/1.65)**2)+0.94*math.exp(-((hour-17.5)/2.05)**2))

def panel(edges,step):
    """Vitesses synthétiques en km/h, bruit déterministe et incidents localisés."""
    import numpy as np
    ids=np.array([e['id'] for e in edges],dtype='int64')
    base=np.array([e['base'] for e in edges])
    east=np.array([float(e['direction'] in ('EB','WB')) for e in edges])
    key=ids*37+(step//5)*13
    noise=np.random.default_rng(2048+step).normal(0,1.75,len(ids))
    shock=np.where(key%59==0,0.23,1.)
    intensity=0.24+0.47*(ids%17)/16+0.055*east
    speed=np.round(np.clip(base*(1-intensity*peak(step))*shock+noise,3.,105.),3)
    return speed

def features(speed,edges,i):
    import numpy as np
    p=peak(i); nxt=peak(i+1)
    return np.column_stack((speed,[e['base'] for e in edges],np.full(len(edges),p),
        np.full(len(edges),nxt),p*speed,np.full(len(edges),float((i//144)%7>=5)),
        [int(e['direction'] in ('EB','WB')) for e in edges]))

def records(edges,step,speeds=None,source='batch'):
    speeds=panel(edges,step) if speeds is None else speeds
    timestamp=(START+dt.timedelta(minutes=10*step)).isoformat()
    for e,s in zip(edges,speeds):
        yield dict(id=e['id'],step=step,ts=timestamp,speed=float(s),source=source)

def export_batch(path,days=8):
    if days<2:raise ValueError("Au moins deux jours")
    edges=read_roads()[1]
    with open(path,'w',encoding='utf-8',newline='') as f:
        wr=csv.DictWriter(f,fieldnames=['id','step','ts','speed','source'])
        wr.writeheader()
        for i in range(STEPS*days):wr.writerows(records(edges,i))

if __name__=='__main__':
    import argparse
    p=argparse.ArgumentParser()
    p.add_argument('--days',type=int,default=8);p.add_argument('--out',default='historique.csv')
    a=p.parse_args();export_batch(a.out,a.days)

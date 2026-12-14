"""Banc de référence portable. Le traitement Spark est dans jobs/spark_job.py."""
import json, math, numpy as np
from traffic import ROOT,read_roads,core,route,features,panel,FEATURES,STEPS

def evaluate(edges,days=8):
    # Régression OLS par sommes des produits croisés, sans conserver les huit jours.
    n=len(FEATURES)+1; A=np.zeros((n,n));b=np.zeros(n)
    now=panel(edges,0); split=(days-1)*STEPS
    for i in range(split-1):
        X=np.column_stack((np.ones(len(edges)),features(now,edges,i)))
        now=panel(edges,i+1); A+=X.T@X;b+=X.T@now
    coeff=np.linalg.lstsq(A,b,rcond=None)[0]
    now=panel(edges,split); residuals=[]; naive=[]; curve=[]
    for i in range(split,STEPS*days-1):
        pred=np.clip(features(now,edges,i)@coeff[1:]+coeff[0],3,110)
        nxt=panel(edges,i+1);residuals.extend(pred-nxt);naive.extend(now-nxt)
        curve.append([i%144,round(float(nxt.mean()),3),round(float(pred.mean()),3)])
        now=nxt
    def metrics(errors):
        z=np.array(errors)
        return dict(mae=round(float(np.abs(z).mean()),5),rmse=round(float(np.sqrt((z*z).mean())),5))
    return dict(model='OLS NumPy',weights=coeff[1:].tolist(),intercept=float(coeff[0]),
        train=(split-1)*len(edges),test=len(residuals),scores=metrics(residuals),
        naive=metrics(naive),curve=curve)

def snapshot(edges,m,i):
    v=panel(edges,i)
    pred=np.clip(features(v,edges,i)@m['weights']+m['intercept'],3,110)
    return dict(step=i,speeds=np.round(v,2).tolist(),prediction=np.round(pred,2).tolist())
def build():
    nodes,edges=read_roads(); c=core(edges); m=evaluate(edges)
    states=[snapshot(edges,m,i) for i in range(8*144,9*144)]
    data=dict(nodes=nodes,edges=edges,core=sorted(c,key=int),states=states,model=m,mode='local')
    return data
def html(data):
    js=json.dumps(data,ensure_ascii=False,separators=(',',':'),allow_nan=False).replace('</','<\\/')
    return (ROOT/'web/template.html').read_text(encoding='utf8').replace('/*DATA*/null',js)
if __name__=='__main__':
    obj=build()
    out=ROOT/'out';out.mkdir(exist_ok=True)
    (out/'Chicago.html').write_text(html(obj),encoding='utf8')
    (out/'resultats.json').write_text(json.dumps(obj['model'],indent=2),encoding='utf8')
    print('Réseau',len(obj['nodes']),len(obj['edges']),len(obj['core']))
    print({k:v for k,v in obj['model'].items() if k!='curve'})

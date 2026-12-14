"""Contrôles externes de la chaîne après le premier passage du DAG sur huit jours."""
import json,urllib.request,subprocess
from datetime import datetime
def fetch(port,path,raw=False):
    with urllib.request.urlopen(f'http://127.0.0.1:{port}{path}',timeout=15) as r:
        data=r.read()
    return data if raw else json.loads(data)
def verify(fetch=fetch):
    health=fetch(8090,'/health')
    for k,v in {'gold':1203000,'stream_unique':52000,'overlap':1000,'corrected':True,
                'rejected':0,'train':1007000,'test':143000}.items():
        if health.get(k)!=v:raise ValueError(f'{k} attendu {v}, obtenu {health.get(k)}')
    cube=fetch(8090,'/cube')
    assert len(cube)==1488 and sum(r['n'] for r in cube)==health['gold']
    catalogue=fetch(8090,'/catalogue')
    assert catalogue['gold_predictions']['rows']==51000
    assert catalogue['gold_traffic']['rows']==1203000
    assert catalogue['quarantine']['rows']==0
    assert b'Gold Delta Lake' in fetch(8090,'/',True)
    assert b'traffic_gold 1203000' in fetch(8090,'/metrics',True)
    run=fetch(5050,'/api/2.0/mlflow/runs/get?run_id='+health['mlflow_run'])['run']
    levels={r['key']:r['value'] for r in run['data']['metrics']}
    assert {'mae','rmse','persistence_mae','persistence_rmse'}<=levels.keys()
    assert abs(levels['mae']-health['mae'])<1e-6
    assert fetch(3000,'/api/health')['database']=='ok'
    assert fetch(8080,'/health')['scheduler']['status']=='healthy'
    return {'publication':health['run'],'mlflow':health['mlflow_run'],'scores':levels}
if __name__=='__main__':
    subprocess.run(['docker','compose','ps'],check=True)
    print(json.dumps(verify(),indent=2))

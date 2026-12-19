"""Lecture seule. Le lanceur attend la bonne exécution et les vrais contrôles."""
from pathlib import Path
import json, sqlite3, hashlib, sys, time, urllib.request
from recette import verify

base=Path('/work')
pub=base/'public'
def read(name):
    try:return json.loads((pub/name).read_bytes())
    except (ValueError, OSError):return {}
def fetch(port,path,raw=False):
    # recette.py designates services by their default Windows ports.
    # From the dashboard container, use the Compose DNS name and target port.
    service,target={8090:('dashboard',8090),3000:('grafana',3000),
                    5050:('mlflow',5000),8080:('airflow',8080)}[port]
    try:
        with urllib.request.urlopen(f'http://{service}:{target}{path}',timeout=5) as r:b=r.read()
        return b if raw else json.loads(b)
    except (OSError, ValueError) as exc:
        raise RuntimeError(f"{service}:{target} {path.split('?')[0]} — {exc}") from exc

def status():
    conn=sqlite3.connect('file:/work/airflow/airflow.db?mode=ro',uri=True,timeout=3)
    try:
        if not conn.execute("select dag_id from dag where dag_id=? and is_active=1",('chicago_trafic',)).fetchone():
            return dict(state='starting')
        row=conn.execute("select run_id,state from dag_run where dag_id=? order by case when state in ('running','queued') then 0 else 1 end, id desc limit 1",('chicago_trafic',)).fetchone()
        if not row:return dict(state='idle')
        run,state=row
        tasks=dict(conn.execute("select task_id,state from task_instance where dag_id=? and run_id=?",('chicago_trafic',run)))
    finally:conn.close()
    key=hashlib.sha256(run.encode()).hexdigest()[:18]
    h=read('checks.json');d=read('direct.json')
    current=h.get('run')==key
    fresh=d.get('run')==key and -3<time.time()-d.get('published',0)<35
    return dict(state=state,run=run,key=key,tasks=tasks,current=current,live=fresh,
        offset=d.get('offset',-1),gold=h.get('gold',0) if current else 0,
        published=d.get('published',0),session=d.get('session',''))

if __name__=='__main__':
    if 'verify' in sys.argv:
        r=status()
        if not r.get('current') or r['state']!='success':raise RuntimeError('Publication incomplète')
        print(json.dumps(verify(fetch)))
    else:
        try:result=status()
        except sqlite3.Error as exc: result=dict(state='starting',detail=str(exc))
        result['verifier']=2
        print(json.dumps(result))


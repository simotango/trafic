"""Exercise the embedded checker against the Compose config and in-memory HTTP responses."""
import io
import json
import os
import subprocess
import sys
from pathlib import Path
from unittest.mock import patch
from urllib.parse import urlsplit

payload = Path(__file__).resolve().parent / 'build' / 'payload'
sys.path.insert(0, str(payload))
import status
from recette import verify

env = dict(os.environ, GRAFANA_PASSWORD='fixture', PORT_ML='7050')
services = json.loads(subprocess.check_output(
    ['docker', 'compose', '-f', 'docker-compose.yml', 'config', '--format', 'json'],
    cwd=payload, env=env))['services']
ports = {name: int(services[name]['ports'][0]['target'])
         for name in ('dashboard','grafana','airflow','mlflow')}
assert ports['mlflow'] == 5000 and str(services['mlflow']['ports'][0]['published']) == '7050'

requests = []
def respond(url, timeout):
    u=urlsplit(url)
    requests.append(url)
    if u.port != ports[u.hostname]:
        raise ConnectionRefusedError('Wrong target port')
    metrics=[{'key':k, 'value':1} for k in ['mae','rmse','persistence_mae','persistence_rmse']]
    data={
        ('dashboard','/health'): dict(gold=1203000,stream_unique=52000,overlap=1000,
            corrected=True,rejected=0,train=1007000,test=143000,run='fixture',mlflow_run='abc',mae=1),
        ('dashboard','/cube'): [{'n':1}]*1487+[{'n':1203000-1487}],
        ('dashboard','/catalogue'): dict(gold_predictions={'rows':51000},
            gold_traffic={'rows':1203000},quarantine={'rows':0}),
        ('dashboard','/'): b'Gold Delta Lake',
        ('dashboard','/metrics'): b'traffic_gold 1203000',
        ('mlflow','/api/2.0/mlflow/runs/get'): {'run':{'data':{'metrics':metrics}}},
        ('grafana','/api/health'): {'database':'ok'},
        ('airflow','/health'): {'scheduler':{'status':'healthy'}},
    }[(u.hostname,u.path)]
    return io.BytesIO(data if isinstance(data,bytes) else json.dumps(data).encode())

with patch('urllib.request.urlopen', side_effect=respond):
    assert verify(status.fetch)['publication']=='fixture'
    assert len(requests)==8
    assert 'http://mlflow:5000/api/2.0/mlflow/runs/get?run_id=abc' in requests
    print('OK 8 vérifications simulées avec les ports internes de Compose', ports)

with patch('urllib.request.urlopen',side_effect=ConnectionRefusedError('Connection refused')):
    try:
        status.fetch(5050,'/api/2.0/mlflow/runs/get?run_id=abc')
    except RuntimeError as exc:
        assert 'mlflow:5000' in str(exc) and 'abc' not in str(exc)
        print('OK service identifié en cas de refus de connexion')
    else:
        raise AssertionError('Connection error was not reported')

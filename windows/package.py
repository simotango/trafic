"""Assembler la version Windows à partir du projet Chicago-Trafic fourni."""
import hashlib, json, zipfile
from pathlib import Path
from PIL import Image, ImageDraw
base=Path(__file__).resolve().parent
out=base/'build'; src=base/'src'; release=base/'release'
out.mkdir(exist_ok=True); release.mkdir(exist_ok=True)
orig=base.parent
dest=out/'payload';dest.mkdir(exist_ok=True)
manifest=set()
def write(name,t):
    file=dest/name;file.parent.mkdir(parents=True,exist_ok=True)
    file.write_bytes(t.encode('utf8') if isinstance(t,str) else t);manifest.add(name)
def text(p):return p.read_text(encoding='utf8')
def change(t,a,b):
    if t.count(a)!=1:raise ValueError(a)
    return t.replace(a,b)
paths=['.dockerignore','local.py','traffic.py','recette.py','queries.sql','data/chicago.csv','data/README.md','jobs/load.py','infra/connect/source.properties','infra/connect/worker.properties','infra/grafana/dashboards/dash.yml','infra/grafana/datasources/source.yml','infra/prometheus.yml']
for f in paths: write(f,(orig/f).read_bytes())
write('jobs/direct.py',text(src/'direct.py'));write('status.py',text(src/'status.py'));write('LIRE-MOI.md',text(src/'lancement.md'))
cfg=text(orig/'docker-compose.yml')
cfg=change(cfg,'name: chicago-trafic','name: chicago-trafic-win')
cfg=change(cfg,'  airflow:\n    build: .','  airflow:\n    image: chicago-trafic-win-engine:1\n    build: .')
cfg=change(cfg,'  dashboard:\n','''  direct:
    image: chicago-trafic-win-engine:1
    pull_policy: never
    user: "50000:0"
    restart: on-failure:5
    depends_on:
      airflow: {condition: service_started}
      connect: {condition: service_started}
    entrypoint: ["/opt/engine/bin/python","-B","-u","/project/jobs/direct.py"]
    environment:
      PYTHONPATH: /project
      OPENBLAS_NUM_THREADS: '1'
    volumes:
      - ./:/project:ro
      - runtime:/work
  dashboard:
''')
cfg=change(cfg,'      AIRFLOW_HOME: /work/airflow','''      AIRFLOW_HOME: /work/airflow
      AIRFLOW__DATABASE__SQL_ALCHEMY_CONN: sqlite:////work/airflow/airflow.db''')
cfg=change(cfg,'        exec /opt/kafka/bin/connect-standalone.sh','''        /opt/kafka/bin/kafka-topics.sh --bootstrap-server kafka:9092 --create --if-not-exists --topic trafic-direct --partitions 1 --replication-factor 1 --config retention.ms=3600000 --config segment.ms=600000
        exec /opt/kafka/bin/connect-standalone.sh''')
cfg=change(cfg,'  kafka:\n    image: apache/kafka:3.9.1','''  kafka:
    image: apache/kafka:3.9.1
    depends_on:
      init: {condition: service_completed_successfully}
    volumes: [kafka-storage:/var/lib/chicago-kafka]''')
cfg=change(cfg,'mkdir -p /work/public','mkdir -p /kstorage && chown 1000:0 /kstorage && chmod 775 /kstorage && mkdir -p /work/public')
cfg=change(cfg,'    volumes:\n      - runtime:/work\n  kafka:', '    volumes:\n      - runtime:/work\n      - kafka-storage:/kstorage\n  kafka:')
cfg=change(cfg,'      KAFKA_NODE_ID: 1','      KAFKA_NODE_ID: 1\n      CLUSTER_ID: MkU3OEVBNTcwNTJENDM2Qk\n      KAFKA_LOG_DIRS: /var/lib/chicago-kafka/data')
cfg=cfg.rstrip()+'\n  kafka-storage:\n'
for port,key in [(5050,'ML'),(8080,'AIR'),(8090,'WEB'),(3000,'GRAF')]:
    cfg=change(cfg,f'127.0.0.1:{port}:','127.0.0.1:'+'$'+'{PORT_'+key+':-'+str(port)+'}:')
cfg=cfg.replace('      TRAFFIC_DAYS: $'+'{TRAFFIC_DAYS:-8}',"      TRAFFIC_DAYS: '8'")
cfg=change(cfg,'      - ./serve.py:/project/serve.py:ro','''      - ./serve.py:/project/serve.py:ro
      - ./status.py:/project/status.py:ro
      - ./recette.py:/project/recette.py:ro''')
write('docker-compose.yml',cfg)
write('requirements-engine.txt',text(orig/'requirements-engine.txt').strip()+'\nsetuptools==75.8.0\n')
write('Dockerfile',change(text(orig/'Dockerfile'),'RUN python -m venv /opt/engine','ENV PIP_USER=false\nRUN python -m venv /opt/engine'))
write('dags/chicago.py',change(text(orig/'dags/chicago.py'),'schedule="@once"','schedule=None'))
job=change(text(orig/'jobs/spark_job.py'),"atomic(pub/'checks.json',info)", "atomic(pub/'live-model.json',dict(model,run=key,last=last))\natomic(pub/'checks.json',info)")
write('jobs/spark_job.py',job)
write('serve.py',change(text(orig/'serve.py'),"'/health':'checks.json'","'/health':'checks.json','/direct':'direct.json'"))
template=change(text(orig/'web/template.html'),'</script></body></html>',text(src/'live.js')+'\n</script></body></html>')
write('web/template.html',template)
local=change(text(orig/'out/Chicago.html'),'</script></body></html>',"""if(D.mode==='local'){ $('origin').textContent='Simulation autonome · sans Kafka'; $('go').click(); }
</script></body></html>""").replace('update(false)},1000)','update(false)},4000)')
write('out/Chicago.html',local)
graph=json.loads(text(orig/'infra/panels/traffic.json'))
for k,(title,expr) in enumerate([('Dernier offset du flux continu','traffic_live_offset'),('Âge de la dernière trame en secondes','time() - traffic_live_published')]):
    graph['panels'].append(dict(id=k+9,title=title,type='timeseries',datasource={'type':'prometheus','uid':'city'},
        gridPos={'x':12*k,'y':28,'w':12,'h':7},targets=[{'refId':'A','expr':expr,'legendFormat':title}]))
write('infra/panels/traffic.json',json.dumps(graph,indent=2,ensure_ascii=False))
with zipfile.ZipFile(out/'payload.zip','w',compression=zipfile.ZIP_DEFLATED,compresslevel=8) as z:
    for f in sorted(manifest):
        b=(dest/f).read_bytes()
        item=zipfile.ZipInfo(f,(2026,12,15,10,0,0));item.compress_type=zipfile.ZIP_DEFLATED
        z.writestr(item,b)
digest=hashlib.sha256((out/'payload.zip').read_bytes()).hexdigest()
(out/'Data.cs').write_text('internal static class Data { public const string Digest="'+digest+'"; }\n')
im=Image.new('RGBA',(256,256),(0,0,0,0))
draw=ImageDraw.Draw(im);draw.rounded_rectangle((5,5,251,251),radius=53,fill='#102f38')
draw.line([(66,182),(66,137),(188,137),(188,74)],fill='#b3f5d2',width=18,joint='curve')
for x,y,c in [(66,182,'#4276f2'),(188,74,'#1e9d80')]:
    draw.ellipse((x-24,y-24,x+24,y+24),fill='white');draw.ellipse((x-13,y-13,x+13,y+13),fill=c)
im.save(out/'Chicago.ico',sizes=[(s,s) for s in (16,24,32,48,64,128,256)])
print('Contenu intégré',len(manifest),'fichiers',digest[:12])


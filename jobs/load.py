import json,os,time,sys,hashlib,urllib.request
from pathlib import Path
from traffic import read_roads,export_batch,records,STEPS

work=Path(os.getenv('WORK','/work'))
pub=work/'public'
days=int(os.getenv('TRAFFIC_DAYS',8));slot=int(os.getenv('SLOT',50))
key=hashlib.sha256(os.getenv('BATCH_ID','local').encode()).hexdigest()[:18]
history=work/f'history-{days}.csv'
last=days*144+slot
def atomic(path,contents):
    tmp=path.with_suffix(path.suffix+'.tmp')
    tmp.write_text(contents if isinstance(contents,str) else json.dumps(contents,ensure_ascii=False,allow_nan=False),encoding='utf-8')
    tmp.replace(path)
def wait_for(url):
    for _ in range(60):
        try:
            with urllib.request.urlopen(url,timeout=4) as res:
                if res.status==200:return res.read()
        except OSError:pass
        time.sleep(2)
    raise RuntimeError(url)
def emit():
    from kafka import KafkaConsumer,TopicPartition
    status=json.loads(wait_for('http://connect:8083/connectors/chicago-mesures/status'))
    if not status['tasks'] or status['tasks'][0]['state']!='RUNNING':raise RuntimeError(status)
    edges=read_roads()[1]
    consumer=KafkaConsumer(bootstrap_servers='kafka:9092',enable_auto_commit=False,group_id=None,
                           consumer_timeout_ms=90000,api_version=(2,6,0))
    tp=TopicPartition('trafic',0);consumer.assign([tp]);consumer.seek_to_end(tp)
    consumer.position(tp)
    count=0
    with (work/'source/events.ndjson').open('a',encoding='utf8') as f:
        for step in range(days*STEPS-1,last+1):
            for row in records(edges,step,source='stream'):
                if step==days*STEPS-1 and row['id']==edges[0]['id']:
                    row['speed']=12.345  # correction volontaire de la mesure commune
                f.write(json.dumps(dict(row,run=key),separators=(',',':'))+'\n');count+=1
            f.flush();atomic(pub/'replay.metrics',dict(emitted=count))
            time.sleep(0.14)
        f.write(json.dumps(dict(run=key,marker='done',count=count))+'\n')
    try:
        for message in consumer:
            item=json.loads(message.value)
            if item.get('run')==key and item.get('marker')=='done':
                print('Kafka Connect a émis',count,'mesures, partition 0, offset',message.offset)
                return
    finally:consumer.close()
    raise RuntimeError('Marqueur de fin de rejeu non reçu')
def verify():
    info=json.loads(wait_for('http://dashboard:8090/health'))
    assert info['run']==key and info['gold']==1000*(last+1) and info['overlap']==1000
    assert info['stream_unique']==1000*(slot+2) and info['corrected'] and info['rejected']==0
    assert info['test']==143000 and info['train']>0 and info['mlflow_run']
    assert b'Chicago Trafic' in wait_for('http://dashboard:8090/')
    print(info)
if __name__=='__main__':
    action=sys.argv[1]
    if not (2<=days<=180 and 0<=slot<144):raise ValueError('Paramètres hors limites')
    if action=='batch':
        if not history.exists():
            tmp=history.with_suffix('.part');export_batch(tmp,days);tmp.replace(history)
        wait_for('http://mlflow:5000/health')
    elif action=='stream':emit()
    elif action=='verify':verify()
    else:raise ValueError(action)

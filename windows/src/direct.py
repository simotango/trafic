"""Flux continu distinct du chargement initial. Chaque message porte 1 000 vitesses."""
import json, time, math, os, uuid
from pathlib import Path
import numpy as np
from traffic import FEATURES, read_roads, panel, features
from load import atomic, pub

def infer(packet, model, edges):
    assert packet['ids']==[e['id'] for e in edges]
    v=np.array(packet['speeds'],dtype=float)
    if len(v)!=len(edges) or not np.all(np.isfinite(v)&(v>0)&(v<=130)):
        raise ValueError('Vitesses invalides')
    if model['features']!=FEATURES:raise ValueError('Modèle incompatible')
    estimated=features(v,edges,packet['step'])@np.array(model['weights'])+model['intercept']
    if not np.isfinite(estimated).all():raise ValueError('Prévision non finie')
    return dict(run=packet['run'],step=packet['step'],speeds=v.round(2).tolist(),
        prediction=np.clip(estimated,3,110).round(2).tolist())

def published():
    try:
        key=(pub/'version').read_text().strip()
        model=json.loads((pub/'live-model.json').read_text())
        if model['run']==key:return model
    except (OSError,ValueError,KeyError):pass
    return None

def main():
    from kafka import KafkaConsumer,KafkaProducer,TopicPartition
    while not published():time.sleep(3)
    nodes,edges=read_roads()
    conf=dict(bootstrap_servers='kafka:9092',api_version=(2,6,0))
    producer=KafkaProducer(**conf,acks='all',retries=3)
    reader=KafkaConsumer(**conf,group_id=None,enable_auto_commit=False,consumer_timeout_ms=25000)
    topic='trafic-direct'
    tp=TopicPartition(topic,0)
    reader.assign([tp])
    session=uuid.uuid4().hex
    key=None;count=0
    while True:
        model=published()
        if model is None:
            time.sleep(3);continue
        if key!=model['run']:
            key=model['run']; step=model['last']+1
        pkt=dict(step=step,ids=[r['id'] for r in edges],speeds=panel(edges,step).tolist(),run=key,session=session)
        ack=producer.send(topic,json.dumps(pkt,separators=(',',':'),allow_nan=False).encode(),partition=0).get(timeout=25)
        reader.seek(tp,ack.offset)
        got=reader.poll(timeout_ms=20000,max_records=1).get(tp,[])
        if not got or got[0].offset!=ack.offset:raise RuntimeError('Lecture Kafka en retard')
        recv=json.loads(got[0].value)
        if recv['run']!=key or recv['session']!=session or recv['step']!=step:
            raise RuntimeError('Décalage de session ou de pas')
        frame=infer(recv,model,edges)
        frame.update(offset=ack.offset,published=time.time(),session=session,topic=topic)
        count+=len(edges)
        atomic(pub/'direct.json',frame)
        atomic(pub/'direct.metrics',dict(live_published=frame['published'],live_offset=ack.offset,live_read=count))
        if count==len(edges) or count%60000==0:print('Kafka',key,ack.offset,count,flush=True)
        step+=1
        time.sleep(8)

if __name__=='__main__':main()


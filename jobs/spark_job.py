"""Chaîne Lambda sur Delta Lake. Le passage en Gold est bloqué si le contrat échoue."""
import time, json, os
from pathlib import Path
import mlflow
from pyspark.sql import SparkSession,functions as F,Window
from pyspark.ml.feature import VectorAssembler
from pyspark.ml.regression import LinearRegression
from great_expectations.dataset import SparkDFDataset
from traffic import ROOT, read_roads, core, peak, FEATURES
from local import html
from load import pub,work,history,key,days,slot,last,atomic

lake=work/'lake'
nodes,edges=read_roads()
n=len(edges); bound=days*144; split=bound-144
spark=(SparkSession.builder.master('local[2]').appName('ChicagoTrafic')
       .config('spark.sql.extensions','io.delta.sql.DeltaSparkSessionExtension')
       .config('spark.sql.catalog.spark_catalog','org.apache.spark.sql.delta.catalog.DeltaCatalog')
       .config('spark.sql.shuffle.partitions','8')
       .config('spark.databricks.delta.snapshotPartitions','2')
       .config('spark.sql.session.timeZone','UTC')
       .config('spark.driver.memory',os.getenv('SPARK_DRIVER_MEMORY','2g'))
       .config('spark.sql.warehouse.dir',str(lake/'warehouse'))
       .getOrCreate())
spark.sparkContext.setLogLevel('WARN')
def load(name):return spark.read.format('delta').load(str(lake/name))
def write(df,name):
    df.write.format('delta').mode('overwrite').option('overwriteSchema','true').save(str(lake/name))
    return load(name)

# Les sources restent brutes, y compris le contenu précédant la validation.
h=(spark.read.text(str(history)).withColumn('source_file',F.input_file_name())
   .withColumn('ingested_at',F.current_timestamp()).withColumn('source',F.lit('batch')))
write(h,'bronze_batch')
stream=(spark.readStream.format('kafka').option('kafka.bootstrap.servers','kafka:9092')
        .option('subscribe','trafic').option('startingOffsets','earliest').load()
        .selectExpr('CAST(value AS STRING) AS value','topic','partition','offset','timestamp AS kafka_time',
                    'current_timestamp() AS ingested_at',"'stream' AS source"))
q=(stream.writeStream.format('delta').outputMode('append')
   .option('checkpointLocation',str(lake/'checkpoints/kafka'))
   .trigger(availableNow=True).start(str(lake/'bronze_stream')))
q.awaitTermination()
st=load('bronze_stream').filter(F.get_json_object('value','$.run')==key)
if not st.filter(F.get_json_object('value','$.marker')=='done').take(1):
    raise RuntimeError("Marqueur du rejeu absent en Bronze")
schema='id INT, step INT, ts STRING, speed DOUBLE, source STRING'
hist=(load('bronze_batch').filter(F.col('value')!='id,step,ts,speed,source')
      .select(F.from_csv('value',schema).alias('r')).select('r.*').withColumn('offset',F.lit(-1).cast('long')))
live=(st.filter(F.get_json_object('value','$.marker').isNull())
      .select(F.from_json('value',schema).alias('r'),'offset').select('r.*','offset'))
count_live=live.count()
atomic(pub/'bronze.metrics',dict(bronze_stream=count_live))
roads=spark.createDataFrame([(e['id'],e['street'],e['direction'],e['base'],e['km'],
    float(e['direction'] in ('EB','WB'))) for e in edges],
    'id INT, street STRING, direction STRING, baseline DOUBLE, km DOUBLE, east_west DOUBLE')
time_table=spark.createDataFrame([(i,peak(i),peak(i+1),float(i//144%7>=5)) for i in range(last+1)],
    'step INT, peak DOUBLE, next_peak DOUBLE, weekend DOUBLE')
typed=(hist.unionByName(live).withColumn('ts',F.to_timestamp('ts'))
       .join(F.broadcast(roads),'id','left').join(F.broadcast(time_table),'step','left')
       .withColumn('hour',F.hour('ts')).withColumn('day',F.to_date('ts'))
       .withColumn('rush_speed',F.col('speed')*F.col('peak')).cache())
# Les dates ci-dessous sont des repères simulés en heure murale de Chicago.
valid=F.coalesce((F.col('speed').between(0.1,130.0)) & F.col('baseline').isNotNull() &
    F.col('source').isin('batch','stream') & F.col('peak').isNotNull() &
    (F.col('ts')==F.expr("timestamp'2025-10-06 00:00:00' + step * INTERVAL 10 MINUTES")),F.lit(False))
bad=write(typed.filter(~valid),'quarantine')
rejected=bad.count();atomic(pub/'quality.metrics',dict(rejected=rejected))
gx=SparkDFDataset(typed)
checks=[gx.expect_column_values_to_not_be_null(c) for c in ['id','ts','step','speed','street','peak']]
checks.extend([gx.expect_column_values_to_be_between('speed',min_value=.1,max_value=130.),
               gx.expect_column_values_to_be_in_set('source',['batch','stream'])])
atomic(pub/'quality.json',{'gx':[bool(v.success) for v in checks],'invalides':rejected})
if rejected or not all(v.success for v in checks):raise ValueError('Contrat Silver non respecté')
def dedup(df):
    w=Window.partitionBy('id','step').orderBy(F.desc('offset'),F.desc('speed'))
    return df.withColumn('rn',F.row_number().over(w)).where('rn=1').drop('rn')
batch=write(dedup(typed.where("source='batch'")),'silver_batch')
flow=write(dedup(typed.where("source='stream'")),'silver_stream')
typed.unpersist()
overlap=batch.join(flow,['id','step'],'inner').count()
stream_unique=flow.count()
combined=batch.join(flow.select('id','step'),['id','step'],'left_anti').unionByName(flow)
gold=write(combined.withColumn('slow',(F.col('speed')<.5*F.col('baseline')).cast('int')),'gold_traffic')
total=gold.count()
corrected=bool(gold.filter((F.col('step')==bound-1)&(F.col('id')==edges[0]['id'])&
                            (F.col('speed')==12.345)&(F.col('source')=='stream')).take(1))
assert corrected and overlap==n and total==(last+1)*n and stream_unique==n*(slot+2)
gold.createOrReplaceTempView('traffic')
cube=write(spark.sql("""
SELECT street, hour, direction, grouping_id() AS level, count(*) AS n,
       avg(speed) AS avg_speed, sum(slow) AS slow, sum(km*60/speed) AS minutes_sum
FROM traffic GROUP BY CUBE (street, hour, direction)
"""),'gold_cube')
summaries=[r.asDict() for r in cube.filter('level=1').orderBy('street','hour').collect()]
assert sum(r['n'] for r in summaries)==total
# La prévision est apprise sur le lot historique figé, sans la correction du flux de démo.
w=Window.partitionBy('id').orderBy('step')
examples=write(batch.withColumn('label',F.lead('speed').over(w))
    .withColumn('target_step',F.lead('step').over(w))
    .filter('target_step=step+1').select('id','step','target_step','label',*FEATURES),'gold_features')
assembler=VectorAssembler(inputCols=FEATURES,outputCol='features')
train=assembler.transform(examples.filter(F.col('target_step')<split)).select('features','label').cache()
test=assembler.transform(examples.filter(F.col('step')>=split)).cache()
train_n=train.count();test_n=test.count()
assert train_n==n*(split-1) and test_n==n*143
lm=LinearRegression(featuresCol='features',labelCol='label',regParam=0.0,solver='normal').fit(train)
def predict(df):
    return lm.transform(df).withColumn('prediction',F.greatest(F.lit(3.),F.least(F.lit(110.),F.col('prediction'))))
ev=predict(test).cache()
def scores(c):
    err=F.col(c)-F.col('label')
    return ev.agg(F.avg(F.abs(err)).alias('mae'),F.sqrt(F.avg(err*err)).alias('rmse')).first().asDict()
model=dict(model='Spark MLlib, régression linéaire',weights=lm.coefficients.toArray().tolist(),
    intercept=lm.intercept,train=train_n,test=test_n,scores=scores('prediction'),naive=scores('speed'),features=FEATURES)
lm.write().overwrite().save(str(lake/'regression'))
mlflow.set_experiment('Chicago - vitesse à dix minutes')
with mlflow.start_run(run_name='rejeu-'+key) as run:
    mlid=run.info.run_id
    mlflow.log_params(dict(days=days,slot=slot,features=','.join(FEATURES),n_train=train_n,n_test=test_n))
    mlflow.log_metrics({**model['scores'],**{'persistence_'+k:v for k,v in model['naive'].items()}})
    mlflow.log_dict(model,'coefficients.json')
    mlflow.log_artifacts(str(lake/'regression'),artifact_path='spark-model')
ev.unpersist();train.unpersist();test.unpersist()
pred=write(predict(assembler.transform(gold.where(F.col('step')>=bound)))
           .select('id','step','speed','prediction'),'gold_predictions')
frames=[]
for row in (pred.groupBy('step').agg(F.sort_array(F.collect_list(F.struct('id','speed','prediction'))).alias('rows'))
            .orderBy('step').toLocalIterator()):
    vals=row['rows']
    assert [r.id for r in vals]==[e['id'] for e in edges]
    frames.append(dict(step=row.step,speeds=[round(r.speed,2) for r in vals],prediction=[round(r.prediction,2) for r in vals]))
catalogue={}
for name in ('bronze_batch','bronze_stream','silver_batch','silver_stream','quarantine','gold_traffic','gold_cube','gold_features','gold_predictions'):
    table=load(name)
    catalogue[name]=dict(path=str(lake/name),schema=table.dtypes,rows=table.count(),owner='équipe trafic',
        version=spark.sql(f"DESCRIBE HISTORY delta.`{lake/name}` LIMIT 1").first()['version'])
assert len(frames)==slot+1
info=dict(run=key,gold=total,overlap=overlap,stream_unique=stream_unique,corrected=corrected,rejected=rejected,
          mlflow_run=mlid,test=test_n,train=train_n,mae=model['scores']['mae'],rmse=model['scores']['rmse'])
atomic(pub/'cube.json',summaries);atomic(pub/'catalogue.json',catalogue)
atomic(pub/'Chicago.html',html(dict(nodes=nodes,edges=edges,core=sorted(core(edges),key=int),
    states=frames,model=model,mode='spark',version=key,cube=summaries)))
atomic(pub/'publish.metrics',dict(published=time.time(),overlap=overlap,gold=total,mae=info['mae']))
atomic(pub/'checks.json',info);atomic(pub/'version',key)
print(json.dumps(info))
spark.stop()

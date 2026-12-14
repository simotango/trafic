from datetime import datetime,timedelta,timezone
from airflow import DAG
from airflow.operators.bash import BashOperator
from airflow.models.param import Param

with DAG("chicago_trafic",start_date=datetime(2025,1,1,tzinfo=timezone.utc),
         schedule="@once",catchup=False,max_active_runs=1,
         params={"slot":Param(50,type="integer",minimum=0,maximum=143)},
         default_args={"retries":1,"retry_delay":timedelta(seconds=25)}) as dag:
    def job(name,cmd):
        return BashOperator(task_id=name,append_env=True,
            env={"SLOT":"{{ params.slot }}","BATCH_ID":"{{ run_id }}"},
            bash_command="cd /project && export PYTHONPATH=/project && /opt/engine/bin/python -B "+cmd+" ")
    batch=job("preparer_historique","jobs/load.py batch")
    stream=job("alimenter_kafka_connect","jobs/load.py stream")
    transform=job("delta_qualite_cube_mllib","jobs/spark_job.py")
    check=job("verifier_publication","jobs/load.py verify")
    batch >> stream >> transform >> check

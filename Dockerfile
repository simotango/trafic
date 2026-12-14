FROM apache/airflow:2.10.5-python3.11
USER root
RUN apt-get update && apt-get install -y --no-install-recommends openjdk-17-jre-headless ca-certificates && rm -rf /var/lib/apt/lists/*
RUN python -m venv /opt/engine && chown -R airflow:0 /opt/engine
USER airflow
COPY requirements-engine.txt /tmp/requirements-engine.txt
RUN PIP_USER=false /opt/engine/bin/python -m pip install --no-cache-dir -r /tmp/requirements-engine.txt && /opt/engine/bin/python -m pip check
RUN /opt/engine/bin/python -c "from great_expectations.dataset import SparkDFDataset; import mlflow, kafka, pyspark, delta"
ENV PYSPARK_PYTHON=/opt/engine/bin/python
# Intégrer les connecteurs dans l'image pour éviter un téléchargement au démarrage du DAG.
RUN /opt/engine/bin/python - <<'PY'
from pathlib import Path
import pyspark, urllib.request
jars=Path(pyspark.__file__).parent/'jars'
for org,artifact,version in [('io.delta','delta-spark_2.12','3.2.0'),('io.delta','delta-storage','3.2.0'),('org.apache.spark','spark-sql-kafka-0-10_2.12','3.5.3'),('org.apache.spark','spark-token-provider-kafka-0-10_2.12','3.5.3'),('org.apache.kafka','kafka-clients','3.4.1'),('org.apache.commons','commons-pool2','2.11.1')]:
    filename=f'{artifact}-{version}.jar'
    url=f'https://repo.maven.apache.org/maven2/{org.replace(".","/")}/{artifact}/{version}/{filename}'
    urllib.request.urlretrieve(url, jars/filename)
PY

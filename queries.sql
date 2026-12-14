-- Spark SQL avec Delta Lake. Les heures correspondent au scénario local.
CREATE OR REPLACE TEMP VIEW traffic AS SELECT * FROM delta.`/work/lake/gold_traffic`;
CREATE OR REPLACE TEMP VIEW cube_trafic AS SELECT * FROM delta.`/work/lake/gold_cube`;
SELECT hour, n, round(avg_speed,2) AS km_h, round(100.0*slow/n,1) AS pct_tres_ralenti
FROM cube_trafic WHERE street='Western' AND level=1 ORDER BY hour;
SELECT street, direction, n, avg_speed FROM cube_trafic WHERE level=0 AND hour=8 ORDER BY avg_speed LIMIT 10;
SELECT count(*) AS lignes, count(DISTINCT id,step) AS cles FROM traffic;
SELECT id, step, speed, source FROM traffic WHERE step=1151 AND id=1;
SELECT * FROM delta.`/work/lake/gold_predictions` WHERE id=397 ORDER BY step DESC LIMIT 1;

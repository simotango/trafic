"""Reproduit localement le rapprochement sur huit jours, sans imiter les services Docker."""
import sqlite3,tempfile,json,time
from pathlib import Path
from traffic import read_roads,records,ROOT
from contextlib import closing
def audit():
    edges=read_roads()[1];n=len(edges)
    with tempfile.TemporaryDirectory() as tmp, closing(sqlite3.connect(str(Path(tmp)/'audit.db'))) as db:
        db.executescript("""
          PRAGMA synchronous=OFF; PRAGMA journal_mode=MEMORY;
          CREATE TABLE roads(id INTEGER PRIMARY KEY, street TEXT, base REAL);
          CREATE TABLE gold(step INTEGER,id INTEGER,speed REAL CHECK(speed BETWEEN 0.1 AND 130),
            source TEXT, PRIMARY KEY(step,id)) WITHOUT ROWID;
        """)
        db.executemany('INSERT INTO roads VALUES(?,?,?)',[(e['id'],e['street'],e['base']) for e in edges])
        def insert(rows):
            db.executemany('INSERT OR REPLACE INTO gold VALUES(:step,:id,:speed,:source)',rows)
        for i in range(1152):insert(records(edges,i))
        batch=db.execute('SELECT count(*) FROM gold').fetchone()[0]
        count=0
        for i in range(1151,1203):
            packet=list(records(edges,i,source='stream'))
            if i==1151:packet[0]['speed']=12.345
            insert(packet);count+=len(packet)
        total=db.execute('SELECT count(*) FROM gold').fetchone()[0]
        correction=db.execute('SELECT speed,source FROM gold WHERE step=1151 AND id=?',(edges[0]['id'],)).fetchone()
        cube=db.execute("""SELECT street, (step%144)/6 AS h, count(*) AS n, avg(speed) AS velocity,
            sum(speed<base*.5) AS slow FROM gold JOIN roads USING(id) GROUP BY street,h ORDER BY street,h""").fetchall()
        evidence=dict(engine='SQLite',batch=batch,stream=count,overlap=batch+count-total,gold=total,
                      correction=correction,cube_rows=len(cube),western=[r for r in cube if r[0]=='Western' and r[1] in [2,8,12,17,22]])
        assert total==1203*n and correction==(12.345,'stream') and sum(r[2] for r in cube)==total and len(cube)==1488
        return evidence
if __name__=='__main__':
    result=audit()
    (ROOT/'out').mkdir(exist_ok=True)
    (ROOT/'out/audit.json').write_text(json.dumps(result,indent=2),encoding='utf-8')
    print(json.dumps(result))

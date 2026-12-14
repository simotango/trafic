"""Démarrage local. Génère le secret Grafana une fois et ne le journalise pas."""
import os,secrets,subprocess,sys,time,json,urllib.request,shutil
from pathlib import Path
os.chdir(Path(__file__).resolve().parent)
def docker(*args):
    return subprocess.run(['docker',*args],check=True)
def start():
    if '--test' in sys.argv:
        subprocess.run([sys.executable,'-m','unittest','discover','-s','tests','-v'],check=True)
        return
    if '--demo' in sys.argv:
        import webbrowser
        webbrowser.open(Path('out/Chicago.html').resolve().as_uri());return
    if not shutil.which('docker'):sys.exit("Docker absent. Démo autonome disponible dans out/Chicago.html.")
    if not Path('.env').exists():
        with open('.env','x',encoding='ascii') as f:f.write('GRAFANA_PASSWORD='+secrets.token_urlsafe(24)+'\n')
    docker('compose','config','--quiet')
    if '--check' in sys.argv:return
    if subprocess.run(['docker','info'],stdout=subprocess.DEVNULL,stderr=subprocess.DEVNULL).returncode:
        sys.exit("Démarrez le moteur Linux de Docker Desktop. La démo sans Docker est dans out/Chicago.html.")
    docker('compose','up','-d','--build')
    print("Airflow http://localhost:8080   MLflow http://localhost:5050   Grafana http://localhost:3000")
    print("Attente du premier calcul. Consultez docker compose logs -f airflow si nécessaire.",flush=True)
    for _ in range(240):
        try:
            with urllib.request.urlopen('http://127.0.0.1:8090/health',timeout=4) as response:
                info=json.load(response)
            assert info['corrected'] and info['rejected']==0 and info['overlap']==1000
            print(info);print('Ouvrez http://localhost:8090');return
        except OSError:time.sleep(5)
    sys.exit("Aucune publication en 20 minutes. Vérifiez les journaux du DAG chicago_trafic.")
if __name__=='__main__':start()

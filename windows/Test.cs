using System;
using System.Linq;
using System.Drawing;
using System.Windows.Forms;
using System.IO;
using System.Web.Script.Serialization;
using System.Collections.Generic;
using System.Threading;
class Tests{
 static int tests=0;
 const string ListImages="python:3.11-slim\nchicago-trafic-win-engine:1\napache/kafka:3.9.1\nprom/prometheus:v2.55.1\nchicago-trafic-win-engine:1\nghcr.io/mlflow/mlflow:v2.18.0\ngrafana/grafana:11.4.0\npython:3.11-slim\napache/kafka:3.9.1";
 static void Recovery(string root){
    var e=new Engine(root);
    var events=new List<string>();
    var waits=new List<int>();
    var log=new List<string>();
    string raw="40748add9f4f Downloading [====>             ] 8.389MB/29.84MB\r\nfailed to copy: httpReadSeeker: failed open: failed to do request: Get \"https://production.cloudfront.docker.com/layer?token="+new string('a',1050)+"&Signature=secretValue\": unexpected EOF";
    string reason=e.FailureDetail(raw);
    Check(reason.Contains("production.cloudfront.docker.com")&&reason.EndsWith("unexpected EOF")&&!reason.Contains("secretValue")&&!reason.Contains("token="),"URL signée masquée et cause finale conservée");
    e.Line=line=>log.Add(line);
    e.SleepOverride=ms=>waits.Add(ms);
    int bad=0;
    e.Run=(cmd,t,v)=>{
      events.Add(cmd);
      if(cmd.EndsWith("config --images"))return ListImages;
      if(cmd.StartsWith("image inspect ")){
         if(cmd.EndsWith("engine:1")||cmd.EndsWith("python:3.11-slim"))return "sha256:fixture";
         throw new DockerFailure(1,"Error response from daemon: No such image: "+cmd.Split(' ').Last());
      }
      if(cmd=="pull apache/kafka:3.9.1"&&++bad<=2)throw new DockerFailure(18,reason);
      if(cmd.StartsWith("pull "))return "";
      throw new Exception("Commande inattendue "+cmd);
    };
    e.PrepareImages();
    Check(waits.SequenceEqual(new[]{5000,10000})&&bad==3,"Reprise après deux interruptions Docker (code 18)");
    Check(!events.Any(x=>x.Contains("build airflow")||x.StartsWith("pull python"))&&events.Count(x=>x.StartsWith("pull "))==6,"Cache Airflow et Python, téléchargements dédupliqués");
    Check(log.Any(x=>x.Contains("unexpected EOF"))&&!log.Any(x=>x.Contains("secretValue")),"Journal de reprise exploitable");
    waits.Clear();int attempts=0;
    e.Run=(cmd,t,v)=>{attempts++;throw new DockerFailure(18,"failed to copy: no space left on device");};
    bool warned=false;
    try{e.DownloadStep("apache/kafka:3.9.1","pull apache/kafka:3.9.1",10,"Kafka",false);}
    catch(InvalidOperationException x){warned=x.Message.Contains("Espace insuffisant");}
    Check(warned&&waits.Count==0&&attempts==1,"Disque plein signalé sans répétition");
    Check(Engine.Blocker("429 Too Many Requests")!=null&&Engine.Blocker("x509: certificate expired")!=null,"Limites du registre et certificats");
    attempts=0;warned=false;
    e.Run=(cmd,t,v)=>{attempts++;throw new DockerFailure(1,"Get [registry]: i/o timeout");};
    try{e.DownloadStep("grafana/grafana:11.4.0","pull grafana/grafana:11.4.0",10,"Grafana",false);}
    catch(InvalidOperationException x){warned=x.Message.Contains("grafana/grafana:11.4.0")&&x.Message.Contains("timeout");}
    Check(warned&&attempts==4&&waits.SequenceEqual(new[]{5000,10000,20000}),"Panne persistante, quatre essais et nom de l’image");
    var cts=new CancellationTokenSource();e.Cancel=cts.Token;
    e.SleepOverride=ms=>cts.Cancel();attempts=0;bool cancelled=false;
    try{e.DownloadStep("grafana/grafana:11.4.0","pull grafana/grafana:11.4.0",10,"Grafana",false);}
    catch(OperationCanceledException){cancelled=true;}
    Check(cancelled&&attempts==1,"Arrêt demandé pendant la reprise");
 }
 static void BindRecovery(string root){
    var engine=new Engine(Path.Combine(root,"bind"));
    Directory.CreateDirectory(engine.Folder);
    var file=Path.Combine(engine.Folder,".env");
    var dummy="GRAFANA_PASSWORD="+new string('C',48);
    File.WriteAllText(file,dummy+"\r\nPORT_WEB=8090\r\nPORT_AIR=8080\r\nPORT_ML=5050\r\nPORT_GRAF=3000\r\n");
    int attempts=0;
    engine.Run=(cmd,t,show)=>{
       if(++attempts==1)throw new DockerFailure(1,engine.FailureDetail("Error response from daemon: Ports are not available: exposing port TCP 127.0.0.1:8090 -> 0.0.0.0:0: listen tcp 127.0.0.1:8090: bind: An attempt was made to access a socket in a way forbidden by its access permissions.\nContainer starting"));
       if(attempts==2)throw new DockerFailure(1,"Bind for 127.0.0.1:8080 failed: port is already allocated");
       return "";
    };
    engine.StartServices("up -d --no-build --pull never",10);
    var saved=File.ReadAllLines(file);
    Check(attempts==3&&engine.Ports["WEB"]!=8090&&engine.Ports["AIR"]!=8080&&
        saved.Contains("PORT_WEB="+engine.Ports["WEB"])&&saved.Contains("PORT_AIR="+engine.Ports["AIR"])&&
        saved.Contains(dummy)&&saved.Contains("PORT_ML=5050")&&saved.Contains("PORT_GRAF=3000")&&
        engine.Ports.Values.Distinct().Count()==4,"Repli de deux ports, accès et services actifs préservés");
    engine.Run=(cmd,t,show)=>{throw new DockerFailure(1,"listen tcp 127.0.0.1:9999: bind: denied");};
    bool failed=false;
    try{engine.StartServices("up -d",10);}catch(DockerFailure){failed=true;}
    Check(failed&&saved.SequenceEqual(File.ReadAllLines(file)),"Aucune modification pour un port hors projet");
 }
 static void Check(bool b,string m){if(!b)throw new Exception(m);tests++;Console.WriteLine("OK "+m);}
 // Use the test binary as a stand-in CLI to exercise real redirected stdout,
 // stderr and process exit codes, independently of a running Docker daemon.
 static int Fixture(string[] args){
    if(args.Last()=="--images"){Console.WriteLine(ListImages);return 0;}
    if(args[0]=="image"&&args[1]=="inspect"){
        if(args.Last()=="apache/kafka:3.9.1"){
            Console.Error.WriteLine("Error response from daemon: No such image: "+args.Last());return 1;
        }
        Console.WriteLine("sha256:fixture");return 0;
    }
    if(args[0]=="pull"&&args[1]=="apache/kafka:3.9.1"){
        if(!File.Exists("first-attempt.fixture")){
            File.WriteAllText("first-attempt.fixture","1");
            Console.Error.WriteLine("40748add9f4f Downloading [====>            ] 8.389MB/29.84MB");
            Console.Error.WriteLine("failed to copy: httpReadSeeker: failed open: failed to do request: Get \"https://production.cloudfront.docker.com/docker/"+new string('b',750)+"?Signature=short-lived-token\": read: connection reset by peer");
            return 18;
        }
        Console.WriteLine("Status: Downloaded newer image for apache/kafka:3.9.1");return 0;
    }
    Console.Error.WriteLine("Unexpected test call");return 96;
 }
 static void ProcessRecovery(string root){
    var engine=new Engine(root);
    var flag=Path.Combine(engine.Folder,"first-attempt.fixture");
    if(File.Exists(flag))File.Delete(flag);
    engine.DockerPath=System.Reflection.Assembly.GetExecutingAssembly().Location;
    int pauses=0;
    engine.SleepOverride=ms=>{if(ms==5000)pauses++;};
    var history=new List<string>();
    engine.Line=line=>{lock(history){history.Add(line);}};
    engine.PrepareImages();
    Check(pauses==1&&history.Any(x=>x.Contains("code 18")&&x.Contains("connection reset by peer"))&&
        history.Any(x=>x.Contains("Downloaded newer image"))&&!history.Any(x=>x.Contains("short-lived-token")),
        "Sous-processus de test renvoyant 18, reprise et succès dans le lanceur");
 }
 [STAThread]public static void Main(string[] args){
    if(args.Length!=0){Environment.ExitCode=Fixture(args);return;}
    string root=Path.GetFullPath(Path.Combine("build","essai avec espaces é"));
    var e=new Engine(root);
    e.Prepare();e.Prepare();
    var migrate=new Engine(Path.Combine(root,"migration"));
    var previous=Path.Combine(migrate.Home,"versions","d77da6cb4d02");
    Directory.CreateDirectory(previous);Directory.CreateDirectory(migrate.Folder);
    var settings="GRAFANA_PASSWORD="+new string('A',48)+"\nPORT_WEB=9091\nPORT_AIR=8080\nPORT_GRAF=3000\nPORT_ML=5050\n";
    File.WriteAllText(Path.Combine(previous,".env"),settings);
    migrate.ImportPreviousSettings();migrate.ImportPreviousSettings();
    Check(File.ReadAllLines(Path.Combine(migrate.Folder,".env")).SequenceEqual(settings.Trim().Split('\n')),"Reprise des ports précédents et du mot de passe de test");
    BindRecovery(root);
    Recovery(root);
    ProcessRecovery(root);
    Check(File.Exists(e.Demo)&&File.ReadAllText(e.Demo).Contains("Simulation autonome · sans Kafka"),"Extraction sans doublon");
    Check(File.ReadAllText(Path.Combine(e.Folder,"docker-compose.yml")).Contains("trafic-direct"),"Sujet Kafka");
    var events=new List<string>();var progress=new List<int>();int triggers=0;string name="";int n=0;bool fail=false;
    e.SleepOverride=ms=>{};
    bool legacy=false,stale=false,verifyError=false;int warmup=0;
    e.Step=(k,a,b)=>progress.Add(k);
    e.Run=(cmd,t,v)=>{
      events.Add(cmd);
      if(cmd.StartsWith("info "))return "linux";
      if(cmd.EndsWith("config --images"))return ListImages;
      if(cmd.StartsWith("image inspect "))throw new DockerFailure(1,"Error: No such image");
      if(cmd.Contains("ps --services")&&n>3)return "airflow\nmlflow\nconnect\nkafka\nprometheus\ngrafana\ndirect\ndashboard";
      if(cmd.Contains("dags trigger ")){name=cmd.Split(' ').Last();triggers++;n=0;}
      if(cmd.EndsWith("--force-recreate dashboard"))legacy=false;
      if(cmd.EndsWith("status.py")){
       if(legacy)return "{\"state\":\"success\",\"current\":true}";
       if(name=="")return "{\"state\":\"idle\",\"verifier\":2}";
       n++;
       bool fresh=!stale&&n>1;stale=false;
       return new JavaScriptSerializer().Serialize(new {verifier=2,state=fail?"failed":n<2?"running":"success",run=name,live=fresh,current=n>1,session="demo",offset=n,tasks=new {preparer_historique=fail?"failed":"running"}});
      }
      if(cmd.EndsWith("status.py verify")){
         if(warmup>0){warmup--;throw new DockerFailure(1,"RuntimeError: airflow:8080 /health — Connection refused");}
         if(verifyError)throw new DockerFailure(1,"RuntimeError: mlflow:5000 /api/2.0/mlflow/runs/get — Connection refused");
         return "{}";
      }
      return "";
    };
    e.Launch(false);
    Check(events.Count(x=>x.StartsWith("pull "))==5&&events.Count(x=>x.EndsWith("build airflow"))==1&&events.Any(x=>x.EndsWith("up -d --no-build --pull never")),"Installation sans cache et sans téléchargements parallèles de plusieurs images");
    Check(triggers==1 && progress.Last()==8&&events.Any(x=>x.Contains("up -d")),"Démarrage à froid simulé, nouvelle exécution et deux offsets distincts");
    e.Launch(false);
    Check(triggers==1&&events.Count(x=>x.Contains("up -d"))==1,"Reprise sans second lancement");
    warmup=10;e.Launch(false);
    Check(triggers==1&&warmup==0&&progress.Last()==8,"Démarrage lent du serveur Airflow sans nouveau DAG");
    legacy=true;stale=true;
    e.Launch(false);
    Check(triggers==1&&events.Count(x=>x.EndsWith("--no-deps --no-build --pull never --force-recreate dashboard"))==1&&progress.Last()==8,"Migration 1.1 vers 1.2 du dashboard seul, sans lancer un second DAG");
    bool named=false;verifyError=true;
    try{e.Launch(false);}catch(Exception ex){named=ex.Message.Contains("mlflow:5000");}
    Check(named&&e.Published&&triggers==1&&progress.Last()==6,"Erreur MLflow visible et publication conservée");
    verifyError=false;e.Launch(false);
    Check(triggers==1&&progress.Last()==8,"Contrôle repris sans recalcul après indisponibilité temporaire");
    e.Launch(true);Check(triggers==2,"Relance explicite");
    fail=true;bool blocked=false;
    try{e.Launch(true);}catch(Exception ex){blocked=ex.Message.Contains("preparer_historique");}
    Check(blocked,"Échec signalé pour la bonne tâche");
    Application.EnableVisualStyles();Application.SetCompatibleTextRenderingDefault(false);
    using(var form=new Launcher(e)){
      form.Preview=true;
      form.ShowInTaskbar=false;form.Opacity=0;form.StartPosition=FormStartPosition.Manual;form.Location=new Point(-15000,-15000);form.Show();Application.DoEvents();
      foreach(Control ctrl in form.Controls)ctrl.CreateControl();
      using(var bmp=new Bitmap(form.Width,form.Height)){
        form.PerformLayout();Application.DoEvents();form.DrawToBitmap(bmp,new Rectangle(0,0,bmp.Width,bmp.Height));
        bmp.Save("build/launch-window.png",System.Drawing.Imaging.ImageFormat.Png);
      }
    }
    Check(File.Exists("build/launch-window.png"),"Fenêtre Windows");
 }
}


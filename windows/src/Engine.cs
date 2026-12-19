using System;
using System.IO;
using System.IO.Compression;
using System.Diagnostics;
using System.Linq;
using System.Reflection;
using System.Security.Cryptography;
using System.Collections.Generic;
using System.Threading;
using System.Net;
using System.Net.Sockets;
using System.Web.Script.Serialization;
using System.Text;
using System.Text.RegularExpressions;

class DockerFailure : InvalidOperationException {
    public readonly int Code;
    public readonly string Reason;
    public DockerFailure(int code,string reason):base("Docker (code "+code+"). "+reason){
        Code=code;Reason=reason;
    }
}

class Engine {
    public readonly string Home, Folder, LogFile;
    public string Demo {get {return Path.Combine(Folder,"out","Chicago.html");}}
    public Action<string> Line=delegate{};
    public Action<int,string,string> Step=delegate{};
    public Action PortsReady=delegate{};
    public Action BatchReady=delegate{};
    public bool Published {get;private set;}
    public Func<string,int,bool,string> Run;
    public CancellationToken Cancel;
    public readonly Dictionary<string,int> Ports=new Dictionary<string,int>{{"WEB",8090},{"AIR",8080},{"GRAF",3000},{"ML",5050}};
    public static readonly string ProgramFiles=Environment.GetFolderPath(Environment.SpecialFolder.ProgramFiles);
    public string DockerPath=Path.Combine(ProgramFiles,@"Docker\Docker\resources\bin\docker.exe");
    readonly object logLock=new object();
    string secret="";
    const string prefix="compose --project-name chicago-trafic-win --file docker-compose.yml --env-file .env ";
    public Engine(string home){
        Home=home;
        Folder=Path.Combine(Home,"versions",Data.Digest.Substring(0,12));
        LogFile=Path.Combine(Home,"demarrage.log");
        Run=Command;
        string userDocker=Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.LocalApplicationData),@"Programs\Docker\Docker\resources\bin\docker.exe");
        if(!File.Exists(DockerPath)&&File.Exists(userDocker)) DockerPath=userDocker;
    }
    static string Shorten(string s,int length){
        if(s.Length<=length)return s;
        int n=length/3;
        return s.Substring(0,n)+" … "+s.Substring(s.Length-(length-n-3));
    }
    internal string Sanitize(string t){
        if(String.IsNullOrWhiteSpace(t))return "";
        if(!String.IsNullOrEmpty(secret)) t=t.Replace(secret,"***");
        // Remove registry paths and signed query strings BEFORE shortening the message.
        t=Regex.Replace(t,@"(?i)https?://[^\s""'<>]+",m=>{
            Uri u;
            return Uri.TryCreate(m.Value,UriKind.Absolute,out u)?"["+u.Host+"]":"[URL]";
        });
        if(Regex.IsMatch(t,@"(?i)password|mot de passe|token=|bearer |api[_-]?key|authorization:|signature=|x-amz-credential="))return "";
        t=Regex.Replace(t,@"\x1B\[[0-9;]*[A-Za-z]","").Trim();
        return t;
    }
    public void Log(string t){
        t=Shorten(Sanitize(t),650);
        if(t.Length==0)return;
        var msg=DateTime.Now.ToString("HH:mm:ss")+"   "+t;
        lock(logLock){try{File.AppendAllText(LogFile,msg+Environment.NewLine,Encoding.UTF8);}catch(IOException){}}
        Line(msg);
    }
    static string Hash(Stream s){
        using(var sha=SHA256.Create())return BitConverter.ToString(sha.ComputeHash(s)).Replace("-","").ToLowerInvariant();
    }
    static void EnsureDir(string root){
        Directory.CreateDirectory(root);
        if((File.GetAttributes(root)&FileAttributes.ReparsePoint)!=0)throw new IOException("Dossier de destination redirigé.");
    }
    public void Prepare(){
        EnsureDir(Home);EnsureDir(Path.Combine(Home,"versions"));EnsureDir(Folder);
        if(File.Exists(LogFile)&&new FileInfo(LogFile).Length>4000000)
            File.WriteAllText(LogFile,"");
        using(Stream bytes=Assembly.GetExecutingAssembly().GetManifestResourceStream("Chicago.zip")){
            if(bytes==null||Hash(bytes)!=Data.Digest)throw new InvalidDataException("Archive intégrée invalide.");
            bytes.Position=0;
            using(var zip=new ZipArchive(bytes,ZipArchiveMode.Read)){
                foreach(var entry in zip.Entries){
                    var dest=Path.GetFullPath(Path.Combine(Folder,entry.FullName.Replace('/','\\')));
                    if(!dest.StartsWith(Folder+Path.DirectorySeparatorChar,StringComparison.OrdinalIgnoreCase))throw new InvalidDataException("Chemin invalide.");
                    var d=Folder;
                    foreach(var part in entry.FullName.Split('/').Reverse().Skip(1).Reverse()){d=Path.Combine(d,part);EnsureDir(d);}
                    if(File.Exists(dest)){
                        if((File.GetAttributes(dest)&FileAttributes.ReparsePoint)!=0)throw new IOException("Lien inattendu.");
                        using(var a=entry.Open())using(var b=File.OpenRead(dest))
                            if(Hash(a)!=Hash(b))throw new InvalidDataException("Le fichier "+entry.Name+" a été modifié. Conservez vos modifications et renommez le dossier "+Folder+" avant de relancer.");
                    }else{
                        using(var a=entry.Open())using(var b=new FileStream(dest,FileMode.CreateNew,FileAccess.Write))a.CopyTo(b);
                    }
                }
            }
        }
        Log("Projet vérifié. La démo autonome est disponible.");
    }
    static bool Available(int p){
        TcpListener listener=new TcpListener(IPAddress.Loopback,p);
        try{listener.ExclusiveAddressUse=true;listener.Start();return true;}
        catch(SocketException){return false;}finally{listener.Stop();}
    }
    internal void ImportPreviousSettings(){
        var dest=Path.Combine(Folder,".env");
        var previous=Path.Combine(Home,"versions","d77da6cb4d02");
        var old=Path.Combine(previous,".env");
        if(File.Exists(dest)||!File.Exists(old))return;
        EnsureDir(previous);
        if((File.GetAttributes(old)&FileAttributes.ReparsePoint)!=0||new FileInfo(old).Length>2048)
            throw new IOException("Configuration précédente inattendue.");
        // Accept only the five settings written by the previous launcher.
        var lines=File.ReadAllLines(old);
        if(lines.Length!=5||lines.Count(x=>Regex.IsMatch(x,@"^GRAFANA_PASSWORD=[0-9A-F]{48}$"))!=1||
           Ports.Keys.Any(k=>lines.Count(x=>Regex.IsMatch(x,@"^PORT_"+k+@"=[0-9]{4,5}$"))!=1))
            throw new IOException("La configuration de la version précédente a été modifiée. Vérifiez le fichier .env.");
        using(var file=new StreamWriter(new FileStream(dest,FileMode.CreateNew,FileAccess.Write),Encoding.ASCII))
            foreach(var line in lines)file.WriteLine(line);
        Log("Configuration précédente reprise. Les ports et les accès restent identiques.");
    }
    public void Config(){
        ImportPreviousSettings();
        var env=Path.Combine(Folder,".env");
        if(!File.Exists(env)){
            byte[] random=new byte[24];
            using(var rng=RandomNumberGenerator.Create())rng.GetBytes(random);
            secret=BitConverter.ToString(random).Replace("-","");
            var b=new StringBuilder("GRAFANA_PASSWORD="+secret+"\n");
            foreach(string key in Ports.Keys.ToArray()){
                int p=Ports[key];
                while(!Available(p)||Ports.Any(k=>k.Key!=key&&k.Value==p)){
                    p+=1000;if(p>50000)throw new IOException("Aucun port libre.");
                }
                Ports[key]=p;
                b.AppendLine("PORT_"+key+"="+p);
            }
            using(var s=new StreamWriter(new FileStream(env,FileMode.CreateNew,FileAccess.Write),Encoding.ASCII))s.Write(b.ToString());
        }
        foreach(var line in File.ReadAllLines(env)){
            if(line.StartsWith("GRAFANA_PASSWORD="))secret=line.Substring("GRAFANA_PASSWORD=".Length);
            foreach(var key in Ports.Keys.ToArray()){
                string k="PORT_"+key+"=";
                if(line.StartsWith(k)){
                    int p;
                    if(!int.TryParse(line.Substring(k.Length),out p)||p<1024||p>65535)throw new Exception("Configuration de port invalide.");
                    Ports[key]=p;
                }
            }
        }
        if(secret.Length<16)throw new Exception("Identifiants locaux incomplets.");
        if(!File.Exists(DockerPath))throw new FileNotFoundException("Docker Desktop n’est pas installé à son emplacement habituel.");
        Run("compose version",30,false);
        Run(prefix+"config --quiet",50,false);
        Log("Configuration des services validée.");
    }
    public string Url(string name){return "http://127.0.0.1:"+Ports[name]+(name=="GRAF"?"/d/trafic":"/");}
    public string Access(){
        string pw=Run(prefix+"exec -T airflow cat /work/airflow/standalone_admin_password.txt",12,false).Trim();
        return "Airflow   •   admin\r\n"+pw.Split('\n').Last().Trim()+"\r\n\r\nGrafana   •   admin\r\n"+secret;
    }
    string Command(string args,int limit,bool show){
        Cancel.ThrowIfCancellationRequested();
        var start=new ProcessStartInfo(DockerPath,args){
            WorkingDirectory=Folder,UseShellExecute=false,RedirectStandardOutput=true,
            RedirectStandardError=true,RedirectStandardInput=true,CreateNoWindow=true,
            WindowStyle=ProcessWindowStyle.Hidden,StandardOutputEncoding=Encoding.UTF8,StandardErrorEncoding=Encoding.UTF8};
        foreach(string k in new[]{"DOCKER_HOST","DOCKER_CONTEXT","COMPOSE_FILE","COMPOSE_PROFILES","COMPOSE_PROJECT_NAME","GRAFANA_PASSWORD","PORT_WEB","PORT_AIR","PORT_GRAF","PORT_ML","COMPOSE_ENV_FILES","DOCKER_TLS_VERIFY","DOCKER_CERT_PATH"})
            start.EnvironmentVariables.Remove(k);
        start.EnvironmentVariables["DOCKER_CONTEXT"]="desktop-linux";
        start.EnvironmentVariables["COMPOSE_ANSI"]="never";
        start.EnvironmentVariables["BUILDKIT_PROGRESS"]="plain";
        var output=new StringBuilder();var err=new StringBuilder(); var timer=Stopwatch.StartNew();
        using(Process p=new Process()){
            p.StartInfo=start;
            p.OutputDataReceived+=delegate(object sender,DataReceivedEventArgs e){if(e.Data!=null){lock(output){output.AppendLine(e.Data);if(output.Length>80000)output.Remove(0,30000);}if(show)Log(e.Data);}};
            p.ErrorDataReceived+=delegate(object sender,DataReceivedEventArgs e){if(e.Data!=null){lock(err){err.AppendLine(e.Data);if(err.Length>24000)err.Remove(0,12000);}if(show)Log(e.Data);}};
            p.Start();p.StandardInput.Close();p.BeginOutputReadLine();p.BeginErrorReadLine();
            while(!p.WaitForExit(250)){
                if(Cancel.IsCancellationRequested||timer.Elapsed.TotalSeconds>limit){
                    try{p.Kill();}catch(InvalidOperationException){}
                    Cancel.ThrowIfCancellationRequested();throw new TimeoutException("Délai Docker dépassé ("+limit+" s).");
                }
            }
            p.WaitForExit();
            if(p.ExitCode!=0){
                string detail=args.Contains("password.txt")?"":FailureDetail(err.Length>0?err.ToString():output.ToString());
                if(!show&&!args.StartsWith("info ")&&!args.StartsWith("image inspect "))Log(detail);
                throw new DockerFailure(p.ExitCode,detail);
            }
            return output.ToString().Trim();
        }
    }
    internal string FailureDetail(string raw){
        var lines=raw.Split(new[]{'\r','\n'},StringSplitOptions.RemoveEmptyEntries).Reverse().Take(45)
            .Select(Sanitize).Where(s=>s!=""&&!s.Contains("Downloading [")&&!s.Contains("Extracting [")).ToArray();
        var cause=lines.FirstOrDefault(s=>Regex.IsMatch(s,@"(?i)failed to copy|httpReadSeeker|no space left|i/o timeout|unexpected EOF|connection reset|unauthorized|too many requests|x509:|listen tcp 127\.0\.0\.1:\d+: bind|bind for 127\.0\.0\.1:\d+ failed"));
        return Shorten(cause??lines.FirstOrDefault()??"Consultez le journal pour les détails.",460);
    }
    public bool Linux(){
        try{return Run("info --format \"{{.OSType}}\"",9,false).Trim()=="linux";}
        catch(OperationCanceledException){throw;}catch(Exception){return false;}
    }
    public Action<int> SleepOverride=null;
    void Sleep(int ms){
        Cancel.ThrowIfCancellationRequested();
        if(SleepOverride!=null){SleepOverride(ms);return;}
        if(Cancel.WaitHandle.WaitOne(ms))Cancel.ThrowIfCancellationRequested();
    }
    public void Docker(){
        Step(1,"Démarrage de Docker Desktop","Le moteur Linux peut prendre quelques minutes au premier lancement.");
        if(Linux())return;
        string desktop=Path.GetFullPath(Path.Combine(Path.GetDirectoryName(DockerPath),@"..\..\Docker Desktop.exe"));
        if(!File.Exists(desktop))throw new FileNotFoundException("Docker Desktop est introuvable. La démonstration reste accessible.");
        if(Process.GetProcessesByName("Docker Desktop").Length==0){
            Process.Start(new ProcessStartInfo(desktop){UseShellExecute=true,WindowStyle=ProcessWindowStyle.Hidden,WorkingDirectory=Path.GetDirectoryName(desktop)});
            Log("Demande de démarrage transmise à Docker Desktop.");
        }
        var watch=Stopwatch.StartNew();
        while(watch.Elapsed.TotalMinutes<4){
            Sleep(5000);
            if(Linux())return;
            if(watch.Elapsed.TotalSeconds>25&&Process.GetProcessesByName("Docker Desktop").Length==0&&Process.GetProcessesByName("com.docker.backend").Length==0)break;
        }
        throw new InvalidOperationException("Docker Desktop ne répond pas. Vérifiez le moteur Linux, puis cliquez sur Réessayer.");
    }
    public void Stop(){
        if(File.Exists(Path.Combine(Folder,".env"))&&File.Exists(DockerPath)&&Linux())
            Run(prefix+"stop --timeout 25",120,true);
    }
    Dictionary<string,object> Status(){
        string txt=Run(prefix+"exec -T dashboard python -B /project/status.py",15,false);
        return new JavaScriptSerializer().Deserialize<Dictionary<string,object>>(txt);
    }
    static string V(Dictionary<string,object> d,string key){
        return d.ContainsKey(key)&&d[key]!=null?d[key].ToString():"";
    }
    public void InspectFailure(string message){
        try{Run(prefix+"ps -a",15,true);Run(prefix+"logs --no-color --tail 10 connect direct",18,true);}catch(Exception){}
        Log("Motif de l’arrêt • "+message);
    }
    const string LocalEngine="chicago-trafic-win-engine:1";
    bool HasImage(string image){
        try{
            return Run("image inspect --format \"{{.Id}}\" "+image,35,false).StartsWith("sha256:");
        }catch(DockerFailure e){
            if(Regex.IsMatch(e.Reason,@"(?i)no such (image|object)|image .+ not found|: not found"))return false;
            throw;
        }
    }
    internal static string Blocker(string reason){
        if(Regex.IsMatch(reason,@"(?i)no space left|not enough space|disk (is )?full|out of disk|disk quota|enospc|espace insuffisant"))
            return "Espace insuffisant. Libérez de la place sur le disque de Docker, puis cliquez sur Réessayer.";
        if(Regex.IsMatch(reason,@"(?i)toomanyrequests|too many requests|rate limit|\b429\b"))
            return "Le registre limite les téléchargements. Attendez avant de réessayer ou connectez-vous au registre.";
        if(Regex.IsMatch(reason,@"(?i)x509|certificate verify|unknown authority|certificate has expired"))
            return "Certificat refusé. Vérifiez la date du PC et les paramètres réseau de Docker Desktop.";
        if(Regex.IsMatch(reason,@"(?i)proxy authentication required|407 proxy"))
            return "Le proxy exige une authentification. Vérifiez sa configuration dans Docker Desktop.";
        if(Regex.IsMatch(reason,@"(?i)manifest unknown|no matching manifest|invalid reference format"))
            return "Image incompatible ou introuvable dans le registre. Consultez le journal.";
        if(Regex.IsMatch(reason,@"(?i)unauthorized|authentication required|pull access denied|requested access to the resource is denied"))
            return "Accès refusé par le registre. Vérifiez la connexion au registre indiqué dans le journal.";
        if(Regex.IsMatch(reason,@"(?i)access is denied|permission denied|cannot connect to the docker daemon"))
            return "Accès au moteur Docker refusé. Vérifiez que Docker Desktop fonctionne pour votre session.";
        return null;
    }
    internal void DownloadStep(string image,string command,int timeout,string title,bool build){
        const int max=4;
        for(int attempt=1;attempt<=max;attempt++){
            Cancel.ThrowIfCancellationRequested();
            string info=image+"   •   essai "+attempt+" sur "+max;
            Step(2,title,info);
            Log(info);
            try{Run(command,timeout,true);return;}
            catch(OperationCanceledException){throw;}
            catch(Exception ex){
                var failure=ex as DockerFailure;
                if(failure==null&&!(ex is TimeoutException))throw;
                string reason=failure==null?ex.Message:failure.Reason;
                Log(image+"   •   "+ex.Message);
                string stop=Blocker(reason);
                if(stop!=null)throw new InvalidOperationException(image+" • "+stop,ex);
                bool transient=!build||failure==null||failure.Code==18||Regex.IsMatch(reason,
                    @"(?i)failed to copy|httpReadSeeker|unexpected EOF|connection (reset|refused|aborted)|timed? ?out|name resolution|tls handshake|dial tcp|[45]0[0234] (bad|gateway|service)");
                if(!transient||attempt==max){
                    var summary=(build?"Construction interrompue":"Téléchargement interrompu")+" • "+image;
                    throw new InvalidOperationException(summary+". "+Shorten(reason,100)+" Ouvrez le journal, puis cliquez sur Réessayer.",ex);
                }
                int delay=5*(1<<(attempt-1));
                Step(2,"Nouvelle tentative dans "+delay+" s",image+"   •   "+Shorten(reason,104));
                Log("Reprise automatique dans "+delay+" s pour "+image+".");
                Sleep(delay*1000);
            }
        }
    }
    internal void PrepareImages(){
        // One download per distinct image, even if several services share it.
        var all=Run(prefix+"config --images",35,false).Split(new[]{'\r','\n'},StringSplitOptions.RemoveEmptyEntries)
            .Select(i=>i.Trim()).Distinct().ToArray();
        if(!all.Contains(LocalEngine)||all.Any(i=>!Regex.IsMatch(i,@"^[a-z0-9][a-zA-Z0-9_./:-]+$")))
            throw new InvalidOperationException("Liste des images Docker inattendue. Vérifiez la configuration du projet.");
        if(HasImage(LocalEngine))Log("Airflow et Spark sont déjà installés. Image locale réutilisée.");
        else DownloadStep(LocalEngine,prefix+"build airflow",3600,"Construction d’Airflow et Spark",true);
        var remote=all.Where(i=>i!=LocalEngine).OrderBy(i=>i).ToArray();
        for(int n=0;n<remote.Length;n++){
            var image=remote[n];
            if(HasImage(image)){Log("Image déjà présente • "+image);continue;}
            DownloadStep(image,"pull "+image,2400,"Téléchargement de l’image "+(n+1)+" sur "+remote.Length,false);
            Log("Image disponible • "+image);
        }
    }
    // Only reassign the exact host binding rejected by Docker. Running services
    // already own their sockets and must not be mistaken for port conflicts.
    internal void StartServices(string args,int timeout) {
        var refused=new HashSet<int>();
        for(;;){
            Cancel.ThrowIfCancellationRequested();
            try{Run(prefix+args,timeout,true);return;}
            catch(DockerFailure failure){
                var m=Regex.Match(failure.Reason,@"(?i)(?:listen tcp 127\.0\.0\.1:(\d+): bind\b|bind for 127\.0\.0\.1:(\d+) failed: port is already allocated)");
                if(!m.Success||refused.Count>=8)throw;
                var p=int.Parse(m.Groups[1].Success?m.Groups[1].Value:m.Groups[2].Value);
                var keys=Ports.Where(x=>x.Value==p).Select(x=>x.Key).ToArray();
                if(keys.Length!=1||!refused.Add(p))throw;
                string key=keys[0];
                int next=Enumerable.Range(0,32).Select(i=>18000+(p%1000)+i*1000)
                    .FirstOrDefault(n=>!refused.Contains(n)&&!Ports.ContainsValue(n)&&Available(n));
                if(next==0)throw;
                string env=Path.Combine(Folder,".env");
                if((File.GetAttributes(env)&FileAttributes.ReparsePoint)!=0)throw new IOException("Configuration redirigée.");
                string source=File.ReadAllText(env);
                var line=new Regex(@"(?m)^PORT_"+key+"="+p+@"(?=\r?$)");
                if(line.Matches(source).Count!=1)throw;
                string tmp=env+"."+Guid.NewGuid().ToString("N")+".tmp";
                try{
                    File.WriteAllText(tmp,line.Replace(source,"PORT_"+key+"="+next),new UTF8Encoding(false));
                    if(File.ReadAllText(env)!=source)throw new IOException("Configuration modifiée pendant le lancement.");
                    File.Replace(tmp,env,null);
                }finally{if(File.Exists(tmp))File.Delete(tmp);}
                Ports[key]=next;
                Log("Port local "+p+" indisponible. Nouvelle tentative sur 127.0.0.1:"+next+" pour "+key+".");
            }
        }
    }
    public void Launch(bool rerun){
        Published=false;
        Docker();
        var drive=new DriveInfo(Path.GetPathRoot(Home));
        if(drive.AvailableFreeSpace<15L*1024*1024*1024)Log("Disque "+drive.Name+" • "+(drive.AvailableFreeSpace/1073741824.0).ToString("F1")+" Gio libres. Surveillez l’espace disponible pendant l’installation.");
        Step(2,"Préparation des services","Le premier lancement télécharge les images. La durée dépend de la connexion.");
        bool reuse=false;
        try{
            var services=Run(prefix+"ps --services --filter status=running",25,false).Split(new[]{'\r','\n'},StringSplitOptions.RemoveEmptyEntries);
            reuse=new[]{"dashboard","airflow","kafka","connect","direct","mlflow","prometheus","grafana"}.All(x=>services.Contains(x));
        }catch(OperationCanceledException){throw;}catch(Exception){}
        if(!reuse){
            PrepareImages();
            Step(2,"Démarrage des services","Toutes les images sont disponibles. Le lanceur attend le démarrage de Kafka.");
            StartServices("up -d --no-build --pull never",1800);
        }else Log("Les services sont déjà démarrés.");
        PortsReady();
        Step(3,"Chargement du projet dans Airflow","Le lanceur attend que le planificateur reconnaisse le traitement.");
        var timer=Stopwatch.StartNew();
        Dictionary<string,object> s=null;
        bool upgraded=false;
        while(timer.Elapsed.TotalMinutes<7){
            try{s=Status();}
            catch(OperationCanceledException){throw;}catch(Exception){s=null;}
            if(s!=null&&V(s,"verifier")!="2"){
                // Versions 1.0 and 1.1 mounted the old check script. Keep the running jobs intact.
                if(upgraded)throw new Exception("Le tableau de bord utilise encore l’ancien contrôle. Cliquez sur Réessayer.");
                upgraded=true;
                Log("Mise à jour du seul conteneur dashboard. Les calculs et les volumes sont conservés.");
                StartServices("up -d --no-deps --no-build --pull never --force-recreate dashboard",150);
                PortsReady();
                s=null;
            }else if(s!=null&&V(s,"state")!="starting")break;
            Sleep(4500);
        }
        if(s==null||V(s,"state")=="starting")throw new Exception("Airflow ne trouve pas le DAG chicago_trafic. Consultez le journal.");
        var state=V(s,"state");var expected=V(s,"run");
        bool running=state=="running"||state=="queued";
        bool resumed=!rerun&&state=="success"&&V(s,"current")=="True";
        if(!running&&!resumed){
            expected="win_"+DateTime.UtcNow.ToString("yyyyMMddHHmmss")+"_"+Guid.NewGuid().ToString("N").Substring(0,8);
            Log("Déclenchement du traitement "+expected);
            Run(prefix+"exec -T airflow airflow dags unpause chicago_trafic",90,false);
            Run(prefix+"exec -T airflow airflow dags trigger chicago_trafic --run-id "+expected,100,false);
        }else Log(resumed?"Publication existante vérifiée à nouveau.":"Reprise du suivi de l’exécution active.");
        string previous="";timer.Restart();
        while(timer.Elapsed.TotalMinutes<45){
            Sleep(3000);s=Status();
            if(V(s,"run")!=expected){
                if(timer.Elapsed.TotalSeconds>120)throw new Exception("Airflow n’a pas enregistré la nouvelle exécution.");
                continue;
            }
            state=V(s,"state");
            var tasks=s["tasks"] as Dictionary<string,object>;
            if(state=="failed"){
                string failed=tasks==null?"":string.Join(", ",tasks.Where(k=>Convert.ToString(k.Value)=="failed").Select(k=>k.Key));
                throw new Exception("Airflow signale un échec. Tâche à vérifier dans Airflow : "+failed);
            }
            if(state=="success"&&V(s,"current")=="True")break;
            if(timer.Elapsed.TotalMinutes>6&&state=="queued")throw new Exception("Le calcul reste en attente dans Airflow.");
            if(tasks!=null){
                var stage=tasks.Where(x=>Convert.ToString(x.Value)=="running"||Convert.ToString(x.Value)=="up_for_retry").Select(x=>x.Key).FirstOrDefault();
                if(stage!=null&&previous!=stage){
                    previous=stage;Log("Airflow • "+stage);
                    if(stage=="preparer_historique")Step(3,"Génération de l’historique","Huit jours de trafic simulé sur 1 000 tronçons de Chicago.");
                    if(stage=="alimenter_kafka_connect")Step(4,"Ingestion par Kafka Connect","Rejeu de 52 000 mesures sur le sujet trafic.");
                    if(stage=="delta_qualite_cube_mllib")Step(5,"Traitement avec Spark","Contrôle qualité, rapprochement Delta Lake, cube et entraînement MLlib.");
                    if(stage=="verifier_publication")Step(6,"Vérification des résultats","Contrôle de la publication et des indicateurs.");
                }
            }
        }
        if(state!="success"||V(s,"run")!=expected||V(s,"current")!="True")throw new Exception("Calcul toujours en cours. Reprenez son suivi avec Réessayer.");
        Published=true;
        Step(6,"Vérification de la chaîne","Contrôle des mesures, du modèle MLflow et des interfaces locales.");
        bool verified=false;
        string diagnostic="";
        for(int i=0;i<24;i++){
            try{Run(prefix+"exec -T dashboard python -B /project/status.py verify",55,false);verified=true;break;}
            catch(OperationCanceledException){throw;}catch(Exception ex){
                diagnostic=Shorten(Sanitize(ex.Message),155);
                // A previously published DAG can be read immediately from SQLite
                // while the restarted Airflow webserver is still warming up.
                if(i>=5&&!diagnostic.Contains("airflow:8080 /health"))break;
                if(i<23)Sleep(4500);
            }
        }
        if(!verified)throw new Exception("Contrôle en échec • "+diagnostic);
        Log("Publication, cube, MLflow, Grafana et Airflow vérifiés.");
        BatchReady();
        Step(7,"Vérification du flux continu","Le lanceur attend deux messages Kafka distincts pour cette publication.");
        string session=null;long offset=-1;timer.Restart();
        while(timer.Elapsed.TotalSeconds<150){
            s=Status();
            if(V(s,"run")==expected&&V(s,"current")=="True"&&V(s,"live")=="True"){
                long next=Convert.ToInt64(s["offset"]);
                if(session==V(s,"session")&&session!=""&&next>offset){
                    Log("Deux messages reçus, offsets "+offset+" et "+next+".");
                    Step(8,"Trafic simulé en direct","1 203 000 lignes Gold vérifiées. La carte suit les messages Kafka toutes les huit secondes.");
                    return;
                }
                session=V(s,"session");offset=next;
            }
            Sleep(3300);
        }
        throw new Exception("Le calcul initial a réussi. Le flux continu ne progresse pas encore.");
    }
}


using System;
using System.Drawing;
using System.Windows.Forms;
using System.Diagnostics;
using System.Reflection;
using System.Threading;
using System.Threading.Tasks;
using System.IO;
using System.Linq;

[assembly: AssemblyTitle("Chicago Trafic")]
[assembly: AssemblyProduct("Chicago Trafic")]
[assembly: AssemblyDescription("Lanceur de la plateforme d'analyse du trafic routier")]
[assembly: AssemblyVersion("1.3.0.0")]
[assembly: AssemblyFileVersion("1.3.0.0")]

class Launcher:Form {
    LocalMap map;
    readonly Engine eng;
    CancellationTokenSource token;
    readonly Color dark=Color.FromArgb(16,47,56), green=Color.FromArgb(5,110,88), muted=Color.FromArgb(77,98,109);
    readonly Label title,detail,position,footer;
    readonly Button primary,demo,shutdown,air,graf,ml,access,webBtn;
    readonly TextBox log;
    readonly Panel filled;
    bool busy,stopping,web,started,ready,shownDemo;
    public bool Preview=false;
    public Launcher(Engine e){
        eng=e;
        Font=new Font("Segoe UI",10f);
        AutoScaleDimensions=new SizeF(96,96);AutoScaleMode=AutoScaleMode.Dpi;
        Text="Chicago Trafic 1.3"; Icon=Icon.ExtractAssociatedIcon(Application.ExecutablePath);
        FormBorderStyle=FormBorderStyle.FixedSingle;MaximizeBox=false;StartPosition=FormStartPosition.CenterScreen;
        ClientSize=new Size(756,582);BackColor=Color.FromArgb(246,248,247);
        Panel top=PanelAt(this,0,0,756,88,dark);
        LabelAt(top,"Chicago Trafic",25,10,495,40,20,Color.White,true);
        LabelAt(top,"Analyse du réseau routier et calcul d’itinéraire",28,48,500,25,10.5f,Color.FromArgb(195,221,220),false);
        position=LabelAt(top,"LANCEMENT",519,22,206,42,10.5f,Color.FromArgb(159,237,205),true);
        position.TextAlign=ContentAlignment.MiddleRight;
        title=LabelAt(this,"Préparation du projet",26,100,708,37,16,dark,true);
        detail=LabelAt(this,"Vérification des fichiers…",28,139,696,46,10.5f,muted,false);
        var track=PanelAt(this,29,192,696,6,Color.FromArgb(213,225,224));filled=PanelAt(track,0,0,42,6,green);
        primary=Btn("Démarrage…",29,216,218,44,green,Color.White);
        primary.EnabledChanged+=delegate{primary.BackColor=primary.Enabled?green:Color.FromArgb(218,237,230);};
        demo=Btn("Démo hors ligne",258,216,180,44,Color.White,dark);
        shutdown=Btn("Arrêter les services",449,216,174,44,Color.White,dark);
        Button more=Btn("Dossier",634,216,92,44,Color.White,dark);more.Click+=delegate{Open(eng.Home);};
        LabelAt(this,"Interfaces locales",27,280,265,27,11,dark,true);
        webBtn=Btn("Analyse",29,313,119,36,Color.White,dark);
        air=Btn("Airflow",159,313,122,36,Color.White,dark);
        graf=Btn("Grafana",292,313,125,36,Color.White,dark);
        ml=Btn("MLflow",428,313,120,36,Color.White,dark);
        access=Btn("Identifiants",559,313,167,36,Color.White,dark);
        webBtn.Click+=delegate{Open(eng.Url("WEB"));};
        var drive=Btn("Les 2 voitures",557,275,169,32,green,Color.White);
        drive.Click+=delegate{
            try{
                if(map==null){
                    var next=new LocalMap(()=>eng.Ports["WEB"]);
                    try{next.Start();map=next;}catch{next.Dispose();throw;}
                    eng.Log("Navigation disponible sur le port "+new Uri(map.LocalUrl).Port+".");
                }
                Open(map.LocalUrl+"#rouler");
            }catch(Exception ex){eng.Log(ex.Message);MessageBox.Show("Impossible d’ouvrir la navigation locale. Consultez le journal.");}
        };
        FormClosed+=delegate{if(map!=null)map.Dispose();};
        LabelAt(this,"Journal du lancement",27,366,310,28,11,dark,true);
        var full=Btn("Ouvrir le journal",561,362,165,32,BackColor,green);full.FlatAppearance.BorderSize=0;
        full.Click+=delegate{if(File.Exists(eng.LogFile))Open(eng.LogFile);};
        log=new TextBox{Bounds=new Rectangle(29,403,697,119),ReadOnly=true,Multiline=true,BorderStyle=BorderStyle.None,
            WordWrap=true,BackColor=Color.White,ForeColor=dark,Font=new Font("Consolas",9.2f),ScrollBars=ScrollBars.Vertical};
        Controls.Add(log);
        footer=LabelAt(this,"Le premier lancement complet nécessite Docker Desktop et une connexion Internet.",28,531,700,38,9.4f,muted,false);
        primary.Enabled=demo.Enabled=shutdown.Enabled=false;Links(false);
        primary.Click+=async delegate{if(!busy)await Begin(false,primary.Text=="Relancer la chaîne");};
        demo.Click+=delegate{ShowDemo();};
        air.Click+=delegate{Open(eng.Url("AIR"));};graf.Click+=delegate{Open(eng.Url("GRAF"));};ml.Click+=delegate{Open(eng.Url("ML"));};
        access.Click+=async delegate{
            access.Enabled=false;
            try{var text=await Task.Run(()=>eng.Access());MessageBox.Show(this,text,"Accès locaux • Données confidentielles",MessageBoxButtons.OK,MessageBoxIcon.Information);}
            catch(Exception){MessageBox.Show(this,"Les identifiants seront disponibles après le premier démarrage complet d’Airflow.");}
            finally{access.Enabled=air.Enabled;}
        };
        shutdown.Click+=async delegate{
            if(stopping)return;
            stopping=true;shutdown.Enabled=false;primary.Enabled=false;
            if(token!=null)token.Cancel();
            while(busy)await Task.Delay(200);
            eng.Cancel=CancellationToken.None;
            Status(0,"Arrêt des services","Les données du projet sont conservées.");
            try{await Task.Run(()=>eng.Stop());Status(0,"Projet arrêté","Le lanceur n’a pas fermé Docker Desktop. Vous pouvez redémarrer le projet.");position.Text="ARRÊT";Links(false);web=false;}
            catch(Exception ex){eng.Log(ex.Message);Status(-1,"Arrêt à vérifier","Consultez Docker Desktop pour contrôler les services.");}
            stopping=false;primary.Text="Démarrer";primary.Enabled=true;
        };
        eng.Line=t=>UI(()=>Append(t));
        eng.Step=(n,a,b)=>UI(()=>Status(n,a,b));
        eng.PortsReady=()=>UI(()=>{Links(true);shutdown.Enabled=true;footer.Text="Airflow "+eng.Ports["AIR"]+"      Grafana "+eng.Ports["GRAF"]+"      MLflow "+eng.Ports["ML"]+"      Carte "+eng.Ports["WEB"];});
        eng.BatchReady=()=>UI(()=>{web=true;drive.PerformClick();});
        FormClosing+=delegate(object sender,FormClosingEventArgs args){
            if((busy||stopping)&&!Preview){
                if(MessageBox.Show(this,"Le lancement est en cours. Fermer la fenêtre interrompt le suivi et laisse les services déjà démarrés actifs. Continuer ?","Chicago Trafic",MessageBoxButtons.YesNo,MessageBoxIcon.Question)!=DialogResult.Yes){args.Cancel=true;return;}
            }
            if(token!=null)token.Cancel();
        };
        Shown+=async delegate{if(!Preview)await Begin(true,false);};
    }
    Panel PanelAt(Control c,int x,int y,int w,int h,Color color){
        Panel p=new Panel{Bounds=new Rectangle(x,y,w,h),BackColor=color};c.Controls.Add(p);return p;
    }
    Label LabelAt(Control c,string t,int x,int y,int w,int h,float size,Color col,bool bold){
        var a=new Label{Text=t,Bounds=new Rectangle(x,y,w,h),TextAlign=ContentAlignment.MiddleLeft,
            Font=new Font("Segoe UI",size,bold?FontStyle.Bold:FontStyle.Regular),ForeColor=col,UseMnemonic=false};
        c.Controls.Add(a);return a;
    }
    Button Btn(string t,int x,int y,int w,int h,Color bk,Color fg){
        var b=new Button{Bounds=new Rectangle(x,y,w,h),Text=t,ForeColor=fg,BackColor=bk,
            FlatStyle=FlatStyle.Flat,Font=new Font("Segoe UI",9.8f,FontStyle.Bold),Cursor=Cursors.Hand,UseVisualStyleBackColor=false};
        b.FlatAppearance.BorderColor=Color.FromArgb(203,218,217);b.FlatAppearance.BorderSize=bk==green?0:1;Controls.Add(b);return b;
    }
    void UI(Action a){
        try{if(!IsDisposed&&IsHandleCreated)BeginInvoke(a);}catch(InvalidOperationException){}
    }
    void Links(bool enabled){webBtn.Enabled=air.Enabled=graf.Enabled=ml.Enabled=access.Enabled=enabled;}
    void Append(string t){
        if(log.TextLength>17000)log.Text=log.Text.Substring(log.TextLength-10000);
        log.AppendText(t+Environment.NewLine);log.SelectionStart=log.TextLength;log.ScrollToCaret();
    }
    void Status(int n,string a,string b){
        title.Text=a;detail.Text=b;
        filled.BackColor=n<0?Color.FromArgb(182,85,40):green;
        if(n>=0)filled.Width=(int)(filled.Parent.ClientSize.Width*(0.05+0.95*n/8));
        position.Text=n<0?"À VÉRIFIER":n==8?"FLUX ACTIF":n==0?"DÉMARRAGE":"ÉTAPE "+n+" / 8";
        if(n>=0)eng.Log(a);
    }
    void Open(string s){
        try{Process.Start(new ProcessStartInfo(s){UseShellExecute=true});}
        catch(Exception ex){eng.Log("Ouverture impossible. "+s+" "+ex.Message);}
    }
    void ShowDemo(){if(File.Exists(eng.Demo)){shownDemo=true;Open(eng.Demo);}}
    async Task Begin(bool first,bool rerun){
        if(busy)return;
        token=new CancellationTokenSource();eng.Cancel=token.Token;
        busy=true;primary.Enabled=false;primary.Text="Démarrage…";web=false;
        try{
            Status(0,"Préparation du projet","Vérification des fichiers du projet et de la configuration locale.");
            await Task.Run(()=>eng.Prepare());
            ready=true;demo.Enabled=true;
            await Task.Run(()=>eng.Config());
            shutdown.Enabled=true;started=true;
            await Task.Run(()=>eng.Launch(rerun));
            primary.Text="Relancer la chaîne";
            footer.Text="Carte "+eng.Ports["WEB"]+"    •    Airflow "+eng.Ports["AIR"]+"    •    Laissez cette fenêtre ouverte pendant la conduite.";
        }catch(OperationCanceledException){primary.Text="Démarrer";}
        catch(Exception ex){
            if(!stopping){
                eng.Log(ex.Message);
                if(started&&air.Enabled)ThreadPool.QueueUserWorkItem(delegate {eng.InspectFailure(ex.Message);});
                Status(-1,web?"Carte disponible, flux à vérifier":eng.Published?"Publication disponible, contrôle à vérifier":ready?"Mode autonome disponible":"Le démarrage a échoué",ex.Message);
                primary.Text="Réessayer";
                if(first&&ready&&!shownDemo&&!web&&!eng.Published)ShowDemo();
                footer.Text=eng.Published?"Le bouton Carte ouvre la publication. Réessayer reprend les contrôles sans relancer le calcul.":"La démo hors ligne utilise les données embarquées. Elle fonctionne sans Kafka ni Spark.";
            }
        }finally{busy=false;primary.Enabled=!stopping;}
    }
}

class App {
    [STAThread] static int Main(string[] args){
        string home=Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.LocalApplicationData),"ChicagoTrafic");
        var e=new Engine(home);
        try{
            if(args.Length==1&&args[0]=="--diagnostic"){
                e.Prepare();e.Config();
                bool linux=e.Linux();e.Log(linux?"Moteur Linux détecté.":"Moteur Docker indisponible.");
                return linux?0:2;
            }
            if(args.Length==1&&args[0]=="--demo"){
                e.Prepare();Process.Start(new ProcessStartInfo(e.Demo){UseShellExecute=true});return 0;
            }
            bool first;
            using(var mutex=new Mutex(true,@"Local\ChicagoTraficWin_91cc7",out first)){
                if(!first){MessageBox.Show("Le lanceur est déjà ouvert. Utilisez sa fenêtre pour suivre le traitement.","Chicago Trafic");return 0;}
                Application.EnableVisualStyles();Application.SetCompatibleTextRenderingDefault(false);
                Application.Run(new Launcher(e));
                GC.KeepAlive(mutex);
            }
            return 0;
        }catch(Exception exc){
            try{e.Log(exc.ToString());}catch{}
            if(!args.Contains("--diagnostic"))MessageBox.Show(exc.Message,"Chicago Trafic",MessageBoxButtons.OK,MessageBoxIcon.Error);
            return 1;
        }
    }
}


// Build on Windows with build.ps1. Read-only UI for the Chicago Trafic dashboard.
using System;
using System.IO;
using System.Drawing;
using System.Net;
using System.Net.Sockets;
using System.Text;
using System.Reflection;
using System.Threading;
using System.Windows.Forms;
using System.Diagnostics;
using System.Linq;
using System.Web.Script.Serialization;
using System.Collections.Generic;

#if !LAUNCHER
[assembly: AssemblyTitle("Chicago Trafic - Navigation")]
[assembly: AssemblyVersion("1.0.0.0")]
#endif
class LocalMap : IDisposable {
    TcpListener server;
    readonly Func<int> dashboard;
    readonly byte[] page;
    readonly SemaphoreSlim slots=new SemaphoreSlim(12);
    volatile bool stopped;
    public string LocalUrl {get;private set;}
    public LocalMap(Func<int> webPort){
        dashboard=webPort;
        using(var f=Assembly.GetExecutingAssembly().GetManifestResourceStream("Chicago.html"))
        using(var mem=new MemoryStream()){f.CopyTo(mem);page=mem.ToArray();}
    }
    public void Start(){
        foreach(int port in new[]{18091,28091,38091,0}){
            if(port==dashboard())continue;
            server=new TcpListener(IPAddress.Loopback,port);
            try{server.ExclusiveAddressUse=true;server.Start(16);break;}
            catch(SocketException){server.Stop();if(port==0)throw;}
        }
        LocalUrl="http://127.0.0.1:"+((IPEndPoint)server.LocalEndpoint).Port+"/";
        ThreadPool.QueueUserWorkItem(_=>{
            while(!stopped)try{
                var client=server.AcceptTcpClient();
                if(!slots.Wait(0)){client.Close();continue;}
                ThreadPool.QueueUserWorkItem(o=>{
                    try{using(client){Handle(client);}}
                    catch(IOException){}catch(SocketException){}catch(ObjectDisposedException){}
                    finally{slots.Release();}
                });
            }catch(SocketException){break;}catch(ObjectDisposedException){break;}
        });
    }
    static void Send(Stream stream,string status,string mime,byte[] data) {
        var header="HTTP/1.1 "+status+"\r\nContent-Type: "+mime+"; charset=utf-8\r\nContent-Length: "+data.Length+
            "\r\nCache-Control: no-store\r\nConnection: close\r\nX-Content-Type-Options: nosniff\r\nReferrer-Policy: no-referrer"+
            "\r\nContent-Security-Policy: default-src 'none'; script-src 'unsafe-inline'; style-src 'unsafe-inline'; connect-src 'self'; frame-ancestors 'none'; base-uri 'none'\r\n\r\n";
        var b=Encoding.ASCII.GetBytes(header);stream.Write(b,0,b.Length);stream.Write(data,0,data.Length);
    }
    // An exact, fixed loopback endpoint. Do not forward browser headers or follow redirects.
    byte[] Packet(){
        var req=(HttpWebRequest)WebRequest.Create("http://127.0.0.1:"+dashboard()+"/direct");
        req.Proxy=null;req.AllowAutoRedirect=false;req.Timeout=2200;req.ReadWriteTimeout=2200;
        using(var response=(HttpWebResponse)req.GetResponse()){
            if(response.StatusCode!=HttpStatusCode.OK||response.ContentLength<1||response.ContentLength>100000||
                !response.ContentType.StartsWith("application/json",StringComparison.OrdinalIgnoreCase))throw new InvalidDataException();
            var bytes=new byte[(int)response.ContentLength];
            using(var s=response.GetResponseStream()){
                for(int i=0;i<bytes.Length;){int read=s.Read(bytes,i,bytes.Length-i);if(read<1)throw new EndOfStreamException();i+=read;}
            }
            var parser=new JavaScriptSerializer();
            var data=parser.Deserialize<Dictionary<string,object>>(Encoding.UTF8.GetString(bytes));
            if(!data.ContainsKey("topic")||Convert.ToString(data["topic"])!="trafic-direct")throw new InvalidDataException();
            var fields=new[]{"topic","offset","published","step","run","session","speeds","prediction"};
            return Encoding.UTF8.GetBytes(parser.Serialize(fields.ToDictionary(k=>k,k=>data[k])));
        }
    }
    void Handle(TcpClient c){
        c.ReceiveTimeout=2500;c.SendTimeout=4000;
        using(var s=c.GetStream()){
            var buff=new byte[8192];int n=0;string headers="";
            while(n<buff.Length){
                int got=s.Read(buff,n,buff.Length-n);
                if(got<1)return;n+=got;headers=Encoding.ASCII.GetString(buff,0,n);
                if(headers.Contains("\r\n\r\n"))break;
            }
            var lines=headers.Split(new[]{"\r\n"},StringSplitOptions.None);
            if(!headers.Contains("\r\n\r\n")||!lines.Any(x=>x.Equals("Host: "+new Uri(LocalUrl).Authority,StringComparison.OrdinalIgnoreCase)))return;
            if(lines[0]=="GET / HTTP/1.1")Send(s,"200 OK","text/html",page);
            else if(lines[0]=="GET /dashboard HTTP/1.1"){
                var b=Encoding.ASCII.GetBytes("HTTP/1.1 302 Found\r\nLocation: http://127.0.0.1:"+dashboard()+"/\r\nConnection: close\r\nContent-Length: 0\r\n\r\n");
                s.Write(b,0,b.Length);
            }
            else if(lines[0]=="GET /direct HTTP/1.1"){
                byte[] data;
                try{data=Packet();}catch(Exception){Send(s,"503 Service Unavailable","application/json",Encoding.UTF8.GetBytes("{}"));return;}
                Send(s,"200 OK","application/json",data);
            }
            else Send(s,"404 Not Found","text/plain",new byte[0]);
        }
    }
    public void Dispose(){stopped=true;if(server!=null)server.Stop();}
}
#if !LAUNCHER
class Navigation {
    static LocalMap current;
    static int DashboardPort(){
        string root=Environment.GetFolderPath(Environment.SpecialFolder.LocalApplicationData);
        string path=Path.Combine(root,@"ChicagoTrafic\versions\9285fa670110\.env");
        int port;
        if(File.Exists(path))foreach(string line in File.ReadLines(path))
            if(line.StartsWith("PORT_WEB=")&&Int32.TryParse(line.Substring(9),out port)&&port>1023&&port<65536)return port;
        return 8090;
    }
    static void Open(){
        try{Process.Start(new ProcessStartInfo(current.LocalUrl){UseShellExecute=true});}
        catch(Exception){MessageBox.Show("Ouvrez "+current.LocalUrl+" dans votre navigateur.","Chicago Trafic");}
    }
    [STAThread] static int Main(string[] args){
        Application.EnableVisualStyles();
        bool first;
        using(var mutex=new Mutex(true,@"Local\ChicagoNavigation_8e24f8",out first)){
            if(!first){MessageBox.Show("La navigation est déjà ouverte. Cliquez sur « Ouvrir la carte ».","Chicago Trafic");return 0;}
            using(var map=new LocalMap(DashboardPort)){
                current=map;
                try{map.Start();}catch(SocketException){
                    MessageBox.Show("Aucun port disponible. La version HTML fonctionne sans serveur.","Chicago Trafic");
                    return 1;
                }
                using(var form=new Form()){
                    form.Font=new Font("Segoe UI",10);form.AutoScaleMode=AutoScaleMode.Dpi;
                    form.Text="Chicago Trafic · Navigation";form.StartPosition=FormStartPosition.CenterScreen;
                    form.FormBorderStyle=FormBorderStyle.FixedSingle;form.MaximizeBox=false;
                    form.ClientSize=new Size(466,215);form.BackColor=Color.FromArgb(18,31,45);
                    form.ForeColor=Color.White;
                    form.Icon=Icon.ExtractAssociatedIcon(Application.ExecutablePath);
                    form.Controls.Add(new Label{Text="Navigation dynamique",Font=new Font("Segoe UI",16,FontStyle.Bold),Bounds=new Rectangle(21,15,430,35)});
                    form.Controls.Add(new Label{Text="Laissez cette fenêtre ouverte pour utiliser le flux Kafka.\r\nFermer la navigation laisse les services Docker actifs.",Bounds=new Rectangle(23,62,424,55)});
                    form.Controls.Add(new Label{Text=map.LocalUrl,Bounds=new Rectangle(23,118,409,26),ForeColor=Color.LightGray});
                    var open=new Button{Text="Ouvrir la carte",FlatStyle=FlatStyle.Flat,BackColor=Color.FromArgb(83,224,202),ForeColor=Color.FromArgb(11,23,36),Bounds=new Rectangle(23,155,200,40)};
                    open.Click+=delegate{Open();};form.Controls.Add(open);
                    var stop=new Button{Text="Fermer la navigation",FlatStyle=FlatStyle.Flat,Bounds=new Rectangle(239,155,201,40)};
                    stop.Click+=delegate{form.Close();};form.Controls.Add(stop);
                    form.Shown+=delegate{Open();};
                    Application.Run(form);
                }
            }
            GC.KeepAlive(mutex);
        }
        return 0;
    }
}
#endif

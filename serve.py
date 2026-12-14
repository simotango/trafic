import os, json
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path
public=Path(os.getenv('PUBLIC','/work/public'))
class Page(BaseHTTPRequestHandler):
    def do_GET(self):
        if self.path=='/metrics':
            metrics={}
            for file in public.glob('*.metrics'):
                metrics.update(json.loads(file.read_text()))
            return self.send('text/plain; version=0.0.4',''.join('traffic_%s %s\n'%(k,v) for k,v in metrics.items()).encode())
        item={'/':'Chicago.html','/version':'version','/health':'checks.json','/cube':'cube.json','/catalogue':'catalogue.json'}.get(self.path)
        if not item:return self.send_error(404)
        if not (public/item).is_file():
            return self.send('text/html; charset=utf-8','<meta charset=utf-8><meta http-equiv="refresh" content="8"><p>Publication Gold en attente. Consultez le DAG chicago_trafic dans Airflow.</p>'.encode(),503)
        mime='text/html' if self.path=='/' else 'text/plain' if self.path=='/version' else 'application/json'
        self.send(mime+'; charset=utf-8',(public/item).read_bytes())
    def send(self,mime,body,status=200):
        self.send_response(status);self.send_header('Content-Type',mime)
        self.send_header('Content-Length',str(len(body)));self.send_header('Cache-Control','no-store')
        self.end_headers();self.wfile.write(body)
    def log_message(self,*args):pass

if __name__=='__main__':
    ThreadingHTTPServer(('0.0.0.0',8090),Page).serve_forever()

"""Build an offline HTML file from the local Chicago reference export. No network."""
import json, re
from pathlib import Path
src=Path(__file__).resolve().parent
out=src.parent/'out'
def build():
    html=(out/'Chicago.html').read_text(encoding='utf-8')
    data=json.loads(re.search(r'const D=(.+);\nconst \$=', html).group(1))
    assert len(data['states'])==144 and len(data['edges'])==1000
    data['model'].pop('curve',None)
    template=(src/'view.html').read_text(encoding='utf8')
    for key,name in [('ENGINE','engine.js'),('MAP','map.js'),('APP','app.js')]:
        template=template.replace('/*'+key+'*/',(src/name).read_text(encoding='utf8'))
    template=template.replace('/*BUNDLE*/null',json.dumps(data,ensure_ascii=False,separators=(',',':')).replace('</','<\\/'))
    dest=out/'Chicago-Navigation.html'
    dest.write_bytes(template.encode('utf-8'))
    print(dest.name,dest.stat().st_size)
if __name__=='__main__':build()

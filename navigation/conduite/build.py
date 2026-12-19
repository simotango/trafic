"""Build a self-contained two-car map from the original local export."""
from pathlib import Path
import json, re
here = Path(__file__).resolve().parent
out = here.parent.parent / 'out'
def read(file):
    return file.read_text(encoding='utf8')
data = json.loads(re.search(r'const D=(.+);\nconst \$=', read(out/'Chicago.html')).group(1))
assert len(data["states"])==144 and len(data["edges"])==1000
page = read(here/'page.html')
for tag, file in {'ENGINE':here.parent/'engine.js','TRIP':here/'trip.js','MAP':here/'roadmap.js','APP':here/'app.js'}.items():
    page = page.replace('/*'+tag+'*/',read(file))
page = page.replace('/*DATA*/null',json.dumps(data,ensure_ascii=False,separators=(',',':')).replace('</','<\\/'))
dest=out/'Chicago-Conduite.html'
dest.write_bytes(page.encode('utf8'))
print(dest.name,dest.stat().st_size)

(()=>{
'use strict';
const $=s=>document.getElementById(s),data=TRAFFIC_DATA,roads=createRoads(data),{Journey,byId}=roads;
const pad=v=>String(v).padStart(2,'0');
function stamp(t,seconds=false){
  const s=(Math.floor(t+1e-6)%86400+86400)%86400;
  return pad(Math.floor(s/3600))+':'+pad(Math.floor(s/60)%60)+(seconds?':'+pad(s%60):'');
}
function span(t){const s=Math.round(t);return Math.floor(s/60)+' min '+pad(s%60)+' s'}
function km(x){return x.toFixed(2).replace('.',',')+' km'}
function safe(s){return String(s).replaceAll('&','&amp;').replaceAll('<','&lt;').replaceAll('>','&gt;').replaceAll('"','&quot;')}
const network=location.protocol==='http:'&&['localhost','127.0.0.1'].includes(location.hostname);
let j,running=false,started=false,mode='guided',auto=true,slot=50,focus='from',last=0,refresh=0,noticeEnd=0;
let newest=null,queue=[],failed='',livePaused=false,reloadNeeded=false;
const map=buildMap($('map'),data,roads,n=>{
  if(started||mode==='guided')return;
  $(focus).value=n;focus=focus==='from'?'to':'from';reset();
});
const names=['Adaptative','Fixe'];
const opts=data.core.slice().sort((a,b)=>data.nodes[a].name.localeCompare(data.nodes[b].name)).map(n=>'<option value="'+n+'">'+safe(data.nodes[n].name)+' · '+n+'</option>').join('');
$('from').innerHTML=$('to').innerHTML=opts;
$('departure').innerHTML=Array.from({length:144},(_,i)=>'<option value="'+i+'">'+stamp(i*600)+'</option>').join('');
$('vehicles').innerHTML=names.map((name,i)=>'<div class="vehicle '+(i?'orange':'')+'"><div class="row"><h2><span class="shape"></span>'+name+'</h2><b id="eta'+i+'"></b></div><div class="track"><span id="progress'+i+'"></span></div><div class="data"><div><small>Vitesse</small><b id="speed'+i+'"></b></div><div><small>Restant</small><b id="left'+i+'"></b></div><div><small>Parcouru</small><b id="km'+i+'"></b></div></div><div class="street" id="street'+i+'"></div></div>').join('');
if(network){
  $('old').hidden=false;$('old').href='/dashboard';
}else{
  $('live').hidden=true;
}
function note(title,body,duration=4200){
  $('notice').innerHTML='<b>'+safe(title)+'</b>'+safe(body);
  $('notice').hidden=false;noticeEnd=performance.now()+duration;
}
function baseline(){
  $('from').value='187';$('to').value='487';$('departure').value='50';
}
function signal(s,warn=false){$('signal').textContent=s;$('signal').classList.toggle('warn',warn)}
function controls(){
  const live=mode==='live',guided=mode==='guided',ready=!!j&&(!live||started||isFresh(newest));
  $('departWrap').hidden=live;
  for(const n of ['from','to','swap','departure'])$(n).disabled=started||guided;
  for(const n of ['live','guided','free']){
    $(n).setAttribute('aria-pressed',String(mode===n));
    $(n).disabled=started&&!j?.done&&mode!==n;
  }
  $('rate').disabled=live;
  $('download').disabled=!j||!started;
  $('start').disabled=!ready||reloadNeeded;
  $('start').textContent=running?'Ⅱ  Pause':j?.done?'Rejouer':started?'Reprendre':'▶  Lancer le trajet';
  $('hint').textContent=guided?'À 08:23, un ralentissement sur Western teste le détour. Départ commun à 08:20.':
    live?'Les deux voitures utilisent les mesures Kafka simulées de Chicago Trafic. Un message représente dix minutes.':
    'Choisis deux carrefours ou clique sur la carte, puis règle l’heure de départ. Ajoute un incident en cours de route.';
  if(started&&!j?.done)$('hint').textContent=live?'Les mesures Kafka actualisent les deux voitures. Réinitialise pour changer de trajet.':
    auto?'Ralentissement programmé à 08:23 sur Western.':'Même trafic pour les deux voitures. Seule la turquoise peut changer de trajet.';
  $('method').textContent=live?'Kafka fournit les vitesses et la première prévision Spark. Les projections suivantes utilisent les coefficients du modèle local de référence. Une interruption du flux suspend la progression au prochain créneau.':
    'Les mesures du rejeu sont préchargées, mais elles ne deviennent accessibles au calcul d’itinéraire qu’au début de leur créneau. La régression de référence a été entraînée sur sept jours simulés. Le scénario guidé impose un incident sur le tronçon 391 à 08:23.';
}
function incidents(){
  const inc=j?.incident,select=$('section'),prev=select.value;
  const ids=[...new Set((j?.cars||[]).flatMap(c=>c.route.slice(c.part>0?1:0)))];
  select.innerHTML='<option value="auto">Choix automatique sur le trajet</option>'+ids.map(k=>'<option value="'+k+'">'+safe(byId.get(k).street)+' · '+k+' · '+byId.get(k).direction+'</option>').join('');
  if(ids.includes(+prev))select.value=prev;
  if(inc)select.innerHTML='<option>'+safe(byId.get(inc.id).street)+' · '+inc.id+' · '+(inc.closed?'Fermé':'3 km/h')+'</option>';
  select.disabled=!!inc||!ids.length||!started||j?.done;
  for(const n of ['slow','closeRoad']){$(n).disabled=select.disabled;$(n).hidden=!!inc}
  $('clearIncident').hidden=!inc;$('clearIncident').disabled=!!j?.done;
  $('expiry').textContent=inc?'Fin à '+stamp(j.origin+inc.until,true):'Durée 30 min';
}
function table(head,rows){
  return '<table><thead><tr>'+head.map(x=>'<th>'+safe(x)+'</th>').join('')+'</tr></thead><tbody>'+rows.map(r=>'<tr>'+r.map(x=>'<td>'+safe(x)+'</td>').join('')+'</tr>').join('')+'</tbody></table>';
}
function report(){
  if(!j)return;
  $('reportTitle').textContent=j.done?'Bilan du trajet':'Journal de bord';
  const top=j.events[0];
  $('news').innerHTML='<time>'+stamp(j.origin+top.time,true)+'</time><span><b>'+safe(top.title)+'</b> · '+safe(top.detail)+'</span>';
  const values=fn=>j.cars.map(fn);
  $('summary').innerHTML=table(['Comparaison',...names],[
    ['Temps écoulé',...values(c=>span(c.arrived??j.t))],['Distance',...values(c=>km(c.km))],
    ['Trafic très ralenti',...values(c=>span(c.slow))],['Dont arrêt forcé',...values(c=>span(c.wait))],
    ['Tronçons parcourus',...values(c=>c.passed.length)],['Changements',j.changes,0]]);
  $('history').innerHTML=table(['Heure','Événement','Détail'],j.events.map(e=>[stamp(j.origin+e.time,true),e.title,e.detail]));
}
function stats(){
  if(!j)return;
  const delta=j.eta(j.cars[1])-j.eta(j.cars[0]);
  $('scorelabel').textContent=j.done?'Écart final entre les voitures':'Écart estimé à l’arrivée';
  $('lead').textContent=Math.abs(delta)<.5?(j.done?'Arrivée simultanée':'Même heure prévue'):span(Math.abs(delta))+' pour '+(delta>0?'la turquoise':'l’orange');
  $('lead').style.color=Math.abs(delta)<.5?'':delta>0?'var(--a)':'var(--b)';
  $('stats').textContent=j.calcs+' recalcul'+(j.calcs!==1?'s':'')+'  ·  '+j.changes+' changement'+(j.changes!==1?'s':'')+'  ·  '+j.updates+' mise'+(j.updates!==1?'s':'')+' à jour';
  $('clock').textContent=stamp(j.origin+j.t,true);
  $('mapstatus').textContent=j.done?'Trajets terminés':!started?'Départ commun':!running?'En pause':livePaused?'Attente du flux':'En mouvement';
  $('next').textContent=j.done?'2 voitures arrivées':mode==='live'?'Offset '+j.frame.offset:'Prochain relevé '+stamp(j.origin+j.tick+600);
  j.cars.forEach((c,i)=>{
    const {edge,speed,remaining,eta}=j.describe(c);
    $('eta'+i).textContent=(c.arrived!=null?'Arrivée ':'Prévue ')+stamp(j.origin+eta,true);
    $('progress'+i).style.width=(100*c.km/(c.km+remaining||1))+'%';
    $('speed'+i).textContent=Math.round(speed)+' km/h';$('left'+i).textContent=km(remaining);$('km'+i).textContent=km(c.km);
    $('street'+i).textContent=edge?(speed===0?'Arrêt · ':!started?'Départ · ':'')+edge.street+' · '+edge.direction+' · n° '+edge.id:'Arrivée en '+span(c.arrived);
  });
}
function render(reframe=false){
  controls();incidents();
  if(!j){
    $('map').getContext('2d').clearRect(0,0,$('map').width,$('map').height);
    $('clock').textContent='--:--';$('mapstatus').textContent=mode==='live'?'Flux indisponible':'Trajet indisponible';$('next').textContent='En attente';
    $('lead').textContent='—';$('stats').textContent='';$('news').textContent=failed||'Choisis un autre point.';
    for(const id of ['vehicles','history','summary'])$(id).hidden=true;
    return;
  }
  for(const id of ['vehicles','history','summary'])$(id).hidden=false;
  map.refresh(reframe);map.draw(j);stats();report();
}
function reset(){
  running=false;started=false;auto=mode==='guided';last=0;queue=[];livePaused=false;reloadNeeded=false;
  $('notice').hidden=true;$('section').value='auto';
  if(auto)baseline();
  slot=+$('departure').value;
  if(mode==='live')$('rate').value='75';
  const frame=mode==='live'?newest:data.states[slot];
  j=null;
  if(frame){
    try{j=new Journey($('from').value,$('to').value,frame)}
    catch(err){failed=err.message;note('Trajet indisponible',err.message)}
  }else failed='Démarre Chicago Trafic sur ce PC pour utiliser Kafka. Les autres modes restent disponibles.';
  if(mode!=='live')signal('Simulation locale');
  else signal(isFresh(newest)?'Kafka · connecté':'Kafka · en attente',!isFresh(newest));
  render();
}
function setMode(m){
  if(mode===m||started&&!j?.done)return;
  mode=m;focus='from';$('rate').value='60';reset();
}
function inject(closed,scripted=false){
  if(!j||j.done||j.incident||!started)return;
  const candidate=scripted?391:$('section').value==='auto'?j.suggest(closed):+$('section').value;
  if(!candidate||!j.cars.some(c=>c.route.slice(c.part>0?1:0).includes(candidate))){
    if(scripted)auto=false;
    note('Aucune voie disponible','Choisis un tronçon encore à parcourir.');incidents();return;
  }
  auto=false;
  const old=j.changes;j.disrupt(candidate,closed);
  const street=byId.get(candidate).street;
  note((closed?'Fermeture':'Ralentissement')+' sur '+street,j.changes>old?'Nouveau trajet · '+j.events[0].detail.split(' · ').slice(1).join(' · '):'Itinéraire maintenu après recalcul');
  render(true);
}
function toggle(){
  if(!j||reloadNeeded)return;
  if(j.done){reset();if(!j)return}
  if(!started&&mode==='live'&&!isFresh(newest))return;
  started=true;running=!running;last=performance.now();render();
}
const isFresh=f=>f&&Math.abs(Date.now()/1000-f.published)<24;
function accept(p){
  if(!roads.validFrame(p)||!isFresh(p)||!p.run||!p.session||!Number.isSafeInteger(p.offset)||p.topic!=='trafic-direct')throw Error('Trame Kafka absente ou trop ancienne');
  if(newest&&newest.session===p.session&&newest.run===p.run&&newest.offset>=p.offset){
    if(mode==='live'&&!reloadNeeded)signal('Kafka · connecté');
    return;
  }
  newest=p;
  if(mode!=='live')return;
  if(!started){if($('from').value!==$('to').value)reset();return}
  if(j.done||reloadNeeded)return;
  const prev=queue.at(-1)??j.frame;
  if(p.run!==prev.run||p.session!==prev.session||p.step!==prev.step+1||queue.length>=60){
    running=false;reloadNeeded=true;signal('Flux interrompu',true);
    note('Nouvelle séquence Kafka','Réinitialise pour repartir avec les dernières mesures.',1e9);render();return;
  }
  queue.push(p);
  signal('Kafka · connecté');
}
async function pull(){
  try{
    const res=await fetch('/direct',{cache:'no-store',signal:AbortSignal.timeout(3500)});
    if(!res.ok)throw Error('Flux indisponible');
    accept(await res.json());
  }catch{
    if(mode==='live'&&!reloadNeeded){signal('Kafka · en attente',true);controls()}
  }finally{setTimeout(pull,1100)}
}
// No wall-time jump after pausing, hiding the page or losing the live stream.
function progress(sec){
  if(!j||!running)return;
  const before=j.events.length,changes=j.changes,passed=j.cars.map(c=>c.passed.length).join();
  livePaused=false;
  while(sec>1e-6&&!j.done){
    const due=j.tick+600;
    if(auto&&j.t>=180-1e-6){inject(false,true);auto=false;continue}
    if(j.t>=due-1e-6){
      let frame;
      if(mode==='live'){
        frame=queue.shift();
        if(!frame){livePaused=true;break}
      }else{
        slot=(slot+1)%144;
        frame={...data.states[slot],step:j.frame.step+1};
      }
      j.receive(frame);
      continue;
    }
    const dt=Math.min(sec,due-j.t,auto?180-j.t:Infinity);
    j.advance(dt);sec-=dt;
  }
  if(j.done){
    running=false;render();note('Comparaison terminée',$('lead').textContent+' · bilan disponible sous la carte',12000);
  }else if(before!==j.events.length){
      if(j.changes!==changes&&!j.incident)note('Nouvel itinéraire',j.events[0].detail);
    render(j.changes!==changes);
  }else if(j.cars.map(c=>c.passed.length).join()!==passed&&document.activeElement!==$('section'))incidents();
}
function animate(now){
  if(!last)last=now;
  if(running&&!document.hidden)progress(Math.max(0,Math.min(.3,(now-last)/1000))*Number($('rate').value));
  last=now;
  if(j){map.draw(j);if(running&&now-refresh>120){stats();refresh=now;if(now-lastReport>1000){report();lastReport=now}}}
  if(now>noticeEnd)$('notice').hidden=true;
  requestAnimationFrame(animate);
}
let lastReport=0;
for(const n of ['guided','free','live'])$(n).onclick=()=>setMode(n);
for(const n of ['from','to','departure'])$(n).onchange=reset;
$('swap').onclick=()=>{const a=$('from').value;$('from').value=$('to').value;$('to').value=a;reset()};
$('slow').onclick=()=>inject(false);$('closeRoad').onclick=()=>inject(true);
$('clearIncident').onclick=()=>{j.clear();note('Incident levé',j.events[0].detail);render(true)};
$('start').onclick=toggle;$('restart').onclick=reset;
document.addEventListener('visibilitychange',()=>{last=performance.now()});
$('download').onclick=()=>{
  if(!j)return;
  const lines=[['Voiture','Départ','Arrivée prévue','Heure de passage','Secondes écoulées','Nœud','Tronçon parcouru','Rue','Distance cumulée en km','État']];
  for(const c of j.cars){
    let d=0;
    for(const p of c.trajectory){
      const e=byId.get(p.via);d+=e?.km??0;
      lines.push([c.name,stamp(j.origin,true),stamp(j.origin+j.eta(c),true),stamp(j.origin+p.time,true),p.time.toFixed(2),p.node,e?.id??'',e?.street??'',d.toFixed(5),p.node===j.end?'Arrivée':e?'Passage':'Départ']);
    }
  }
  const csv=lines.map(r=>r.map(s=>'"'+String(s).replaceAll('"','""')+'"').join(';')).join('\r\n');
  const a=document.createElement('a');a.download='Chicago-trajets-'+j.frame.step+'.csv';a.href=URL.createObjectURL(new Blob(['\ufeff'+csv],{type:'text/csv;charset=utf-8'}));a.click();setTimeout(()=>URL.revokeObjectURL(a.href),1500);
};
baseline();reset();requestAnimationFrame(animate);
if(network)pull();
})();

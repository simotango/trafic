(()=>{
'use strict';
const $=id=>document.getElementById(id),roads=singleVehicle(DATA),map=roadMap($('map'),DATA,roads,$);
const label=(id,value)=>{$(id).textContent=value};
const num=(v,d=2)=>v.toFixed(d).replace('.',','),km=v=>num(v)+' km',pad=n=>String(n).padStart(2,'0'),metres=m=>m>=1?num(m,1)+' km':Math.round(m*1000)+' m';
function clock(t,full=false){const s=Math.round(t)%86400;return pad(Math.floor(s/3600))+':'+pad(Math.floor(s/60)%60)+(full?':'+pad(s%60):'')}
function duration(t){const s=Math.max(0,Math.round(t));return Math.floor(s/60)+' min '+pad(s%60)+' s'}
const add=(parent,tag,text,cls='')=>{const el=document.createElement(tag);el.textContent=text;el.className=cls;parent.append(el);return el};
let j,slot=110,startNode='187',endNode='487',initial=110,running=false,last=0,returnAt=0,stamp=0;
const hosted=location.protocol==='http:'&&location.hostname==='127.0.0.1';
let live=false,newest=null,queue=[],broken=false,started=false,waiting=false;
const fresh=f=>f&&Math.abs(Date.now()/1000-f.published)<24;
function selectInputs(a,b,i){$('from').value=a;$('to').value=b;$('hour').value=i}
for(const key of DATA.core.slice().sort((a,b)=>DATA.nodes[a].name.localeCompare(DATA.nodes[b].name))){
 for(const id of ['from','to'])$(id).add(new Option(DATA.nodes[key].name+' · '+key,key));
}
for(let h=0;h<144;h++)$('hour').add(new Option(clock(h*600),h));
function roadsSelection(){
 const c=j.driver,prev=$('road').value;
 const ids=c.route.slice(c.part>1e-7?1:0);
 $('road').replaceChildren();
 for(const id of j.incident?[j.incident.id]:ids){
    const e=roads.byId.get(id);$('road').add(new Option(e.street+' · '+id+' · '+e.direction,id));
 }
 if(ids.includes(+prev)&&!j.incident)$('road').value=prev;
 const locked=!!j.incident||j.done||!ids.length||broken;
 $('road').disabled=locked;
 for(const id of ['slow','block']){$(id).disabled=locked;$(id).hidden=!!j.incident}
 $('clear').hidden=!j.incident||j.done;
 $('sim').hidden=j.done||broken;
}
function compare(){
 const r=j.timeline[0];
 const at=clock(j.origin+r.time),gap=r.cost2==null?0:r.cost2-r.cost;
 label('decision',j.done?'Bilan du trajet':r.reason+' · '+at+(live?' · Kafka '+r.offset:''));
 label('change',r.changed?'Détour par '+r.via:r.reason==='Départ'?'Trajet le plus rapide':'Trajet maintenu');
 label('origin',r.time===0?'Depuis '+DATA.nodes[j.start].name:'Depuis '+r.at+' · '+km(r.km)+' déjà parcourus');
 $('choices').replaceChildren();
 function choice(name,len,sec,cls=''){
   const el=add($('choices'),'div','','detail '+cls),group=add(el,'div','');
   add(group,'span',name);add(group,'small',km(len)+' restants');add(el,'strong',duration(sec));
 }
 choice('Par '+r.via,r.length,r.cost,'chosen');
 if(r.other.length)choice((r.changed?'Avant · ':'Par ')+r.alt,r.length2,r.cost2);
 let message=!r.other.length?'Un seul chemin disponible depuis cette position.':gap<.5?'Les deux options ont la même durée estimée.':r.changed?'Gain estimé de '+duration(gap)+' sur le trajet précédent.':'Cette option est plus rapide de '+duration(gap)+'.';
 if(r.changed&&r.untilTurn>0)message+=' Les deux trajets se séparent '+metres(r.untilTurn)+' après ce relevé.';
 label('why',message);
 label('impact',r.delay?'Sur '+r.delay.road+' (n° '+r.delay.id+'), la vitesse mesurée passe de '+num(r.delay.v0)+' à '+num(r.delay.v1)+' km/h.':r.reason==='Départ'?'La route choisie apparaît en bleu. Les pointillés indiquent l’autre option.':j.incident?'Incident sur '+roads.byId.get(j.incident.id).street+' jusqu’à '+clock(j.origin+j.incident.until)+'.':'Temps estimés depuis la même position au moment de la décision.');
 label('count',j.calcs+' recalcul'+(j.calcs!==1?'s':''));
 $('log').replaceChildren();
 for(const car of j.cars.filter(c=>c.arrived!=null).sort((a,b)=>b.arrived-a.arrived)){
  const row=add($('log'),'div','');add(row,'time',clock(j.origin+car.arrived));add(row,'b',(car.adaptive?'Bleue':'Orange')+' arrivée · '+duration(car.arrived))
 }
 for(const record of j.timeline){
    const row=add($('log'),'div','');add(row,'time',clock(j.origin+record.time));
    add(row,'b',record.reason==='Départ'?'Départ sur '+record.at:record.changed?'Détour par '+record.via:'Trajet maintenu');
    add(row,'small',record.reason+' · '+duration(record.cost)+' restantes'+(record.changed?' · gain prévu de '+duration(record.cost2-record.cost):''));
 }
 if(j.done){
    const [a,b]=j.cars;
    label('change',Math.abs(b.arrived-a.arrived)<.5?'Arrivée simultanée':(a.arrived<b.arrived?'La bleue':'L’orange')+' arrive en premier');
    label('origin','Départ à '+clock(j.origin)+' · '+DATA.nodes[j.start].name);
    $('choices').replaceChildren();
    label('why','La bleue a changé '+j.changes+' fois de trajet après '+j.calcs+' recalculs. L’orange a suivi le parcours initial.');
    label('impact','Distance parcourue par la bleue et l’orange, respectivement '+km(a.km)+' et '+km(b.km)+'.');
 }
 $('notice').hidden=!r.changed||j.done;
 label('notice',r.changed?'Nouveau trajet par '+r.via+' · gain estimé de '+duration(gap):'');
}
function paint(){
 const c=j.driver,{edge,speed,remaining,eta}=j.describe(c),dir=j.instruction();
 label('clock',clock(j.origin+j.t,true));label('dest',DATA.nodes[endNode].name);
 const infos=j.cars.map(car=>j.describe(car));
 j.cars.forEach((car,i)=>{
   const v=infos[i],arrived=car.arrived!=null;
   label('eta'+i,arrived?'Arrivée en '+duration(car.arrived):'Prévue '+clock(j.origin+v.eta,true));
   label('car'+i,arrived?km(car.km)+' parcourus':v.edge.street+' · '+Math.round(v.speed)+' km/h · '+km(v.remaining)+' restants')
 });
 const diff=infos[1].eta-infos[0].eta;
 label('winner',Math.abs(diff)<.5?(j.done?'Arrivée simultanée':'Même heure d’arrivée prévue'):(j.done?'Avance finale':'Avance prévue')+' · '+duration(Math.abs(diff))+' pour la '+(diff>0?'bleue':'orange'));
 label('now',j.done?'Deux voitures arrivées':!edge?'La bleue est arrivée':'Bleue · '+edge.street+' · '+Math.round(speed)+' km/h');
 label('turn',j.done?'Trajets terminés':dir.m>0?'Dans '+metres(dir.m):dir.label);label('street',dir.m>0?'Bleue · '+dir.label:DATA.nodes[c.arrived!=null?j.end:c.node].name);label('arrow',dir.arrow);
 $('csv').disabled=j.t===0;
 label('start',running?'Pause':j.done?'Rejouer':j.t>0?'Reprendre':'Démarrer');
 label('tick',j.done?'Trajet terminé':broken?'Flux interrompu · cliquer sur ↻':waiting?'Attente du relevé Kafka':'Prochain relevé à '+clock(j.origin+j.tick+600));
 $('step').disabled=j.done;$('start').disabled=broken||(live&&(!started||j.done)&&!fresh(newest));
 $('source').dataset.off=String(!!live&&(!fresh(newest)||broken));
 label('source',!live?'Trafic simulé':broken?'Flux interrompu':fresh(newest)?'Kafka · simulé':'Kafka · en attente');
 $('live').disabled=!fresh(newest)||live;$('replay').disabled=!live;
}
function reset(a=startNode,b=endNode,when=initial){
 const next=new roads.Drive(a,b,live?newest:DATA.states[when]);
 j=next;startNode=a;endNode=b;slot=initial=when;running=false;returnAt=0;started=false;broken=false;queue=[];waiting=false;
 selectInputs(a,b,when);$('form').hidden=true;label('edit','Modifier');
 label('error','');$('sim').open=false;
 $('step').hidden=live;$('rate').disabled=live;$('hour').parentElement.hidden=live;
 $('live').setAttribute('aria-pressed',String(live));$('replay').setAttribute('aria-pressed',String(!live));
 compare();roadsSelection();paint();map.set(j);
}
function advance(sec,stepping=false){
 const c=j.driver,prev=j.timeline.length,passed=c.passed.length,first=c.part===0,arrivals=j.cars.filter(car=>car.arrived!=null).length;
 const target=Math.min(j.tick+600,j.t+sec);
 j.advance(Math.max(0,target-j.t));
 if(!j.done&&j.t>=j.tick+600-1e-6){
   if(live){
     if(queue.length){j.receive(queue.shift());waiting=false}else waiting=true;
   }else{slot=(slot+1)%144;j.receive({...DATA.states[slot],step:j.frame.step+1})}
 }
 if(j.done||stepping)running=false;
 if(j.done||prev!==j.timeline.length||arrivals!==j.cars.filter(car=>car.arrived!=null).length){
   compare();roadsSelection();
   if(j.done)map.change('follow',true);
   else if(stepping||j.timeline[0].changed){map.change('options',stepping);returnAt=j.t+220}
 }else if(passed!==c.passed.length||first&&c.part>0)roadsSelection();
 if(running&&map.mode==='options'&&j.t>returnAt)map.change('follow');
 if(j.done||stepping||prev!==j.timeline.length)paint();
}
function modify(){
 started=true;compare();roadsSelection();paint();map.change('options');returnAt=j.t+220;
}
function mode(isLive){
 if(isLive&&!fresh(newest))return;
 live=isLive;$('rate').value=live?'75':'60';reset()
}
$('start').onclick=()=>{
 if(j.done)reset();
 started=true;running=!running;last=performance.now();
 if(running&&map.mode!=='manual')map.change('follow');
 paint()
};
$('step').onclick=()=>{started=true;advance(600,true);map.draw(true)};
$('reset').onclick=()=>reset();
$('two').onclick=()=>map.change('follow',true);
$('csv').onclick=()=>{
 const rows=[['Voiture','Heure','Secondes écoulées','Carrefour','Tronçon','Rue','Distance cumulée (km)']];
 j.cars.forEach((c,i)=>{
   let travelled=0;
   c.trajectory.forEach(p=>{const e=roads.byId.get(p.via);travelled+=e?.km??0;
     rows.push([i?'Orange fixe':'Bleue adaptative',clock(j.origin+p.time,true),num(p.time),p.node,p.via??'',e?.street??'',num(travelled,5)])})
 });
 const str=rows.map(r=>r.map(v=>'"'+String(v).replaceAll('"','""')+'"').join(';')).join('\r\n');
 const a=document.createElement('a');a.href=URL.createObjectURL(new Blob(['\ufeff'+str],{type:'text/csv;charset=utf-8'}));a.download='Chicago-deux-voitures.csv';a.click();setTimeout(()=>URL.revokeObjectURL(a.href),2000);
};
$('edit').onclick=()=>{
 running=false;paint();selectInputs(startNode,endNode,initial);$('form').hidden=!$('form').hidden;
 label('edit',$('form').hidden?'Modifier':'Annuler');label('error','')
};
$('example').onclick=()=>{live=false;$('rate').value='60';reset('187','487',110)};
$('apply').onclick=()=>{try{reset($('from').value,$('to').value,+$('hour').value)}catch(e){label('error',e.message)}};
for(const id of ['block','slow'])$(id).onclick=()=>{
 if(j.disrupt(+$('road').value,id==='block'))modify()
};
$('clear').onclick=()=>{j.clear();modify()};
$('sim').ontoggle=()=>{if($('sim').open){running=false;paint();roadsSelection()}};
$('live').onclick=()=>mode(true);$('replay').onclick=()=>mode(false);
function accept(f){
 if(!roads.validFrame(f)||!fresh(f)||f.topic!=='trafic-direct'||!f.session||!f.run||!Number.isSafeInteger(f.offset))return;
 if(newest&&newest.session===f.session&&newest.run===f.run&&newest.offset>=f.offset)return;
 newest=f;
 if(!live||j.done||broken)return;
 if(!started){
   if($('form').hidden&&!$('sim').open)reset();
   else{j=new roads.Drive(startNode,endNode,newest);compare();roadsSelection();map.set(j)}
   return
 }
 const prev=queue.at(-1)??j.frame;
 if(f.session!==prev.session||f.run!==prev.run||f.step!==prev.step+1||queue.length>=60){
   running=false;broken=true;roadsSelection();$('notice').hidden=false;
   label('notice','Séquence Kafka interrompue. Repartir avec ↻ ou choisir Rejeu.');return;
 }
 queue.push(f)
}
async function poll(){
 try{
  const r=await fetch('/direct',{cache:'no-store',signal:AbortSignal.timeout(3500)});
  if(r.ok)accept(await r.json());
 }catch{}finally{paint();setTimeout(poll,1150)}
}
document.addEventListener('visibilitychange',()=>{last=performance.now()});
function loop(now){
 if(running&&!document.hidden){
   const dt=Math.max(0,Math.min(.3,(now-last)/1000))*Number($('rate').value);
   if(dt>0)advance(dt);
   if(now-stamp>=110){paint();stamp=now}
   map.draw();
 }
 last=now;requestAnimationFrame(loop);
}
reset();requestAnimationFrame(loop);
if(hosted){$('feed').hidden=false;poll()}
if(location.hash==='#rouler')$('start').click();
})();

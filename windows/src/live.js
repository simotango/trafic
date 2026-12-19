if (D.mode==='spark' && location.protocol.startsWith('http')) {
 const strip=document.createElement('div');
 strip.innerHTML='<div id="liveState" role="status">Connexion au flux Kafka simulé…</div><button id="liveControl">Suspendre le direct</button>';
 strip.style.cssText="display:flex;justify-content:space-between;align-items:center;flex-wrap:wrap;gap:8px;padding:12px 16px;background:#143942;color:#def5ed;border-radius:10px;margin:0 0 14px;font-size:14px";
 const root=document.querySelector('.grid');
 root.parentElement.insertBefore(strip,root);
 const frames=D.states.slice(),note=$('liveState'),btn=$('liveControl');
 btn.style.cssText='color:#10343c;background:#d9f8e7;border-color:#d9f8e7;font-weight:600';
 let watching=true,latest=null;
 const frozen=()=>{stop();watching=false;btn.textContent='Suivre le flux Kafka';D.states=frames.slice();$('slider').max=frames.length-1;$('slider').value=Math.min(frames.length-1,50);update()};
 const apply=()=>{
   if(!watching||!latest)return;
   if($('mode').value==='obs')$('mode').value='prediction';
   stop();
   D.states=[latest];$('slider').max=0;$('slider').value=0;update();$('ticks').style.display='none';
   $('badge').textContent+=' · Flux Kafka';
 };
 function refresh(){
  if(!latest)return;
  const age=Math.floor(Date.now()/1000-latest.published);
  note.textContent=(age>35?'Flux en attente · dernière mesure':watching?'Kafka en direct · simulation':'Suivi suspendu · dernier message')+
    ' · offset '+latest.offset+' · '+time(latest.step)+' · '+latest.speeds.length+' tronçons';
 }
 btn.onclick=()=>{if(watching)frozen();else{watching=true;btn.textContent='Suspendre le direct';apply()}refresh()};
 $('mode').addEventListener('change',()=>{if($('mode').value==='obs')frozen();else apply();refresh()});
 $('reset').addEventListener('click',()=>{frozen();refresh()});
 $('cubeNote').textContent='Cube Gold du dernier calcul Airflow. Le flux continu actualise la carte et les indicateurs instantanés.';
 async function pull(){
  try{
   const r=await fetch('/direct',{cache:'no-store',signal:AbortSignal.timeout(4000)});
   if(!r.ok)throw Error(r.status);
   const p=await r.json();
   if(p.run!==D.version||p.speeds.length!==E.length||p.prediction.length!==E.length)throw Error('version');
   if(!latest||latest.offset!==p.offset||latest.session!==p.session){latest=p;apply()}
   refresh();
  }catch{note.textContent='Flux Kafka en attente · la dernière vue reste affichée'}
  setTimeout(pull,2400);
 }
 pull();
}


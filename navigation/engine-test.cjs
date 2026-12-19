const fs=require('fs'),path=require('path'),assert=require('assert').strict;
const createRoads=require('./engine');
const data=JSON.parse(fs.readFileSync(path.join(__dirname,'../out/Chicago-Navigation.html'),'utf8').match(/const TRAFFIC_DATA=(.+);/)[1]);
const {Journey,byId}=createRoads(data);
const demo=(slot=50)=>new Journey('187','487',data.states[slot]);
const continuous=c=>assert.equal(c.passed.concat(c.route).reduce((node,id)=>{const e=byId.get(id);assert.equal(e.u,node);return e.v},'187'),'487');
let j=demo();
assert.throws(()=>new Journey('187','187',data.states[0]));
assert.throws(()=>new Journey('187','487',{step:1,speeds:[],prediction:[]}));
assert.deepEqual(j.cars[0].route,j.cars[1].route);
j.advance(180);
const start=j.cars[0],pos=[start.part,start.route[0],start.node,start.km];
assert.equal(j.suggest(false),391);j.disrupt(391);
assert.equal(j.changes,1);assert.deepEqual([start.part,start.route[0],start.node,start.km],pos);
assert(start.part>0);assert(!start.route.includes(391));assert(j.cars[1].route.includes(391));
assert.equal(j.receive(data.states[50]),false);
for(let i=0;i<8&&!j.done;i++){
 j.advance(i?600:420);j.cars.forEach(continuous);
 if(!j.done)assert(j.receive(data.states[51+i]));
}
assert(j.done);assert.deepEqual(j.cars.map(c=>Math.round(c.arrived)),[2186,3049]);
const exact=j.cars.map(c=>c.arrived);
j=demo();j.advance(180);j.disrupt(391);
for(let i=180;i<3600&&!j.done;i+=.5){
 if(i%600===0)j.receive(data.states[50+i/600]);
 j.advance(.5);
}
j.cars.forEach((c,i)=>assert(Math.abs(c.arrived-exact[i])<1e-5));
console.log('OK Scénario guidé, continuité et indépendance de la cadence d’affichage');
// Real replay frames alone, with no intervention, can change the selected route.
const evening=demo(110);
evening.advance(600);
const position=evening.cars[0].part;
assert(position>0);
assert(evening.receive(data.states[111]));
assert.equal(evening.cars[0].part,position);
assert.equal(evening.cars[0].route[0],evening.cars[1].route[0]);
assert.equal(evening.changes,1);
assert.match(evening.events[0].detail,/Ashland/);
for(let i=112;i<=115&&!evening.done;i++){
 evening.advance(600);
 if(!evening.done)assert(evening.receive(data.states[i]));
}
assert(evening.done);
evening.cars.forEach(continuous);
assert.deepEqual(evening.cars[1].passed,evening.initial);
assert.equal(evening.previousIncident,null);
assert.deepEqual(evening.cars.map(c=>Math.round(c.arrived)),[1833,2142]);
console.log('OK Départ à 18 h 20, détour par Ashland après la mesure de 18 h 30, sans incident manuel');
// Replanning on raw traffic updates alone. AB is locked, BD becomes slower, BC+CD then wins.
const base={edges:[['A','B'],['B','D'],['B','C'],['C','D']].map(([u,v],i)=>({id:i+1,u,v,base:60,km:1,street:u+v})),
 model:{weights:[1,0,0,0,0,0,0],intercept:0}};
const make=(step,speeds,prediction=speeds)=>({step,speeds,prediction});
const R=createRoads(base).Journey;
let a=new R('A','D',make(0,[60,60,60,60]));
a.advance(30);assert.equal(a.cars[0].part,.5);
assert(a.receive(make(1,[60,5,60,60])));assert.equal(a.calcs,1);
assert.deepEqual(a.cars[0].route,[1,3,4]);assert.deepEqual(a.cars[1].route,[1,2]);
assert(a.receive(make(2,[60,5,60,60])));assert.equal(a.calcs,2);assert.equal(a.changes,1);
assert.equal(a.cars[0].part,.5);a.advance(190);assert.equal(a.cars[0].arrived,180);
console.log('OK Chaque nouvelle mesure déclenche un calcul, les doublons sont ignorés, aucun retour au départ');
a=new R('A','D',make(0,[60,60,60,60]));a.advance(30);a.disrupt(1,true,120);
a.advance(90);assert(a.done);assert.equal(a.cars[0].wait,0);
a=new R('A','D',make(0,[60,60,60,60]));a.advance(15);a.disrupt(2,true,240);
a.advance(400);assert(a.done);assert.equal(a.cars[1].wait,195);assert.equal(a.cars[1].arrived,315);
assert.equal(a.cars[0].arrived,180);assert.equal(a.incident,null);
console.log('OK Fermeture, attente et réouverture sans demi-tour sur une voie engagée');
a=new R('A','D',make(0,[6,60,60,60],[6,5,60,60]));
assert.deepEqual(a.initial,[1,3,4]);assert.equal(a.eta(a.cars[0]),720);
a=new R('A','D',make(0,[3,60,60,60],[6,60,60,60]));assert.equal(a.eta(a.cars[0]),960);
console.log('OK Coûts calculés à l’heure de passage, intégration sur plusieurs créneaux');
for(let k=0;k<24;k++){
 const from=data.core[(k*17)%392],to=data.core[(k*11+101)%392];
 const s=k*5;
 const trip=new Journey(from,to,data.states[s]);
 const initial=trip.initial.slice();
 for(let i=0;i<50&&!trip.done;i++){
  if(i===0){trip.advance(45);if(!trip.done)trip.disrupt(trip.suggest(k%2===1),k%2===1)}
  trip.advance(i===0?555:600);
  if(!trip.done)trip.receive({...data.states[(s+i+1)%144],step:trip.frame.step+1});
  for(const c of trip.cars){
    let u=from;
    for(const id of c.passed.concat(c.route)){const e=byId.get(id);assert.equal(u,e.u);u=e.v}
    assert.equal(u,to);assert(Number.isFinite(trip.eta(c)));
  }
 }
 assert.deepEqual(trip.cars[1].passed,initial);assert(trip.done);
}
console.log('OK 24 trajets, dont fermetures, vitesses dégradées et itinéraires fixes inchangés');

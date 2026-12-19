'use strict';
function singleVehicle(data) {
 const graph=createRoads(data), {byId,out}=graph;
 const edge=k=>byId.get(k), remaining=(j,c,path)=>Math.max(0,j.total(path)-c.part);
 class Drive extends graph.Journey {
   constructor(a,b,first) {
     super(a,b,first);
     this.driver=this.cars[0];
     this.timeline=[];
     this.compare('Départ',null);
   }
   until(ids) {return this.eta({...this.driver,route:ids})-this.t}
   alternate() {
     // Every distinct simple alternative must omit at least one directed
     // edge from the fastest path. Never exclude a segment already entered.
     const car=this.driver;
     let best=null;
     for(const key of car.route.slice(car.part>1e-7?1:0)){
       const e=edge(key),list=out.get(e.u);
       try{
         out.set(e.u,list.filter(x=>x.id!==key));
         const r=this.nextPlan();
         if(r&&(!best||r.arrival<best.arrival))best=r;
       }finally{out.set(e.u,list)}
     }
     return best?.ids||[];
   }
   compare(reason,previous) {
     const c=this.driver;
     if(c.arrived!=null)return;
     const ids=c.route.slice(), changed=!!previous&&previous.ids.join(',')!==ids.join(',');
     const other=changed?previous.ids:this.alternate();
     const diff=other.length?ids.findIndex((k,i)=>k!==other[i]):-1;
     const cost=this.until(ids), cost2=other.length?this.until(other):null;
     const delay=previous?.speeds?previous.ids.filter(k=>!ids.includes(k)).map(k=>{
       const e=edge(k), v0=previous.speeds[e.i],v1=this.speedGrid[e.i];
       return {road:e.street,id:e.id,v0,v1,extra:e.km*(1/v1-1/v0)};
     }).filter(x=>x.extra>0).sort((a,b)=>b.extra-a.extra)[0]:null;
     const via=(path,i)=>edge(path[Math.max(0,i)])?.street;
     this.timeline.unshift({reason,time:this.t,step:this.frame.step,changed,ids,other,offset:this.frame.offset,
       passedCount:c.passed.length,km:c.km,at:edge(ids[0]).street,part:c.part,cost,cost2,via:via(ids,diff),alt:other.length?via(other,diff):'',
       length:remaining(this,c,ids),length2:other.length?remaining(this,c,other):null,delay,
       diverge:diff<0?null:edge(ids[diff]).u,
       untilTurn:diff<0?0:Math.max(0,this.total(ids.slice(0,diff))-c.part)});
   }
   original(){return {ids:this.driver.route.slice(),speeds:this.speedGrid}}
   receive(f){
     const prev=this.original();
     if(!super.receive(f))return false;
     this.compare('Trafic',prev);return true;
   }
   disrupt(id,closed=false,seconds=1800){
     const prev=this.original();
     if(!super.disrupt(id,closed,seconds))return false;
     this.compare(closed?'Fermeture':'Ralentissement',prev);return true;
   }
   clear(){
     if(!this.incident)return;
     const prev=this.original();super.clear();this.compare('Réouverture',prev)
   }
   instruction(){
     const c=this.driver;
     if(c.arrived!=null)return {arrow:'✓',label:'Destination atteinte',m:0};
     const cur=edge(c.route[0]);
     if(this.speed(cur,this.t,c.part>1e-7)===0)return {arrow:'Ⅱ',label:'Attente de la réouverture',m:0};
     let m=-c.part;
     for(let i=0;i<c.route.length;i++){
       const e=edge(c.route[i]);
       if(e.street!==cur.street){
         const last=edge(c.route[i-1]),a=data.nodes[last.u],b=data.nodes[e.u],d=data.nodes[e.v];
         const z=(b.x-a.x)*(d.y-b.y)-(b.y-a.y)*(d.x-b.x);
         return {arrow:z>0?'↰':'↱',label:(z>0?'À gauche sur ':'À droite sur ')+e.street,m}
       }
       m+=e.km;
     }
     return {arrow:'↑',label:'Continuer vers l’arrivée',m};
   }
 }
 return {...graph,Drive}
}
if(typeof module!=='undefined')module.exports=singleVehicle;


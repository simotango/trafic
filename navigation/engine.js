/* Chicago Trafic. Clocks and costs in simulated seconds. Edges are directed. */
'use strict';
function createRoads(data) {
  const edges=data.edges.map((e,i)=>({...e,i,east:+['EB','WB'].includes(e.direction)}));
  const byId=new Map(edges.map(e=>[e.id,e])),out=new Map();
  for(const e of edges) {
    if(!out.has(e.u))out.set(e.u,[]);
    out.get(e.u).push(e);
  }
  const steps=600, horizon=12, eps=1e-7;
  const peak=i=>{
    const h=(i%144)/6;
    return (Math.floor(i/144)%7>=5?.48:1)*(Math.exp(-(((h-8.25)/1.65)**2))+.94*Math.exp(-(((h-17.5)/2.05)**2)));
  };
  // The first forecast comes directly from the feed. Beyond that, recursively
  // use the same seven features and weights, never tomorrow's measured speeds.
  function forecast(frame,model) {
    const grid=[frame.speeds,frame.prediction],w=model.weights;
    for(let h=1;h<horizon;h++){
      const i=frame.step+h,p=peak(i),next=peak(i+1),we=+(Math.floor(i/144)%7>=5);
      const a=w[0]+w[4]*p, b=model.intercept+w[2]*p+w[3]*next+w[5]*we;
      grid.push(edges.map(e=>Math.max(3,Math.min(110,a*grid[h][e.i]+b+w[1]*e.base+w[6]*e.east))));
    }
    return grid;
  }
  function validFrame(f){
    return f&&Number.isSafeInteger(f.step)&&f.step>=0&&[f.speeds,f.prediction].every(a=>
      Array.isArray(a)&&a.length===edges.length&&a.every(v=>Number.isFinite(v)&&v>0&&v<=130));
  }
  class Journey{
    constructor(start,end,frame,model=data.model){
      if(!validFrame(frame))throw Error('Mesures de trafic invalides.');
      if(start===end)throw Error('Choisis deux carrefours différents.');
      this.start=start;this.end=end;this.t=0;this.tick=0;this.origin=frame.step*steps;
      this.frame=frame;this.model=model;this.grid=forecast(frame,model);this.incident=null;
      this.events=[];this.changes=0;this.calcs=0;this.updates=0;this.previousIncident=null;
      const init=this.best(start,0);
      if(!init)throw Error('Aucun chemin entre ces points.');
      this.initial=init.ids;
      this.cars=['Adaptative','Fixe'].map((name,i)=>({
        name,node:start,route:init.ids.slice(),passed:[],part:0,km:0,arrived:null,wait:0,slow:0,
        adaptive:i===0,trajectory:[{time:0,node:start}]
      }));
      this.record('Départ commun',init.ids.length+' tronçons · '+this.total(init.ids).toFixed(2).replace('.',',')+' km');
    }
    total(ids){return ids.reduce((a,k)=>a+byId.get(k).km,0)}
    get done(){return this.cars.every(c=>c.arrived!=null)}
    record(title,detail){this.events.unshift({time:this.t,title,detail})}
    get speedGrid(){return this.grid[0]}
    speed(e,at=this.t,engaged=false){
      const slot=Math.min(horizon,Math.max(0,Math.floor((at-this.tick)/steps)));
      const v=this.grid[slot][e.i],inc=this.incident;
      if(!inc||at>=inc.until||inc.id!==e.id)return v;
      if(inc.closed)return engaged?v:0;
      return Math.min(v,inc.limit);
    }
    // Integrating distance through each time band preserves FIFO at a speed change.
    arrival(e,at,left=e.km,engaged=false){
      const inc=this.incident;
      if(inc&&inc.id===e.id&&inc.closed&&!engaged&&at<inc.until)at=inc.until;
      while(left>eps){
        const slot=Math.max(0,Math.floor((at-this.tick)/steps));
        let next=slot<horizon?this.tick+(slot+1)*steps:Infinity;
        if(inc&&inc.id===e.id&&inc.until>at)next=Math.min(next,inc.until);
        const v=this.speed(e,at,engaged)/3600;
        if(v>0&&left<=(next-at)*v)return at+left/v;
        if(!isFinite(next))return Infinity;
        left-=(next-at)*v;at=next;
      }
      return at;
    }
    eta(car){
      if(car.arrived!=null)return car.arrived;
      let at=this.t;
      for(const id of car.route){
        const e=byId.get(id);
        const part=id===car.route[0]?car.part:0;
        at=this.arrival(e,at,e.km-part,part>eps);
      }
      return at;
    }
    best(start,at){
      const dist=new Map([[start,at]]),prev=new Map(),q=new Set([start]);
      while(q.size){
        let u,min=Infinity;
        for(const x of q)if(dist.get(x)<min){min=dist.get(x);u=x}
        if(u==null||u===this.end)break;
        q.delete(u);
        for(const e of out.get(u)||[]){
          const v=this.arrival(e,min);
          if(v+eps<(dist.get(e.v)??Infinity)){
            dist.set(e.v,v);prev.set(e.v,e);q.add(e.v);
          }
        }
      }
      if(!dist.has(this.end))return null;
      const ids=[];
      for(let v=this.end;v!==start;){const e=prev.get(v);ids.push(e.id);v=e.u}
      return {ids:ids.reverse(),arrival:dist.get(this.end)};
    }
    nextPlan(){
      const a=this.cars[0],locked=a.part>eps?byId.get(a.route[0]):null;
      const at=locked?this.arrival(locked,this.t,locked.km-a.part,true):this.t;
      const r=this.best(locked?locked.v:a.node,at);
      if(r&&locked)r.ids.unshift(locked.id);
      return r;
    }
    replan(reason){
      const car=this.cars[0];
      if(car.arrived!=null)return;
      this.calcs++;
      const was=this.eta(car),plan=this.nextPlan();
      if(!plan||plan.arrival+eps>=was||car.route.join(',')===plan.ids.join(','))return;
      const previous=car.route;
      const diff=plan.ids.findIndex((k,i)=>k!==previous[i]);
      car.route=plan.ids;this.changes++;
      const turn=byId.get(plan.ids[Math.max(diff,0)]);
      const saved=Math.round(was-plan.arrival);
      this.record('Itinéraire modifié',reason+' · par '+turn.street+' · gain prévu de '+Math.floor(saved/60)+' min '+saved%60+' s');
    }
    receive(frame){
      if(!validFrame(frame)||frame.step<=this.frame.step||this.done)return false;
      this.frame=frame;this.grid=forecast(frame,this.model);this.tick=this.t;this.updates++;
      const count=this.changes;
      this.replan('Trafic actualisé');
      if(count===this.changes)this.record('Trafic actualisé',this.cars[0].arrived==null?'Trajet maintenu':'Voiture fixe en route');
      return true;
    }
    // A single, shared, finite incident. Prefer an avoidable road ahead of both cars.
    suggest(closed=false){
      const c=this.cars[0];
      if(this.incident)return null;
      if(c.arrived!=null)return this.cars[1].route[this.cars[1].part>eps?1:0]??null;
      let best=-Infinity,choice=null;
      const ids=c.route.slice(c.part>eps?1:0);
      for(const id of ids){
        if(this.cars.some(x=>x.route[0]===id&&x.part>eps))continue;
        this.incident={id,closed,limit:3,until:this.t+1800};
        const alt=this.nextPlan();
        const gain=alt?this.eta(c)-alt.arrival:0;
        const score=gain+(gain>eps&&this.cars[1].route.includes(id)?3600:0);
        if(score>best){best=score;choice=id}
        this.incident=null;
      }
      return choice;
    }
    disrupt(id,closed=false,seconds=1800){
      if(!byId.has(id)||this.incident||this.done||!(seconds>0))return false;
      this.incident={id,closed,limit:3,until:this.t+seconds};
      this.previousIncident={...this.incident,at:this.t};
      this.record(closed?'Route fermée':'Ralentissement',byId.get(id).street+' · n° '+id+' · '+(closed?'accès bloqué':'3 km/h'));
      this.replan('Incident');
      return true;
    }
    clear(){
      if(!this.incident)return;
      this.record('Circulation rétablie',byId.get(this.incident.id).street);
      this.incident=null;this.replan('Réouverture');
    }
    describe(c){
      const edge=byId.get(c.route[0]);
      return {edge,speed:edge?this.speed(edge,this.t,c.part>eps):0,remaining:Math.max(0,this.total(c.route)-c.part),
        eta:this.eta(c),ratio:edge?c.part/edge.km:1};
    }
    // Split every time interval at each crossing and reopening. Never snap a
    // car back to a node and never give one car more simulated time.
    advance(seconds){
      if(!Number.isFinite(seconds)||seconds<0)throw Error('Durée invalide');
      const end=this.t+seconds;
      while(this.t<end-eps&&!this.done){
        let dt=Math.min(end,this.incident?.until??Infinity)-this.t;
        const moving=[];
        for(const c of this.cars){
          if(c.arrived!=null)continue;
          const e=byId.get(c.route[0]),v=this.speed(e,this.t,c.part>eps);
          if(v>0)dt=Math.min(dt,(e.km-c.part)*3600/v);
          moving.push({c,e,v});
        }
        if(!(dt>0))throw Error('Intervalle de simulation nul');
        this.t+=dt;
        for(const {c,e,v} of moving){
          const step=Math.min(e.km-c.part,v*dt/3600);
          if(v===0)c.wait+=dt;
          if(v<.5*e.base)c.slow+=dt;
          c.part+=step;c.km+=step;
          if(e.km-c.part<1e-9){
            c.part=0;c.node=e.v;c.passed.push(c.route.shift());
            c.trajectory.push({node:e.v,time:this.t,via:e.id});
            if(c.node===this.end){
              c.arrived=this.t;this.record(c.name+' arrivée',c.km.toFixed(2).replace('.',',')+' km parcourus');
            }
          }
        }
        if(this.incident&&this.t>=this.incident.until-eps)this.clear();
      }
    }
  }
  return {Journey,edges,byId,out,validFrame};
}
if(typeof module!=='undefined')module.exports=createRoads;

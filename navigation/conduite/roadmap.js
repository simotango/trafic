function roadMap(canvas,data,roads,$){
 const g=canvas.getContext('2d'),geo=Object.fromEntries(Object.entries(data.nodes).map(([k,n])=>[k,[(n.x+87.7)*82800,(41.9-n.y)*111100]]));
 const edge=k=>roads.byId.get(k);
 let w,h,s=0,cx=0,cy=0,mode='overview',j,heading=[],drag,anim;
 const project=([x,y])=>[(x-cx)*s+w/2,(y-cy)*s+h/2],pt=n=>project(geo[n]);
 function box(x,y,a,b,r,color){g.beginPath();g.roundRect(x,y,a,b,r);g.fillStyle=color;g.fill()}
 function line(a,color,width,dash=[]){
  g.beginPath();g.moveTo(...a[0]);for(let i=1;i<a.length;i++)g.lineTo(...a[i]);
  g.lineWidth=width;g.strokeStyle=color;g.setLineDash(dash);g.stroke();g.setLineDash([]);
 }
 function resize(){
  const scale=Math.min(window.devicePixelRatio||1,2);
  w=canvas.clientWidth;h=canvas.clientHeight;
  canvas.width=w*scale;canvas.height=h*scale;g.setTransform(scale,0,0,scale,0,0);draw(true)
 }
 function locate(c){
  const e=edge(c.route[0]??c.passed.at(-1)),a=geo[e.u],b=geo[e.v],r=c.arrived!=null?1:c.part/e.km;
  return [a[0]+(b[0]-a[0])*r,a[1]+(b[1]-a[1])*r,Math.atan2(b[1]-a[1],b[0]-a[0])]
 }
 function adjust(p,q,instant){
  if(mode==='manual')return;
  let x,y,z;
  const top=w<540?106:132,bottom=$('start').closest('.console').offsetHeight+66,usable=Math.max(80,h-top-bottom),dy=(top-bottom)*.5;
  if(mode==='follow'){
    z=Math.min(.31,Math.max(.115,usable/2380),Math.max(100,w-210)/(Math.abs(p[0]-q[0])+300),usable/(Math.abs(p[1]-q[1])+450));
    x=(p[0]+q[0])/2+14/z;y=(p[1]+q[1])/2-dy/z;
  }else{
    const c=j.driver,rr=j.timeline[0];
    const route=mode==='overview'?[...c.passed,...c.route]:c.route;
    const f=j.cars[1];
    const all=[p,q,...[...route,...f.route,...(mode==='overview'?f.passed:[]),...(j.done?[]:rr.other)].map(k=>geo[edge(k).v])];
    if(mode==='overview')all.push(geo[j.start]);
    const xs=all.map(n=>n[0]),ys=all.map(n=>n[1]),a=Math.min(...xs),b=Math.max(...xs),u=Math.min(...ys),v=Math.max(...ys);
    z=Math.min(Math.max(100,w-194)/Math.max(750,b-a),usable/Math.max(800,v-u));
    x=(a+b)/2+21/z;y=(u+v)/2-dy/z;
  }
  const f=instant||!s?1:.18;cx+=(x-cx)*f;cy+=(y-cy)*f;s+=(z-s)*f;
 }
 function base(){
  g.fillStyle='#e7ede9';g.fillRect(0,0,w,h);
  g.lineCap='round';g.lineJoin='round';g.textAlign='center';g.textBaseline='middle';
  const paths=[],seen=new Set(),used=[],priority=new Set([...j.driver.route,...j.timeline[0].other]);
  for(const e of roads.edges){
    const a=pt(e.u),b=pt(e.v);
    if(Math.min(a[0],b[0])>w+24||Math.max(a[0],b[0])<-24||Math.min(a[1],b[1])>h+24||Math.max(a[1],b[1])<-24)continue;
    const k=[e.u,e.v].sort().join('_');
    if(seen.has(k)&&!priority.has(e.id))continue;
    seen.add(k);paths.push({e,a,b});
  }
  const width=Math.max(5,Math.min(21,4+s*75));
  for(const {a,b} of paths)line([a,b],'#cbd6d0',width+2.3);
  for(const {a,b} of paths)line([a,b],'#fff',width);
  if(width>11)for(const {a,b} of paths)line([a,b],'#cbd6d0',1.4,[6,7]);
  const labels=new Set();
  for(const {e,a,b} of paths.sort((a,b)=>Number(priority.has(b.e.id))-Number(priority.has(a.e.id)))){
    if(labels.has(e.street))continue;
    const major=priority.has(e.id),vert=Math.abs(b[1]-a[1])>Math.abs(b[0]-a[0]),gap=(major?16:6)+width*.35;
    const x=(a[0]+b[0])*.5-(vert?gap:0),y=(a[1]+b[1])*.5-(vert?0:gap);
    if(major&&!vert&&Math.abs(a[0]-b[0])<e.street.length*7+12)continue;
    const l=e.street.length*(major?7:6)+8,dx=vert?15:l,dy=vert?l:15;
    if(x<dx/2||x>w-dx/2||y<dy/2||y>h-dy/2||x>w-78&&y<205||x<310&&y<108)continue;
    if(used.some(t=>Math.abs(x-t.x)<(dx+t.dx)/2+14&&Math.abs(y-t.y)<(dy+t.dy)/2+13))continue;
    used.push({x,y,dx,dy});labels.add(e.street);
    g.save();g.translate(x,y);if(vert)g.rotate(-Math.PI/2);
    g.font=major?'bold 13px Segoe UI,sans-serif':'12px Segoe UI,sans-serif';g.strokeStyle='#e7ede9';g.lineWidth=4;g.strokeText(e.street,0,0);
    g.fillStyle=major?'#253f51':'#637879';g.fillText(e.street,0,0);g.restore()
  }
 }
 function car(xy,a,instant,i){
  if(heading[i]==null||instant)heading[i]=a;
  heading[i]+=Math.atan2(Math.sin(a-heading[i]),Math.cos(a-heading[i]))*.28;
  g.save();g.translate(...xy);g.rotate(heading[i]);if(w<540)g.scale(.79,.79);
  g.fillStyle=i?'#ff972732':'#2070ee28';g.beginPath();g.arc(0,0,32,0,7);g.fill();
  g.shadowBlur=9;g.shadowColor='#162e5099';g.shadowOffsetY=3;box(-23,-14,46,28,8,'#fff');g.shadowBlur=0;g.shadowOffsetY=0;
  box(-21,-12,42,24,7,i?'#943706':'#063979');box(-19,-11,38,22,6,i?'#ff890a':'#188bff');
  box(-15,-9,28,18,5,'#0e2c4d');box(-10,-8.5,16,17,3,i?'#ff960e':'#288eff');box(-8,-7,12,3,1,i?'#ffe2a0':'#8ed4ff');
  for(const dy of [-7,7]){box(15,dy-2.5,4,5,2,'#fffad9');box(-20,dy-2.7,3.8,5.4,1.6,'#ff5b55')}
  g.restore()
 }
 function draw(instant=false){
  if(!j||!w)return;
  const c=j.driver,f=j.cars[1],p=locate(c),q=locate(f);adjust(p,q,instant);base();
  const xy=project(p),uv=project(q),row=j.timeline[0];
  const fixedPast=[pt(j.start),...f.passed.map(k=>pt(edge(k).v)),uv];
  line(fixedPast,'#deb084',6);
  const past=[pt(j.start),...c.passed.map(k=>pt(edge(k).v)),xy];
  line(past,'white',8);line(past,'#93a4aa',5);
  if(!j.done){
    const skip=c.passed.length-row.passedCount,d=row.ids.findIndex((k,i)=>row.other[i]!==k);
    if(row.other.length&&d>=skip&&!row.changed&&c.arrived==null){
      const alt=[xy,...row.other.slice(skip).map(k=>pt(edge(k).v))];
      line(alt,'white',10);line(alt,'#6d7f94',5,[7,7])
    }
    const fixed=[uv,...f.route.map(k=>pt(edge(k).v))];
    line(fixed,'white',15);line(fixed,'#ed7d0b',12,[10,6]);
    const future=[xy,...c.route.map(k=>pt(edge(k).v))];
    line(future,'#12489c',8);line(future,'#257eff',5);
    if(row.diverge&&d>=skip){
      const [x,y]=pt(row.diverge);
      g.fillStyle='white';g.beginPath();g.arc(x,y,5,0,7);g.fill();g.lineWidth=2;g.strokeStyle='#19509a';g.stroke()
    }
    const slow=j.incident?.id??(row.changed&&d>=skip?row.delay?.id:null);
    if(slow!=null){
      const e=edge(slow),a=pt(e.u),b=pt(e.v),x=(a[0]+b[0])/2,y=(a[1]+b[1])/2;
      line([a,b],'#df563d',7,[6,5]);
      const msg=j.incident?.closed?'Fermé':Math.round(j.speed(e))+' km/h';
      g.font='bold 12px Segoe UI';const l=g.measureText(msg).width+16;
      box(x-l/2,y-32,l,24,8,'#b33724');g.fillStyle='white';g.fillText(msg,x,y-20)
    }
  }
  const [ex,ey]=pt(j.end);line([[ex,ey],[ex,ey-32]],'#102d40',3);
  box(ex,ey-34,26,18,3,'#102d40');for(let a=0;a<4;a++)for(let b=0;b<2;b++)if((a+b)%2===0)box(ex+3+a*5,ey-31+b*6,5,6,0,'white');
  // Keep two visible car bodies even when both cars share the same coordinate.
  let dx=uv[0]-xy[0],dy=uv[1]-xy[1],dist=Math.hypot(dx,dy);
  const space=w<540?46:58;
  if(dist<space){
    if(dist<.001){dx=1;dy=0}else{dx/=dist;dy/=dist}
    const offset=(space-dist)/2;
    xy[0]-=dx*offset;xy[1]-=dy*offset;uv[0]+=dx*offset;uv[1]+=dy*offset;
    line([xy,uv],'#74879a',1.5,[2,4]);
  }
  car(xy,p[2],instant,0);car(uv,q[2],instant,1)
 }
 function change(v,instant=false){
  mode=v;$('follow').setAttribute('aria-pressed',String(v==='follow'));$('all').setAttribute('aria-pressed',String(v==='overview'));
  cancelAnimationFrame(anim);let n=instant?0:29;
  function paint(){draw(instant);if(n-->0)anim=requestAnimationFrame(paint)}paint()
 }
 function zoom(f,x=w/2,y=h/2){
  const prev=s;change('manual',true);s=Math.max(.006,Math.min(.7,s*f));
  cx+=(x-w/2)*(1/prev-1/s);cy+=(y-h/2)*(1/prev-1/s);draw(true)
 }
 $('plus').onclick=()=>zoom(1.45);$('minus').onclick=()=>zoom(1/1.45);
 $('all').onclick=()=>change('overview');$('follow').onclick=()=>change('follow');
 canvas.onwheel=e=>{e.preventDefault();zoom(e.deltaY>0?.8:1.25,e.offsetX,e.offsetY)};
 canvas.onpointerdown=e=>{canvas.setPointerCapture(e.pointerId);change('manual',true);drag=[e.offsetX,e.offsetY,cx,cy]};
 canvas.onpointermove=e=>{if(!drag)return;cx=drag[2]-(e.offsetX-drag[0])/s;cy=drag[3]-(e.offsetY-drag[1])/s;draw(true)};
 canvas.onpointerup=canvas.onpointercancel=()=>drag=null;
 new ResizeObserver(resize).observe(canvas);resize();
 return {draw,change,get mode(){return mode},set(trip){j=trip;heading=[];change('overview',true)}}
}

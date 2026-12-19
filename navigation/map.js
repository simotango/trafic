function buildMap(canvas,data,roads,choose) {
  const ctx=canvas.getContext('2d'), bg=document.createElement('canvas'),pen=bg.getContext('2d');
  const coords=Object.fromEntries(Object.entries(data.nodes).map(([id,n])=>[id,[(n.x+87.7)*82800,(41.9-n.y)*111100]]));
  const palette=['#53e0ca','#ffae63'];
  let w,h,dpr,cam,fitMode=true,following=false,traffic=false,dirty=true,trip,drag=null,heads=[];
  const pt=n=>[(coords[n][0]-cam.x)*cam.s+w/2,(coords[n][1]-cam.y)*cam.s+h/2];
  const id=k=>document.getElementById(k);
  function size(){
    w=canvas.clientWidth;h=canvas.clientHeight;dpr=Math.min(devicePixelRatio||1,2);
    bg.width=canvas.width=Math.round(w*dpr);bg.height=canvas.height=Math.round(h*dpr);
    ctx.setTransform(dpr,0,0,dpr,0,0);pen.setTransform(dpr,0,0,dpr,0,0);
    if(trip&&fitMode)fit();dirty=true;
  }
  function fit(){
    if(!trip)return;
    const nodes=[trip.start,trip.end,...trip.cars.flatMap(c=>[...c.passed,...c.route].flatMap(k=>{let e=roads.byId.get(k);return [e.u,e.v]}))];
    const xs=nodes.map(n=>coords[n][0]),ys=nodes.map(n=>coords[n][1]);
    const x=Math.min(...xs),y=Math.min(...ys),dx=Math.max(...xs)-x,dy=Math.max(...ys)-y;
    const s=Math.min(Math.max(100,w-118)/Math.max(dx,750),Math.max(140,h-207)/Math.max(dy,750));
    cam={s,x:x+dx/2+9/s,y:y+dy/2-23/s};dirty=true;
  }
  function mode(f,follow=false){
    following=follow;fitMode=f;id('follow').setAttribute('aria-pressed',String(follow));
    if(f)fit();if(follow)cam.s=Math.max(.16,cam.s);dirty=true;
  }
  function zoom(n,x=w/2,y=h/2){
    if(!cam)return;
    mode(false);const prev=cam.s;cam.s=Math.min(1.7,Math.max(.007,prev*n));
    cam.x+=(x-w/2)*(1/prev-1/cam.s);cam.y+=(y-h/2)*(1/prev-1/cam.s);
  }
  function line(c,a,b,color,width,dash=[]){
    c.beginPath();c.moveTo(...a);c.lineTo(...b);c.strokeStyle=color;c.lineWidth=width;c.setLineDash(dash);c.stroke();c.setLineDash([]);
  }
  function base(){
    pen.fillStyle='#0b1724';pen.fillRect(0,0,w,h);
    pen.fillStyle='#172839';
    for(let x=((w/2-cam.x*cam.s)%26+26)%26;x<w;x+=26)for(let y=((h/2-cam.y*cam.s)%26+26)%26;y<h;y+=26)pen.fillRect(x,y,1.35,1.35);
    pen.lineCap='round';pen.lineJoin='round';
    const visible=[],taken=[],names=new Set(),priority=new Set(trip.cars.flatMap(c=>c.route));
    for(const e of roads.edges){
      const a=pt(e.u),b=pt(e.v);
      if(Math.min(a[0],b[0])>w+8||Math.max(a[0],b[0])<-8||Math.min(a[1],b[1])>h+8||Math.max(a[1],b[1])<-8)continue;
      visible.push({e,a,b});line(pen,a,b,'#172a3c',cam.s>.09?9:6);
    }
    for(const {e,a,b} of visible){
      const r=trip.speed(e)/e.base;
      const color=traffic?(r<.5?'#bf5961':r<.75?'#b89650':'#428c85'):'#34495d';
      const dx=b[0]-a[0],dy=b[1]-a[1],len=Math.hypot(dx,dy)||1;
      const t=traffic?1.35:0;
      line(pen,[a[0]-dy/len*t,a[1]+dx/len*t],[b[0]-dy/len*t,b[1]+dx/len*t],color,traffic?2.3:cam.s>.09?4:2.4);
    }
    for(const n of data.core){
      const [x,y]=pt(n);if(x<0||x>w||y<0||y>h)continue;
      pen.fillStyle='#5a6e83';pen.beginPath();pen.arc(x,y,cam.s>.1?3:1.8,0,7);pen.fill();
    }
    for(const {e,a,b} of visible.sort((a,b)=>Number(priority.has(b.e.id))-Number(priority.has(a.e.id)))){
      if(names.has(e.street))continue;
      const vertical=Math.abs(a[0]-b[0])<Math.abs(a[1]-b[1]);
      const x=(a[0]+b[0])/2+(vertical?15:0),y=(a[1]+b[1])/2-(vertical?0:12);
      const len=e.street.length*6.4+10,sw=vertical?20:len,sh=vertical?len:18;
      if(x<sw/2+5||x>w-sw/2-6||y<sh/2+16||y>h-sh/2-32||(x<260&&y<104)||(x>w-75&&y<240))continue;
      if(taken.some(([u,v,s,r])=>Math.abs(x-u)<(s+sw)/2+18&&Math.abs(y-v)<(r+sh)/2+17))continue;
      taken.push([x,y,sw,sh]);names.add(e.street);
      pen.save();pen.translate(x,y);if(vertical)pen.rotate(-Math.PI/2);
      pen.font='500 11px Segoe UI, sans-serif';pen.textAlign='center';pen.textBaseline='middle';
      pen.strokeStyle='#0b1724';pen.lineWidth=4;pen.strokeText(e.street,0,0);
      pen.fillStyle=priority.has(e.id)?'#d9e6f0':'#93a9bb';pen.fillText(e.street,0,0);pen.restore();
    }
    dirty=false;
  }
  function position(c){
    const e=roads.byId.get(c.route[0]??c.passed.at(-1));
    if(!e)return [...pt(c.node),0];
    const a=pt(e.u),b=pt(e.v),f=c.arrived!=null?1:c.part/e.km;
    return [a[0]+(b[0]-a[0])*f,a[1]+(b[1]-a[1])*f,Math.atan2(b[1]-a[1],b[0]-a[0])];
  }
  function route(c,index,passed){
    const [x,y]=position(c);
    ctx.beginPath();
    if(passed){ctx.moveTo(...pt(trip.start));for(const k of c.passed)ctx.lineTo(...pt(roads.byId.get(k).v));ctx.lineTo(x,y)}
    else {ctx.moveTo(x,y);for(const k of c.route)ctx.lineTo(...pt(roads.byId.get(k).v))}
    ctx.lineCap='round';ctx.lineJoin='round';
    if(passed){ctx.strokeStyle=index?'#aa8469':'#618f99';ctx.lineWidth=index?5:3;ctx.stroke();return}
    ctx.strokeStyle='#07121e';ctx.lineWidth=index?12:6;ctx.stroke();
    ctx.strokeStyle=palette[index];ctx.lineWidth=index?9:4;
    if(index)ctx.setLineDash([9,8]);ctx.stroke();ctx.setLineDash([]);
  }
  function round(c,x,y,w,h,r,fill){
    c.beginPath();c.roundRect(x,y,w,h,r);c.fillStyle=fill;c.fill();
  }
  function car(c,i){
    const [x,y,a]=position(c),col=palette[i];
    let dir=heads[i]??a;dir+=Math.atan2(Math.sin(a-dir),Math.cos(a-dir))*.34;heads[i]=dir;
    ctx.save();ctx.translate(x,y);ctx.rotate(dir);
    ctx.translate(0,i?10:-10);
    ctx.shadowColor='#061321';ctx.shadowBlur=5;
    round(ctx,-14,-8,28,16,5,'#0b1220');ctx.shadowBlur=0;
    round(ctx,-12.5,-6.5,25,13,4,col);
    round(ctx,-8,-5.4,15,10.8,2.4,'#152c40');
    round(ctx,-5.2,-4.7,8,9.4,1.8,col);
    round(ctx,-4,-3.7,5.8,1.8,.7,'#ffffff7a');
    for(const sign of [-1,1]){
      round(ctx,9.5,sign*3.6-1.45,2.6,2.9,.8,'#ffffe9');
      round(ctx,-12.2,sign*3.7-1.35,1.8,2.7,.5,'#c92c4d');
    }
    ctx.restore();
  }
  function marker(n,t){
    const [x,y]=pt(n);ctx.save();ctx.translate(x,y);
    line(ctx,[0,0],[0,-21],'#ebf3f8',1.4);
    round(ctx,-12,-43,24,24,t==='A'?12:6,'#ecf4fc');ctx.fillStyle='#0c2031';
    ctx.font='bold 13px Segoe UI';ctx.textAlign='center';ctx.fillText(t,0,-26);ctx.restore();
  }
  function draw(j) {
    if(!j||!w||!h)return;
    if(trip!==j){trip=j;heads=[];mode(true)}
    if(following){
      const c=j.cars[0].arrived==null?j.cars[0]:j.cars[1];
      const [x,y]=position(c);
      if(Math.abs(x-w/2)>w*.23||Math.abs(y-h/2)>h*.21){
        cam.x+=(x-w/2)*.1/cam.s;cam.y+=(y-h/2)*.1/cam.s;dirty=true;
      }
    }
    if(dirty)base();
    ctx.drawImage(bg,0,0,w,h);
    for(const pass of [true,false])for(const i of [1,0])route(j.cars[i],i,pass);
    if(j.incident){
      const e=roads.byId.get(j.incident.id),a=pt(e.u),b=pt(e.v);
      line(ctx,a,b,'#f3646a',7,[4,5]);const x=(a[0]+b[0])/2,y=(a[1]+b[1])/2;
      ctx.beginPath();ctx.arc(x,y,11,0,7);ctx.fillStyle='#e64555';ctx.fill();ctx.strokeStyle='#ffdfe1';ctx.lineWidth=1.5;ctx.stroke();
      ctx.fillStyle='#fff';ctx.textAlign='center';ctx.font='bold 15px Segoe UI';ctx.fillText(j.incident.closed?'−':'!',x,y+5);
    }
    marker(j.start,'A');marker(j.end,'B');car(j.cars[1],1);car(j.cars[0],0);
  }
  function key(){
    const labels=traffic?[['#49b4a5','Fluide'],['#d2a75d','Ralenti'],['#f2777e','Très ralenti']]:
      [[palette[0],'Adaptative'],[palette[1],'Fixe'],['#8394a0','Parcouru']];
    id('legend').innerHTML=labels.map(([c,t])=>'<span><i style="background:'+c+'"></i>'+t+'</span>').join('');
  }
  key();size();new ResizeObserver(size).observe(canvas);
  id('zin').onclick=()=>zoom(1.36);id('zout').onclick=()=>zoom(1/1.36);
  id('fit').onclick=()=>mode(true);id('follow').onclick=()=>mode(following,!following);
  id('traffic').onclick=()=>{traffic=!traffic;dirty=true;key();id('traffic').setAttribute('aria-pressed',String(traffic))};
  canvas.onwheel=e=>{if(!cam)return;e.preventDefault();zoom(e.deltaY<0?1.2:1/1.2,e.offsetX,e.offsetY)};
  canvas.onpointerdown=e=>{if(!cam)return;canvas.setPointerCapture(e.pointerId);drag=[e.offsetX,e.offsetY,cam.x,cam.y]};
  canvas.onpointermove=e=>{if(!drag)return;const dx=e.offsetX-drag[0],dy=e.offsetY-drag[1];if(Math.hypot(dx,dy)<4)return;mode(false);cam.x=drag[2]-dx/cam.s;cam.y=drag[3]-dy/cam.s};
  canvas.onpointercancel=()=>drag=null;
  canvas.onpointerup=e=>{
    if(!drag)return;
    if(Math.hypot(e.offsetX-drag[0],e.offsetY-drag[1])<5){
      let r=14,best;for(const n of data.core){const [x,y]=pt(n),d=Math.hypot(e.offsetX-x,e.offsetY-y);if(d<r){r=d;best=n}}
      if(best)choose(best);
    }
    drag=null;
  };
  canvas.onkeydown=e=>{
    if(!cam)return;
    if(['+','=','-'].includes(e.key))zoom(e.key==='-'?.8:1.25);
    if(e.key.startsWith('Arrow')){e.preventDefault();mode(false);cam.x+=((e.key==='ArrowRight')-(e.key==='ArrowLeft'))*55/cam.s;cam.y+=((e.key==='ArrowDown')-(e.key==='ArrowUp'))*55/cam.s}
  };
  return {draw,refresh(newPath=false){dirty=true;if(fitMode&&newPath)fit()}};
}

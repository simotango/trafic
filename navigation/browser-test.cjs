const {chromium}=require("playwright"),fs=require('fs'),path=require('path'),url=require('url'),{strict:assert}=require('assert');
(async()=>{
 const dest=process.env.PROOF||require('os').tmpdir();
 const browser=await chromium.launch({executablePath:process.env.CHROME||"C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe",headless:true,args:['--disable-gpu','--disk-cache-size=2000000','--disable-background-networking']});
 const errors=[];
 try{
 const p=await browser.newPage({viewport:{width:1440,height:880},acceptDownloads:true});
 p.setDefaultTimeout(5500);p.on('pageerror',e=>{console.error(e.message);errors.push(e.message)});
 const shot=async name=>p.screenshot({path:path.join(dest,name+'.png')});
 const file=path.resolve(__dirname,'../out/Chicago-Navigation.html');
 await p.goto(url.pathToFileURL(file).href);
 await p.clock.install({time:new Date('2026-01-01T10:00:00Z')});
 await p.clock.pauseAt(new Date('2026-01-01T10:00:01Z'));
 const advance=async(ms)=>{for(let i=0;i<ms;i+=250)await p.clock.fastForward(Math.min(250,ms-i))};
 await shot('ready');
 assert((await p.innerText('#lead')).includes('Même heure'));
 await p.click('#start');await advance(11500);
 await shot('during');
 console.log('after incident',await p.innerText('#stats'),await p.innerText('#lead'),await p.innerText('#clock'));
 assert((await p.innerText('#stats')).includes('1 changement'));
 await p.click('#start');const pause=await p.innerText('#clock');await advance(500);assert.equal(pause,await p.innerText('#clock'));
 await p.click('#start');await p.selectOption('#rate','120');await advance(22000);
 console.log('end',await p.innerText('#summary'),await p.innerText('#lead'));await shot('final');
 assert((await p.innerText('#lead')).includes('14 min 23 s'));
 const pending=p.waitForEvent('download');await p.click('#download');const fileOut=await pending;assert(fs.readFileSync(await fileOut.path(),'utf8').includes('Arrivée'));
 await p.click('#restart');await p.click('#free');await p.click('#swap');await p.selectOption('#departure','143');
 await p.click('#start');await advance(1000);await p.click('#closeRoad');await advance(1000);assert(await p.isVisible('#clearIncident'));await p.click('#clearIncident');
 await p.click('#follow');await p.click('#traffic');await p.click('#fit');
 await p.setViewportSize({width:390,height:850});await advance(500);await shot('mobile');assert(await p.evaluate(()=>document.documentElement.scrollWidth<=390));
 await p.setViewportSize({width:1280,height:720});await p.click('#restart');await p.click('#guided');await advance(500);await shot('small');
 await p.setViewportSize({width:1440,height:880});
 const buf=fs.readFileSync(file,'utf8'),d=JSON.parse(buf.match(/const TRAFFIC_DATA=(.+);/)[1]);
 let step=50;
 await p.route('http://127.0.0.1:8091/**',route=>{
   if(route.request().url().endsWith('/direct'))return route.fulfill({json:{...d.states[step],published:Date.parse('2026-01-01T10:00:40Z')/1000,offset:step+500,session:'s1',run:'r1',topic:'trafic-direct'}});
   return route.fulfill({contentType:'text/html',body:buf})
 });
 await p.goto('http://127.0.0.1:8091/');await advance(500);await p.click('#live');await advance(500);
 console.log('feed',await p.innerText('#signal'),await p.innerText('#next'));
 await p.click('#start');await advance(3500);step=51;await advance(5500);
 assert((await p.innerText('#next')).includes('551'));
 await advance(7500);assert((await p.innerText('#mapstatus')).includes('Attente'));
 step=52;await advance(2000);assert((await p.innerText('#next')).includes('552'));
 step=54;await advance(2000);assert(await p.isDisabled('#start'));assert((await p.innerText('#signal')).includes('interrompu'));
 assert.equal(errors.length,0);console.log('PASS browser, CSV, controls, pause, mobile, Kafka mock and interruption');
 }finally{await browser.close()}
})().catch(e=>{console.error(e);process.exit(1)})

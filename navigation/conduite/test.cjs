const {chromium}=require('playwright'),fs=require('fs'),path=require('path'),url=require('url'),assert=require('assert').strict;
(async()=>{
 const browser=await chromium.launch({executablePath:process.env.CHROME||"C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe",headless:true,args:['--disable-gpu','--disk-cache-size=2000000','--disable-background-networking']});
 try{
 const p=await browser.newPage({viewport:{width:1360,height:785}});
 const errors=[];p.on('pageerror',e=>{errors.push(String(e));console.error(e)});
 p.setDefaultTimeout(6000);
 const snap=async n=>{if(process.env.PROOF)await p.screenshot({path:path.join(process.env.PROOF,'drive-'+n+'.png')})};
 const file=path.resolve(__dirname,'../../out/Chicago-Conduite.html');
 const body=fs.readFileSync(file,'utf8'),data=JSON.parse(body.match(/const DATA=(.+);/)[1]);
 await p.goto(url.pathToFileURL(file).href);
 await snap('start');
 await p.click('#step');assert.match(await p.innerText('#change'),/Ashland/);assert.match(await p.innerText('#why'),/2 min 15 s/);
 assert.match(await p.innerText('#choices'),/23 min 05 s/);await snap('choice');
 await p.click('#step');assert.match(await p.innerText('#change'),/maintenu/);await snap('apart');
 assert.notEqual(await p.innerText('#car0'),await p.innerText('#car1'));
 await p.click('#step');await p.click('#step');assert.match(await p.innerText('#eta0'),/30 min 33 s/);
 assert.match(await p.innerText('#eta1'),/35 min 42 s/);await snap('finish');
 const dl=p.waitForEvent('download');await p.click('#csv');const csv=fs.readFileSync(await (await dl).path(),'utf8');assert(csv.includes('Orange fixe')&&csv.includes('Bleue adaptative'));
 await p.click('#reset');await p.click('#edit');await p.selectOption('#to','187');await p.click('#apply');assert.match(await p.innerText('#error'),/différents/);
 await p.click('#example');await p.click('#sim summary');await p.selectOption('#road','391');await p.click('#block');assert(await p.isVisible('#clear'));await p.click('#clear');await p.click('#sim summary');
 await p.setViewportSize({width:390,height:815});await p.click('#reset');await p.click('#step');await snap('phone');assert(await p.evaluate(()=>document.documentElement.scrollWidth<=390));
 await p.setViewportSize({width:1250,height:814});
 let i=110;
 await p.route('http://127.0.0.1:18091/**',route=>{
   if(route.request().url().endsWith('/direct'))return route.fulfill({json:{...data.states[i],published:Date.now()/1000,offset:i+600,session:'s1',run:'r1',topic:'trafic-direct'}});
   return route.fulfill({contentType:'text/html',body});
 });
 await p.goto('http://127.0.0.1:18091/');await p.click('#live');await p.click('#start');
 assert.equal(await p.inputValue('#rate'),'75');i++;await p.getByText('Détour par Ashland',{exact:true}).first().waitFor({timeout:20000});
 await p.click('#start');assert.match(await p.innerText('#decision'),/711/);
 i+=2;await p.getByText('Flux interrompu',{exact:true}).waitFor();assert(await p.isDisabled('#start'));
 await p.click('#reset');assert(await p.isEnabled('#start'));assert.deepEqual(errors,[]);
 console.log('OK two cars, new optimum, fixed ETA comparison, arrivals, incident, validation, phone, Kafka updates and gaps');
 }finally{await browser.close()}
})().catch(e=>{console.error(e);process.exit(1)})

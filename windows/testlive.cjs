const {chromium}=require('playwright'),path=require('path'),{strict:assert}=require('assert'),fs=require('fs'),url=require('url');
(async()=>{
 const browser=await chromium.launch({executablePath:'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe',headless:true});
 try{
  const p=await browser.newPage({viewport:{width:1280,height:900}});let errors=[];
  p.on('pageerror',e=>errors.push(String(e)));p.setDefaultTimeout(9000);
  await p.goto(url.pathToFileURL(path.resolve('build/payload/out/Chicago.html')).href);
  assert((await p.innerText('#origin')).includes('sans Kafka'));
  await p.waitForFunction(()=>document.getElementById('slider').value==='51');
  await p.click('#go');await p.click('#reset');await p.click('#incident');
  assert((await p.innerText('#results')).includes('53 min 04 s'));console.log('lecture autonome OK, fermeture OK');
  let i=0;
  await p.route('http://127.0.0.1:8090/**',async(route)=>{
    let file=new URL(route.request().url()).pathname;
    if(file==='/')return route.fulfill({path:'build/fixtures/web.html',contentType:'text/html'});
    if(file==='/version')return route.fulfill({body:'fixture'});
    if(file==='/direct'){
      const x=JSON.parse(fs.readFileSync('build/fixtures/packet'+Math.min(i++,2)+'.json','utf8'));x.published=Date.now()/1000;
      return route.fulfill({json:x})
    }
    return route.fulfill({status:404});
  });
  await p.goto('http://127.0.0.1:8090/');
  await p.waitForFunction(()=>document.querySelector('#liveState').textContent.includes('1201'));
  assert.equal(await p.innerText('#clock'),'08:30');await p.screenshot({path:'build/live-preview.png'});
  await p.click('#liveControl');await p.waitForFunction(()=>document.querySelector('#liveState').textContent.includes('1202'));
  assert.equal(await p.innerText('#clock'),'08:20');
  await p.click('#liveControl');assert.equal(await p.innerText('#clock'),'08:40');
  await p.selectOption('#mode','obs');await p.click('#example');assert((await p.innerText('#results')).includes('4 min 45 s'));
  assert.equal(errors.length,0);console.log('Trois trames de contrôle dans Chrome. Horloge, carte, suspension, reprise et archive OK')
 }finally{await browser.close()}
})().catch(e=>{console.log(e);process.exit(1)})


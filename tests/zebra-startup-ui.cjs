// Real vendored auth SDK, isolated browser and synthetic/empty sessions only.
const fs=require('fs'),path=require('path'),assert=require('assert');
const {chromium}=require(process.env.PLAYWRIGHT_PATH||'playwright');
(async()=>{
 const browser=await chromium.launch({headless:true,...(process.env.CHROMIUM_PATH?{executablePath:process.env.CHROMIUM_PATH,args:['--no-sandbox','--disable-dev-shm-usage']}:{} )});
 try{for(const scenario of ['normal','older-apis','blocked-assistant','blocked-script','no-submitter']){
  const page=await browser.newPage({viewport:{width:400,height:700}});page.setDefaultTimeout(8000);
  const errors=[];page.on('pageerror',e=>errors.push(e.message));
  await page.addInitScript(scenario=>{
   if(scenario==='older-apis'){
    delete window.AbortController;delete window.AbortSignal;
    Object.defineProperty(navigator,'locks',{value:undefined});
    delete Array.prototype.at;delete Object.hasOwn;delete Crypto.prototype.randomUUID;delete Element.prototype.replaceChildren;
   }
   if(scenario==='blocked-script'){
    const timeout=window.setTimeout;window.setTimeout=(fn,ms,...args)=>timeout(fn,ms===25000?250:ms,...args);
   }
  },scenario);
  await page.route('**/*',async route=>{
   const u=new URL(route.request().url());
   if(u.hostname!=='mycroclean.test')return route.abort();
   if(scenario==='blocked-assistant'&&u.pathname==='/office-assistant.js')return;
   if(scenario==='blocked-script'&&u.pathname==='/data-tools.js')return;
   const name=u.pathname==='/'?'index.html':u.pathname.slice(1),file=path.resolve(name);
   if(!file.startsWith(process.cwd()+path.sep)||!fs.existsSync(file))return route.fulfill({status:404,body:''});
   return route.fulfill({contentType:name.endsWith('.js')?'application/javascript':name.endsWith('.css')?'text/css':name.endsWith('.png')?'image/png':'text/html',body:fs.readFileSync(file)});
  });
  await page.goto('https://mycroclean.test/',{waitUntil:'commit'});
  if(scenario==='blocked-script'){
   await page.getByRole('heading',{name:'Caricamento non completato'}).waitFor();
   await page.getByRole('button',{name:'Riprova',exact:true}).waitFor();
  }else{
   await page.getByRole('heading',{name:'Accedi al gestionale'}).waitFor();
   if(scenario==='older-apis'){
    const result=await page.evaluate(()=>{const el=document.createElement('div');el.appendChild(document.createElement('p'));el.replaceChildren('ok');return {last:[1,2].at(-1),own:Object.hasOwn({x:1},'x'),uuid:crypto.randomUUID(),text:el.textContent,abort:typeof AbortController}});
    assert.equal(result.last,2);assert.equal(result.own,true);assert.match(result.uuid,/^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/);assert.equal(result.text,'ok');assert.equal(result.abort,'function');
   }
   if(scenario==='blocked-assistant')assert.notEqual(await page.evaluate(()=>document.readyState),'complete');
   if(scenario==='no-submitter'){
    await page.evaluate(async()=>{
     appSupabase.auth.signInWithPassword=async()=>({error:{message:'Invalid login credentials'}});
     document.querySelector('[name=email]').value='test@example.invalid';document.querySelector('[name=password]').value='synthetic-password';
     await standaloneAuthenticate({preventDefault(){},target:document.querySelector('#app form')});
    });
    await page.getByText('Email o password non corrette.',{exact:true}).waitFor();
    assert.equal(await page.locator('#loginButton').isEnabled(),true);
   }
  }
  assert.deepEqual(errors,[]);console.log('PASS Zebra startup:',scenario);await page.close();
 }}finally{await browser.close()}
})().catch(e=>{console.error(e);process.exit(1)});

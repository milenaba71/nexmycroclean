/* Run with jsdom installed externally, e.g. NODE_PATH=/path/to/node_modules. */
const assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path');
const {JSDOM}=require('jsdom');
const root=path.join(__dirname,'..');
const tick=()=>new Promise(resolve=>setImmediate(resolve));
async function setup({count=1,role='admin',reader}={}){
 const dom=new JSDOM('<div id="nav"></div><main id="app"></main>',{runScripts:'outside-only',url:'https://example.test/'}),w=dom.window;
 const today=new Date().toLocaleDateString('sv-SE',{timeZone:'Europe/Rome'});
 Object.assign(w,{cloudUser:{email:'fixture@example.test',role},floor:{active:false},page:'Cruscotto direzione',current:null,cloudRevision:1,prodRevision:2,prod:{tasks:[],machines:[],tickets:[]},calls:[],downloads:[],
  db:{lots:[{id:1,client:'=Formula <img src=x onerror=alert(1)>',due:today,rows:Array.from({length:count},(_,i)=>({code:'P'+i,state:'Entrato'})),events:[{code:'P0',action:'Entrata',at:today}]}]},
  $:s=>w.document.querySelector(s),clone:x=>JSON.parse(JSON.stringify(x)),userCan:()=>false,
  heading:(t,d,a='')=>'<div class="heading"><h1>'+t+'</h1><p>'+d+'</p>'+a+'</div>',lotno:l=>'L.'+l.id,
  pLoad:async()=>{},productsRead:async input=>{w.calls.push(input);return reader?reader(input,w):{revision:1,rows:input.ids.map(id=>({id}))};},
  productProcessingDepartment:()=> 'water',notify:s=>{w.notice=s;},download:(...args)=>w.downloads.push(args),
  render:()=>{w.document.querySelector('#nav').innerHTML='';w.document.querySelector('#app').innerHTML='<p>Altra pagina</p>';},
  intakeDashboard:()=>{},openLot:id=>{w.opened=id;},go:p=>{w.page=p;w.current=null;w.render();}
 });
 for(const file of ['production-core.js','supabase/functions/mycroclean-assistant/maintenance-core.js','management-dashboard-core.js','management-dashboard.js'])w.eval(fs.readFileSync(path.join(root,file),'utf8'));
 await tick();return w;
}
(async()=>{
 const w=await setup({count:1001});
 assert.deepEqual(w.calls.map(c=>c.ids.length),[1000,1],'all lot products are read beyond first page');
 assert(w.$('#managementDashboardNav'));assert(w.$('#managementFilters'));
 assert(w.$('#app').textContent.includes('Reclami clienti'));assert(w.$('#app').textContent.includes('Non disponibile'));
 assert.equal(w.$('#app img'),null,'client text is escaped');
 w.$('[data-md-export]').click();assert.equal(w.downloads.length,1);assert(w.downloads[0][0].includes('"\'=Formula'),'CSV formula is neutralized');
 w.$('[data-md-period="month"]').click();assert(w.$('[name=from]').value.endsWith('-01'));
 const form=w.$('#managementFilters');form.elements.from.value='2026-12-03';form.elements.to.value='2026-12-02';form.dispatchEvent(new w.Event('submit',{cancelable:true}));
 assert(w.$('[data-md-filter-error]').textContent.includes('date'));
 w.$('[data-md-lot]').click();assert.equal(w.opened,1);assert.equal(w.page,'Lotti');
 w.close();
 const denied=await setup({role:'operator'});assert.equal(denied.$('#managementDashboardNav'),null);assert.equal(denied.calls.length,0);denied.close();
 const failed=await setup({reader:async()=>{throw Error('Lettura non riuscita');}});assert(failed.$('[role=alert]').textContent.includes('Lettura non riuscita'));assert.equal(failed.$('.md-card'),null,'failed read must not display false zero metrics');failed.close();
 const changed=await setup({reader:async(_input,win)=>{win.prodRevision++;return {revision:1,rows:[]};}});assert(changed.$('[role=alert]').textContent.includes('cambiati'));changed.close();
 let resolve;const stale=await setup({reader:()=>new Promise(r=>{resolve=r;})});stale.go('Lotti');resolve({revision:1,rows:[]});await tick();assert.equal(stale.$('#managementFilters'),null,'late response does not overwrite another page');stale.close();
 console.log('PASS dashboard DOM: permissions, pagination, filters, escaping, CSV, lot links, read failures, revision consistency and navigation races.');
})().catch(error=>{console.error(error);process.exitCode=1;});

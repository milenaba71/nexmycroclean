// Real forms and phase renderers, with an isolated server fixture (no production writes).
const fs=require('fs'),assert=require('node:assert/strict');
const {chromium}=require(process.env.PLAYWRIGHT_PATH||'playwright');
(async()=>{const browser=await chromium.launch({headless:true,executablePath:process.env.CHROMIUM_PATH||'/tmp/zebra-chromium',args:['--no-sandbox','--disable-dev-shm-usage']});
try{const p=await browser.newPage(),errors=[];p.on('pageerror',e=>errors.push(e.message));
await p.route('**/*',r=>r.fulfill({contentType:'text/html',body:'<div id="app"></div><dialog id="modal"></dialog>'}));await p.goto('https://sewing.test/');
await p.evaluate(()=>{
Object.assign(window,{$:s=>document.querySelector(s),esc:x=>String(x??''),clone:structuredClone,heading:()=>'',badge:x=>x,productCodeLink:x=>x,productIsDiscard:()=>false,cloudDecorate(){},render(){},repairTotalsPanel:()=>'',sewingDetailsPanel:()=>'',repairMinutes:x=>x/100,repairDate:x=>x,euro3:()=>'',repairWorkDefaults(){},cloudUser:{name:'Operator',email:'operator@example.invalid',role:'operator'},allowed:true,userCan:()=>allowed,lotMutationAllowed:()=>allowed&&!lotActionBusy,lotActionBusy:false,cloudFlush:async()=>{},cloudRevision:1,current:null,page:'Riparazioni',stage:'Lavorazione',show:html=>{const m=$('#modal');m.innerHTML=html;if(!m.open)m.showModal()},notify:x=>window.notice=x,lotno:l=>'L.'+l.id,saveRepairWork(){},finishWithoutRepairCost(){},washRpc:async()=>{},repairWashRefresh:async()=>{},repairWashDecorate(){},garmentLine:r=>r.code,flagBadges:()=>'',pendingFlags:r=>['repair','relabel','verify'].filter(k=>r[k]),arg:x=>JSON.stringify(x).replaceAll('"',"'"),button:(label,action)=>`<button type="button" onclick="${action}">${label}</button>`,shell:html=>$('#app').innerHTML=html,detail:()=>{window.phaseRedraws++;$('#app').textContent='Same phase '+stage},phaseRedraws:0,F:{phase:'fold',screen:'lot'},flagLabels:{repair:'Da riparare',relabel:'Da etichettare'},floorCustomerDiscardOption:()=>'',washState:{batches:[]},calls:[]});window.floor=F;
window.db={lots:[{id:1,client:'Test',rows:[{code:'A',state:'Entrato',relabel:true,repair:false}],events:[]}],garments:[{id:'A',type:'TUTA'}],processing:[{id:'sew',name:'Cucitura',repairActive:true},{id:'label',name:'Barcode',repairActive:true}]};window.cloudBase=structuredClone(db);window.repairTypes=()=>db.processing;
window.appSupabase={rpc:async(name,p)=>{calls.push(structuredClone(p));const lot=structuredClone(db.lots[0]),item=p.p_payload.items[0],r=lot.rows[0];if(p.p_action==='request'){r[item.kind]=true;r.notes=item.notes}else{r[item.kind]=!item.complete;(r.repairWork??=[]).push({kind:item.kind,completedBy:cloudUser.name})};return {data:{lot,products:[],baseRevision:cloudRevision,revision:cloudRevision+1}}}};
});
for(const f of ['repairs.js','repair-products.js'])await p.addScriptTag({path:f});
const costs=fs.readFileSync('repair-costs.js','utf8');await p.addScriptTag({content:costs.slice(costs.indexOf('function registerRepairWork('),costs.indexOf('function repairWorkDefaults('))});
await p.evaluate(()=>window.sewingKindNames={repair:'Riparazione',relabel:'Etichettatura',verify:'Verifica'});
await p.addScriptTag({path:'repair-wash-lock.js'});await p.addScriptTag({path:'sewing-actions.js'});
const floor=fs.readFileSync('operator-view.js','utf8');await p.addScriptTag({content:floor.split('\n').find(l=>l.startsWith('function drawRepairProduct('))+'\n'+floor.split('\n').find(l=>l.startsWith('F.flags=function('))});
await p.evaluate(()=>drawRepairProduct(1,'A'));
assert.equal(await p.getByRole('button',{name:'Registra riparazione eseguita',exact:true}).count(),1);
assert.equal(await p.getByRole('button',{name:'Registra etichettatura eseguita',exact:true}).count(),1);
await p.getByRole('button',{name:'Segnala intervento da fare',exact:true}).click();
assert.equal(await p.locator('[name=kind]').inputValue(),'repair');
await p.locator('[name=notes]').fill('Cucitura manica');await p.getByRole('button',{name:'Salva segnalazione',exact:true}).click();await p.waitForFunction(()=>!document.querySelector('#modal').open);
assert.equal(await p.evaluate(()=>db.lots[0].rows[0].repair),true);assert.equal(await p.evaluate(()=>db.lots[0].rows[0].repairWork?.length||0),0);
assert.equal(await p.evaluate(()=>current),null);assert.equal(await p.evaluate(()=>page),'Riparazioni');
await p.evaluate(()=>{db.lots[0].rows[0].repair=false;calls=[];drawRepairProduct(1,'A')});
await p.getByRole('button',{name:'Registra riparazione eseguita',exact:true}).click();
assert.equal(await p.getByRole('button',{name:'Completa senza consuntivo',exact:true}).count(),0);
await p.locator('[name=type]').selectOption('sew');await p.getByRole('button',{name:'Salva intervento e completa',exact:true}).click();await p.waitForFunction(()=>!document.querySelector('#modal').open);
assert.equal(await p.evaluate(()=>db.lots[0].rows[0].relabel),true);assert.equal(await p.evaluate(()=>db.lots[0].rows[0].repairWork[0].kind),'repair');
assert.equal(await p.evaluate(()=>calls[0].p_payload.items[0].requirePending),undefined);
// Both entry/folding/exit expose direct work in their existing signals dialog and stay in phase.
for(const [phase,stage] of [['entry','Entrata'],['fold','Lavorazione'],['out','Uscita']]){
 await p.evaluate(({phase,stage})=>{current=db.lots[0];page='Lotti';F.phase=phase;F.screen='lot';window.stage=stage;F.flags('A')},{phase,stage});
 await p.locator('#modal').getByRole('button',{name:'Registra etichettatura eseguita',exact:true}).click();await p.locator('[name=type]').selectOption('label');await p.getByRole('button',{name:'Salva intervento e completa',exact:true}).click();await p.waitForFunction(()=>!document.querySelector('#modal').open);
 assert.equal(await p.evaluate(()=>F.phase),phase);assert.equal(await p.evaluate(()=>window.stage),stage);assert.match(await p.locator('#app').textContent(),/Same phase/);
}
assert.equal(await p.evaluate(()=>phaseRedraws),3);
// Office view also provides both kinds, with closed/archive/permission guards.
await p.evaluate(()=>{current=null;page='Riparazioni';repairProductDetail(1,'A')});
assert.equal(await p.getByRole('button',{name:'Registra riparazione eseguita',exact:true}).count(),1);
assert.equal(await p.getByRole('button',{name:'Registra etichettatura eseguita',exact:true}).count(),1);
for(const guard of ['permission','archived','Uscito','Dismesso','lifecycleClosed','replacedBy']){
 await p.evaluate(guard=>{const l=db.lots[0],r=l.rows[0];allowed=true;l.archived=false;r.state='Entrato';r.lifecycleClosed=false;r.replacedBy='';if(guard==='permission')allowed=false;else if(guard==='archived')l.archived=true;else if(['Uscito','Dismesso'].includes(guard))r.state=guard;else r[guard]=true;repairProductDetail(1,'A')},guard);
 assert.equal(await p.locator('button[onclick^="registerRepairWork"]').count(),0,guard);
}
await p.evaluate(()=>{allowed=true;const r=db.lots[0].rows[0];r.replacedBy='';r.state='In lavaggio';registerRepairWork(1,'A','repair')});assert.equal(await p.locator('#modal').evaluate(m=>m.open),false);assert.match(await p.evaluate(()=>notice),/In lavaggio/);
assert.deepEqual(errors,[]);console.log('PASS late work: labeling-only to repair, independent flags, office/floor actions, all three phases preserved, permission/archive/closed/wash guards');
}finally{await browser.close()}})().catch(e=>{console.error(e);process.exit(1)});

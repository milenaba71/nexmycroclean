const fs=require('fs'),assert=require('assert');const {chromium}=require(process.env.PLAYWRIGHT_PATH||'playwright');
(async()=>{const browser=await chromium.launch({headless:true,...(process.env.CHROMIUM_PATH?{executablePath:process.env.CHROMIUM_PATH,args:['--no-sandbox','--disable-dev-shm-usage']}:{} )});const page=await browser.newPage({viewport:{width:1280,height:900}});page.setDefaultTimeout(5000);const errors=[];page.on('pageerror',e=>{errors.push(e.message);console.error('UI ERROR:',e.message)});await page.route('https://mycroclean.test/**',r=>r.fulfill({contentType:'text/html',body:'<html><body><nav id="nav"></nav><div id="app"></div><dialog id="modal"></dialog></body></html>'}));await page.goto('https://mycroclean.test/');await page.addScriptTag({content:`
const $=q=>document.querySelector(q),esc=x=>String(x??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
let current=null,page='',cloudUser={role:'admin'},cloudRevision=1;let db={garments:[{id:'G1',barcode:'TAG-1',type:'Camice',size:'M',color:'Bianco',client:'Cliente',name:'Persona',dept:'Reparto',wash:0,max:80,rental:true,raw:{},history:[]}],lots:[],clientRecords:[]};
function heading(t,d,actions=''){return '<h1>'+t+'</h1><p>'+d+'</p>'+actions}function show(h){$('#modal').innerHTML=h;if(!$('#modal').open)$('#modal').showModal()}function notify(t){window.lastNotice=t}function go(p){page=p;render()}function userCan(){return true}function productBarcode(g){return g?.barcode||g?.id||''}function resolveBarcode(x){return x}function rentalUsable(){return true}function lotReady(){return true}function lotRowStatus(r){return r.state}function summary(){return 'Aperto'}function setRegisteredFlag(){}function renderLotRows(){}async function productCard(){}function render(){}function rentalCsv(rows,name){window.csv={rows,name}}async function cloudFlush(){}async function cloudRequest(){return {db}}function cloudAccept(){}
window.fixture={revision:1,assets:[],policies:[],charges:[],tags:[{code:'tag-1',display_code:'TAG-1',state:'in_use',attachment:'unknown'}],assignments:[{product_id:'G1',tag_code:'tag-1',assigned_at:null,released_at:null,source:'legacy_date_unknown',actor:'migration'}]};
const appSupabase={rpc:async(n,p)=>{window.lastCall=p;return {data:p.p_action==='quote'?{state:'incomplete'}:window.fixture,error:null}}};
function save(){}
function productSaveFingerprint(value){return JSON.stringify(value)}
productCard=async id=>show('<h2>Scheda prodotto</h2><form id="productForm"><input name="id" value="'+esc(id)+'"></form>');
window.remoteStock=[];
async function productsLoadIds(ids){
 window.stockRequest=ids;
 if(window.stockReadError)throw Error('Connessione non disponibile');
 return [...db.garments,...remoteStock].filter(g=>ids.includes(g.id));
}
async function productsRead({ids}){return {revision:fixture.revision,rows:await productsLoadIds(ids)}}
`});for(const script of ['product-code-links.js','discard.js','garment-lifecycle.js'])await page.addScriptTag({content:fs.readFileSync(script,'utf8')});await page.evaluate(async()=>{assetData=fixture;page=assetPage;render()});assert.equal(await page.locator('h1').textContent(),'Capi, tag e sostituzioni');
await page.getByRole('button',{name:'Fasce di ammortamento',exact:true}).click();await page.getByRole('button',{name:'Nuova tabella di ammortamento',exact:true}).click();assert.equal(await page.locator('#assetForm [name=name]').inputValue(),'');assert.equal(await page.locator('#assetForm [name=percent]').inputValue(),'');assert.equal(await page.locator('#assetForm [name=from]').inputValue(),'');await page.getByRole('button',{name:'Annulla',exact:true}).click();
await page.evaluate(()=>assetReplace('G1'));await page.locator('#assetForm [name=reason]').selectOption('improper_damage');await page.waitForFunction(()=>document.querySelector('#assetQuote').textContent.includes('mancano'));assert.equal(await page.locator('#assetForm [name=price]').inputValue(),'');await page.locator('#assetForm [name=tagMode]').selectOption('reuse');assert.equal(await page.locator('#assetForm [name=checked]').isChecked(),false);
assert.match(await page.locator('#assetStockInfo').innerText(),/Nessun capo compatibile in scorta.*Stato scorta/);
assert(await page.getByRole('button',{name:'Conferma',exact:true}).isDisabled());
await page.getByRole('button',{name:'Annulla',exact:true}).click();
await page.evaluate(()=>{window.stockReadError=true;return assetReplace('G1')});
await page.getByText('Caricamento della sostituzione non riuscito. Connessione non disponibile').waitFor();
await page.evaluate(()=>{window.stockReadError=false});
await page.getByRole('button',{name:'Riprova',exact:true}).click();
await page.locator('#assetStockInfo').waitFor();
await page.getByRole('button',{name:'Annulla',exact:true}).click();
await page.evaluate(()=>{
 db.catalogs={size:[{name:'L',active:true}]};
 const stock={...db.garments[0],size:'L',lifecycleState:'stock'};
 remoteStock.push({...stock,id:'S1',barcode:'SCORTA-L'},{...stock,id:'S2',barcode:'SCORTA-ALTRO',type:'Tuta'},{...stock,id:'S3',barcode:'SCORTA-IN-LOTTO'});
 fixture.assets.push(...remoteStock.map(g=>({product_id:g.id,state:'stock'})));
 db.lots.push({rows:[{code:'S3',state:'Entrato'}]});
});
await page.evaluate(()=>assetReplace('G1'));
assert.deepEqual(await page.evaluate(()=>stockRequest),['G1','S1','S2','S3']);
assert.equal(await page.locator('[name=replacementId] option').count(),2);
await page.locator('[name=reason]').selectOption('size_change');
await page.locator('[name=newSize]').selectOption('L');
assert.deepEqual(await page.locator('[name=replacementId] option').evaluateAll(options=>options.map(option=>option.value)),['','__new_replacement__','S1']);
assert.match(await page.locator('#assetStockInfo').innerText(),/1 capo compatibile in scorta/);
assert(await page.getByRole('button',{name:'Conferma',exact:true}).isDisabled());
await page.locator('[name=replacementId]').selectOption('S1');assert.equal(await page.getByRole('button',{name:'Conferma',exact:true}).isEnabled(),true);
await page.locator('[name=tag]').fill('TAG-NUOVO');await page.locator('[name=returned]').check();await page.getByRole('button',{name:'Conferma',exact:true}).click();await page.waitForFunction(()=>lastCall.p_action==='replace');assert.equal(await page.evaluate(()=>lastCall.p_payload.newSize),'L');
await page.evaluate(()=>assetReplace('G1'));await page.locator('[name=reason]').selectOption('employee_left');assert.equal(await page.locator('[name=replacementId]').isDisabled(),true);await page.locator('[name=returned]').check();await page.getByRole('button',{name:'Conferma',exact:true}).click();await page.waitForFunction(()=>lastCall.p_action==='employee_return');assert.equal(await page.evaluate(()=>lastCall.p_payload.checked),true);
await page.evaluate(()=>{fixture.tags.push({code:'free',display_code:'FREE',state:'check'});assetData=fixture;assetTab='tags';assetDraw()});await page.getByRole('button',{name:'Controlla tag',exact:true}).click();assert.equal(await page.locator('[name=checked]').isChecked(),false);await page.getByRole('button',{name:'Annulla',exact:true}).click();
await page.evaluate(()=>assetHistory('G1'));assert((await page.locator('#modal').textContent()).includes('Non documentata'));await page.getByRole('button',{name:'Chiudi',exact:true}).click();
await page.setViewportSize({width:390,height:844});await page.evaluate(()=>{assetTab='garments';assetDraw()});assert(await page.getByRole('button',{name:'Scarta / Sostituisci',exact:true}).first().isVisible());
await page.addScriptTag({content:fs.readFileSync('searchable-selects.js','utf8')});await page.evaluate(()=>assetReplace('G1'));await page.getByRole('combobox',{name:'Motivo obbligatorio',exact:true}).fill('Cambio taglia');await page.getByRole('combobox',{name:'Nuova taglia',exact:true}).fill('L');await page.getByRole('combobox',{name:/Capo sostitutivo/}).fill('SCORTA-L');await page.getByRole('option',{name:/SCORTA-L/}).click();await page.locator('[name=returned]').check();await page.locator('[name=tag]').fill('SECOND-TAG');await page.getByRole('button',{name:'Conferma',exact:true}).click();await page.waitForFunction(()=>lastCall.p_action==='replace'&&lastCall.p_payload.tag==='SECOND-TAG');
await page.evaluate(()=>{
 fixture.policies.push({id:'2026',name:'Ammortamento 2026',base:'months'});
 window.replacements=[];
 appSupabase.rpc=async (name,request)=>{
  if(request.p_action==='quote')return {data:{state:'not_chargeable'},error:null};
  if(request.p_action==='replace'){
   replacements.push(request.p_payload);
   if(replacements.length===1){fixture.revision=2;return {data:null,error:{message:'REVISION_CONFLICT'}};}
  }
  return {data:fixture,error:null};
 };
});
await page.evaluate(()=>assetReplace('G1'));
await page.getByRole('combobox',{name:'Motivo obbligatorio',exact:true}).fill('Macchia permanente');
await page.getByRole('combobox',{name:'Capo sostitutivo',exact:true}).fill('Registra un capo nuovo');
await page.getByRole('combobox',{name:'Fasce del sostituto',exact:true}).fill('Ammortamento 2026 · mesi');
await page.getByRole('combobox',{name:'Tag del sostituto',exact:true}).fill('Riusa lo stesso tag TAG-1');
await page.locator('[name=checked]').check();
const confirm=page.getByRole('button',{name:'Conferma',exact:true});
await confirm.click();
const refresh=page.getByRole('button',{name:'Aggiorna scheda',exact:true});
await refresh.waitFor();
assert(await confirm.isDisabled());
await refresh.click();
await page.getByText('Scheda aggiornata. Controlla le scelte e ripeti le conferme richieste.').waitFor();
assert.equal(await page.getByRole('combobox',{name:'Motivo obbligatorio',exact:true}).inputValue(),'Macchia permanente');
assert.equal(await page.getByRole('combobox',{name:'Capo sostitutivo',exact:true}).inputValue(),'Registra un capo nuovo');
assert.equal(await page.getByRole('combobox',{name:'Fasce del sostituto',exact:true}).inputValue(),'Ammortamento 2026 · mesi');
assert.equal(await page.getByRole('combobox',{name:'Tag del sostituto',exact:true}).inputValue(),'Riusa lo stesso tag TAG-1');
assert.equal(await page.locator('[name=checked]').isChecked(),false);
assert.equal(await page.evaluate(()=>replacements.length),1);
await page.locator('[name=checked]').check();
await confirm.click();
await page.waitForFunction(()=>replacements.length===2&&!document.querySelector('#modal').open);
const [previous,retry]=await page.evaluate(()=>replacements);
assert.equal(previous.revision,1);
assert.equal(retry.revision,2);
assert.equal(retry.priceCents,null);
assert.equal(retry.replacementId,null);
assert.equal(retry.tagMode,'reuse');
assert.equal(retry.checked,true);
assert.notEqual(previous.requestId,retry.requestId);
await page.evaluate(()=>{
 page='Prodotti';
 db.garments[0].rentalContract={clientId:'C1',contractId:'CONTRATTO1'};
 const mockedRpc=appSupabase.rpc;
 window.stockChanges=[];
 appSupabase.rpc=async (name,request)=>{
  if(request.p_action==='configure'){
   stockChanges.push(request.p_payload);
   if(window.stockConflict){
    const changed=stockConflict==='product';
    window.stockConflict=null;
    if(changed)db.garments[0].rentalContract={clientId:'C1',contractId:'CONTRATTO2'};
    fixture.revision++;
    return {data:null,error:{message:'REVISION_CONFLICT'}};
   }
  }
  return mockedRpc(name,request);
 };
 return productCard('G1');
});
await page.locator('#productForm > :first-child').getByRole('button',{name:'Metti in scorta',exact:true}).click();
await page.getByText('La messa in scorta rimuove l’assegnazione di questo capo al contratto di noleggio attuale.').waitFor();
assert.equal(await page.getByRole('combobox',{name:'Stato del capo',exact:true}).inputValue(),'Scorta');
await confirm.click();
assert.equal(await page.evaluate(()=>stockChanges.length),0);
await page.locator('[name=price]').fill('45');
await page.getByRole('combobox',{name:'Tabella da congelare',exact:true}).fill('Ammortamento 2026 · mesi');
await page.evaluate(()=>{window.stockConflict='elsewhere'});
await page.locator('[name=stockChecked]').check();
await confirm.click();
await page.waitForFunction(()=>stockChanges.length===2&&!document.querySelector('#modal').open);
const [initialStock,stockRetry]=await page.evaluate(()=>stockChanges);
assert.equal(initialStock.revision,2);
assert.equal(stockRetry.revision,3);
assert.equal(stockRetry.requestId,initialStock.requestId);
assert.equal(stockRetry.state,'stock');
assert.equal(stockRetry.productId,'G1');
assert.equal(stockRetry.serviceDate,null);
assert.equal(stockRetry.priceCents,4500);
assert.equal(stockRetry.policyId,'2026');
await page.evaluate(()=>{window.stockConflict='product';return productCard('G1')});
await page.getByRole('button',{name:'Metti in scorta',exact:true}).click();
await page.locator('[name=price]').fill('45');
await page.getByRole('combobox',{name:'Tabella da congelare',exact:true}).fill('Ammortamento 2026 · mesi');
await page.locator('[name=stockChecked]').check();
await confirm.click();
await refresh.waitFor();
assert.equal(await page.evaluate(()=>stockChanges.length),3);
await refresh.click();
await page.getByText('Scheda aggiornata. Controlla i dati e conferma di nuovo.').waitFor();
assert.equal(await page.locator('[name=price]').inputValue(),'45');
assert.equal(await page.getByRole('combobox',{name:'Tabella da congelare',exact:true}).inputValue(),'Ammortamento 2026 · mesi');
assert.equal(await page.locator('[name=stockChecked]').isChecked(),false);
assert.equal(await page.evaluate(()=>stockChanges.length),3);
await page.locator('[name=stockChecked]').check();
await confirm.click();
await page.waitForFunction(()=>stockChanges.length===4&&!document.querySelector('#modal').open);
assert.equal(await page.evaluate(()=>stockChanges.at(-1).revision),4);
assert.deepEqual(errors,[]);console.log('PASS UI: compatible stock, replacement recovery, stock retry after unrelated changes and reconfirmation after product changes');await browser.close();})().catch(e=>{console.error(e);process.exit(1)});

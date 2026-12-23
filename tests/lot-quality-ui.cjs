const fs=require('fs'),assert=require('node:assert/strict');const {chromium}=require(process.env.PLAYWRIGHT_PATH);
(async()=>{const browser=await chromium.launch({headless:true,executablePath:process.env.CHROMIUM_PATH,args:['--no-sandbox','--disable-dev-shm-usage']});const page=await browser.newPage();page.setDefaultTimeout(7500);const errors=[];page.on('pageerror',e=>errors.push(e.message));
await page.setContent('<div id="app"><div class="heading"><div class="tools"></div></div></div><dialog id="modal"></dialog>');
await page.evaluate(()=>{window.$=s=>document.querySelector(s);window.current={id:1,client:'Cliente test'};window.cloudUser={name:'Test'};window.db={lots:[current],garments:[]};window.esc=s=>String(s??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));window.detail=()=>{};window.checkedProcess=async()=>{window.scanMutated=true;return null};window.stage='Uscita';window.cloudRequest=async()=>({revision:8});window.cloudAccept=()=>{window.refreshed=true};window.cloudFlush=async()=>{};window.userCan=()=>true;window.notify=()=>{};window.lotno=l=>'L.'+String(l.id).padStart(6,'0')+'-2026';window.lotDate=s=>s;window.lotDeliveryDate=s=>s;window.show=s=>{const d=$('#modal');d.innerHTML=s;if(!d.open)d.showModal()};window.q={enabled:true,revision:0,rows:[{code:'00001',state:'In lavorazione'}],eligible:['00001'],released:[],checks:[]};window.appSupabase={rpc:async(name,p)=>{window.lastRpc=p;if(p.p_action==='record'){q.released=['00001'];q.checks=[{outcome:'pass',checks:{}}]};return {data:q}}};});
const discard=fs.readFileSync('discard.js','utf8');
await page.addScriptTag({content:discard.slice(0,discard.indexOf('function lotDiscardCell'))});
await page.addScriptTag({path:'lot-quality.js'});await page.evaluate(()=>{current.rows=[{code:'00001',state:'In lavorazione'}]});assert.match(await page.evaluate(()=>checkedProcess('00001')),/non è ancora autorizzato/);assert.equal(await page.evaluate(()=>!!window.scanMutated),false);await page.getByRole('button',{name:'Controllo qualità',exact:true}).click();await page.locator('#qualityForm').waitFor();for(const k of ['clean','dry','integrity','identity','packing'])await page.locator(`[name=${k}]`).selectOption('ok');await page.locator('[name=sample_code]').selectOption('00001');await page.locator('[name=outcome]').selectOption('pass');await page.getByRole('button',{name:'Registra controllo'}).click();assert.equal(await page.evaluate(()=>lastRpc.p_action),'record');assert.equal(await page.evaluate(()=>refreshed),true);
await page.evaluate(()=>{
 if($('#modal').open)$('#modal').close();
 current.rows.push({code:'00002',state:'In lavorazione'});
 q.rows=[...current.rows];q.sample_candidates=[];
 q.samples=['a','b','c'].map(code=>({code,outcome:'pass'}));q.sample_target=3;
 q.eligible=['00001','00002'];q.released=['00002'];
 q.can_record_sample=false;q.sample_limit_reached=true;
 window.floor={active:true,screen:'lot',scanBlocked:async(_,message)=>{window.blockedReason=message}};
});
await page.evaluate(()=>{window.blockedScan=checkedProcess('00001')});
await page.getByText(/raggiunto il limite di tre campioni/).waitFor();
await page.locator('#modal').evaluate(d=>d.close());
assert.match(await page.evaluate(()=>blockedScan),/limite di tre campioni/);
assert.equal(await page.evaluate(()=>!!window.scanMutated),false,'quality-blocked product is not registered');
assert.equal(await page.evaluate(()=>checkedProcess('00002')),null);
assert.equal(await page.evaluate(()=>window.scanMutated),true,'another authorized product can still exit');
await page.evaluate(()=>{
 q.can_verify_item=true;q.individual_candidates=['00001'];q.individual_fingerprints={'00001':'individual-fingerprint'};
 const rpc=appSupabase.rpc;
 appSupabase.rpc=async(name,p)=>{
  if(p.p_action!=='verify_item')return rpc(name,p);
  window.verified=p.p;q.released.push(p.p.item_code);return {data:{released:true}};
 };
 window.individualScan=checkedProcess('00001');
});
const individualForm=page.locator('#qualityIndividualForm');
await individualForm.waitFor();
assert.equal(await individualForm.locator('[name=item_code]').inputValue(),'00001');
for(const name of ['clean','dry','integrity','identity','packing'])await individualForm.locator(`[name=${name}]`).selectOption('ok');
await individualForm.locator('[name=outcome]').selectOption('pass');
await individualForm.locator('[name=notes]').fill('Controllato dopo la riparazione');
await individualForm.getByRole('button',{name:'Registra verifica del capo'}).click();
assert.match(await page.evaluate(()=>individualScan),/verifica individuale/);
assert.equal(await page.evaluate(()=>verified.item_fingerprint),'individual-fingerprint');
assert.equal(await page.evaluate(()=>checkedProcess('00001')),null);
await page.evaluate(()=>{delete window.floor});
await page.evaluate(()=>{userCan=()=>false});await page.evaluate(()=>LotQuality.open(1));assert.equal(await page.locator('#qualityForm').count(),0);
const report=await page.evaluate(()=>LotQuality.reportHtml(window.reportFixture={lot:{id:1,client:'Cliente & prova <script>alert(1)</script>',date:'2026-10-30',colli:2,rows:Array.from({length:45},(_,i)=>({code:String(i).padStart(5,'0'),state:i<30?'Uscito':i===30?'Dismesso':'In lavorazione',processingName:'Lavaggio ad acqua',completed:true,notes:'Nota di controllo',repairWork:i===1?[{name:'Cucitura',unit:'piece',quantity:2,costMills:1250,minutesHundredths:650,completedBy:'Operatore',completedAt:'2026-10-30T10:00:00Z'}]:[]})),events:[{time:'30/10/2026 10:00',action:'Piegatura completata',actor:'Operatore',code:'00001'}]},products:Array.from({length:45},(_,i)=>({id:String(i).padStart(5,'0'),barcode:String(i).padStart(8,'0'),type:'Camice',size:'M',dept:'Reparto esempio',name:'Utilizzatore esempio'})),generated_at:'2026-10-30T12:00:00Z',generated_by:'Test',data_revision:7,enabled:true,checks:[{outcome:'pass',checked_at:'2026-10-30T11:00:00Z',actor_name:'Controllore',sample_count:10,checks:{clean:'ok',dry:'ok',integrity:'ok',identity:'ok',packing:'ok'},notes:'Controllo a campione',evidence:'Prova interna 123'}]}));
const repairs=await page.evaluate(()=>{reportFixture.lot.rows.push({code:'LABEL',state:'In lavorazione',relabel:true,verify:true},{code:'SWAP',state:'Dismesso',lifecycleClosed:true,disposition:'replace',discardReason:'size_change',replacedBy:'NEW',replacement:true});reportFixture.lot.rows[0].repairWork=[{kind:'relabel',name:'Etichetta cucita',unit:'minute',quantity:1,minutesHundredths:200}];reportFixture.lot.events.push({action:'Etichettatura completata senza consuntivo',code:'LABEL',actor:'Test'});return LotQuality.reportHtml(reportFixture,'repairs')});assert.ok(repairs.includes('Etichettatura · Etichetta cucita'));assert.ok(repairs.includes('Cambio taglia'));assert.ok(repairs.includes('Etichettatura completata senza consuntivo'));assert.ok(repairs.includes('Etichettatura · Verifica'));assert.ok(!repairs.includes('Sostituzione richiesta</td>'));assert.ok(repairs.includes('Report reparto cucito del lotto'));assert.ok(repairs.includes('Utilizzatore esempio'));assert.ok(repairs.includes('1,250 €'));assert.ok(repairs.includes('Sostituzioni e dismissioni registrate nel lotto'));assert.ok(!repairs.includes('4. Controlli qualità'));assert.ok(repairs.includes('Attività ancora aperte del reparto cucito'));assert.equal(await page.locator('#repairPdf').count(),1);
// Open reports over the original screen and verify the exit remains available on a phone.
await page.setViewportSize({width:390,height:844});
await page.addStyleTag({path:'operator-view.css'});
await page.evaluate(()=>{
 document.body.classList.add('floor-mode');
 window.open=()=>{throw Error('The report must stay in the app')};
 window.lotTypeSummary=()=>'<h2>Riepilogo per tipo di prodotto</h2>';
 window.sewingProductLabel=code=>code;
 window.LotQuality.rpc=async(action,{lot_id})=>{
  if(action!=='report'||lot_id!==1)throw Error('Richiesta report inattesa');
  return reportFixture;
 };
});
await page.addScriptTag({path:'lot-summary-print.js'});
const viewer=page.locator('#lotReportDialog');
const back=viewer.getByRole('button',{name:'Torna indietro'});
const reportBody=viewer.frameLocator('iframe');
const opener=page.locator('#qualityReport');
await opener.click();
await reportBody.getByRole('heading',{name:'Riepilogo per la fatturazione'}).waitFor();
await reportBody.locator('body').evaluate(body=>body.ownerDocument.defaultView.scrollTo(0,body.scrollHeight));
assert((await reportBody.locator('body').evaluate(body=>body.ownerDocument.defaultView.scrollY))>0);
assert((await back.boundingBox()).y<75);
await reportBody.locator('body').evaluate(body=>{const frame=body.ownerDocument.defaultView;frame.print=()=>frame.parent.reportPrintCalled=true;frame.scrollTo(0,0)});
await reportBody.getByRole('button',{name:'Stampa senza note'}).click();
assert(await page.evaluate(()=>window.reportPrintCalled));
await back.click();await viewer.waitFor({state:'detached'});
assert(await page.locator('#modal').evaluate(d=>d.open));
assert(await opener.evaluate(b=>document.activeElement===b));
await page.locator('#modal').evaluate(d=>d.close());

await page.evaluate(()=>printLotSummary(1,false));
await reportBody.getByRole('heading',{name:/Riepilogo lotto/}).waitFor();
assert.equal(await reportBody.getByText('Report senza note',{exact:true}).count(),1);
await back.click();await viewer.waitFor({state:'detached'});
await page.locator('#repairPdf').click();
await reportBody.getByRole('heading',{name:/Report reparto cucito del lotto/}).waitFor();
await back.click();await viewer.waitFor({state:'detached'});

await page.evaluate(()=>{
 window.LotQuality.rpc=()=>new Promise(resolve=>window.finishReport=resolve);
 void printLotSummary(1);
});
await viewer.getByText('Preparazione del report…').waitFor();
await back.click();await viewer.waitFor({state:'detached'});
await page.evaluate(()=>window.finishReport(reportFixture));
assert.equal(await viewer.count(),0);
await page.evaluate(()=>{
 window.LotQuality.rpc=async()=>{throw Error('Errore di prova')};
 return printLotSummary(1);
});
await viewer.getByText(/Errore di prova/).waitFor();
await back.click();await viewer.waitFor({state:'detached'});
await page.setViewportSize({width:1280,height:850});

await page.setContent(repairs);await page.emulateMedia({media:'print'});await page.pdf({path:'/tmp/lot-repairs-test.pdf',format:'A4',printBackground:true});assert.ok(report.includes('Cucitura'));assert.ok(report.includes('14 prodotti ancora da riconsegnare'));assert.ok(!report.includes('<script>alert(1)</script>'));await page.setContent(report);await page.emulateMedia({media:'print'});await page.pdf({path:'/tmp/lot-quality-report-test.pdf',format:'A4',printBackground:true});await page.screenshot({path:'/tmp/lot-quality-report-test.png',fullPage:true});assert.deepEqual(errors,[]);await browser.close();console.log('PASS: quality form, readonly user, report escaping, amounts, partial report and multipage PDF');})().catch(e=>{console.error(e);process.exit(1)});

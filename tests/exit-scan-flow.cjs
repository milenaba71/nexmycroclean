/* DOM integration with the actual scanner queue, workflow and lookup wrappers.
   Database responses and products are synthetic; no production writes. */
const fs=require('node:fs'),assert=require('node:assert/strict');
const {JSDOM}=require('jsdom');
const workflow=fs.readFileSync('lot-workflow.js','utf8'),operator=fs.readFileSync('operator-view.js','utf8'),paging=fs.readFileSync('product-paging.js','utf8'),quality=fs.readFileSync('lot-quality.js','utf8');
const line=(s,start)=>s.split('\n').find(l=>l.startsWith(start));
(async()=>{
 const dom=new JSDOM('<div id="floorScanOutcome"></div><input id="scan"><button id="register" onclick="scanCode()">Registra codice</button><dialog id="modal"></dialog>',{runScripts:'dangerously',url:'https://test.invalid'}),w=dom.window;
 let writes=0,dirty=false,lookupFailure=false,released=true,hang=false,clock=null,acceptSave=true;
 const products=[1,2,3,4].map(i=>({id:'internal-'+i,barcode:'PRINT-'+i,name:'Operatore esempio '+i,wash:4,max:80,raw:{}}));
 const rows=products.map(g=>({code:g.id,state:'In lavorazione',completed:true,foldedAt:'2026-01-01',washed:true,washBatchId:'batch',dryState:'done'}));
 const server=JSON.parse(JSON.stringify(rows));
 const cloudUser={email:'operator@example.invalid'},copyRows=()=>JSON.parse(JSON.stringify(server));
 const F={active:true,screen:'lot',phase:'out',feedback:{tone:'done',title:'FATTO',message:'Capo precedente'},ack:0};
 Object.assign(w,{$:s=>w.document.querySelector(s),esc:v=>String(v??''),current:{id:1,rows},db:{garments:[products[0]],lots:[]},stage:'Uscita',chosenProcessing:'',scanTimer:null,scanQueue:[],scanResults:[],scanErrors:[],activeScanJob:null,scanningBatch:false,lotActionBusy:false,cloudStopped:false,lotPicks:new Set(),floor:F,F,productRemote:{pinned:[]},process:()=>{},lotWritable:()=>true,notify:()=>{},warningCheck:async()=>null,
 cloudUser,cloudRevision:1,cloudPersistPending:()=>{},cloudBase:{lots:[{id:1,rows:copyRows()}]},
 cloudRequest:async()=>({user:cloudUser,db:{lots:[{id:1,rows:copyRows()}]}}),
 cloudAccept:snapshot=>{w.cloudBase=snapshot.db;snapshot.db.lots[0].rows.forEach((row,i)=>Object.assign(rows[i],row));},
 productBarcode:g=>g?.barcode||g?.id||'',
 cloudFlush:async()=>{if(dirty){if(acceptSave){for(let i=0;i<rows.length;i++)server[i]=JSON.parse(JSON.stringify(rows[i]));writes++;}w.cloudBase={lots:[{id:1,rows:copyRows()}]};dirty=false}},log:()=>{dirty=true},productsRead:async({code},signal)=>{if(hang)return new Promise((_,reject)=>signal.addEventListener('abort',()=>reject(Error('aborted'))));if(lookupFailure)throw Error('Connessione non disponibile');if(products.some(g=>g.id===code))throw Error('TAG_NOT_IN_USE');return {rows:products.filter(g=>g.id===code||g.barcode.toLowerCase()===code.toLowerCase())}},productsHydrate:fetched=>{const m=new Map(w.db.garments.map(g=>[g.id,g]));fetched.forEach(g=>m.set(g.id,g));w.db.garments=[...m.values()]},resolveBarcode:code=>w.db.garments.find(g=>g.id===code||g.barcode.toLowerCase()===code.toLowerCase())?.id||code,
 renderScanFeedback:()=>{},redrawLotKeepingScan:()=>{},restoreEntryScanFocus:()=>{},updatePhaseProgress:()=>{},foldDiscard:()=>false,acknowledge:async()=>{},Q:{rpc:async()=>({enabled:true,eligible:server.filter(r=>r.completed&&r.state!=='Uscito').map(r=>r.code),released:released?server.map(r=>r.code):[]})},qualityScanBlocked:async(_,message)=>message,err:e=>e.message});
 w.eval(workflow.slice(workflow.indexOf('function lotRequiresFolding'),workflow.indexOf('function lotReady')));
 w.eval(workflow.slice(workflow.indexOf('const processBeforeWorkflow='),workflow.indexOf('function bindAutoScanner')));
 w.eval(line(workflow,'const exitAlreadyRecordedMessage=')+'window.exitAlreadyRecordedMessage=exitAlreadyRecordedMessage;');
 w.eval(workflow.slice(workflow.indexOf('function bindAutoScanner'),workflow.indexOf('// Restore keyboard-scanner')));
 w.eval(line(workflow,'scanCode=function'));
 w.eval(workflow.slice(workflow.indexOf('function scanReviewPrefix()'),workflow.indexOf('\nfunction renderScanFeedback()')));
 w.eval(line(operator,'function exitDisplayRows()'));
 w.eval(operator.slice(operator.indexOf('function foldCounterMarkup'),operator.indexOf('const foldDiscardMessage')));
 const discard=fs.readFileSync('discard.js','utf8');
 w.eval(discard.slice(0,discard.indexOf('function lotDiscardCell')));
 w.yes=value=>value==='SI';
 w.eval(operator.slice(operator.indexOf('function exitRegisteredMessage'),operator.indexOf('const oldEnqueue=')));
 w.eval(quality.slice(quality.indexOf('const beforeQualityScan='),quality.indexOf('const beforeRequest=')));
 w.eval(paging.slice(paging.indexOf('async function productsLookupForScan'),paging.indexOf('// Legacy aggregate')));
 w.bindAutoScanner(w.$('#scan'));
 const settled=async()=>{for(let n=0;n<100;n++){await new Promise(r=>setTimeout(r,5));if(!w.scanningBatch&&!w.scanQueue.length)return}throw Error('Queue did not settle')};
 const input=w.$('#scan'),button=w.$('#register');
 input.value='PRINT-1';button.click();assert.match(w.$('#floorScanOutcome').textContent,/REGISTRAZIONE IN CORSO/);await settled();assert.equal(server[0].state,'Uscito');assert.equal(writes,1);assert.match(w.$('#floorScanOutcome').textContent,/FATTO/);assert.match(w.$('#floorScanOutcome').textContent,/1 \/ 4/);assert.match(w.$('#floorScanOutcome').textContent,/Uscita registrata per PRINT-1/);
 input.value='PRINT-2';input.dispatchEvent(new w.KeyboardEvent('keydown',{key:'Enter',bubbles:true}));await settled();assert.equal(server[1].state,'Uscito');assert.equal(writes,2);
 input.value='print-3';input.dispatchEvent(new w.KeyboardEvent('keydown',{key:'Tab',bubbles:true}));await settled();assert.equal(server[2].state,'Uscito');assert.equal(writes,3);
 input.value='PRINT-3';button.click();await settled();assert.equal(writes,3);assert.match(w.$('#floorScanOutcome').textContent,/GIÀ USCITO/);assert.equal(w.scanReviewRecords(1).length,0);
 lookupFailure=true;input.value='PRINT-4';button.click();await settled();assert.equal(writes,3);assert.match(w.$('#floorScanOutcome').textContent,/Connessione non disponibile/);assert.doesNotMatch(w.$('#floorScanOutcome').textContent,/FATTO/);
 lookupFailure=false;released=false;input.value='PRINT-4';button.click();await settled();assert.equal(writes,3);assert.match(w.$('#floorScanOutcome').textContent,/controllo qualità/);
 released=true;hang=true;const originalTimer=w.setTimeout;w.setTimeout=(fn,ms)=>ms===20000?(clock=fn,1):originalTimer(fn,ms);w.clearTimeout=()=>{};input.value='PRINT-4';button.click();await new Promise(r=>setTimeout(r,10));clock();await settled();assert.equal(writes,3);assert.match(w.$('#floorScanOutcome').textContent,/Nessuna registrazione avviata/);
 hang=false;w.setTimeout=originalTimer;input.value='internal-4';button.click();await settled();assert.equal(writes,3);assert.match(w.$('#floorScanOutcome').textContent,/TAG_NOT_IN_USE/);
 acceptSave=false;input.value='PRINT-4';button.click();await settled();assert.equal(writes,3);assert.match(w.$('#floorScanOutcome').textContent,/3 \/ 4/);assert.match(w.$('#floorScanOutcome').textContent,/salvataggio dell’uscita è da verificare/);assert.doesNotMatch(w.$('#floorScanOutcome').textContent,/FATTO/);
 acceptSave=true;rows[3].state=server[3].state;input.value='PRINT-4';button.click();await settled();assert.equal(writes,4);assert(server.every(r=>r.state==='Uscito'));assert.match(w.$('#floorScanOutcome').textContent,/4 \/ 4/);
 // A station with an older lot must adopt an exit already saved elsewhere.
 rows[3].state='In lavorazione';w.cloudBase.lots[0].rows[3].state='In lavorazione';
 input.value='PRINT-4';button.click();await settled();assert.equal(writes,4);assert.match(w.$('#floorScanOutcome').textContent,/GIÀ USCITO.*4 \/ 4/);
 assert.equal(input.value,'');assert.equal(w.scanQueue.length,0);
 // The listed folding action must also submit the current tag, never the
 // product's historical ID, which is deliberately retired by the mock server.
 w.stage='Lavorazione';F.phase='fold';F.stopped=false;rows[0].state='In lavorazione';rows[0].completed=false;delete rows[0].foldedAt;
 Object.assign(w,{busy:()=>false,userCan:()=>true,foldRows:lot=>lot.rows.filter(r=>!r.foldedAt&&r.washed),foldScope:l=>l,cloudAccept:()=>{},washRpc:async(action,payload)=>{assert.equal(action,'fold');assert.equal(payload.code,'internal-1');assert.equal(payload.lotId,1);rows[0].completed=true;rows[0].foldedAt='now';server[0]=JSON.parse(JSON.stringify(rows[0]));writes++;return {}}});
 w.eval(operator.slice(operator.indexOf('F.foldListed=function'),operator.indexOf('const foldingStatusFlags=')));
 w.F.foldListed(1,'internal-1',{disabled:false});await settled();assert.equal(server[0].completed,true);assert.equal(server[0].foldedAt,'now');assert.equal(writes,5);assert.match(w.$('#floorScanOutcome').textContent,/PIEGATI/);
 // An incomplete no-wash garment must not claim to be ready for exit. The
 // explicit exit-row action saves folding only, using the current active tag.
 w.stage='Uscita';F.phase='out';F.foldDepartment='previous';F.stopped=false;
 Object.assign(rows[0],{state:'Entrato',completed:false,foldedAt:null,washed:false,washBatchId:null,washRequired:false,processingId:'LABEL',processingName:'Etichettare',discard:false,discardForReturn:false});
 const beforeWash=products[0].wash;let refresh=()=>{},readIds=()=>{};
 const scanRead=w.productsRead;
 Object.assign(w,{cloudUser:{email:'operator@example.invalid'},cloudRevision:1,
  cloudRequest:async()=>{refresh();return {}},productsRead:async(params,signal)=>{if(params.ids){readIds();return {rows:products.filter(g=>params.ids.includes(g.id))}}return scanRead(params,signal)},
  pendingFlags:r=>['repair','relabel','verify','replacement','rewashPending'].filter(k=>r[k]),
  lotReady:r=>['Entrato','In lavorazione'].includes(r.state)&&!r.repair&&!r.relabel&&!r.verify&&!r.rewashPending&&(!r.washBatchId||r.completed&&r.foldedAt),
  foldWithoutWash:r=>r.washRequired===false&&!r.washBatchId&&!!r.processingId&&!r.rewashPending,
  button:(label,action)=>`<button onclick='${action}'>${label}</button>`,arg:JSON.stringify});
 w.eval(operator.slice(operator.indexOf('F.productRowStatus=function'),operator.indexOf('F.showMissingProducts=function')));
 w.eval(operator.slice(operator.indexOf('F.confirmNoWashFromExit=async'),operator.indexOf('function foldListedButton(')));
 assert.equal(F.productRowStatus(rows[0]),'Da piegare');assert.match(w.noWashExitButton(rows[0]),/Conferma piegatura senza lavaggio/);
 // No writes for open interventions, revoked permission or a concurrent change.
 rows[0].relabel=true;await F.confirmNoWashFromExit('internal-1');assert.equal(writes,5);assert.equal(w.noWashExitButton(rows[0]),'');rows[0].relabel=false;
 w.userCan=()=>false;await F.confirmNoWashFromExit('internal-1');assert.equal(writes,5);w.userCan=()=>true;
 refresh=()=>{rows[0].repair=true};await F.confirmNoWashFromExit('internal-1');assert.equal(writes,5);assert.equal(F.phase,'out');assert.equal(w.lotActionBusy,false);assert.equal(input.disabled,false);rows[0].repair=false;refresh=()=>{};
 readIds=()=>{rows[0].verify=true};await F.confirmNoWashFromExit('internal-1');assert.equal(writes,5);rows[0].verify=false;readIds=()=>{};
 lookupFailure=true;await F.confirmNoWashFromExit('internal-1');assert.equal(writes,5);assert.equal(F.feedback.title,'PIEGATURA NON CONFERMATA');assert.equal(F.phase,'out');lookupFailure=false;
 // A second click and scanner input during the operation cannot create a fold job.
 const folding=F.confirmNoWashFromExit('internal-1');await F.confirmNoWashFromExit('internal-1');w.enqueueBarcode('PRINT-2');assert.equal(w.scanQueue.length,0);await folding;
 assert.equal(writes,6);assert.equal(server[0].completed,true);assert(server[0].foldedAt);assert.equal(server[0].foldedBy,'operator@example.invalid');assert.equal(server[0].state,'In lavorazione');assert.equal(products[0].wash,beforeWash);assert.equal(server[0].washed,false);
 assert.equal(F.phase,'out');assert.equal(w.stage,'Uscita');assert.equal(F.foldDepartment,'previous');assert.equal(F.feedback.title,'PIEGATURA SALVATA');assert.equal(w.noWashExitButton(rows[0]),'');assert.equal(F.productRowStatus(rows[0]),'Da uscire');
 await F.confirmNoWashFromExit('internal-1');assert.equal(writes,6);
 released=false;input.value='PRINT-1';button.click();await settled();assert.equal(writes,6);assert.equal(server[0].state,'In lavorazione');
 released=true;input.value='PRINT-1';button.click();await settled();assert.equal(writes,7);assert.equal(server[0].state,'Uscito');assert.equal(products[0].wash,beforeWash);
 console.log('PASS exit-row no-wash folding, correct status, current tag, saved operator, phase restoration, duplicate/permission/intervention/concurrency/network guards and subsequent quality-gated exit');

 // A discarded garment with an unrecorded owner needs explicit confirmation.
 Object.assign(products[0],{rental:null,client:'Cliente esempio',raw:{SCARTO:'SI'}});
 Object.assign(rows[0],{state:'Entrato',completed:false,foldedAt:null,washed:false,discard:true});
 server[0]=JSON.parse(JSON.stringify(rows[0]));
 const modal=w.$('#modal');
 Object.assign(w,{yes:value=>value==='SI',show:html=>{modal.innerHTML=html;modal.open=true},
  sewingApplyResult:data=>{Object.assign(rows[0],data.lot.rows[0]);w.cloudBase={lots:[{id:1,rows:copyRows()}]};w.cloudRevision=data.revision},
  appSupabase:{rpc:async(action,args)=>{
   assert.equal(action,'laundry_return_discard');assert.equal(args.p_code,'internal-1');assert.equal(args.p_confirm_customer,true);
   assert.equal(args.p_revision,1);writes++;
   server[0]={...server[0],state:'Uscito',discardReturnedAt:'2026-12-18T10:00:00Z'};
   return {data:{lot:{id:1,rows:copyRows()},revision:2}};
  }}});
 modal.close=()=>{modal.open=false;modal.dispatchEvent(new w.Event('close'))};
 const waitForConfirm=async()=>{for(let n=0;n<100;n++){if(modal.open)return;await new Promise(r=>setTimeout(r,5))}throw Error('Missing discard confirmation')};
 released=false;input.value='PRINT-1';button.click();await waitForConfirm();
 assert.equal(w.$('#discardConfirmSave').disabled,true);
 w.$('#discardConfirmCancel').click();await settled();assert.equal(writes,7);
 input.value='PRINT-1';button.click();await waitForConfirm();
 w.$('#discardConfirmOwnership').click();assert.equal(w.$('#discardConfirmSave').disabled,false);
 w.$('#discardConfirmSave').click();await settled();
 assert.equal(writes,8);assert.equal(server[0].completed,false);assert.equal(products[0].wash,beforeWash);
 assert.match(w.$('#floorScanOutcome').textContent,/4 \/ 4.*Restituzione come scarto registrata per PRINT-1/);
 input.value='PRINT-1';button.click();await settled();assert.equal(writes,8);
 assert.match(w.$('#floorScanOutcome').textContent,/GIÀ USCITO/);
 dom.window.close();
 console.log('PASS actual button, Enter, Tab, uncached barcodes, counts, duplicates, quality rejection, visible network failure, read timeout, retired-tag rejection, successful next scan and listed folding with a replaced tag');
})().catch(e=>{console.error(e);process.exitCode=1});

/* DOM integration with the actual scanner queue, workflow and lookup wrappers.
   Database responses and products are synthetic; no production writes. */
const fs=require('node:fs'),assert=require('node:assert/strict');
const {JSDOM}=require('jsdom');
const workflow=fs.readFileSync('lot-workflow.js','utf8'),operator=fs.readFileSync('operator-view.js','utf8'),paging=fs.readFileSync('product-paging.js','utf8'),quality=fs.readFileSync('lot-quality.js','utf8');
const line=(s,start)=>s.split('\n').find(l=>l.startsWith(start));
(async()=>{
 const dom=new JSDOM('<div id="floorScanOutcome"></div><input id="scan"><button id="register" onclick="scanCode()">Registra codice</button><dialog id="modal"></dialog>',{runScripts:'dangerously',url:'https://test.invalid'}),w=dom.window;
 let writes=0,dirty=false,lookupFailure=false,released=true,hang=false,clock=null;
 const products=[1,2,3,4].map(i=>({id:'internal-'+i,barcode:'PRINT-'+i,name:'Operatore esempio '+i,wash:81,max:80,raw:{SCARTO:'SI'}}));
 const rows=products.map(g=>({code:g.id,state:'In lavorazione',completed:true,foldedAt:'2026-01-01',washed:true,washBatchId:'batch',discard:true,discardForReturn:true,dryState:'done'}));
 const server=JSON.parse(JSON.stringify(rows));
 const F={active:true,screen:'lot',phase:'out',feedback:{tone:'done',title:'FATTO',message:'Capo precedente'},ack:0};
 Object.assign(w,{$:s=>w.document.querySelector(s),esc:v=>String(v??''),current:{id:1,rows},db:{garments:[products[0]],lots:[]},stage:'Uscita',chosenProcessing:'',scanTimer:null,scanQueue:[],scanResults:[],scanErrors:[],activeScanJob:null,scanningBatch:false,lotActionBusy:false,cloudStopped:false,lotPicks:new Set(),floor:F,F,productRemote:{pinned:[]},process:()=>{},lotWritable:()=>true,notify:()=>{},warningCheck:async()=>null,
 cloudFlush:async()=>{if(dirty){for(let i=0;i<rows.length;i++)server[i]=JSON.parse(JSON.stringify(rows[i]));writes++;dirty=false}},log:()=>{dirty=true},productsRead:async({code},signal)=>{if(hang)return new Promise((_,reject)=>signal.addEventListener('abort',()=>reject(Error('aborted'))));if(lookupFailure)throw Error('Connessione non disponibile');if(products.some(g=>g.id===code))throw Error('TAG_NOT_IN_USE');return {rows:products.filter(g=>g.id===code||g.barcode.toLowerCase()===code.toLowerCase())}},productsHydrate:fetched=>{const m=new Map(w.db.garments.map(g=>[g.id,g]));fetched.forEach(g=>m.set(g.id,g));w.db.garments=[...m.values()]},resolveBarcode:code=>w.db.garments.find(g=>g.id===code||g.barcode.toLowerCase()===code.toLowerCase())?.id||code,
 renderScanFeedback:()=>{},redrawLotKeepingScan:()=>{},restoreEntryScanFocus:()=>{},updatePhaseProgress:()=>{},foldDiscard:()=>false,acknowledge:async()=>{},Q:{rpc:async()=>({enabled:true,eligible:rows.filter(r=>r.completed).map(r=>r.code),released:released?rows.map(r=>r.code):[]})},qualityScanBlocked:async(_,message)=>message,err:e=>e.message});
 w.eval(workflow.slice(workflow.indexOf('const processBeforeWorkflow='),workflow.indexOf('function bindAutoScanner')));
 w.eval(workflow.slice(workflow.indexOf('function bindAutoScanner'),workflow.indexOf('// Restore keyboard-scanner')));
 w.eval(line(workflow,'scanCode=function'));
 w.eval(line(workflow,'async function drainBarcodeQueue'));
 w.eval(operator.slice(operator.indexOf('function foldCounterMarkup'),operator.indexOf('const foldDiscardMessage')));
 w.eval(line(operator,'const oldChecked='));
 w.eval(quality.slice(quality.indexOf('const beforeQualityScan='),quality.indexOf('const beforeRequest=')));
 w.eval(paging.slice(paging.indexOf('async function productsLookupForScan'),paging.indexOf('// Legacy aggregate')));
 w.bindAutoScanner(w.$('#scan'));
 const settled=async()=>{for(let n=0;n<100;n++){await new Promise(r=>setTimeout(r,5));if(!w.scanningBatch&&!w.scanQueue.length)return}throw Error('Queue did not settle')};
 const input=w.$('#scan'),button=w.$('#register');
 input.value='PRINT-1';button.click();assert.match(w.$('#floorScanOutcome').textContent,/REGISTRAZIONE IN CORSO/);await settled();assert.equal(server[0].state,'Uscito');assert.equal(writes,1);assert.match(w.$('#floorScanOutcome').textContent,/FATTO/);assert.match(w.$('#floorScanOutcome').textContent,/1 \/ 4/);
 input.value='PRINT-2';input.dispatchEvent(new w.KeyboardEvent('keydown',{key:'Enter',bubbles:true}));await settled();assert.equal(server[1].state,'Uscito');assert.equal(writes,2);
 input.value='print-3';input.dispatchEvent(new w.KeyboardEvent('keydown',{key:'Tab',bubbles:true}));await settled();assert.equal(server[2].state,'Uscito');assert.equal(writes,3);
 input.value='PRINT-3';button.click();await settled();assert.equal(writes,3);assert.match(w.$('#floorScanOutcome').textContent,/già uscito/);
 lookupFailure=true;input.value='PRINT-4';button.click();await settled();assert.equal(writes,3);assert.match(w.$('#floorScanOutcome').textContent,/Connessione non disponibile/);assert.doesNotMatch(w.$('#floorScanOutcome').textContent,/FATTO/);
 lookupFailure=false;released=false;input.value='PRINT-4';button.click();await settled();assert.equal(writes,3);assert.match(w.$('#floorScanOutcome').textContent,/controllo qualità/);
 released=true;hang=true;const originalTimer=w.setTimeout;w.setTimeout=(fn,ms)=>ms===20000?(clock=fn,1):originalTimer(fn,ms);w.clearTimeout=()=>{};input.value='PRINT-4';button.click();await new Promise(r=>setTimeout(r,10));clock();await settled();assert.equal(writes,3);assert.match(w.$('#floorScanOutcome').textContent,/Nessuna registrazione avviata/);
 hang=false;w.setTimeout=originalTimer;input.value='internal-4';button.click();await settled();assert.equal(writes,3);assert.match(w.$('#floorScanOutcome').textContent,/TAG_NOT_IN_USE/);input.value='PRINT-4';button.click();await settled();assert.equal(writes,4);assert(server.every(r=>r.state==='Uscito'));assert.match(w.$('#floorScanOutcome').textContent,/4 \/ 4/);
 assert.equal(input.value,'');assert.equal(w.scanQueue.length,0);
 // The listed folding action must also submit the current tag, never the
 // product's historical ID, which is deliberately retired by the mock server.
 w.stage='Lavorazione';F.phase='fold';F.stopped=false;rows[0].state='In lavorazione';rows[0].completed=false;delete rows[0].foldedAt;
 Object.assign(w,{busy:()=>false,userCan:()=>true,productBarcode:g=>g?.barcode||g?.id||'',foldRows:lot=>lot.rows.filter(r=>!r.foldedAt&&r.washed),foldScope:l=>l,cloudAccept:()=>{},washRpc:async(action,payload)=>{assert.equal(action,'fold');assert.equal(payload.code,'internal-1');assert.equal(payload.lotId,1);rows[0].completed=true;rows[0].foldedAt='now';server[0]=JSON.parse(JSON.stringify(rows[0]));writes++;return {}}});
 w.eval(operator.slice(operator.indexOf('F.foldListed=function'),operator.indexOf('const foldingStatusFlags=')));
 w.F.foldListed(1,'internal-1',{disabled:false});await settled();assert.equal(server[0].completed,true);assert.equal(server[0].foldedAt,'now');assert.equal(writes,5);assert.match(w.$('#floorScanOutcome').textContent,/PIEGATI/);
 dom.window.close();
 console.log('PASS actual button, Enter, Tab, uncached barcodes, counts, duplicates, quality rejection, visible network failure, read timeout, retired-tag rejection, successful next scan and listed folding with a replaced tag');
})().catch(e=>{console.error(e);process.exitCode=1});

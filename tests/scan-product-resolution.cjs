const fs=require('node:fs'),vm=require('node:vm'),assert=require('node:assert/strict');
const source=fs.readFileSync('product-paging.js','utf8');
const section=source.slice(source.indexOf('async function productsLookupForScan'),source.indexOf('// Legacy aggregate'));
(async()=>{
 let saved=0,seen=[],lookupError=null,quality=true;const statuses=[];
 const ctx={cloudUser:{email:'test@example.invalid'},current:{id:1,rows:[{code:'internal-1',state:'In lavorazione'}]},stage:'Uscita',db:{garments:[]},productRemote:{pinned:[]},cloudFlush:async()=>{},productsRead:async()=>{if(lookupError)throw Error(lookupError);return {rows:[{id:'internal-1',barcode:'PRINT-1'}]}},productsHydrate:rows=>ctx.db.garments=rows,resolveBarcode:code=>ctx.db.garments.find(g=>g.id===code||g.barcode===code)?.id||code,checkedProcess:async code=>{seen.push(code);if(!quality)return 'Controllo qualità richiesto';const row=ctx.current.rows.find(r=>r.code===code);if(!row)return 'Prodotto non presente nel lotto.';if(row.state==='Uscito')return 'Prodotto già uscito';row.state='Uscito';saved++;return null},window:{floor:{scanStatus:(...args)=>statuses.push(args)}},setTimeout,clearTimeout,AbortController};
 vm.createContext(ctx);vm.runInContext(section,ctx);
 assert.equal(await ctx.checkedProcess('PRINT-1'),null,'A barcode loaded by the lookup must resolve to its internal ID before saving');assert.deepEqual(seen,['internal-1']);assert.equal(saved,1);
 assert.match(await ctx.checkedProcess('PRINT-1'),/già uscito/);assert.equal(saved,1);
 ctx.current.rows[0].state='In lavorazione';quality=false;assert.match(await ctx.checkedProcess('PRINT-1'),/qualità/);assert.equal(saved,1);
 lookupError='Collegamento non disponibile';assert.match(await ctx.checkedProcess('PRINT-1'),/Collegamento/);assert.equal(statuses.at(-1)[0],'error');assert.equal(saved,1);
 lookupError=null;ctx.productsRead=async()=>{ctx.current={id:2,rows:[{code:'internal-1',state:'In lavorazione'}]};return {rows:[{id:'internal-1',barcode:'PRINT-1'}]}};
 assert.match(await ctx.checkedProcess('PRINT-1'),/Schermata cambiata/);assert.equal(saved,1);
 console.log('PASS uncached printed barcode, canonical ID, duplicate guard, quality guard, visible lookup errors and navigation race');
 const workflow=fs.readFileSync('lot-workflow.js','utf8');
 const entryProcessing=workflow.slice(workflow.indexOf('checkedProcess=async function(code)'),workflow.indexOf('function bindAutoScanner('));
 const entryAcquisition=workflow.slice(workflow.indexOf('async function acquireLotProductWithType('),workflow.indexOf('async function retryPendingLotType('));
 const garment={id:'OLD-TAG',barcode:'ACTIVE-TAG',client:'Cliente test',type:'Tuta'};
 const entryWrites=[],warningChecks=[];
 const entry={
  current:{id:3,client:'Cliente test',rows:[]},stage:'Entrata',db:{garments:[garment]},productRemote:{pinned:[]},cloudUser:{email:'test@example.invalid'},cloudRevision:7,cloudStopped:false,
  window:{},setTimeout,clearTimeout,AbortController,cloudFlush:async()=>{},
  resolveBarcode:code=>code===garment.barcode?garment.id:code,
  warningCheck:async code=>{warningChecks.push(code);return null},
  lotWritable:()=>true,$:()=>({open:false}),
  selectedProcessing:()=>({id:'relabel'}),pendingTypeFor:()=>null,cloudAccept(){},
  chooseNewLotProductType(){throw Error('Capo già esistente')},
  productsRead:async({code})=>{
   if(code!==garment.barcode)throw Error('TAG_NOT_IN_USE');
   return {revision:7,rows:[garment]};
  },
  productsHydrate:rows=>{entry.db.garments=rows},
  lotAtomicRequest:async(action,payload)=>{
   entryWrites.push({action,code:payload.code,scope:payload.response_scope});
   if(payload.code!==garment.barcode)throw Error('TAG_NOT_IN_USE');
   return {db:{garments:[garment]}};
  }
 };
 vm.createContext(entry);
 vm.runInContext(entryProcessing+'\n'+entryAcquisition+'\n'+section,entry);
 entry.activeScanJob={code:garment.id,rawCode:garment.barcode,lotId:3,phase:'Entrata'};
 assert.equal(await entry.checkedProcess(garment.id),null,'a queued scan must send the active tag to entry');
 entry.activeScanJob=null;
 entry.db.garments=[];
 assert.equal(await entry.checkedProcess(garment.barcode),null,'a direct RFID scan must send the active tag to entry');
 assert.deepEqual(entryWrites,[{action:'lot_acquire',code:garment.barcode,scope:'entry_batch_lot'},{action:'lot_acquire',code:garment.barcode,scope:undefined}]);
 assert.deepEqual(warningChecks,[garment.id,garment.id],'product warnings still use the internal identifier');
 assert.match(await entry.checkedProcess(garment.id),/TAG_NOT_IN_USE/,'a physically scanned released tag remains blocked');
 assert.equal(entryWrites.length,2);
 console.log('PASS entry saves the scanned tag, uses the internal ID for warnings and rejects released tags');
})().catch(e=>{console.error(e);process.exitCode=1});

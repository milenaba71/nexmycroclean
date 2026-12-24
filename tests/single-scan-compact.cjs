const fs = require('node:fs');
const vm = require('node:vm');
const assert = require('node:assert/strict');

const flow = fs.readFileSync('lot-workflow.js', 'utf8');
const mismatch = fs.readFileSync('lot-mismatch-alert.js', 'utf8');
const paging = fs.readFileSync('product-paging.js', 'utf8');
const row = { code:'A', state:'In lavorazione', completed:true, foldedAt:'2026-12-24T08:00:00Z' };
const garment = { id:'A', barcode:'ACTIVE-A', client:'Cliente test' };
const user = { email:'operator@test.invalid' };
const calls = [];
let mode = 'saved';
const ctx = {
 current:{id:123,client:'Cliente test',rows:[row]},stage:'Uscita',
 cloudUser:user,cloudRevision:1,db:{garments:[garment]},productRemote:{pinned:[]},
 cloudFlush:async()=>{},resolveBarcode:code=>code===garment.barcode?'A':code,
 authRpcResult:request=>request(),lotMismatchInfo:()=>null,
 productWarnings:()=>[],custodyStatus:()=> 'active',customerDiscardReturnCandidate:()=>false,
 productsRead:async()=>{calls.push('lookup');return {revision:3,rows:[garment]};},
 productsHydrate:()=>{},window:{},AbortController,setTimeout,clearTimeout,
 cloudRequest:async action=>{calls.push(action||'snapshot');return {revision:3}},
 cloudAccept:snapshot=>{ctx.cloudRevision=snapshot.revision;},
 checkedProcess:async()=>{calls.push('legacy');return null;},
 exitAlreadyRecordedMessage:'Prodotto già uscito.',
 appSupabase:{rpc:async(name,args)=>{
  calls.push(name);
  assert.equal(args.p_payload.barcode,garment.barcode);
  assert.equal(args.p_payload.expected_row,row);
  if(mode==='timeout')throw Error('Risposta persa');
  if(mode==='absent')return {error:{code:'PGRST202'}};
  if(mode==='fallback')return {data:{status:mode}};
  return {data:{status:mode,baseRevision:3,revision:4,user,
   lot:{id:123,rows:[{...row,state:'Uscito'}]},products:[garment]}};
 }},
 sewingApplyResult:data=>{calls.push('apply');ctx.current=data.lot;},
};
vm.createContext(ctx);
vm.runInContext(flow.slice(flow.indexOf('function newEntryLookupIsCurrent('),flow.indexOf('function enqueueBarcode(')),ctx);
vm.runInContext(mismatch.slice(mismatch.indexOf('const checkedBeforeLotMismatch='),mismatch.indexOf('const lotMismatchStyle')),ctx);
vm.runInContext(paging.slice(paging.indexOf('async function productsLookupForScan'),paging.indexOf('// Legacy aggregate')),ctx);

function reset(){
 calls.length=0;ctx.cloudRevision=1;
 ctx.current={id:123,client:'Cliente test',rows:[row]};
 ctx.activeScanJob={code:'A',rawCode:garment.barcode,lotId:123,phase:'Uscita'};
}
(async()=>{
 reset();
 assert.equal(await ctx.checkedProcess('A'),null);
 assert.deepEqual(calls,['lookup','laundry_scan_ready_exit','apply']);
 assert.equal(ctx.current.rows[0].state,'Uscito');
 assert.equal(ctx.cloudRevision,1,'an unrelated newer revision was not adopted');
 reset();mode='already_exited';
 assert.equal(await ctx.checkedProcess('A'),ctx.exitAlreadyRecordedMessage);
 assert.deepEqual(calls,['lookup','laundry_scan_ready_exit','apply']);
 for(const refused of ['fallback','absent']){
  reset();mode=refused;
  assert.equal(await ctx.checkedProcess('A'),null);
  assert.deepEqual(calls,['lookup','laundry_scan_ready_exit','version','snapshot','legacy']);
 }
 reset();mode='timeout';
 assert.equal(await ctx.checkedProcess('A'),'Risposta persa');
 assert.deepEqual(calls,['lookup','laundry_scan_ready_exit'],'no second write after an unconfirmed response');
 reset();mode='saved';ctx.productWarnings=()=>['Allergia'];ctx.cloudRevision=3;
 assert.equal(await ctx.checkedProcess('A'),null);
 assert.deepEqual(calls,['lookup','legacy']);
 console.log('PASS ready exit uses no full read, server-confirmed duplicate, case fallback, warnings and unknown outcome without replay');
})().catch(error=>{console.error(error);process.exitCode=1;});

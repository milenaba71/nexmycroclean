const fs=require('node:fs'),vm=require('node:vm'),assert=require('node:assert/strict');

const owned={id:'DISCARD-OWNED',client:'Cliente A',rental:false,wash:10,max:80,raw:{SCARTO:'SI'}};
const ctx={
 stage:'Entrata',current:{id:154,client:'Cliente A',rows:[]},db:{garments:[owned]},
 yes:value=>value==='SI',cloudFlush:async()=>{},resolveBarcode:code=>code,selectedProcessing:()=>({id:'LABEL'}),
 productBarcode:garment=>garment?.id,
};
const warnings=[];
let confirmDiscard=false,discardPrompts=0;
vm.createContext(ctx);
const alerts=fs.readFileSync('alerts.js','utf8');
vm.runInContext(alerts.slice(0,alerts.indexOf('async function checkedProcess')),ctx);
ctx.timedProductAlert=async(title,items)=>{warnings.push(Array.from(items));return false};
const discard=fs.readFileSync('discard.js','utf8');
vm.runInContext(discard.slice(discard.indexOf('function productAtWashLimit'),discard.indexOf('function lotDiscardCell')),ctx);
ctx.confirmCustomerDiscard=async(garment,returning)=>{
 assert.equal(garment,owned);assert.equal(returning,false);discardPrompts++;
 return confirmDiscard;
};
const workflow=fs.readFileSync('lot-workflow.js','utf8');
vm.runInContext(workflow.slice(workflow.indexOf('checkedProcess=async function'),workflow.indexOf('\nfunction bindAutoScanner')),ctx);
const operator=fs.readFileSync('operator-view.js','utf8');
vm.runInContext(operator.slice(operator.indexOf('function entryRegisteredMessage'),operator.indexOf('const oldChecked=')),ctx);
ctx.acquireLotProductWithType=async(lotId,code,processing)=>{
 assert.equal(lotId,ctx.current.id);
 const g=ctx.db.garments.find(product=>product.id===code);
 if(g.client!==ctx.current.client)throw Error('LOT_PRODUCT_CLIENT_MISMATCH');
 if(ctx.current.rows.some(row=>row.code===code))throw Error('DUPLICATE_SCAN');
 ctx.current.rows.push({code,state:'Entrato',processingId:processing.id});
};

(async()=>{
 assert.equal(await ctx.checkedProcess(owned.id),null);
 assert.deepEqual(ctx.current.rows,[{code:owned.id,state:'Entrato',processingId:'LABEL'}]);
 assert.equal(owned.raw.SCARTO,'SI');
 assert.match(ctx.entryRegisteredMessage(owned,owned.id),/entrato nel lotto.*SCARTO · Proprietà cliente/);
 assert.equal(warnings.length,0);
 assert.equal(await ctx.checkedProcess(owned.id),'DUPLICATE_SCAN');
 assert.equal(ctx.current.rows.length,1);
 ctx.current.client='Cliente B';
 ctx.current.rows=[];
 assert.equal(await ctx.checkedProcess(owned.id),'LOT_PRODUCT_CLIENT_MISMATCH');
 assert.equal(ctx.current.rows.length,0);
 owned.client='Cliente B';
 assert.equal(await ctx.checkedProcess(owned.id),null);
 assert.equal(ctx.current.rows.length,1);

 ctx.current.rows=[];
 owned.rental=true;
 assert.equal(await ctx.checkedProcess(owned.id),'Operazione annullata.');
 assert.deepEqual(warnings.at(-1),['Prodotto segnato come SCARTO.']);
 for(const rental of [null,undefined]){
  owned.rental=rental;
  assert.equal(await ctx.checkedProcess(owned.id),'Entrata annullata.');
  assert.equal(ctx.current.rows.length,0);
  confirmDiscard=true;
  assert.equal(await ctx.checkedProcess(owned.id),null);
  assert.equal(ctx.current.rows.length,1);
  assert.equal(owned.rental,rental);
  assert.equal(owned.raw.SCARTO,'SI');
  ctx.current.rows=[];confirmDiscard=false;
 }
 assert.equal(discardPrompts,4);
 owned.rental=false;
 owned.raw.ALLERGICO='SI';
 assert.equal(await ctx.checkedProcess(owned.id),'Operazione annullata.');
 assert.deepEqual(warnings.at(-1),['Prodotto associato a un utilizzatore segnalato come ALLERGICO.']);
 assert.equal(ctx.current.rows.length,0);
 delete owned.raw.ALLERGICO;
 ctx.stage='Uscita';
 assert.equal(await ctx.warningCheck(owned.id),'Operazione annullata.');
 assert.deepEqual(warnings.at(-1),['Prodotto segnato come SCARTO.']);
 console.log('PASS customer-owned discard entry for multiple clients, notice retained, other blocks and ownership checks preserved');
})().catch(error=>{console.error(error);process.exitCode=1});

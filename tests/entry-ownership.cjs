const fs=require('fs'),vm=require('vm'),assert=require('node:assert/strict');
const {JSDOM}=require(process.env.JSDOM_PATH||'jsdom');
const dom=new JSDOM('<dialog id="modal"></dialog>',{url:'https://example.test'}),doc=dom.window.document;
doc.querySelector('dialog').close=function(){this.dispatchEvent(new dom.window.Event('close'))};
const src=fs.readFileSync('lot-workflow.js','utf8');
const ctx={crypto:require('node:crypto'),sessionStorage:dom.window.sessionStorage,$:s=>doc.querySelector(s),show:html=>doc.querySelector('dialog').innerHTML=html,esc:x=>x,notify(){},catalogRows:()=>[{id:'T',name:'Tuta',active:true}],cloudUser:{email:'test'},resolveBarcode:x=>x,current:{id:1,rows:[]},stage:'Entrata',db:{garments:[]},cloudAccept(){}};vm.createContext(ctx);
ctx.activeScanJob=null;
vm.runInContext(src.slice(src.indexOf('function chooseNewLotProductType('),src.indexOf('async function retryPendingLotType(')),ctx);
(async()=>{
for(const [owner,expected] of [['client',false],['rental',true]]){
 const p=ctx.chooseNewLotProductType('NEW');
 const type=ctx.$('#newLotProductType'),ownership=ctx.$('#newLotProductOwnership'),flag=ctx.$('#newLotProductRelabel'),button=ctx.$('#confirmNewLotProduct');
 assert.equal(flag.checked,false);
 flag.checked=expected;
 assert(button.disabled);type.value='T';type.onchange();assert(button.disabled);
 ownership.value=owner;ownership.onchange();assert(!button.disabled);button.click();
 const choice=await p;assert.equal(choice.typeId,'T');assert.equal(choice.rental,expected);assert.equal(choice.relabel,expected);
}
const cancel=ctx.chooseNewLotProductType('CANCEL');ctx.$('#cancelNewLotProduct').click();assert.equal(await cancel,null);
let calls=[],fail=true;
ctx.chooseNewLotProductType=async()=>({typeId:'T',rental:false,relabel:true});
ctx.lotAtomicRequest=async(action,payload)=>{
 calls.push([action,payload]);
 return {db:{garments:[{id:'FAST',type:'Tuta',rental:false}],lots:[{id:1,rows:[{code:'FAST',relabel:payload.relabel}]}]}};
};
ctx.cloudAccept=result=>{ctx.db=result.db;ctx.current=result.db.lots[0]};
await ctx.acquireLotProductWithType(1,'FAST',{id:'P'});
assert.equal(calls.length,1);
assert.deepEqual(JSON.parse(JSON.stringify(calls[0])),['lot_acquire_new',{lot_id:1,code:'FAST',processing_id:'P',type_id:'T',rental:false,relabel:true,response_scope:'lot'}]);
assert.equal(ctx.current.rows.length,1);
assert.equal(ctx.current.rows[0].relabel,true);
assert(!ctx.pendingTypeFor(1,'FAST'));
ctx.cloudAccept=()=>{};
ctx.current={id:1,rows:[]};ctx.db={garments:[]};calls=[];
ctx.chooseNewLotProductType=async()=>({typeId:'T',rental:false,relabel:true});
ctx.lotAtomicRequest=async(action,payload)=>{
 calls.push([action,payload]);
 if(action==='lot_acquire_new')throw Object.assign(Error('Missing RPC'),{code:'PGRST202'});
 if(action==='lot_acquire'){ctx.current.rows.push({code:'NEW'});ctx.db.garments.push({id:'NEW',type:'Da definire',rental:null})}
 else {if(fail){fail=false;throw Error('network')};Object.assign(ctx.db.garments[0],{type:'Tuta',rental:payload.rental})}
 return {};
};ctx.cloudRequest=async()=>({});
let sewingCalls=0;
ctx.appSupabase={rpc:async(name,body)=>{
 assert.equal(name,'laundry_sewing_work');
 assert.equal(body.p_action,'request');
 assert.deepEqual(JSON.parse(JSON.stringify(body.p_payload.items)),[{code:'NEW',kind:'relabel'}]);
 assert.equal(body.p_payload.lotId,1);
 sewingCalls++;
 if(sewingCalls===1)return {error:{message:'Connessione interrotta'}};
 return {data:{lot:{id:1,rows:[{code:'NEW',relabel:true}]}}};
}};
ctx.sewingApplyResult=result=>{ctx.current=result.lot};
ctx.sewingError=error=>error.message;
await assert.rejects(ctx.acquireLotProductWithType(1,'NEW',{id:'P'}),/proprietà ancora da completare/);
assert.equal(ctx.pendingTypeFor(1,'NEW').rental,false);
assert.equal(ctx.pendingTypeFor(1,'NEW').relabel,true);
assert.equal(sewingCalls,0);
await assert.rejects(ctx.acquireLotProductWithType(1,'NEW',{id:'P'}),/Segnalazione da etichettare da completare/);
assert.equal(ctx.pendingTypeFor(1,'NEW').relabel,true);
await ctx.acquireLotProductWithType(1,'NEW',{id:'P'});
assert.equal(ctx.current.rows[0].relabel,true);
assert.equal(sewingCalls,2);
assert.equal(calls.filter(([a])=>a==='lot_acquire').length,1);
assert.equal(ctx.db.garments[0].rental,false);assert(!ctx.pendingTypeFor(1,'NEW'));
console.log('PASS new entry form, optional labeling, fallback recovery without duplicate entry');
})().catch(e=>{console.error(e);process.exit(1)});

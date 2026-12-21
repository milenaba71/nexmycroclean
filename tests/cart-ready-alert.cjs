const fs=require('node:fs'),vm=require('node:vm'),assert=require('node:assert/strict');
const s=fs.readFileSync('wash-batches.js','utf8'),shown=[],storage=new Map(),modal={open:false};
const b={id:'new',lot_id:1,program_id:'p',machine_id:'m',state:'ready',capacity:30,quantity:1,cart_number:42,created_at:'2026-12-21T08:12:00Z',program_name:'Acqua',machine_name:'Lavatrice 1'};
const ctx={stage:'Entrata',current:{id:1},washState:{batches:[{...b,id:'old',quantity:30},b]},washNoticeSeen:new Set(),washChoiceParts:()=>['p','m'],washCanOperate:()=>false,userCan:()=>true,washQueueWaiting:()=>false,$:()=>modal,show:x=>{shown.push(x);modal.open=true},esc:String,lotno:()=>1,db:{lots:[]},sessionStorage:{getItem:k=>storage.get(k),setItem:(k,v)=>storage.set(k,v)},document:{addEventListener(){}},setTimeout:fn=>fn()};
vm.createContext(ctx);vm.runInContext(s.slice(s.indexOf('function washTime('),s.indexOf('function washCard(')),ctx);
vm.runInContext(s.slice(s.indexOf('const washNoticePending='),s.indexOf("document.addEventListener('close'")),ctx);
const reset=()=>{shown.length=0;modal.open=false;storage.clear();ctx.washNoticeSeen.clear();vm.runInContext('washNoticePending.clear()',ctx);ctx.current.id=1;ctx.stage='Entrata';ctx.washChoiceParts=()=>['p','m'];ctx.userCan=()=>true};
ctx.washPopupReady();assert.equal(shown.length,0);
for(let n=1;n<30;n++){b.quantity=n;ctx.washPopupReady('new')}assert.equal(shown.length,0);
b.quantity=30;ctx.washPopupReady('new');assert.equal(shown.length,1);assert.match(shown[0],/N° 42/);assert.match(shown[0],/21\/12\/2026 alle 09:12/);assert.match(shown[0],/30\/30/);assert.match(shown[0],/operatore abilitato/);assert(!shown[0].includes('onclick="washQuickStart'));
modal.open=false;for(let i=0;i<100;i++)ctx.washPopupReady('new');assert.equal(shown.length,1);
ctx.washNoticeSeen.clear();ctx.washPopupReady('new');assert.equal(shown.length,1,'session storage prevents repeat after refresh');
reset();b.capacity=50;b.quantity=49;ctx.washPopupReady('new');assert.equal(shown.length,0);b.quantity=50;ctx.washPopupReady('new');assert.equal(shown.length,1);
for(const setup of [()=>ctx.stage='Lavorazione',()=>ctx.current.id=2,()=>ctx.washChoiceParts=()=>['other','m'],()=>ctx.washChoiceParts=()=>['p','other'],()=>ctx.userCan=()=>false]){reset();setup();ctx.washPopupReady('new');assert.equal(shown.length,0)}
for(const [field,value] of [['started_at','now'],['archived_at','now'],['load_group_id','mixed'],['state','running'],['quantity',undefined]]){reset();const old=b[field];b[field]=value;ctx.washPopupReady('new');assert.equal(shown.length,0);b[field]=old}
reset();modal.open=true;ctx.washPopupReady('new');assert.equal(shown.length,0);modal.open=false;ctx.washShowReadyNotice();assert.equal(shown.length,1,'pending notice survives an open product dialog');
reset();ctx.washCanOperate=()=>true;ctx.washQueueWaiting=()=>true;ctx.washPopupReady('new');assert.match(shown[0],/disabled[^>]*onclick="washQuickStart/);assert.match(shown[0],/macchina è occupata/);
reset();ctx.washQueueWaiting=()=>false;ctx.washPopupReady('new');assert.match(shown[0],/Avvia macchinata/);
ctx.washLoadMembers=()=>[b,{cart_number:43,created_at:'2026-07-04T08:20:00Z'}];
const mixed=ctx.washCartNumberMarkup(b);
assert.match(mixed,/N° 42 · N° 43/);
assert.match(mixed,/N° 42 · Creato il <time[^>]*>21\/12\/2026 alle 09:12/);
assert.match(mixed,/N° 43 · Creato il <time[^>]*>04\/07\/2026 alle 10:20/);
assert.equal(ctx.washCartCreationMarkup(''), '');
assert.equal(ctx.washCartCreationMarkup('not-a-date'), '');
(async()=>{
 let calls=[];Object.assign(ctx,{activeScanJob:null,current:{id:1,rows:[{code:'SCANNED',washBatchId:'new'},{code:'OTHER',washBatchId:'old'}]},checkedBeforeWashBatches:async()=>null,resolveBarcode:()=> 'SCANNED',washRpc:async()=>{},washPopupReady:(...args)=>calls.push(args),notify(){}});
 vm.runInContext(s.slice(s.indexOf('checkedProcess=async function(code){'),s.indexOf('const openBeforeWashBatches=')),ctx);
 await ctx.checkedProcess('TAG');assert.equal(calls[0][0],'new');
 calls=[];ctx.checkedBeforeWashBatches=async()=> 'ERROR';await ctx.checkedProcess('TAG');assert.equal(calls.length,0);
 console.log('PASS: entry permissions, 30/50 thresholds, once per cart/session, queued dialogs, busy machine, phase/lot/program guards and exact scanned cart');
})().catch(e=>{console.error(e);process.exit(1)});

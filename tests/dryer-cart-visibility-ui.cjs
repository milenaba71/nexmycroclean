const fs=require('fs'),vm=require('vm'),assert=require('node:assert/strict'),{JSDOM}=require(process.env.JSDOM_PATH||'jsdom'),acorn=require(process.env.ACORN_PATH||'acorn');
const dom=new JSDOM('<main id="app"></main><main id="prodBody"></main>'),document=dom.window.document;
const cards=[
 {batchId:'pending',lotId:110,cartNumber:200,cartCreatedAt:'2026-12-09T08:20:00Z',quantity:1,cycle:null},
 {batchId:'running',lotId:111,cartNumber:201,quantity:2,cycle:{id:'r',state:'running',machine_id:'e1',machine_name:'Essiccatoio 1',expected_end:'2026-12-10T18:00:00Z'}},
 {batchId:'blocked',lotId:112,cartNumber:202,quantity:3,cycle:{id:'b',state:'blocked',machine_id:'e2',machine_name:'Essiccatoio 2'}},
 {batchId:'done',lotId:113,cartNumber:194,quantity:4,cycle:{id:'d',state:'estimated',machine_id:'e3',machine_name:'Essiccatoio 3',expected_end:'2026-12-10T12:40:00Z'}},
 {batchId:'empty',lotId:114,cartNumber:203,quantity:0,cycle:null}
];
const ctx={document,window:{floor:{openDryLot(){}}},F:{machineDepartment:'dryer'},dryState:{carts:cards,admin:true},washState:{batches:[{id:'blocked',cart_number:202,created_at:'2026-12-10T07:09:00Z'}]},db:{lots:cards.map(c=>({id:c.lotId,rows:[]}))},prod:{machines:[{id:'e1',kind:'dryer',name:'Essiccatoio 1'}]},dryError:'',page:'Produzione',prodTab:'board',current:null,
 cartDeliveryOrder:()=>0,userCan:()=>true,dryAllowedPrograms:()=>[{id:'p'}],machineEndButton:()=>'<button>Ferma · asciugatura terminata</button>',washLotIdentity:b=>'<p>Lotto '+b.lot_id+'</p>',esc:s=>String(s??'').replaceAll('<','&lt;'),attr:String,lotSearchText:s=>String(s).toLowerCase(),waterCartSearch:ids=>ids.join(' '),activeWashCarts:()=>[],machineInfo:()=>({tone:'free',title:'LIBERO',detail:''}),button:()=>'',shell:html=>document.getElementById('app').innerHTML=html,$:s=>document.querySelector(s)};
ctx.MachineLoadException={history:()=>''};
ctx.washCartNoteBadges=new Map();
ctx.queueWashCartNoteBadge=()=>{};
vm.createContext(ctx);
function include(file,names){const s=fs.readFileSync(file,'utf8'),found=[];function visit(n){if(!n||typeof n!=='object')return;if(n.type==='FunctionDeclaration'&&names.includes(n.id.name)){vm.runInContext(s.slice(n.start,n.end),ctx);found.push(n.id.name)}for(const v of Object.values(n))if(Array.isArray(v))v.forEach(visit);else if(v&&typeof v==='object')visit(v)}visit(acorn.parse(s,{ecmaVersion:'latest'}));assert.equal(found.length,names.length)}
include('dryer-phase.js',['dryCartNumber','dryCartHeader','dryCompleted','dryActive','dryStatus','dryCard','dryCanStart','drySection','dryRenderProduction']);
include('wash-batches.js',['washTime','washCartCreationMarkup','washCartNoteButton','updateWashCartNoteBadge']);
include('operator-view.js',['dryQueueMarkup','drawMachines','washQueueSearchMarkup']);
const src=fs.readFileSync('operator-view.js','utf8');vm.runInContext(src.slice(src.indexOf('F.filterWater=function'),src.indexOf('function washQueueSearchMarkup')),ctx);
ctx.busy=()=>false;ctx.F.openLot=(id,phase)=>{ctx.opened={id,phase}};vm.runInContext(src.slice(src.indexOf('F.openDryLot=function'),src.indexOf('function dryQueueMarkup')),ctx);ctx.F.foldDepartment='clean';ctx.F.openDryLot(113);assert.equal(ctx.F.foldDepartment,null);assert.deepEqual(ctx.opened,{id:113,phase:'fold'});
ctx.updateWashCartNoteBadge('pending',true,1);
ctx.drawMachines();assert.equal(document.querySelectorAll('[data-wash-department]').length,4);
for(const card of document.querySelectorAll('[data-dry-batch]')){
 const notes=card.querySelector('[data-cart-note-badge]');
 assert.equal(notes.dataset.cart,card.dataset.dryBatch,'drying uses the originating wash cart note');
 assert.equal(notes.getAttribute('onclick'),'openWashCartNote(this.dataset.cart)');
 assert.equal(notes.querySelector('span').hidden,card.dataset.dryBatch!=='pending');
}
ctx.updateWashCartNoteBadge('running',true,2);
assert.equal(document.querySelector('[data-dry-batch="running"] [data-cart-note-badge] span').hidden,false);
assert.equal(document.querySelectorAll('[data-dry-batch]').length,4,'active and finished cards remain visible, empty pending excluded');
const done=document.querySelector('[data-dry-batch="done"]');assert.match(done.textContent,/N° 194/);assert.match(done.textContent,/ASCIUGATURA TERMINATA/);assert.match(done.textContent,/Essiccatoio 3/);assert.match(done.textContent,/Lotto 113/);assert(!done.innerHTML.includes('dryStartDialog'));assert.match(done.textContent,/Apri lotto in piegatura/);
assert.match(document.querySelector('[data-dry-batch="running"]').textContent,/ASCIUGATURA/);
assert.match(document.querySelector('[data-dry-batch="pending"]').textContent,/Avvia asciugatura/);
assert.equal(document.querySelector('[data-dry-batch="pending"] time').textContent,'09/12/2026 alle 09:20');
assert.equal(document.querySelector('[data-dry-batch="blocked"] time').textContent,'10/12/2026 alle 08:09');
assert.equal(done.querySelector('time'),null);
const tile=document.querySelector('[data-wash-department="dryer"]');assert.equal(tile.querySelector('strong').textContent,'2');assert.match(tile.textContent,/1 in asciugatura · 1 terminate/);
ctx.F.filterWater('194');assert.equal([...document.querySelectorAll('[data-water-search]')].filter(e=>!e.hidden).length,1);ctx.F.filterWater('');assert.equal([...document.querySelectorAll('[data-water-search]')].filter(e=>!e.hidden).length,4);
ctx.dryRenderProduction();assert(document.querySelector('#productionDryCarts [data-dry-batch="done"]'));
// A completed drying cycle unlocks the existing folding action, without bypassing pending drying.
include('operator-view.js',['foldListedButton']);ctx.F.phase='fold';ctx.current={id:113};ctx.lotRequiresFolding=()=>true;ctx.foldWithoutWash=()=>false;ctx.arg=JSON.stringify;ctx.button=(a,b,c,attrs)=>'<button '+(attrs||'')+'>'+a+'</button>';
const row={code:'A',state:'In lavorazione',washed:true,requiresDrying:true,dryState:'done',completed:false,washBatchId:'done'};
assert(!ctx.foldListedButton(row).includes('disabled'));assert(ctx.foldListedButton({...row,dryState:'pending'}).includes('disabled'));
dom.window.close();console.log('PASS dryer visibility: direct department, waiting/running/blocked/completed cards, numbers, search, counts, production view and folding eligibility');

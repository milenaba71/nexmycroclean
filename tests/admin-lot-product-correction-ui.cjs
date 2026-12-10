const fs=require('fs'),assert=require('node:assert/strict'),{JSDOM}=require(process.env.JSDOM_PATH||'jsdom');
(async()=>{
const dom=new JSDOM('<div id="app"><div class="lot-selection-bar"></div></div><dialog id="modal"></dialog>',{runScripts:'outside-only'}),w=dom.window;
Object.assign(w,{cloudUser:{role:'admin'},current:{id:110,rows:[{code:'A',state:'In lavorazione',washed:true}]},stage:'Piegatura',userCan:()=>true,lotBusy:()=>false,washBusy:false,dryBusy:false,prodBusy:false,lotActionBusy:false,db:{garments:[{id:'A',type:'CAMICE'}]},lotPicks:new Set(['A']),esc:s=>String(s??'').replaceAll('<','&lt;'),lotno:l=>'L.'+l.id,productBarcode:g=>g.id,notify:m=>w.message=m,detail:()=>{},cloudFlush:async()=>{},cloudAccept:()=>{},washRpc:async()=>{},dryRpc:async()=>{},pRpc:async()=>{},washRender:()=>{},dryRenderAll:()=>{},EntryProduct:{deadline:p=>Promise.resolve(p)}});
let calls=[];w.appSupabase={rpc:(name,payload)=>{calls.push({name,payload});return {abortSignal:async()=>w.failure?{error:{message:w.failure}}:{data:{removed_count:1}}}}};
const modal=w.document.querySelector('#modal');modal.close=()=>modal.dispatchEvent(new w.Event('close'));w.show=html=>modal.innerHTML=html;
w.eval(fs.readFileSync('entry-remove.js','utf8'));const R=w.EntryRemove,by=id=>w.document.getElementById(id);
assert(R.allowed());assert(by('entryRemoveSelected'));
R.open(['A']);assert(by('entryRemoveReason'));by('entryRemoveReason').value='';await by('entryRemoveConfirm').onclick();assert.equal(calls.length,0);assert.match(by('entryRemoveError').textContent,/motivo/);
by('entryRemoveReason').value='Lotto errato';await by('entryRemoveConfirm').onclick();assert.equal(calls.length,1);assert.equal(calls[0].payload.p_payload.adminCorrection,true);assert.equal(calls[0].payload.p_payload.reason,'Lotto errato');assert.equal(calls[0].payload.p_payload.expectedRows[0].washed,true);assert.equal(R.busy,false);assert.equal(w.lotPicks.size,0);
R.open(['A']);w.failure='LOT_ROWS_CHANGED';await by('entryRemoveConfirm').onclick();assert.match(by('entryRemoveError').textContent,/Aggiorna/);assert.equal(by('entryRemoveConfirm').disabled,false);delete w.failure;
R.open(['A']);let n=calls.length;by('entryRemoveCancel').onclick();assert.equal(calls.length,n);
w.cloudUser={role:'operator'};assert.equal(R.allowed(),false);w.stage='Entrata';assert(R.allowed());R.open(['A']);assert.equal(by('entryRemoveReason'),null);await by('entryRemoveConfirm').onclick();assert.equal(calls.at(-1).payload.p_payload.adminCorrection,undefined);
w.cloudUser={role:'admin'};R.open(['A']);n=calls.length;w.cloudUser={role:'operator'};await by('entryRemoveConfirm').onclick();assert.equal(calls.length,n,'role change blocks admin submission');
w.current.archived=true;assert.equal(R.allowed(),false);dom.window.close();
const vm=require('vm'),acorn=require(process.env.ACORN_PATH||'acorn');
const scope={washState:{batches:[{quantity:0,state:'running',machine_kind:'water'},{quantity:0,state:'blocked',machine_kind:'water'},{quantity:0,state:'ready',machine_kind:'water'},{quantity:2,state:'ready',machine_kind:'water'}]},washDistinctLoads:x=>x,cartDeliveryOrder:()=>0};vm.createContext(scope);
for(const [file,names] of [['operator-view.js',['activeWashCarts']],['dryer-phase.js',['dryActive']]]){const source=fs.readFileSync(file,'utf8');const visit=node=>{if(!node||typeof node!=='object')return;if(node.type==='FunctionDeclaration'&&names.includes(node.id.name))vm.runInContext(source.slice(node.start,node.end),scope);for(const value of Object.values(node))if(Array.isArray(value))value.forEach(visit);else if(value&&typeof value==='object')visit(value)};visit(acorn.parse(source,{ecmaVersion:'latest'}))}
assert.equal(scope.activeWashCarts('water').length,3);assert.equal(scope.dryActive({quantity:0}),false);assert.equal(scope.dryActive({quantity:0,cycle:{state:'running'}}),true);assert.equal(scope.dryActive({quantity:0,cycle:{state:'blocked'}}),true);
console.log('PASS admin correction UI: other phases, reason, snapshot payload, stale rows, cancel, operator restrictions and role changes');
})().catch(e=>{console.error(e);process.exit(1)});

const fs=require('fs'),path=require('path'),assert=require('node:assert/strict');
const {JSDOM}=require(process.env.JSDOM_PATH||'jsdom'),acorn=require(process.env.ACORN_PATH||'acorn');
const dom=new JSDOM('<div id="prodBody"></div><dialog id="modal"></dialog>',{runScripts:'dangerously'}),w=dom.window;
const source=file=>fs.readFileSync(path.join(__dirname,'..',file),'utf8');
function include(file,names){const s=source(file),nodes=acorn.parse(s,{ecmaVersion:'latest'}).body;for(const name of names){const n=nodes.find(n=>n.type==='FunctionDeclaration'&&n.id.name===name);assert(n,name);w.eval(s.slice(n.start,n.end));}}
const copy=x=>JSON.parse(JSON.stringify(x));
Object.assign(w,{$:s=>w.document.querySelector(s),esc:x=>String(x??''),clone:copy,pAdmin:()=>true,pWrite:()=>true,pDefaultStation:()=> 'entry',pStationOptions:()=>[['entry','Entrata']],pValidate(){},pError:e=>e.message,prodBusy:false,prodTab:'programs',prodKinds:{decon:'Decontaminazione',water:'Acqua'},pType:id=>w.prod.types.find(t=>t.id===id),pId:()=> 'new-id',
 show(html){w.$('#modal').innerHTML=html;},notify(message){w.messages.push(message)},messages:[],
 MachineCapacity:{forBatches:m=>m.capacity,forTypes:m=>m.capacity,summary:m=>m.capacity+' capi'},washBusy:false,dryBusy:false,
 washLoadMembers:b=>[b],washLoadQuantity:b=>b.quantity,washMachineBusy:id=>w.busyMachines.includes(id),busyMachines:[],
 lotBusy:()=>false,cloudFlush:async()=>{},washRpc:async(action,payload)=>w.calls.push({action,payload}),washRefresh:async()=>{},calls:[],
 pCommit:async data=>{w.saved=copy(data);w.prod=copy(data)},washCartNumberMarkup:()=>'',washCartPrograms:()=>w.washState.types,
 washPrograms:()=>w.washState.types,ensureProcessing:()=>[{id:'proc',active:true,wash:true}],
 heading:()=>'',pBtn:()=>'',unifiedCanRemoveProgram:()=>false,unifiedShowInactive:false,
 dryAllowedPrograms:()=>w.dryState.types,washTime:()=>'19:55',
});
w.$('#modal').close=()=>{};w.eval(source('machine-load-exception.js'));
const t={id:'dec4',name:'Programma DEC 4',mode:'machine',machineKind:'decon',machineId:'d4',station:'entry',value:45,setup:0,active:true};
const machines=[1,2,4].map(n=>({id:'d'+n,name:'DEC '+n,kind:'decon',active:true,capacity:50})).concat({id:'w1',name:'Acqua 1',kind:'water',capacity:30});
w.prod={types:[copy(t),{...t,id:'generic',name:'Generico',machineId:undefined}],machines:copy(machines),tasks:[]};
include('production.js',['pOptions','pField','pSelect','pForm','pNumber','pTypeMachineOptions','pEditType']);
include('wash-batches.js',['washKey','washOptions','washStartPrograms','washStartMachines','washStartDuration','washStartCapacity','washStartDialog','washStart','washCartProgramMachines','washCartProgramIssue']);
include('unified-programs.js',['unifiedProgramsView','unifiedDuplicateProgram']);
include('dryer-phase.js',['dryStartDialog','dryRenderPrograms','dryMachineChoices','dryProgramChanged','dryValidateStart','dryRefreshStartAvailability']);
const production=source('production.js');const submit=acorn.parse(production,{ecmaVersion:'latest'}).body.find(n=>n.type==='ExpressionStatement'&&n.expression.type==='CallExpression'&&n.expression.callee.object?.name==='document'&&n.expression.callee.property?.name==='addEventListener'&&n.expression.arguments[0]?.value==='submit').expression.arguments[1];
w.submit=w.eval('('+production.slice(submit.start,submit.end)+')');
const values=selector=>Array.from(w.$(selector).options,o=>o.value);
const change=(selector,value)=>{const s=w.$(selector);s.value=value;s.dispatchEvent(new w.Event('change',{bubbles:true}))};
(async()=>{
 w.pEditType('dec4');assert.equal(w.$('[name=dedicatedMachineId]').value,'d4');assert.deepEqual(values('[name=dedicatedMachineId]'),['','d1','d2','d4']);assert.equal(w.$('[name=dedicatedMachineId]').options[0].textContent,'Tutte le macchine di questo tipo');
 await w.submit({target:w.$('#productionForm'),preventDefault(){}});assert.equal(w.saved.types[0].machineId,'d4');
 change('[name=machineKind]','water');assert.deepEqual(values('[name=dedicatedMachineId]'),['','w1']);assert.equal(w.$('[name=dedicatedMachineId]').value,'');
 change('[name=machineKind]','decon');change('[name=dedicatedMachineId]','d4');w.unifiedDuplicateProgram();assert.equal(w.$('#productionForm').dataset.id,'');assert.equal(w.$('[name=dedicatedMachineId]').value,'d4');
 await w.submit({target:w.$('#productionForm'),preventDefault(){}});assert.equal(w.saved.types.find(t=>t.id==='new-id').machineId,'d4');
 w.unifiedProgramsView();const row=w.$('#prodBody tbody tr');assert(row.textContent.includes('DEC 4'));assert(!row.textContent.includes('DEC 1'));assert(!row.textContent.includes('DEC 2'));
 w.washState={types:[copy(t),{...t,id:'generic',machineId:undefined}],machines:copy(machines),links:[{program_id:'dec4',processing_id:'proc'},{program_id:'generic',processing_id:'proc'}],batches:[{id:'cart',program_id:'dec4',machine_id:'d1',machine_kind:'decon',state:'ready',quantity:44,lot_id:1}],tickets:[]};
 assert.deepEqual(Array.from(w.washOptions().filter(o=>o.t.id==='dec4'),o=>o.m.id),['d4']);assert.equal(w.washOptions().filter(o=>o.t.id==='generic').length,3);
 assert.deepEqual(Array.from(w.washCartProgramMachines('dec4'),m=>m.id),['d4']);
 w.washStartDialog('cart');assert.deepEqual(values('#washStartMachine'),['d4']);assert.equal(w.$('#washStartButton').disabled,false);
 change('#washStartProgram','generic');assert.equal(values('#washStartMachine').length,3);
 change('#washStartProgram','dec4');await w.washStart('cart','d1');assert.equal(w.calls.length,0);await w.washStart('cart','d4');assert.equal(w.calls.length,1);assert.equal(w.calls[0].payload.machineId,'d4');
 w.busyMachines=['d4'];w.washStartDialog('cart');assert.equal(w.$('#washStartButton').disabled,true);assert.deepEqual(values('#washStartMachine'),['']);w.busyMachines=[];
 w.washState.machines.find(m=>m.id==='d4').capacity=30;w.washStartDialog('cart');assert.equal(w.$('#washStartButton').disabled,false);assert.equal(w.$('#washStartButton').textContent,'Avvia oltre capacità');assert.equal(w.$('#washStartException').hidden,false);const callsBeforeReason=w.calls.length;await w.washStart('cart','d4');assert.equal(w.calls.length,callsBeforeReason);
 w.washState.machines.find(m=>m.id==='d4').capacity=50;w.washState.machines.find(m=>m.id==='d4').active=false;assert.equal(w.washOptions().filter(o=>o.t.id==='dec4').length,0);
 w.dryState={types:[{id:'dry4',name:'Asciuga 4',value:45,machineId:'e4'},{id:'all',name:'Generico',value:30}],machines:[{id:'e1',name:'Essiccatoio 1',capacity:50},{id:'e4',name:'Essiccatoio 4',capacity:50}],carts:[{batchId:'cart',quantity:20}]};
 w.dryStartDialog('cart');change('#dryProgram','dry4');assert.equal(w.$('#dryMachine').value,'e4');assert.equal(w.$('#dryMachine option[value=e1]').disabled,true);assert(w.dryValidateStart());change('#dryMachine','e1');assert(!w.dryValidateStart());change('#dryProgram','all');assert.equal(w.$('#dryMachine option[value=e1]').disabled,false);assert(w.dryValidateStart());
 // The program selection cannot reopen a busy or faulted dryer. Refresh can make a dryer available without losing the selection.
 w.dryState.types.push({id:'missing',name:'Senza durata',value:null});
 w.dryState.carts.push({batchId:'other',cycle:{state:'running',machine_id:'e4',expected_end:'2026-12-20T18:55:00Z'}});
 w.dryState.tickets=[{machineId:'e1',blocking:true,status:'open'}];
 w.dryStartDialog('cart');w.$('#modal').setAttribute('open','');
 assert(w.$('#dryProgram option[value=missing]').disabled);
 change('#dryProgram','all');
 assert(w.$('#dryMachine option[value=e1]').disabled);
 assert(w.$('#dryMachine option[value=e4]').disabled);
 assert(w.$('#dryStartButton').disabled);
 assert.match(w.$('#dryAvailability').textContent,/Guasto bloccante/);
 assert.match(w.$('#dryAvailability').textContent,/fine prevista alle 19:55/);
 w.pRpc=async action=>assert.equal(action,'read');
 w.dryRpc=async action=>{
  assert.equal(action,'read');
  assert(w.$('#dryStartButton').disabled);
  w.dryState.carts[1].cycle.state='estimated';
 };
 await w.dryRefreshStartAvailability();
 assert.equal(w.$('#dryProgram').value,'all');
 assert.equal(w.$('#dryMachine').value,'e4');
 assert.equal(w.$('#dryStartButton').disabled,false);
 assert(w.$('#dryMachine option[value=e1]').disabled);
 w.pEditType('dec4');w.HTMLElement.prototype.scrollIntoView=function(){};w.eval(source('searchable-selects.js'));await new Promise(r=>setTimeout(r,10));assert(w.$('[name=dedicatedMachineId]').nextElementSibling.value.includes('DEC 4'));change('[name=machineKind]','water');await new Promise(r=>setTimeout(r,10));assert.equal(w.$('[name=dedicatedMachineId]').nextElementSibling.value,'');
 dom.window.close();console.log('PASS: save, duplicate, type changes, searchable selectors, program list, entry/cart choices, start/restart eligibility, busy/capacity/inactive machines and dryer choices');
})().catch(e=>{dom.window.close();console.error(e);process.exit(1)});

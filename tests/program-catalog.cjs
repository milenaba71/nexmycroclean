const fs=require('node:fs'),path=require('node:path'),assert=require('node:assert/strict');
const {JSDOM}=require(process.env.JSDOM_PATH||'jsdom'),acorn=require(process.env.ACORN_PATH||'acorn');
const dom=new JSDOM('<dialog id="modal"></dialog>',{runScripts:'dangerously'}),w=dom.window;
const source=file=>fs.readFileSync(path.join(__dirname,'..',file),'utf8');
const copy=x=>JSON.parse(JSON.stringify(x));
const t=(id,kind,extra={})=>({id,name:id,mode:'machine',active:true,machineKind:kind,station:'entry',value:45,...extra});
const programs=[t('DEC 1','decon'),t('PRG 16','decon',{machineId:'d2'}),t('DEC 4','decon',{machineId:'d4'}),t('DEC eliminato','decon',{active:false}),t('Acqua 21','water'),t('Secco','dry',{value:null}),t('LS3-08','dry'),t('Da collegare','dry'),t('Asciugatura','dryer')];
const batch={id:'cart',program_id:'DEC 1',program_name:'DEC 1',machine_kind:'decon',machine_id:'d1',machine_name:'DEC 1',quantity:3,lot_id:126,state:'gathering',events:[]};
let fresh={types:programs,machines:[1,2,4].map(n=>({id:'d'+n,name:'DEC '+n,kind:'decon',capacity:50})).concat({id:'w1',name:'Acqua 1',kind:'water',capacity:30},{id:'s1',name:'Secco 1',kind:'dry',capacity:50}),stations:[{id:'entry',active:true}],admin:true,links:programs.filter(p=>p.id!=='Da collegare').map(p=>({program_id:p.id,processing_id:p.id})),batches:[batch],tickets:[]};
let processing=[],reads=[],hold,fail=false,starts=0;
Object.assign(w,{$:s=>w.document.querySelector(s),esc:String,notify:message=>reads.push({notice:message}),show:html=>{w.$('#modal').innerHTML=html;w.$('#modal').open=true;},
 washState:{...copy(fresh),types:[programs[0]]},washBusy:false,dryBusy:false,lotBusy:()=>false,current:null,
 ensureProcessing:()=>processing,MachineCapacity:{forBatches:m=>m.capacity},washCanOperate:()=>true,washCartNumberMarkup:()=>'<b>218</b>',
 washLoadQuantity:b=>b.quantity,washLoadMembers:b=>[b],washMachineBusy:()=>false,washMessage:e=>e.message,
 cloudFlush:async()=>reads.push('flush'),cloudRequest:async()=>{reads.push('cloud');return {}},cloudAccept:()=>{processing=programs.map(p=>({id:p.id,active:p.active,wash:true}))},
 washRpc:async action=>{reads.push(action);assert.equal(action,'read');if(hold)await hold;if(fail)throw Error('offline');w.washState=copy(fresh)},
 dryState:{carts:[{batchId:'dryer-cart',quantity:3}]},dryRpc:async action=>{assert.equal(action,'read');reads.push('dry-read')},dryStartDialog:()=>{starts++;w.show('<p>Asciugatura</p>')},
});
w.$('#modal').close=()=>{w.$('#modal').open=false};
const src=source('wash-batches.js'),nodes=acorn.parse(src,{ecmaVersion:'latest'}).body;
w.eval('let washProgramEdit=null;');
for(const name of ['washPrograms','washCanChangeProgram','washCartPrograms','washCartProgramIssue','washChangeProgramOptions','washCartProgramMachines','washChangeProgramDialog','washChangeProgramMachines','washChangeProgramPreview','washStartPrograms','washStartMachines','washStartDuration','washStartDialog']){
 const n=nodes.find(n=>n.type==='FunctionDeclaration'&&n.id.name===name);assert(n,name);w.eval(src.slice(n.start,n.end));
}
w.eval(source('program-catalog.js'));
const values=s=>Array.from(w.$(s).options,o=>o.value).filter(Boolean);
const change=(s,value)=>{w.$(s).value=value;w.$(s).dispatchEvent(new w.Event('change'))};
(async()=>{
 await w.washChangeProgramDialog('cart');
 assert.deepEqual(reads,['flush','read','cloud']);assert.equal(w.$('#washChangeKind').value,'decon');
 assert.deepEqual(values('#washChangeProgram'),['DEC 1','PRG 16','DEC 4']);
 change('#washChangeProgram','PRG 16');assert.deepEqual(values('#washChangeMachine'),['d2']);
 change('#washChangeKind','water');assert.deepEqual(values('#washChangeProgram'),['Acqua 21']);assert.equal(w.$('#washChangeProgram').value,'');assert(w.$('#washChangeProgramSave').disabled);
 change('#washChangeProgram','Acqua 21');assert.deepEqual(values('#washChangeMachine'),['w1']);
 change('#washChangeKind','dry');assert.deepEqual(values('#washChangeProgram'),['Secco','LS3-08','Da collegare']);
 assert(w.$('option[value="Secco"]').disabled);assert(w.$('option[value="Secco"]').textContent.includes('Durata da definire'));
 assert(w.$('option[value="Da collegare"]').disabled);assert(w.$('option[value="Da collegare"]').textContent.includes('Collegamento'));
 change('#washChangeKind','');assert.equal(w.$('#washChangeProgram').querySelectorAll('optgroup').length,3);assert(!values('#washChangeProgram').includes('Asciugatura'));assert(!values('#washChangeProgram').includes('DEC eliminato'));
 await w.washStartDialog('cart');assert.deepEqual(values('#washStartProgram'),['DEC 1','PRG 16','DEC 4']);change('#washStartProgram','PRG 16');assert.deepEqual(values('#washStartMachine'),['d2']);
 fresh.batches[0].machine_kind='dry';fresh.batches[0].program_id='Secco';fresh.batches[0].machine_id='s1';
 await w.washStartDialog('cart');assert(w.$('#washStartProgram option[value="Secco"]').disabled);assert(w.$('#washStartButton').disabled);assert(w.$('#washStartDuration').textContent.includes('Imposta la durata'));
 fresh.batches[0].state='running';await w.washStartDialog('cart');assert(!w.$('#modal').open);assert(reads.at(-1).notice.includes('non è più da avviare'));
 fresh.batches[0]=copy(batch);fresh.batches[0].state='gathering';
 // Closing while the read is pending must never reopen the dialog.
 let release;hold=new Promise(r=>release=r);const pending=w.washChangeProgramDialog('cart');await Promise.resolve();w.$('#modal').close();release();await pending;hold=null;assert(!w.$('#modal').open);
 fail=true;await w.washChangeProgramDialog('cart');assert(w.$('#programCatalogLoading').textContent.includes('offline'));assert(!w.$('#washChangeProgram'));
 fail=false;w.$('#programCatalogLoading').nextElementSibling.click();await new Promise(r=>setTimeout(r,0));assert(w.$('#washChangeProgram'));
 await w.dryStartDialog('dryer-cart');assert.equal(starts,1);assert(reads.includes('dry-read'));w.dryState.carts[0].cycle={state:'running'};await w.dryStartDialog('dryer-cart');assert.equal(starts,1);
 assert(!reads.some(x=>['start','change_program'].includes(x)),'opening or choosing never starts a cycle or changes its route');
 dom.window.close();console.log('PASS fresh catalog, correct type groups, all dedicated programs, cross-type selection, incomplete configurations visible, inactive excluded, start guards, failed reads/retry and cancellation');
})().catch(e=>{dom.window.close();console.error(e);process.exit(1)});

const fs=require('fs'),vm=require('vm'),assert=require('node:assert/strict');
(async()=>{
 const b={id:'cart',lot_id:81,cart_number:115,quantity:23,state:'gathering',program_id:'old',program_name:'Acqua',machine_id:'m',machine_name:'Lavatrice 1',events:[]};
 const elements={};for(const id of ['washChangeProgram','washChangeMachine','washChangeProgramPreview','washChangeProgramSave','washChangeProgramCancel','washChangeProgramStatus','modal'])elements['#'+id]={value:'old',disabled:false,textContent:'',close(){this.closed=true}};
 const calls=[],notices=[];let html='',allowed=true,failure=false;
 const c={console,window:{floor:{active:true,screen:'water',draw(){calls.push('draw')}}},washState:{batches:[b],types:[{id:'old',name:'Acqua',value:30,machineKind:'water'},{id:'new',name:'Delicati',value:45,machineKind:'water'}]},washBusy:false,washError:'',current:{id:81},page:'Produzione',washChoice:'old|m',lotBusy:()=>false,
  washCanOperate:()=>allowed,washCard:()=>'<article><p>Carrello</p></article>',washStartPrograms:()=>c.washState.types,
  washCartNumberMarkup:()=>'<b>N° 115</b>',esc:String,show:s=>{html=s;elements['#modal'].closed=false},$:s=>elements[s],notify:s=>notices.push(s),washKey:(p,m)=>p+'|'+m,
  cloudFlush:async()=>calls.push('flush'),washRpc:async(a,p)=>{calls.push({a,p});if(failure)throw Error('CARTS_CHANGED_REFRESH');return {programChanged:true}},washRefresh:async()=>{calls.push('refresh');b.program_id='new'},productionView:async()=>calls.push('production'),washMessage:e=>e.message};
 c.washState.admin=true;c.washState.links=c.washState.types.map(t=>({program_id:t.id,processing_id:'p'}));c.ensureProcessing=()=>[{id:'p',active:true,wash:true}];c.washPrograms=()=>c.washState.types;c.washState.machines=[{id:'m',name:'Lavatrice 1',kind:'water',capacity:30}];c.MachineCapacity={forBatches:m=>m.capacity};
 c.floor=c.window.floor;vm.createContext(c);const source=fs.readFileSync('wash-batches.js','utf8');vm.runInContext(source.slice(source.indexOf('// Edit a pending cart')),c);
 assert.match(c.washCard(b),/Cambia programma/);
 for(const patch of [{state:'running'},{state:'blocked'},{state:'estimated'},{started_at:'today'},{archived_at:'today'},{load_group_id:'group'}])assert.doesNotMatch(c.washCard({...b,...patch}),/Cambia programma/);
 allowed=false;assert.doesNotMatch(c.washCard(b),/Cambia programma/);allowed=true;
 c.washChangeProgramDialog('cart');assert.match(html,/N° 115/);assert.match(html,/23 capi/);assert.match(html,/Salva programma/);assert.equal(elements['#washChangeProgramSave'].disabled,true);
 elements['#washChangeProgram'].value='new';c.washChangeProgramPreview();assert.equal(elements['#washChangeProgramSave'].disabled,false);assert.match(elements['#washChangeProgramPreview'].textContent,/45/);
 await c.washSaveCartProgram();const rpc=calls.find(x=>x.a);assert.equal(rpc.a,'change_program');assert.equal(rpc.p.programId,'new');assert.equal(rpc.p.expectedQuantity,23);assert.equal(rpc.p.expectedProgramId,'old');assert.equal(rpc.p.expectedEvents,0);assert.equal(c.washChoice,'new|m');assert.equal(elements['#modal'].closed,true);assert(calls.includes('draw'));assert.equal(c.washBusy,false);
 b.program_id='old';elements['#washChangeProgram'].value='old';c.washChangeProgramDialog('cart');elements['#washChangeProgram'].value='new';failure=true;
 await c.washSaveCartProgram();assert.equal(elements['#modal'].closed,false);assert.equal(elements['#washChangeProgramSave'].disabled,false);assert.match(elements['#washChangeProgramStatus'].textContent,/cambiato/);assert.equal(c.washBusy,false);
 console.log('PASS cart button guards, dialog preview, explicit save without start, snapshot conflict, error recovery, department redraw');
})().catch(e=>{console.error(e);process.exit(1)});

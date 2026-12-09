const fs=require('node:fs'),assert=require('node:assert/strict'),{JSDOM}=require('jsdom');
(async()=>{
const dom=new JSDOM('<body><dialog id="modal"></dialog></body>',{runScripts:'dangerously'}),w=dom.window;
const old='old',next='next',batch={id:'cart',lot_id:112,cart_number:179,quantity:12,state:'gathering',program_id:old,program_name:'Lavaggio e decontaminazione',machine_id:'m',machine_name:'LS 1',events:[]};let calls=[];
Object.assign(w,{$:s=>w.document.querySelector(s),show:html=>w.document.querySelector('dialog').innerHTML=html,washState:{batches:[batch],types:[{id:old,name:'Lavaggio e decontaminazione',value:50},{id:next,name:'DEC 2',value:0.1}]},washBusy:false,washError:'',lotBusy:()=>false,washCanOperate:()=>true,washCard:()=>'<article></article>',washStartPrograms:()=>w.washState.types,washCartNumberMarkup:()=>'<b>N° 179</b>',esc:String,notify:()=>{},cloudFlush:async()=>{},washRpc:async(a,p)=>{calls.push({a,p});batch.program_id=p.programId},washRefresh:async()=>{},washKey:(p,m)=>p+'|'+m,current:{id:112},washChoice:old+'|m',page:'Lotti',washMessage:e=>e.message});
w.document.querySelector('dialog').close=()=>{};
const src=fs.readFileSync('wash-batches.js','utf8');w.eval(src.slice(src.indexOf('// Edit a pending cart')));
w.eval(fs.readFileSync('searchable-selects.js','utf8'));w.washChangeProgramDialog('cart');await new Promise(r=>setTimeout(r,0));
const select=w.document.querySelector('#washChangeProgram'),save=w.document.querySelector('#washChangeProgramSave');assert.equal(select.hasAttribute('data-native-select'),true);assert.equal(select.hidden,false);assert.equal(select.hasAttribute('data-search-enhanced'),false);assert.equal(w.document.querySelector('[role=combobox]'),null);assert.equal(save.disabled,true);
select.value=next;select.dispatchEvent(new w.Event('change',{bubbles:true}));assert.equal(save.disabled,false);assert(w.document.querySelector('#washChangeProgramPreview').textContent.includes('DEC 2'));assert.equal(calls.length,0,'selection alone must not write or start wash');
select.value=old;select.dispatchEvent(new w.Event('change',{bubbles:true}));assert.equal(save.disabled,true);
select.value=next;select.dispatchEvent(new w.Event('change',{bubbles:true}));await w.washSaveCartProgram();assert.equal(calls.length,1);assert.equal(calls[0].a,'change_program');assert.equal(calls[0].p.programId,next);assert.equal(calls[0].p.expectedQuantity,12);assert.equal(batch.state,'gathering');
dom.window.close();console.log('PASS actual program selector remains native with enhancement enabled, change enables save, reselect disables save, explicit save sends chosen program without starting cart');
})().catch(e=>{console.error(e);process.exit(1)});

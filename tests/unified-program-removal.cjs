const fs=require('fs'),vm=require('vm'),assert=require('node:assert/strict');
const source=fs.readFileSync(require('path').join(__dirname,'../unified-programs.js'),'utf8');
const copy=x=>JSON.parse(JSON.stringify(x));
const body={innerHTML:'',buttons:[],querySelectorAll(){this.buttons=[...this.innerHTML.matchAll(/data-remove-program="([^"]+)"/g)].map(m=>({dataset:{removeProgram:m[1]}}));return this.buttons}};
const modal={open:false,close(){this.open=false}},elements={'#prodBody':body,'#modal':modal};
const ctx={prodTabs:{},prodTab:'programs',page:'Produzione',current:null,prodBusy:false,prodRevision:10,serverRevision:10,manage:true,remove:true,calls:[],messages:[],
 $:s=>elements[s],clone:copy,esc:v=>String(v??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c])),
 go(){},pDraw(){},render(){},pEditType(){},pCommit(){},washLinkDialog(){},entryProcessing:()=>'',processingView(){},
 heading:(title,desc,buttons)=>'<h1>'+title+'</h1>'+buttons,pBtn:(action,id,text)=>'<button data-prod-action="'+action+'" data-prod-id="'+id+'">'+text+'</button>',
 prodKinds:{water:'Acqua'},MachineCapacity:{summary:()=> '30 capi'},
 show(html){modal.html=html;modal.open=true;for(const id of ['unifiedRemoveConfirm','unifiedRemoveCancel','unifiedRemoveError'])elements['#'+id]={disabled:false,textContent:''}},
 cloudFlush:async()=>{},pValidate(){},pError:e=>e.message,cloudAccept(){},cloudRequest:async()=>({}),
 prod:{types:[{id:'used',name:'Programma usato <A>',mode:'machine',machineKind:'water',active:true,value:45},{id:'unused',name:'Nuovo',mode:'machine',machineKind:'water',value:30},{id:'off',name:'Disattivato',mode:'machine',machineKind:'water',active:false},{id:'fold',name:'Piegatura',mode:'piece',active:true}],machines:[{id:'m',name:'Macchina',kind:'water'}],tasks:[{id:'task',typeId:'used',status:'completed',sessions:[{seconds:600}]}]}
};
ctx.pAdmin=()=>ctx.manage;ctx.canDeleteProductionTypes=()=>ctx.remove;ctx.pType=id=>ctx.prod.types.find(t=>t.id===id);ctx.notify=m=>ctx.messages.push(m);
ctx.washRpc=async()=>{if(ctx.refreshError)throw Error('offline');ctx.available=ctx.prod.types.filter(t=>t.active!==false).map(t=>t.id)};
ctx.pRpc=async(action,payload)=>{ctx.calls.push(copy({action,payload}));if(payload.revision!==ctx.serverRevision)throw Error('REVISION_CONFLICT');if(ctx.saveError)throw Error('offline');ctx.prod=copy(payload.data);ctx.prodRevision=++ctx.serverRevision};
vm.createContext(ctx);vm.runInContext(source,ctx);
(async()=>{
 const before=copy(ctx.prod);
 ctx.unifiedProgramsView();assert.deepEqual(body.buttons.map(b=>b.dataset.removeProgram),['used','unused']);
 assert(!body.innerHTML.includes('data-prod-id="off"'));
 body.buttons[0].onclick();assert(modal.open);assert(modal.html.includes('Programma usato &lt;A&gt;'));assert(modal.html.includes('verrà disattivato'));
 elements['#unifiedRemoveCancel'].onclick();assert(!modal.open);assert.equal(ctx.calls.length,0);
 ctx.unifiedRemoveProgram('used');await elements['#unifiedRemoveConfirm'].onclick();
 assert(!modal.open);assert(!ctx.prodBusy);assert.deepEqual(body.buttons.map(b=>b.dataset.removeProgram),['unused']);
 const expected=copy(before);expected.types[0].active=false;
 assert.deepEqual(ctx.prod,expected,'only selected program active flag changes; history and machines preserved');
 assert.equal(ctx.calls[0].action,'save');assert.equal(ctx.calls[0].payload.revision,10);assert(!ctx.available.includes('used'));
 vm.runInContext('unifiedShowInactive=true;unifiedProgramsView()',ctx);
 assert(body.innerHTML.includes('data-prod-id="used"'),'retained program stays editable for restoration');assert(body.innerHTML.includes('data-prod-id="off"'));
 ctx.unifiedRemoveProgram('unused');ctx.serverRevision++;
 await elements['#unifiedRemoveConfirm'].onclick();assert.match(elements['#unifiedRemoveError'].textContent,/I dati sono cambiati/);assert.equal(ctx.prod.types.find(t=>t.id==='unused').active,undefined);
 elements['#unifiedRemoveCancel'].onclick();ctx.prodRevision=ctx.serverRevision;ctx.saveError=true;
 ctx.unifiedRemoveProgram('unused');await elements['#unifiedRemoveConfirm'].onclick();assert.equal(elements['#unifiedRemoveError'].textContent,'offline');assert.equal(elements['#unifiedRemoveConfirm'].disabled,false);
 elements['#unifiedRemoveCancel'].onclick();ctx.remove=false;ctx.unifiedProgramsView();ctx.unifiedRemoveProgram('unused');assert(!modal.open);assert.equal(body.buttons.length,0);
 ctx.remove=true;ctx.manage=false;ctx.unifiedProgramsView();assert.equal(body.buttons.length,0);
 ctx.manage=true;ctx.unifiedRemoveProgram('unused');ctx.remove=false;const count=ctx.calls.length;await elements['#unifiedRemoveConfirm'].onclick();assert.equal(ctx.calls.length,count,'permission rechecked at confirmation');elements['#unifiedRemoveCancel'].onclick();
 ctx.remove=true;ctx.saveError=false;ctx.refreshError=true;ctx.unifiedRemoveProgram('unused');await elements['#unifiedRemoveConfirm'].onclick();
 assert.equal(ctx.prod.types.find(t=>t.id==='unused').active,false);assert(!modal.open);assert.match(ctx.messages.at(-1),/Programma disattivato/,'successful save remains successful if refresh fails');
 console.log('PASS: program removal, cancellation, retained history, restoration access, permission guards, revision conflict, failed-save retry and refresh failure');
})().catch(e=>{console.error(e);process.exit(1)});

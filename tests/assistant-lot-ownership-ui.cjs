const fs=require('node:fs'),assert=require('node:assert/strict');
const {JSDOM}=require('jsdom');
const script=fs.readFileSync('office-assistant.js','utf8')
 .replace("await import('./assistant-memory.js?v=20261216-proprieta-lotto');",'await Promise.resolve();');
const pause=()=>new Promise(resolve=>setTimeout(resolve,15));

async function showProposal({allowed=true,contracts=0,unchanged=false,conflict=false}={}){
 const dom=new JSDOM('<div id="app"></div>',{runScripts:'outside-only',url:'https://example.test'});
 const w=dom.window,calls=[],questions=[];
 w.HTMLDialogElement.prototype.showModal=function(){this.open=true};
 w.HTMLDialogElement.prototype.close=function(){this.open=false;this.onclose?.()};
 w.sessionStorage.setItem('mycroclean-briefing-seen:test@example.test','true');
 const plan={entity:'lot',target:'156-2026',field:'ownership',value:'Proprietà cliente'};
 Object.assign(w,{
  cloudUser:{email:'test@example.test'},db:{lots:[]},userCan:()=>allowed,cloudFlush:async()=>{},
  AssistantDeliveries:{renderViews:box=>({lotsPanel:box})},
  appSupabase:{functions:{invoke:async(name,args)=>{
   questions.push({name,body:args.body});
   return {data:{answer:'Proposta pronta.',sources:[],edit:{action:'edit',...plan}}};
  }},rpc:async(name,args)=>{
   if(name==='laundry_assistant_knowledge')return {data:{canTrain:false,total:0}};
   if(name!=='laundry_assistant_edit')return {data:{orders:[]}};
   calls.push(args);
   if(args.p_action==='preview')return {data:{...plan,label:'Lotto 156-2026 · MEMC',version:'preview-hash',unchanged,
    counts:{total:76,owned:40,rented:0,unclassified:36,toUpdate:36,withContracts:contracts}}};
   if(conflict)return {error:{message:'ASSISTANT_EDIT_CONFLICT'}};
   return {data:{saved:true,total:76,updated:36}};
  }}
 });
 w.eval(fs.readFileSync('assistant-memory.js','utf8'));
 w.eval(script);
 w.document.querySelector('#mycrocleanAssistantButton').click();
 await pause();
 w.document.querySelector('#mycrocleanAssistantDialog textarea').value='Tutti i capi del lotto 156-2026 di proprietà cliente';
 [...w.document.querySelectorAll('#mycrocleanAssistantDialog button')].find(b=>b.textContent==='Invia').click();
 await pause();
 const area=w.document.querySelector('#mycrocleanAssistantDialog');
 return {w,calls,questions,area,button:label=>[...area.querySelectorAll('button')].find(b=>b.textContent===label)};
}

(async()=>{
 let ui=await showProposal();
 assert.deepEqual(ui.calls.map(call=>call.p_action),['preview']);
 assert.equal(ui.questions[0].name,'mycroclean-assistant');
 assert.equal(ui.questions[0].body.lotOwnershipPreview,true);
 assert.match(ui.area.textContent,/Lotto 156-2026 · MEMC/);
 assert.match(ui.area.textContent,/76 capi nel lotto/);
 assert.match(ui.area.textContent,/36 schede da aggiornare a Proprietà cliente/);
 const confirm=ui.button('Conferma proprietà cliente');
 confirm.click();confirm.click();await pause();
 assert.deepEqual(ui.calls.map(call=>call.p_action),['preview','commit']);
 assert.equal(ui.calls[1].p.version,'preview-hash');
 assert.equal(ui.calls[1].p.confirmed,true);
 assert.match(ui.area.textContent,/36 schede aggiornate.*76 capi/);
 ui.w.close();

 ui=await showProposal();ui.button('Annulla').click();assert.equal(ui.calls.length,1);ui.w.close();
 ui=await showProposal({contracts:2});
 assert.match(ui.area.textContent,/2 capi assegnati a un contratto/);
 assert.equal(ui.button('Conferma proprietà cliente'),undefined);ui.w.close();
 ui=await showProposal({unchanged:true});
 assert.match(ui.area.textContent,/già di proprietà/);
 assert.equal(ui.button('Conferma proprietà cliente'),undefined);ui.w.close();
 ui=await showProposal({conflict:true});ui.button('Conferma proprietà cliente').click();await pause();
 assert.match(ui.area.textContent,/record è cambiato/);ui.w.close();
 ui=await showProposal({allowed:false});assert.equal(ui.calls.length,0);ui.w.close();
 console.log('PASS ownership preview and counts, cancellation, confirmation, duplicate click, contracts, permissions and conflicts');
})().catch(error=>{console.error(error);process.exitCode=1});

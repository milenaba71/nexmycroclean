const fs=require('fs'),assert=require('node:assert/strict'),{JSDOM}=require('jsdom');
(async()=>{
const dom=new JSDOM('<div id="app"></div>',{url:'https://example.test',runScripts:'outside-only'}),w=dom.window;
const observers=[],Observer=w.MutationObserver;w.MutationObserver=class extends Observer{constructor(fn){super(fn);observers.push(this)}};
w.HTMLDialogElement.prototype.showModal=function(){this.open=true};
w.HTMLDialogElement.prototype.close=function(){this.open=false;w.setTimeout(()=>this.dispatchEvent(new w.Event('close')),0)};
const lots=[{id:89,client:'Test'},{id:91,client:'Test 2',archived:true}],calls=[],notices=[];let completeReply;
Object.assign(w,{cloudUser:{email:'test@example.test',name:'Test'},db:{lots},current:null,page:'Dashboard',washBusy:false,dryBusy:false,prodBusy:false,cloudBusy:false,lotBusy:()=>false,notify:m=>notices.push(m),userCan:()=>true,cloudDecorate(){},
 floor:{active:false,screen:'home',async openLot(id,phase){calls.push(['floor',id,phase]);this.screen='lot';w.openLot(id)}},
 openLot(id){calls.push(['lot',id]);w.current=lots.find(l=>l.id===id);w.page=w.current.archived?'Storico':'Lotti';w.document.querySelector('#app').innerHTML='<div class="heading"><h1>Lotto '+id+'</h1></div>'},
 AirtableOrdersCore:{evidence:()=>({totalMatches:0,pageSize:20,orders:[],totalPendingOrders:0})},
 airtableOrderUrl:()=> 'https://airtable.com/orders',esc:value=>String(value??''),
 appSupabase:{rpc:async name=>{calls.push(['rpc',name]);return {data:name==='laundry_assistant_briefing'?{today:'2026-12-10',name:'Test',deliveries:[{id:89,client:'Test',due:'2026-12-09',remaining:3,total:3}],assigned:[{title:'Piega',lots:[{id:91,client:'Test 2'}]}]}:name==='laundry_airtable_orders'?{orders:[]}:{canTrain:false,total:0}}},functions:{invoke:async()=>new Promise(resolve=>{completeReply=()=>resolve({data:{answer:'Controlla il Lotto 91. Il lotto 999 non è disponibile.',sources:[]}})})}}
});
w.sessionStorage.setItem('mycroclean-briefing-seen:test@example.test','true');
w.eval(fs.readFileSync('airtable-cards.js','utf8'));w.eval(fs.readFileSync('assistant-deliveries.js','utf8'));w.eval(fs.readFileSync('assistant-memory.js','utf8'));
w.eval(fs.readFileSync('office-assistant.js','utf8').replace("await import('./assistant-memory.js?v=20261216-proprieta-lotto');","await Promise.resolve();"));
const tick=()=>new Promise(r=>setTimeout(r,20)),q=s=>w.document.querySelector(s);
q('#mycrocleanAssistantButton').click();await tick();
const dialog=q('#mycrocleanAssistantDialog'),input=q('[data-conversation] textarea');
assert(dialog.open);assert(q('[data-assistant-lot="89"]'));assert(q('[data-assistant-lot="91"]'));
input.value='Domanda da conservare';dialog.scrollTop=145;q('[data-delivery-view="lots"]').scrollTop=21;
const originalInput=input,rpcBefore=calls.filter(c=>c[0]==='rpc').length;
q('[data-assistant-lot="89"]').click();await tick();assert.equal(w.current.id,89);assert(!dialog.open);assert(q('#assistantLotReturn button'));assert.equal(input.value,'Domanda da conservare');
// Back survives ordinary detail redraws and restores the same DOM and scroll position.
q('#app').replaceChildren();await tick();assert(q('#assistantLotReturn button'));q('#assistantLotReturn button').click();await tick();
assert(dialog.open);assert.equal(q('[data-conversation] textarea'),originalInput);assert.equal(input.value,'Domanda da conservare');assert.equal(dialog.scrollTop,145);assert.equal(q('[data-delivery-view="lots"]').scrollTop,21);assert.equal(calls.filter(c=>c[0]==='rpc').length,rpcBefore);assert(!q('#assistantLotReturn'));
// In-flight replies complete while the assistant is suspended; returning does not restart chat.
input.value='Quale lotto?';[...dialog.querySelectorAll('button')].find(b=>b.textContent==='Invia').click();await tick();q('[data-assistant-lot="89"]').click();await tick();completeReply();await tick();q('#assistantLotReturn button').click();await tick();
assert(q('[data-conversation] [data-assistant-lot="91"]'));assert(!q('[data-assistant-lot="999"]'));assert.equal([...dialog.querySelectorAll('button')].find(b=>b.textContent==='Invia').disabled,false);
// Department navigation uses the existing floor opener, archived office lots use normal opener.
w.floor.active=true;q('[data-conversation] [data-assistant-lot="91"]').click();await tick();assert(calls.some(c=>c[0]==='floor'&&c[1]===91&&c[2]==='entry'));assert(q('#assistantLotReturn'));q('#mycrocleanAssistantButton').click();await tick();assert(dialog.open);
w.lotBusy=()=>true;const opens=calls.filter(c=>c[0]==='lot').length;q('[data-assistant-lot="89"]').click();await tick();assert(dialog.open);assert.equal(calls.filter(c=>c[0]==='lot').length,opens);w.lotBusy=()=>false;
// Session changes invalidate the saved panel, rather than exposing the previous user's draft.
q('[data-assistant-lot="89"]').click();await tick();w.cloudUser=null;w.cloudDecorate();await tick();assert(!q('#assistantLotReturn'));assert.equal(q('[data-conversation]').textContent,'');
observers.forEach(o=>o.disconnect());w.close();console.log('PASS clickable delivery/task/chat lots, office and department navigation, back after redraw, preserved draft/chat/scroll, in-flight reply, busy guard, session reset, no extra RPC on return');
})().catch(e=>{console.error(e);process.exit(1)});

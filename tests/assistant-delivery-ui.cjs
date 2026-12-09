const fs=require('node:fs'),assert=require('node:assert/strict'),{JSDOM}=require('jsdom');
const dom=new JSDOM('<body><main></main><dialog><div data-briefing></div></dialog>',{runScripts:'outside-only'}),w=dom.window,document=w.document,host=document.querySelector('main');
w.eval(fs.readFileSync('supabase/functions/mycroclean-assistant/airtable-orders-core.js','utf8'));
w.eval(fs.readFileSync('assistant-deliveries.js','utf8'));
const row={id:1,client:'Cliente prova',due:'2026-11-27',total:3,remaining:2};
const draw=lots=>w.AssistantDeliveries.render(host,{briefing:{today:'2026-12-02',deliveries:lots}});
draw([{...row,nextDelivery:{status:'scheduled',date:'2026-12-04',time:'09:00',scope:'programma del reparto',source:'programma arrivi e consegne'}}]);
assert(host.textContent.includes('Consegna scaduta: 27/11/2026'));assert(host.textContent.includes('PROSSIMA CONSEGNA UTILE: 04/12/2026 · ore 09:00'));assert(host.textContent.includes('Data proposta: da confermare'));
host.replaceChildren();draw([{...row,nextDelivery:{status:'unavailable',reason:'Programma del reparto non disponibile.'}}]);assert(host.textContent.includes('Programma del reparto non disponibile.'));assert(!host.textContent.includes('PROSSIMA CONSEGNA UTILE:'));
host.replaceChildren();draw([row]);assert(host.textContent.includes('da verificare'));assert.equal(row.due,'2026-11-27');
const order=(id,due,remaining)=>({id,data:{code:id,clients:[{name:'<img src=x onerror=alert(1)>'}],due,quantity:10,remaining}});
const orders={metadata:{lastReadAt:'2026-12-01T10:00:00Z'},orders:[order('rec11111111111111','2026-11-25',4),order('rec22222222222222','2026-12-02',2),order('rec33333333333333','2026-11-01',0),order('rec44444444444444',null,1),order('rec55555555555555','2026-11-01',null)]};
host.replaceChildren();w.AssistantDeliveries.render(host,{briefing:{today:'2026-12-02',deliveries:[row]},orders});
const sections=[...host.querySelectorAll('section')];assert.deepEqual(sections.map(s=>s.dataset.deliveryId),['rec11111111111111','1','rec22222222222222','rec44444444444444','rec55555555555555']);
assert(sections[0].textContent.includes('4 ancora da consegnare su 10 ordinati'));assert(!sections[0].textContent.includes('PROSSIMA CONSEGNA UTILE'));assert.equal(host.querySelectorAll('img').length,0);assert(host.textContent.includes('<img src=x onerror=alert(1)>'));assert.equal(sections[0].querySelector('a').rel,'noopener noreferrer');assert(host.textContent.includes('non sommarle'));
// More than one page must still appear in the visible list.
const many={orders:Array.from({length:25},(_,i)=>order('order-'+i,'2026-12-03',1))};host.replaceChildren();w.AssistantDeliveries.render(host,{briefing:{today:'2026-12-02'},orders:many});assert.equal(host.querySelectorAll('section').length,25);
// Actual briefing loader: the two sources fail independently; no model call.
const source=fs.readFileSync('office-assistant.js','utf8');const fn=source.slice(source.indexOf('  async function loadBriefing('),source.indexOf('  function refresh(){'));
const dialog=document.querySelector('dialog');let calls=[];
const load=new Function('dialog','appSupabase','cloudUser','document','AssistantDeliveries',fn+'return loadBriefing;')(dialog,{rpc:async name=>{calls.push(name);return name==='laundry_assistant_briefing'?{data:{today:'2026-12-02',deliveries:[row]}}:{data:orders}}},{name:'Test'},document,w.AssistantDeliveries);
(async()=>{
 await load(()=>true);assert.equal(dialog.querySelectorAll('section').length,5);assert.equal(calls.length,2);
 const lotsPanel=dialog.querySelector('[data-delivery-view=lots]'),ceoPanel=dialog.querySelector('[data-delivery-view=ceo]');
 assert.equal(lotsPanel.hidden,false);assert.equal(ceoPanel.hidden,true);
 assert.equal(lotsPanel.querySelectorAll('[data-delivery-kind=order]').length,0);
 assert.equal(ceoPanel.querySelectorAll('[data-delivery-kind=lot]').length,0);
 const ceo=[...dialog.querySelectorAll('button')].find(b=>b.textContent==='CEO');ceo.click();
 assert.equal(lotsPanel.hidden,true);assert.equal(ceoPanel.hidden,false);assert.equal(ceo.getAttribute('aria-pressed'),'true');
 assert.equal(ceoPanel.querySelectorAll('section').length,4);
 [...dialog.querySelectorAll('button')].find(b=>b.textContent==='Lotti').click();assert.equal(lotsPanel.hidden,false);assert.equal(ceoPanel.hidden,true);

 const fail=new Function('dialog','appSupabase','cloudUser','document','AssistantDeliveries',fn+'return loadBriefing;')(dialog,{rpc:async name=>name==='laundry_assistant_briefing'?{data:{today:'2026-12-02',deliveries:[row]}}:{error:{message:'Offline'}}},{name:'Test'},document,w.AssistantDeliveries);
 await fail(()=>true);assert(dialog.textContent.includes('Ordini Airtable non disponibili'));assert(dialog.textContent.includes('Lotto 1'));assert(!dialog.textContent.includes('Nessuna consegna residua'));assert([...dialog.querySelectorAll('button')].some(b=>b.textContent.includes('Riprova')));
 const before=dialog.textContent;await load(()=>false);assert(dialog.textContent.includes('Controllo lotti'),'closed dialogs do not render stale results');
 dom.window.close();console.log('PASS unified visible list, mixed deadline order, pending quantities, all pages, source errors, safe text, links and preserved next-delivery lot guidance');
})().catch(e=>{console.error(e);dom.window.close();process.exitCode=1});

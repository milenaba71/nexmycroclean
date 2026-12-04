const fs=require('fs'),assert=require('node:assert/strict'),{JSDOM}=require('jsdom');
(async()=>{
const dom=new JSDOM('<div id="app"></div><dialog id="modal"></dialog>',{url:'https://example.test',runScripts:'outside-only'}),w=dom.window,tick=()=>new Promise(r=>setTimeout(r,0));
let lastCreate,calendarFails=false;
const rules=[{id:'a',clientId:'a',weekday:1,active:true,deliveryDays:7,deliveryTime:'08:00',start:'2026-01-01'},{id:'b',clientId:'b',weekday:3,active:true,deliveryDays:2,deliveryTime:'08:00',start:'2026-01-01'}];
const clients=[{id:'a',name:'Frettoli'},{id:'b',name:'Salentec'},{id:'c',name:'Senza programma'}];
Object.assign(w,{$:s=>w.document.querySelector(s),esc:x=>String(x??''),pLoad:async()=>{},pEditCalendar(){},drawClientProfile(){},detail(){},createLot(){throw Error('Must use calendar creation even without department')},prodDate:'2026-01-01',prod:{calendars:[]},PC:{dateAdd:d=>d},pDateTime:s=>s,ensureClients:()=>clients,clientByName:n=>clients.find(x=>x.name===n),catalogRows:()=>[],airtableOrders:[{id:'o',due:'2026-12-20'}],notify(){},cloudFlush:async()=>{},cloudRevision:1,cloudRequest:async()=>({}),cloudAccept(){},openLot(){},cloudDecorate(){},pError:e=>e.message,
pOptions:(options,selected,empty)=>`<option value="">${empty}</option>`+options.map(([id,n])=>`<option value="${id}">${n}</option>`).join(''),
newLot:async()=>{w.$('#modal').innerHTML='<form><label><select name="client"><option>Frettoli</option><option>Salentec</option><option>Senza programma</option></select></label><select name="airtableOrderId"><option value=""></option><option value="o">Ordine</option></select><input name="due" type="date" value="2026-12-04" required><input name="colli" value="1"><button type="submit">Crea lotto</button></form>';w.$('#modal').close=()=>{};},
appSupabase:{rpc:async(name,p)=>{if(p.p_action==='read')return calendarFails?{error:{message:'Offline'}}:{data:{schedules:rules,production:{data:{calendars:[]},revision:1,members:[]}}};lastCreate=p;return {data:{lot:{id:123}}};}}});
w.eval(fs.readFileSync('delivery-calendar-core.js','utf8'));w.ClientDelivery.nowRome=()=> '2026-12-04T10:00';
w.eval(fs.readFileSync('recurring-calendar.js','utf8'));await w.newLot();let form=w.$('#modal form');assert.equal(form.elements.due.value,'2026-12-07');assert(form.elements.due.readOnly);
form.elements.client.value='Salentec';form.elements.client.dispatchEvent(new w.Event('change'));assert.equal(form.elements.due.value,'2026-12-11');assert(form.elements.due.readOnly);
// Re-read rules before creation: even if preview is old, submit uses current calendar.
rules[1].deliveryDays=3;await w.createLot({target:form,preventDefault(){},submitter:form.querySelector('button')});assert.equal(lastCreate.p_payload.due,'2026-12-05');assert.equal(lastCreate.p_action,'lot_create_unplanned');
await w.newLot();form=w.$('#modal form');form.elements.airtableOrderId.value='o';form.elements.airtableOrderId.dispatchEvent(new w.Event('change'));assert.equal(form.elements.due.value,'2026-12-20');
form.elements.airtableOrderId.value='';form.elements.client.value='Senza programma';form.elements.client.dispatchEvent(new w.Event('change'));assert.equal(form.elements.due.value,'');assert(!form.elements.due.readOnly);
form.elements.due.value='2026-12-22';await w.createLot({target:form,preventDefault(){},submitter:form.querySelector('button')});assert.equal(lastCreate.p_payload.due,'2026-12-22');
await w.newLot();form=w.$('#modal form');rules.splice(0);lastCreate=null;await w.createLot({target:form,preventDefault(){},submitter:form.querySelector('button')});assert.equal(lastCreate,null,'Removed program cannot save obsolete automatic date');
calendarFails=true;await w.newLot();form=w.$('#modal form');assert(form.deliveryError);assert(form.querySelector('button').disabled);assert.equal(form.elements.due.value,'');
console.log('PASS delivery UI: automatic preview, client changes, refreshed program at save, order priority, manual missing-calendar date, general-client server route, failed reads cannot save stale dates');w.close();
})().catch(e=>{console.error(e);process.exit(1)});

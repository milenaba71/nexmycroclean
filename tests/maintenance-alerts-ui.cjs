const fs=require('fs'),assert=require('node:assert/strict'),{JSDOM}=require('jsdom');
(async()=>{
const dom=new JSDOM('<nav id="nav"><button id="productionNav"></button></nav><div id="app"><nav class="floor-tabs"></nav><textarea id="operatorDraft"></textarea></div><dialog id="modal"></dialog>',{runScripts:'outside-only',url:'https://example.test',pretendToBeVisual:true}),w=dom.window;
const id='10000000-0000-0000-0000-000000000001',uid='00000000-0000-0000-0000-000000000001';
let counts={due:1,overdue:2},uploads=0,completions=0,uploadFails=true,saveFails=true,lastPayload,alertsFail=false;
const plan={id,machine_id:'m',title:'Pulizia filtro',every_n:1,unit:'months',active:true,next_date:'2026-12-04',revision:1};
const d={today:'2026-12-04',plans:[plan],machines:[{id:'m',name:'Lavatrice'}],history:[]};
w.URL.createObjectURL=()=>`blob:photo-${Math.random()}`;w.URL.revokeObjectURL=()=>{};w.Image=class{set src(v){queueMicrotask(()=>this.onload())}};
Object.assign(w,{$:s=>w.document.querySelector(s),esc:x=>String(x??'').replaceAll('&','&amp;').replaceAll('<','&lt;').replaceAll('"','&quot;'),cloudUser:{email:'operator@test',name:'Operatore'},userCan:()=>true,pTickets(){},show(html){const m=w.document.querySelector('#modal');m.innerHTML=html;m.setAttribute('open','');},appSupabase:{auth:{getUser:async()=>({data:{user:{id:uid,email:'operator@test'}}})},storage:{from:()=>({upload:async()=>{uploads++;return uploadFails?{error:Error('offline')}:{data:{}}},download:async()=>({data:new w.Blob(['photo'])})})},rpc:async(name,{p_action,p})=>{
 if(p_action==='alerts'){if(alertsFail)throw Error('offline');return {data:{...counts,today:d.today}};}
 if(p_action==='complete'){completions++;lastPayload=p;if(saveFails)return {error:{message:'Connessione interrotta. Riprova.'}};counts={due:0,overdue:0};d.history=[{...p,plan_id:id,actor_name:'Operatore',plan_snapshot:plan,next_date:'2027-01-04'}];}
 return {data:d};
}}});
w.eval(fs.readFileSync('supabase/functions/mycroclean-assistant/maintenance-core.js','utf8'));
w.eval(fs.readFileSync('ordinary-maintenance.js','utf8'));const tick=()=>new Promise(r=>setTimeout(r,0));await tick();
const briefing=w.document.createElement('section');
d.plans.push(
 {...plan,title:'Intervento lontano',next_date:'2026-12-12'},
 {...plan,title:'Intervento scaduto',next_date:'2026-11-30'},
 {...plan,title:'Intervento disattivato',next_date:'2026-12-04',active:false},
 {...plan,title:'Intervento entro sette giorni',next_date:'2026-12-11'}
);
await w.OrdinaryMaintenance.showUpcoming(briefing,()=>true);
assert.deepEqual([...briefing.querySelectorAll('li')].map(row=>row.textContent),[
 'Scaduta · 30/11/2026 · Lavatrice · Intervento scaduto',
 'Da fare oggi · 04/12/2026 · Lavatrice · Pulizia filtro',
 'In scadenza · 11/12/2026 · Lavatrice · Intervento entro sette giorni'
]);
d.plans=[{...plan,next_date:'2027-01-04'}];
await w.OrdinaryMaintenance.showUpcoming(briefing,()=>true);
assert.match(briefing.textContent,/Nessuna manutenzione scaduta/);
d.plans=[plan];
const draft=w.document.querySelector('#operatorDraft');draft.value='Lavoro in corso';draft.focus();
assert.match(w.document.querySelector('#ordinaryMaintenanceNotice').textContent,/2 scadute · 1 da fare oggi/);assert.match(w.document.querySelector('#ordinaryMaintenanceFloor').textContent,/3 da fare/);
counts={due:2,overdue:3};await w.OrdinaryMaintenance.refreshAlerts(true);assert.equal(draft.value,'Lavoro in corso');assert.equal(w.document.activeElement,draft);assert.equal(w.document.querySelectorAll('#ordinaryMaintenanceNotice').length,1);
await w.OrdinaryMaintenance.open();w.document.querySelector('[data-om="complete"]').click();
const form=w.document.querySelector('#omForm');assert(form.elements.photos.required);assert.match(form.elements.photos.accept,/image\/jpeg/);
form.elements.work.value='Pulito filtro';form.elements.problems.value='Nessuna';form.querySelector('input[type="checkbox"]').checked=true;
form.reportValidity=()=>true;Object.defineProperty(form.elements.photos,'files',{value:[],configurable:true});
const submit=()=>form.onsubmit({preventDefault(){}});
await submit();assert.match(w.document.querySelector('#omError').textContent,/Allega/);assert.equal(uploads,0);assert.equal(completions,0);
const file=new w.File(['jpeg bytes'],'foto.jpg',{type:'image/jpeg'});Object.defineProperty(form.elements.photos,'files',{value:[file],configurable:true});
await submit();assert.equal(uploads,1);assert.equal(completions,0);assert.equal(form.elements.work.value,'Pulito filtro');assert.match(w.document.querySelector('#omError').textContent,/Foto non caricata/);assert(!form.elements.photos.disabled);
uploadFails=false;await submit();assert.equal(uploads,2);assert.equal(completions,1);assert.match(lastPayload.photos[0],new RegExp('^'+uid+'/'+lastPayload.request_id+'/'));
form.elements.notes.value='Nota ancora in modifica';form.elements.notes.focus();await w.OrdinaryMaintenance.refreshAlerts(true);assert.equal(w.document.querySelector('#omForm'),form);assert.equal(form.elements.notes.value,'Nota ancora in modifica');assert.equal(w.document.activeElement,form.elements.notes);
saveFails=false;await submit();assert.equal(uploads,2,'Retry reuses already uploaded evidence');assert.equal(completions,2);assert(!w.document.querySelector('#ordinaryMaintenanceNotice'));
w.document.querySelector('[data-om="history"]').click();assert.match(w.document.body.textContent,/Nota ancora in modifica/);w.document.querySelector('[data-om="photo"]').click();await tick();assert(w.document.querySelector('img[alt="Foto allegata alla manutenzione"]'));
counts={due:1,overdue:0};await w.OrdinaryMaintenance.refreshAlerts(true);alertsFail=true;await w.OrdinaryMaintenance.refreshAlerts(true);assert(w.document.querySelector('#ordinaryMaintenanceNotice'),'Last known alert survives connection failure');w.cloudUser=null;await w.OrdinaryMaintenance.refreshAlerts(true);assert(!w.document.querySelector('#ordinaryMaintenanceNotice'));
console.log('PASS notifications preserve draft/focus, counts and logout, mandatory photos, upload failure, retry without reupload, history photo');w.close();
})().catch(e=>{console.error(e);process.exit(1)});

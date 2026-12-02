const fs=require('node:fs'),assert=require('node:assert/strict'),vm=require('node:vm');
const {JSDOM}=require('jsdom');
const tick=()=>new Promise(r=>setImmediate(r));
(async()=>{
 const dom=new JSDOM('<main id="app"><section id="prodBody"></section></main><dialog id="modal"></dialog>',{url:'https://example.test',runScripts:'outside-only'}),w=dom.window,run=code=>vm.runInContext(code,dom.getInternalVMContext());
 const escape=s=>String(s??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
 Object.assign(w,{$:s=>w.document.querySelector(s),esc:escape,pLoad:async()=>{},pEditCalendar:()=>{},drawClientProfile:()=>{},newLot:()=>{},createLot:()=>{},detail:()=>{},pAdmin:()=>w.canManage,pError:e=>e.message,canManage:true,ensureClients:()=>[{id:'C1',name:'Cliente <esempio>'}],catalogRows:()=>[],calls:[],messages:[],prod:{calendars:[]},pDraw:()=>{w.drawn=true;},notify:s=>w.messages.push(s),
  show:html=>{const modal=w.$('#modal');modal.innerHTML=html;modal.setAttribute('open','');modal.close=()=>modal.removeAttribute('open');},
  appSupabase:{rpc:async(name,p)=>{w.calls.push({name,p});return w.fail?{error:{message:'SCHEDULE_REVISION_CONFLICT'}}:{data:{schedules:[],production:{data:{calendars:[]},revision:2,members:[]}}};}}
 });
 run(fs.readFileSync('recurring-calendar.js','utf8'));run("clientSchedules=Array.from({length:23},(_,i)=>({id:'s'+i,revision:1,clientId:'C1',weekday:1,deliveryDays:3,arrivalTime:'08:00',deliveryTime:'09:00',start:'2026-01-01',active:true}));");
 const draw=()=>run("document.getElementById('prodBody').innerHTML=fixedScheduleList(clientSchedules)");draw();run(fs.readFileSync('office-pagination.js','utf8'));w.$('#prodBody').append(w.document.createElement('span'));await tick();
 const bar=()=>w.$('[data-pagination-for="fixedScheduleTable"]');const visible=()=>[...w.document.querySelectorAll('#fixedScheduleTable tbody tr')].filter(r=>!r.classList.contains('office-page-hidden')&&!r.classList.contains('page-search-hidden'));
 assert(bar(),'pager installs when host is itself a table');assert.equal(visible().length,10);bar().querySelector('[data-page-next]').click();assert.equal(visible()[0].querySelector('[data-schedule-edit]').dataset.scheduleEdit,'s10');assert(bar().textContent.includes('Pagina 2 di 3'));
 const select=bar().querySelector('select');select.value='50';select.dispatchEvent(new w.Event('change'));assert.equal(visible().length,23);assert.equal(w.localStorage.getItem('mycroclean.office.pageSize.fixedScheduleTable'),'50');
 select.value='10';select.dispatchEvent(new w.Event('change'));w.$('#prodBody').insertAdjacentHTML('afterbegin','<input id="pageSearch">');await tick();w.document.querySelectorAll('#fixedScheduleTable tbody tr').forEach((r,i)=>r.classList.toggle('page-search-hidden',i!==22));w.$('#pageSearch').dispatchEvent(new w.Event('input',{bubbles:true}));await tick();assert.equal(visible().length,1);assert(bar().textContent.includes('1 risultati'));assert.equal(visible()[0].querySelector('[data-schedule-edit]').dataset.scheduleEdit,'s22');
 draw();await tick();assert.equal(w.document.querySelectorAll('[data-pagination-for="fixedScheduleTable"]').length,1);
 w.$('[data-schedule-remove="s0"]').click();assert(w.$('#scheduleRemoveForm'));assert.equal(w.calls.length,0);assert(w.$('#modal').textContent.includes('Cliente <esempio>'));assert.equal(w.$('#modal esempio'),null);w.$('[data-schedule-remove-cancel]').click();assert.equal(w.calls.length,0);
 w.removeSchedule('s0');w.fail=true;w.$('#scheduleRemoveForm').dispatchEvent(new w.Event('submit',{cancelable:true}));await tick();assert(w.$('#scheduleRemoveError').textContent.includes('collega'));assert.equal(w.$('#scheduleRemoveForm [type=submit]').disabled,false);
 w.fail=false;w.$('#scheduleRemoveForm').dispatchEvent(new w.Event('submit',{cancelable:true}));await tick();assert.equal(w.calls.at(-1).p.p_action,'remove');assert.equal(w.calls.at(-1).p.p_payload.id,'s0');assert.equal(w.calls.at(-1).p.p_payload.confirmed,true);assert.equal(w.drawn,true);
 w.canManage=false;run("clientSchedules=[{id:'s0',clientId:'C1',weekday:1,deliveryDays:3}]");draw();await tick();assert.equal(w.$('[data-schedule-remove]'),null);w.$('#modal').innerHTML='';w.removeSchedule('s0');assert.equal(w.$('#scheduleRemoveForm'),null);
 dom.window.close();console.log('PASS calendar controls: pagination on table host, size persistence, search results across pages, no duplicate pager, remove confirmation/cancel, errors, payload, escaping and read-only permissions.');
})().catch(error=>{console.error(error);process.exitCode=1;});

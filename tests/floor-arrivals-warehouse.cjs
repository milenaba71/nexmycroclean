const assert = require('node:assert/strict');
const fs = require('node:fs');
const { PGlite } = require('@electric-sql/pglite');
const { JSDOM } = require('jsdom');

async function main() {
 const db = new PGlite();
 const dom = new JSDOM('<dialog id="modal"></dialog>', { runScripts: 'outside-only', pretendToBeVisual: true });
 try {
  const appointments = [
   { id: 'arrival-a', clientId: 'A', arrival: '2026-12-14T08:00', due: '2026-12-16T09:00' },
   { id: 'arrival-b', clientId: 'B', arrival: '2026-12-14T09:00', due: '2026-12-17T09:00' },
   { id: 'arrival-c', clientId: 'A', arrival: '2026-12-21T08:00', due: '2026-12-23T09:00' },
   { id: 'cancelled', clientId: 'A', arrival: '2026-12-14T11:00', cancelled: true }
  ];
  await db.exec(`
   create role anon;
   create role authenticated;
   create schema auth;
   create schema laundry_private;
   create schema realtime;
   grant usage on schema laundry_private,realtime to authenticated;
   create table laundry_production(id boolean primary key, data jsonb);
   create table laundry_clients(id text primary key,data jsonb);
   create table auth.users(id uuid primary key,email text);
   create table public.laundry_members(email text primary key,name text);
   create table laundry_private.client_schedules(data jsonb);
   create table realtime.messages(payload jsonb,event text,topic text,private boolean,extension text);
   alter table realtime.messages enable row level security;
   grant select on realtime.messages to authenticated;
   create function realtime.topic() returns text language sql as
    $$select current_setting('realtime.topic',true)$$;
   create function realtime.send(jsonb,text,text,boolean) returns void language sql as
    $$insert into realtime.messages values($1,$2,$3,$4,'broadcast')$$;
   create function laundry_private.client_calendar(text,jsonb) returns jsonb language sql security definer as
    $$select jsonb_build_object(
     'production',jsonb_build_object('data',data),
     'schedules',(select coalesce(jsonb_agg(data),'[]') from laundry_private.client_schedules)
    ) from public.laundry_production where id$$;
   create function auth.uid() returns uuid language sql as
    $$select current_setting('test.user_id')::uuid$$;
   create function laundry_private.laundry_authenticated(text,jsonb) returns jsonb language sql as
    $$select '{}'::jsonb$$;
   create function laundry_private.require_permission(text) returns void language plpgsql as
    $$begin if current_setting('test.can_work',true) is distinct from 'on' then raise exception 'FORBIDDEN'; end if; end$$;
   set test.user_id='10000000-0000-0000-0000-000000000001';
   set test.can_work='on';
  `);
  await db.query('insert into laundry_production values(true,$1)', [JSON.stringify({ calendars: appointments })]);
  await db.exec(`
   insert into laundry_clients values ('A','{"name":"Clínica & figli"}'),('B','{"name":"Altro cliente"}');
   insert into laundry_private.client_schedules values
    ('{"clientId":"A","active":true,"weekday":1,"deliveryDays":2,"arrivalTime":"08:00","deliveryTime":"09:00"}');
  `);
  await db.exec(fs.readFileSync('sql/calendar-warehouse-arrivals.sql','utf8'));
  await db.exec(`
   insert into auth.users values
    ('10000000-0000-0000-0000-000000000001','uno@example.test'),
    ('10000000-0000-0000-0000-000000000002','due@example.test'),
    ('10000000-0000-0000-0000-000000000003','Precedente@example.test');
   insert into public.laundry_members values
    ('uno@example.test','Operatore <uno>'),('due@example.test','Operatore due'),
    ('precedente@example.test','Operatore precedente');
   insert into laundry_private.calendar_warehouse_arrivals(appointment_id,arrival,marked_by)
   values ('legacy','2026-12-07T08:00','10000000-0000-0000-0000-000000000003');
  `);
  await db.exec(fs.readFileSync('sql/floor-calendar-live.sql','utf8'));
  await db.exec(fs.readFileSync('sql/calendar-warehouse-arrival-operator.sql','utf8'));
  const rpc = async (start, id, arrival, received) =>
   (await db.query('select public.laundry_calendar_warehouse_arrivals($1,$2,$3,$4) as data',
    [start, id, arrival, received])).rows[0].data;

  const readReceipts=async week=>(await db.query('select public.laundry_calendar_warehouse_arrival_read($1) as data',[week])).rows[0].data;

  await db.exec('set role anon');
  await assert.rejects(() => readReceipts('2026-12-14'), /permission denied/);
  await assert.rejects(() => rpc('2026-12-14'), /permission denied/);
  await assert.rejects(() => db.query('select public.laundry_floor_calendar()'), /permission denied/);
  await db.exec('set role authenticated');
  assert.deepEqual(await readReceipts('2026-12-07'),[
   {id:'legacy',arrival:'2026-12-07T08:00',markedByName:'Operatore precedente'}
  ]);
  await assert.rejects(() => rpc(null,'cancelled','2026-12-14T11:00',true), /APPOINTMENT_UNAVAILABLE/);
  await assert.rejects(() => rpc(null,'arrival-a','2026-12-14T09:00',true), /APPOINTMENT_UNAVAILABLE/);

  const w = dom.window;
  const $ = selector => w.document.querySelector(selector);
  const esc = value => String(value ?? '').replace(/[&<>"']/g, char =>
   ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[char]);
  const dateAdd = (day, offset) => new Date(Date.parse(day) + offset * 86400000).toISOString().slice(0,10);
  const weekday = day => new Date(day).getUTCDay();
  let mayWrite=true, mayCreate=false, rejectReceipt=false;
  let operation, receiveChange, removedChannels=0, snapshotReads=0;
  const openedLots=[],openedForms=[];
  const cloudUser={email:'operatore@example.test'};
  const channel={
   on(type,options,callback){
    assert.equal(type,'broadcast');
    assert.equal(options.event,'changed');
    receiveChange=callback;
    return this;
   },
   subscribe(){return this;}
  };
  Object.assign(w, {
   $, esc, attr: esc, F: {}, busy: () => false,
   userCan: capability => capability==='lots_create'?mayCreate:mayWrite,
   cloudUser, cloudStopped:false, cloudQueue:[], db:{lots:[]},
   async cloudRequest(action){
    assert.equal(action,'snapshot');
    snapshotReads++;
    return {user:cloudUser,db:{lots:[{id:139}]}};
   },
   cloudAccept(snapshot,redraw){assert.equal(redraw,false);w.db=snapshot.db;},
   notify(message){throw Error(message);},
   async newLot(orderId,appointmentId){
    openedForms.push([orderId,appointmentId]);
    w.show('<form><input name="calendarId" value="'+esc(appointmentId)+'"></form>');
   },
   PC: { dateAdd, weekday }, monday: day => dateAdd(day, -((weekday(day)+6)%7)),
   weekDays: ['Domenica','Lunedì','Martedì','Mercoledì','Giovedì','Venerdì','Sabato'],
   Intl: { DateTimeFormat: function () { return { format: () => '2026-12-14' }; } },
   button: (label, action, kind, attrs = '') => '<button '+attrs+'>'+label+'</button>',
   show: markup => { $('#modal').innerHTML = markup; $('#modal').setAttribute('open',''); },
   clientName: id => id,
   calendarDepartmentName: () => 'Reparto A',
   calendarError: error => error.message,
   appSupabase: {
    channel(topic,options){
     assert.equal(topic,'mycroclean:calendar');
     assert.equal(options.config.private,true);
     return channel;
    },
    removeChannel(){removedChannels++;},
    async rpc(name,args){
     if(name==='laundry_floor_calendar')return {data:(await db.query('select public.laundry_floor_calendar() as data')).rows[0].data};
     if(name==='laundry_calendar_warehouse_arrival_read')return {data:await readReceipts(args.p_start)};
     if(rejectReceipt){
      operation=Promise.resolve();
      return {error:{message:'Offline'}};
     }
     operation=rpc(args.p_start,args.p_appointment,args.p_arrival,args.p_received);
     return {data:await operation};
    }
   }
  });
  const source = fs.readFileSync('operator-view.js', 'utf8');
  w.eval(source.slice(source.indexOf('function floorCalendarWeek('),source.indexOf('F.products=function')));
  const checkboxes = () => [...w.document.querySelectorAll('[data-warehouse-arrival]')];
  const closeCalendar = () => {
   $('#modal').removeAttribute('open');
   $('#modal').dispatchEvent(new w.Event('close'));
  };
  $('#modal').close=closeCalendar;
  w.F.openLot=async (id,phase)=>{
   assert.equal($('#modal').open,false);
   assert((await readReceipts('2026-12-14')).some(row=>row.id==='arrival-b'),'receipt is saved before opening Entry');
   openedLots.push([id,phase]);
  };
  const waitUntil=async condition=>{
   for(let i=0;i<60&&!condition();i++)await new Promise(resolve=>setTimeout(resolve,25));
   assert(condition());
  };
  const toggle = async (checkbox, value) => {
   checkbox.checked = value;
   checkbox.dispatchEvent(new w.Event('change', { bubbles: true }));
   await operation;
   await new Promise(resolve => setImmediate(resolve));
  };
  await w.F.arrivals();
  assert.equal(checkboxes().length,2,$('#modal').textContent);
  assert.match($('[data-arrivals-fixed]').textContent,/Mercoledì 09:00/);
  assert.match($('[data-arrivals-results]').textContent,/Riconsegna del pulito/);
  assert(!checkboxes()[0].disabled);
  await toggle(checkboxes()[0],true);
  for(let i=0;i<60&&!$('[data-arrival-operator]');i++)await new Promise(resolve=>setTimeout(resolve,25));
  assert(checkboxes()[0].checked);
  assert.equal(checkboxes()[0].closest('label').querySelector('[data-arrival-operator]').textContent,'Operatore <uno>');
  assert.equal($('uno'),null);
  assert.match(checkboxes()[0].closest('li').querySelector('strong').getAttribute('style'),/#dff5e7/);
  assert(!checkboxes()[1].checked);
  assert.match($('[data-warehouse-status]').textContent,/Serve il permesso di creare lotti/);
  assert.deepEqual(openedLots,[]);
  assert.deepEqual(openedForms,[]);

  await db.exec("set test.user_id='10000000-0000-0000-0000-000000000002'; set test.can_work='off'");
  mayWrite = false;
  closeCalendar();
  await w.F.arrivals();
  assert(checkboxes()[0].checked && checkboxes()[0].disabled,'another viewer sees the saved arrival');
  assert.equal($('[data-arrival-operator]').textContent,'Operatore <uno>','another station reads the original operator, not its own user');
  await assert.rejects(() => rpc(null,'arrival-a','2026-12-14T08:00',false), /FORBIDDEN/);
  assert.deepEqual(await rpc('2026-12-21'),[]);

  const search = $('#floorArrivalsSearch');
  search.value = 'clinica reparto';
  search.dispatchEvent(new w.Event('input'));
  assert.equal(checkboxes().length,1);
  assert(checkboxes()[0].checked);

  await db.exec("set test.can_work='on'");
  assert.deepEqual(await rpc(null,'arrival-a','2026-12-14T08:00',true),{received:true});
  assert.equal((await readReceipts('2026-12-14'))[0].markedByName,'Operatore <uno>');
  mayWrite = true;
  closeCalendar();
  await w.F.arrivals();
  await toggle(checkboxes()[0],false);
  assert(!checkboxes()[0].checked);
  assert.equal($('[data-arrival-operator]'),null);
  assert.equal(checkboxes()[0].closest('li').querySelector('strong').getAttribute('style'),null);
  assert.deepEqual(await rpc('2026-12-14'),[]);
  assert.deepEqual(openedLots,[],'unchecking does not open Entry');
  assert.deepEqual(openedForms,[],'unchecking does not open a new lot form');

  const searchLive=$('#floorArrivalsSearch');
  searchLive.value='nuovo cliente';
  searchLive.dispatchEvent(new w.Event('input'));
  assert.equal(checkboxes().length,0);
  await db.exec('reset role');
  await db.exec(`
   insert into laundry_clients values ('NEW','{"name":"Nuovo cliente"}');
   update laundry_production set data=data||'{"machines":[]}'::jsonb;
  `);
  const countSignals=async()=>Number((await db.query("select count(*) as count from realtime.messages where topic='mycroclean:calendar'")).rows[0].count);
  assert.equal(await countSignals(),2,'unrelated production edits do not send a calendar signal');
  const added={id:'office-new',clientId:'NEW',arrival:'2026-12-18T10:00',due:'2026-12-19T12:00'};
  await db.query("update laundry_production set data=jsonb_set(data,'{calendars}',(data->'calendars')||$1::jsonb)",[JSON.stringify([added])]);
  assert.equal(await countSignals(),3,'an appointment saved by the office sends a signal');
  await db.exec("set role authenticated; set realtime.topic='mycroclean:calendar'");
  const broadcast=(await db.query('select payload,private from realtime.messages limit 1')).rows[0];
  assert.deepEqual(broadcast,{payload:{},private:true});
  receiveChange();
  for(let i=0;i<60&&!checkboxes().length;i++)await new Promise(resolve=>setTimeout(resolve,25));
  assert.equal($('#floorArrivalsSearch'),searchLive,'filter input survives automatic refresh');
  assert.equal(searchLive.value,'nuovo cliente');
  assert.equal(checkboxes().length,1);
  assert.match(checkboxes()[0].closest('li').textContent,/Nuovo cliente/);
  closeCalendar();
  assert.equal(removedChannels,3);

  await w.F.arrivals();
  rejectReceipt=true;
  await toggle(checkboxes()[1],true);
  assert.match($('[data-warehouse-status]').textContent,/Modifica non confermata/);
  assert.equal(openedLots.length,0);
  assert.equal(openedForms.length,0);
  rejectReceipt=false;
  await db.exec('reset role');
  await db.exec(`
   update laundry_production
   set data=jsonb_set(data,'{calendars,1,lotId}','139'::jsonb);
   set role authenticated;
  `);
  await toggle(checkboxes()[1],true);
  await waitUntil(()=>openedLots.length===1);
  assert.deepEqual(openedLots,[[139,'entry']],'opens a lot linked by the office after the calendar was opened');
  assert.equal(snapshotReads,1,'an uncached lot is loaded through a read-only snapshot');
  assert.deepEqual(openedForms,[]);

  mayCreate=true;
  await w.F.arrivals();
  await toggle(checkboxes()[0],true);
  await waitUntil(()=>openedForms.length===1);
  assert.deepEqual(openedForms,[['','arrival-a']],'unlinked arrival opens the existing form for the exact appointment');
  assert.equal($('#modal form').elements.calendarId.value,'arrival-a');
  assert.equal(openedLots.length,1);
  console.log('PASS floor calendar: shared receipts and names, live office updates, save before opening Entry, and exact new-lot form for an unlinked arrival');
 } finally {
  dom.window.close();
  await db.close();
 }
}

main().catch(error => { console.error(error); process.exitCode = 1; });

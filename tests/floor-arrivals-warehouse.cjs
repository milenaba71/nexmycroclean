const assert = require('node:assert/strict');
const fs = require('node:fs');
const { PGlite } = require('@electric-sql/pglite');
const { JSDOM } = require('jsdom');

async function main() {
 const db = new PGlite();
 const dom = new JSDOM('<dialog id="modal"></dialog>', { runScripts: 'outside-only' });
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
   grant usage on schema laundry_private to authenticated;
   create table laundry_production(id boolean primary key, data jsonb);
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
  await db.exec(fs.readFileSync('sql/calendar-warehouse-arrivals.sql','utf8'));
  const rpc = async (start, id, arrival, received) =>
   (await db.query('select public.laundry_calendar_warehouse_arrivals($1,$2,$3,$4) as data',
    [start, id, arrival, received])).rows[0].data;

  await db.exec('set role anon');
  await assert.rejects(() => rpc('2026-12-14'), /permission denied/);
  await db.exec('set role authenticated');
  await assert.rejects(() => rpc(null,'cancelled','2026-12-14T11:00',true), /APPOINTMENT_UNAVAILABLE/);
  await assert.rejects(() => rpc(null,'arrival-a','2026-12-14T09:00',true), /APPOINTMENT_UNAVAILABLE/);

  const w = dom.window;
  const $ = selector => w.document.querySelector(selector);
  const esc = value => String(value ?? '').replace(/[&<>"']/g, char =>
   ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[char]);
  const dateAdd = (day, offset) => new Date(Date.parse(day) + offset * 86400000).toISOString().slice(0,10);
  const weekday = day => new Date(day).getUTCDay();
  let mayWrite = true;
  let operation;
  Object.assign(w, {
   $, esc, attr: esc, F: {}, busy: () => false, userCan: () => mayWrite,
   PC: { dateAdd, weekday }, monday: day => dateAdd(day, -((weekday(day)+6)%7)),
   weekDays: ['Domenica','Lunedì','Martedì','Mercoledì','Giovedì','Venerdì','Sabato'],
   Intl: { DateTimeFormat: function () { return { format: () => '2026-12-14' }; } },
   button: (label, action, kind, attrs = '') => '<button '+attrs+'>'+label+'</button>',
   show: markup => { $('#modal').innerHTML = markup; $('#modal').setAttribute('open',''); },
   clientName: id => id === 'A' ? 'Clínica & figli' : 'Altro cliente',
   calendarDepartmentName: () => 'Reparto A',
   calendarError: error => error.message,
   appSupabase: { rpc: async (name, args) => {
    if (name === 'laundry_client_calendar') return { data: {
     schedules: [{ clientId: 'A', active: true, weekday: 1, deliveryDays: 2, arrivalTime: '08:00', deliveryTime: '09:00' }],
     production: { data: { calendars: appointments } }
    }};
    operation = rpc(args.p_start, args.p_appointment, args.p_arrival, args.p_received);
    return { data: await operation };
   }}
  });
  const source = fs.readFileSync('operator-view.js', 'utf8');
  w.eval(source.slice(source.indexOf('function floorCalendarWeek('),source.indexOf('F.products=function')));
  const checkboxes = () => [...w.document.querySelectorAll('[data-warehouse-arrival]')];
  const toggle = async (checkbox, value) => {
   checkbox.checked = value;
   checkbox.dispatchEvent(new w.Event('change', { bubbles: true }));
   await operation;
   await new Promise(resolve => setImmediate(resolve));
  };
  await w.F.arrivals();
  assert.equal(checkboxes().length,2,'only the two scheduled arrivals show a checkbox');
  assert.match($('[data-arrivals-fixed]').textContent,/Mercoledì 09:00/);
  assert.match($('[data-arrivals-results]').textContent,/Riconsegna del pulito/);
  assert(!checkboxes()[0].disabled);
  await toggle(checkboxes()[0],true);
  assert(checkboxes()[0].checked);
  assert.match(checkboxes()[0].closest('li').querySelector('strong').getAttribute('style'),/#dff5e7/);
  assert(!checkboxes()[1].checked);

  await db.exec("set test.user_id='10000000-0000-0000-0000-000000000002'; set test.can_work='off'");
  mayWrite = false;
  await w.F.arrivals();
  assert(checkboxes()[0].checked && checkboxes()[0].disabled,'another viewer sees the saved arrival');
  await assert.rejects(() => rpc(null,'arrival-a','2026-12-14T08:00',false), /FORBIDDEN/);
  assert.deepEqual(await rpc('2026-12-21'),[]);

  const search = $('#floorArrivalsSearch');
  search.value = 'clinica reparto';
  search.dispatchEvent(new w.Event('input'));
  assert.equal(checkboxes().length,1);
  assert(checkboxes()[0].checked);

  await db.exec("set test.can_work='on'");
  mayWrite = true;
  await w.F.arrivals();
  await toggle(checkboxes()[0],false);
  assert(!checkboxes()[0].checked);
  assert.equal(checkboxes()[0].closest('li').querySelector('strong').getAttribute('style'),null);
  assert.deepEqual(await rpc('2026-12-14'),[]);
  console.log('PASS warehouse arrivals: access, scoped appointments, shared persistence, green highlight, search, uncheck and delivery labels');
 } finally {
  dom.window.close();
  await db.close();
 }
}

main().catch(error => { console.error(error); process.exitCode = 1; });

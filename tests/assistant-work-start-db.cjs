const fs = require('node:fs');
const assert = require('node:assert/strict');
const { PGlite } = require(process.env.PGLITE_PATH || '@electric-sql/pglite');

(async () => {
  const db = new PGlite();
  await db.exec(`
    create schema laundry_private;
    create role anon;
    create role authenticated;
    grant usage on schema laundry_private to authenticated;
    create table laundry_lots(id bigint primary key, data jsonb);
    create table laundry_members(email text primary key, name text);
    create table laundry_audit(created_at timestamptz, actor_email text, action text, details jsonb);
    create function laundry_private.laundry_authenticated(text,jsonb) returns jsonb language sql as
      $$select '{"user":{"email":"nina@example.invalid"}}'::jsonb$$;
    create function laundry_private.require_permission(text) returns void language plpgsql as $$
      begin if current_setting('test.allowed',true) is distinct from 'yes' then raise exception 'PERMISSION_DENIED';end if;end$$;
    select set_config('test.allowed','yes',false);
  `);
  const reportMigration = fs.readFileSync('supabase/migrations/20261130102603_assistant_recorded_work_report.sql', 'utf8');
  await db.exec(reportMigration.split('create function laundry_private.assistant_work(')[0]);
  const migration = fs.readdirSync('supabase/migrations').find(name => name.endsWith('_assistant_work_start.sql'));
  await db.exec(fs.readFileSync(`supabase/migrations/${migration}`, 'utf8'));
  await db.exec(`
    insert into laundry_members values ('nina@example.invalid','Nina Test'),('other@example.invalid','Altro Test');
    insert into laundry_lots values
      (22,'{"client":"Cliente A","archived":true}'),
      (144,'{"client":"Cliente B","events":[{"actor":"Nina Test","code":"BC","action":"Piegatura completata","time":"15/07/2026, 00:01:00"}],"rows":[{"code":"BY","foldedBy":"Nina Test","foldedAt":"2026-07-14T05:10:00Z"}]}'),
      (12,'{"client":"Cliente C","events":[{"actor":"Nina Test","code":"BC","action":"Uscita","at":"2026-07-14T10:52:00Z"},{"actor":"Nina Test","code":"B8","action":"Entrata","at":"bad date"}]}');
    insert into laundry_audit values
      ('2026-07-14T05:00:00Z','other@example.invalid','lot_create','{"id":22}'),
      ('2026-07-14T05:12:00Z','nina@example.invalid','lot_create','{"id":144}'),
      ('2026-07-14T05:44:00Z','nina@example.invalid','product_fold_scan','{"lotId":144}'),
      ('2026-07-14T05:50:00Z','nina@example.invalid','product_fold_scan','{"lotId":22}'),
      ('2026-07-14T06:10:00Z','nina@example.invalid','lot_acquire','{"lot_id":12}');
    insert into laundry_private.lot_work_openings values
      ('nina@example.invalid','2026-07-14',144,'fold','2026-07-14T05:03:00Z');
    set role authenticated;
  `);
  const report = async (user='test nina', period='2026-07-14', phase='all', lot=null) =>
    (await db.query('select public.laundry_assistant_work_start($1,$2,$3,$4) as report',[user,period,phase,lot])).rows[0].report;

  const [beginning] = (await report()).people;
  assert.equal(beginning.name, 'Nina Test');
  assert.equal(beginning.start.event, 'opening');
  assert.equal(beginning.start.timeRome, '07:03:00');
  assert.equal(beginning.firstWork.source, 'folded_at');
  assert.equal(beginning.firstWork.timeRome, '07:10:00');
  assert.equal(beginning.evidence.scan.timeRome, '07:44:00');
  assert.equal(beginning.evidence.scan.lot, 144);
  assert.equal(beginning.evidence.creation.timeRome, '07:12:00');
  assert.equal((await report('nina','2026-07-14','fold',22)).people[0].start.source, 'product_fold_scan');
  assert.equal((await report('nina','2026-07-14','out')).people[0].start.timeRome, '12:52:00');
  assert.equal((await report('nina','2026-07-15','fold')).people[0].start.timeRome, '00:01:00');
  assert.equal((await report('nina','2026-07-14','entry',12)).people[0].firstWork.timeRome, '08:10:00');
  assert.equal((await report('not an operator')).people.length, 0);
  assert.equal((await report('other')).people[0].firstWork, null);
  await assert.rejects(() => report('nina','2026-02-31'), /INVALID_WORK_START_FILTER/);
  await assert.rejects(() => db.query('select * from laundry_private.lot_work_openings'), /permission denied/);
  await assert.rejects(() => db.query("select public.laundry_record_lot_work_open(12,'quality')"), /INVALID_LOT_WORK_OPEN/);
  await db.query("select public.laundry_record_lot_work_open(12,'fold')");
  const opened = (await report('nina','today','fold',12)).people[0].evidence.opening;
  await db.query("select public.laundry_record_lot_work_open(12,'fold')");
  assert.deepEqual((await report('nina','today','fold',12)).people[0].evidence.opening, opened);
  await db.query("select public.laundry_record_lot_work_open(22,'fold')");
  assert.equal((await report('nina','today','fold',22)).people.length, 0);
  await db.exec("select set_config('test.allowed','no',false)");
  await assert.rejects(() => report(), /PERMISSION_DENIED/);
  await assert.rejects(() => db.query("select public.laundry_record_lot_work_open(12,'fold')"), /PERMISSION_DENIED/);
  await db.exec('set role anon');
  await assert.rejects(() => report(), /permission denied/);
  console.log('PASS: chronological first lot, Roman time and date, history, archival, daily opening deduplication, and permissions');
  await db.close();
})().catch(error => { console.error(error); process.exitCode = 1; });

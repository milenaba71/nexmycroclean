const assert = require('node:assert/strict');
const fs = require('node:fs');
const { PGlite } = require(process.env.PGLITE_PATH);

const emails = ['alice', 'bruno', 'carla', 'diego', 'elsa', 'fabio', 'gina', 'inactive'].map(name => `${name}@test.invalid`);
const [alice, bruno, carla, diego, , , , inactive] = emails;
const uid = index => `00000000-0000-0000-0000-${String(index + 1).padStart(12, '0')}`;
const id = '10000000-0000-0000-0000-000000000001';
const second = '10000000-0000-0000-0000-000000000002';

async function setup() {
  const pg = new PGlite();
  await pg.exec(`
    create role anon;
    create role authenticated;
    create schema laundry_private;
    create schema auth;
    create schema vault;
    create schema extensions;
    create schema cron;
    create table vault.decrypted_secrets(name text, decrypted_secret text);
    create function extensions.hmac(text, text, text) returns bytea language sql as $$select '\\x00'::bytea$$;
    create table cron.jobs(name text, expression text, statement text);
    create function cron.schedule(text,text,text) returns void language sql as $$insert into cron.jobs values ($1,$2,$3)$$;
    create table auth.users(id uuid, email text);
    create function auth.uid() returns uuid language sql as $$select nullif(current_setting('test.uid',true),'')::uuid$$;
    create table public.laundry_members(email text primary key, name text, active boolean);
  `);
  for (const [index, email] of emails.entries()) {
    await pg.query('insert into auth.users values ($1,$2)', [uid(index), email]);
    await pg.query('insert into laundry_members values ($1,$2,$3)', [email, email.split('@')[0], email !== inactive]);
  }
  const migration = fs.readdirSync('supabase/migrations').find(name => name.endsWith('_video_calls.sql'));
  await pg.exec(fs.readFileSync(`supabase/migrations/${migration}`, 'utf8'));
  return pg;
}

async function run() {
  const pg = await setup();
  const user = email => pg.query("select set_config('test.uid',$1,false)", [uid(emails.indexOf(email))]);
  const call = async (action, data = {}) => (await pg.query('select public.laundry_video_call($1,$2) data', [action, JSON.stringify(data)])).rows[0].data;
  const guest = async (action, data = {}) => (await pg.query('select public.laundry_video_guest($1,$2) data', [action, JSON.stringify(data)])).rows[0].data;

  await pg.exec('set role anon');
  await assert.rejects(() => call('invites'), /permission denied/);
  await pg.exec('set role authenticated');
  await assert.rejects(() => call('invites'), /VIDEO_FORBIDDEN/);
  await user(inactive);
  await assert.rejects(() => call('invites'), /VIDEO_FORBIDDEN/);
  await user(alice);
  await assert.rejects(() => pg.query('select * from laundry_private.video_signals'), /permission denied/);
  await assert.rejects(() => call('start', { id, recipients: emails.slice(1, 7) }), /VIDEO_INVALID_RECIPIENTS/);
  await assert.rejects(() => call('start', { id, recipients: [inactive] }), /VIDEO_INVALID_RECIPIENTS/);
  await assert.rejects(() => call('start', { id, recipients: [alice] }), /VIDEO_INVALID_RECIPIENTS/);
  assert.deepEqual(await call('ice'), []);
  await pg.exec("reset role; insert into vault.decrypted_secrets values ('video_turn_url','turns:relay.test.invalid:443'), ('video_turn_secret','relay-secret-fixture'); set role authenticated");
  const [relay] = await call('ice');
  assert.equal(relay.urls, 'turns:relay.test.invalid:443');
  assert.match(relay.username, /:\S+$/);
  assert.equal(relay.credential, 'AA==');
  const recipients = [bruno, carla, diego];
  assert.deepEqual(await call('start', { id, recipients }), { ok: true });
  assert.deepEqual(await call('start', { id, recipients: recipients.toReversed() }), { ok: true });
  await assert.rejects(() => call('start', { id, recipients: [bruno] }), /VIDEO_ROOM_NOT_FOUND/);
  await assert.rejects(() => call('start', { id: second, recipients: [bruno] }), /VIDEO_BUSY/);
  const alicePeer = (await call('poll', { id })).self;
  const carlaPeer = (await call('poll', { id })).people.find(person => person.name === 'carla').id;
  assert.equal((await call('poll', { id })).people.length, 3);

  await user(emails[4]);
  assert.deepEqual(await call('invites'), []);
  await assert.rejects(() => call('join', { id }), /VIDEO_ROOM_NOT_FOUND/);
  await assert.rejects(() => call('poll', { id }), /VIDEO_ROOM_NOT_FOUND/);
  await user(diego);
  assert.equal((await call('invites'))[0].host_name, 'alice');
  assert.deepEqual(await call('decline', { id }), { ok: true });
  assert.deepEqual(await call('join', { id }), { ended: true });
  await user(bruno);
  assert.deepEqual(await call('join', { id }), { ok: true });
  assert.deepEqual(await call('join', { id }), { ok: true });
  assert.deepEqual((await call('poll', { id })).people.map(person => person.name), ['alice']);
  assert.deepEqual(await call('signal', { id, peer: carlaPeer, kind: 'offer', sdp: 'v=0\r\nprivate' }), { peer_left: true });
  await user(carla);
  assert.deepEqual(await call('join', { id }), { ok: true });
  assert.deepEqual((await call('poll', { id })).people.map(person => person.name), ['alice', 'bruno']);
  const offer = { id, peer: alicePeer, kind: 'offer', sdp: 'v=0\r\nprivate' };
  assert.deepEqual(await call('signal', offer), { ok: true });
  assert.deepEqual(await call('signal', { ...offer, sdp: 'v=0\r\ndifferent' }), { ok: true });
  await user(bruno);
  assert.deepEqual((await call('poll', { id })).signals, []);
  await user(alice);
  assert.deepEqual((await call('poll', { id })).signals, [{ peer: carlaPeer, type: 'offer', sdp: offer.sdp }]);
  await user(bruno);
  await call('leave', { id });
  await user(alice);
  assert.equal((await call('poll', { id })).people.find(person => person.name === 'bruno').state, 'left');
  await call('leave', { id });
  await user(carla);
  assert.equal((await call('poll', { id })).ended, true);
  await call('start', { id: second, recipients: [alice] });
  await pg.exec("reset role; update laundry_private.video_rooms set created_at = now() - interval '100 seconds' where id = '" + second + "'; set role authenticated");
  await user(alice);
  assert.deepEqual(await call('invites'), []);
  assert.deepEqual(await call('join', { id: second }), { ended: true });

  const guestRoom = '10000000-0000-0000-0000-000000000003';
  const token = '31'.repeat(16);
  const session = '24'.repeat(16);
  const reuseAttempt = '45'.repeat(16);
  await assert.rejects(() => call('start', { id: guestRoom, recipients: emails.slice(1, 6), guest_token: token }), /VIDEO_INVALID_RECIPIENTS/);
  assert.deepEqual(await call('start', { id: guestRoom, recipients: [], guest_token: token }), { ok: true });
  assert.deepEqual(await call('start', { id: guestRoom, recipients: [], guest_token: token }), { ok: true });
  const hostRoom = await call('poll', { id: guestRoom });
  assert.deepEqual(hostRoom.people.map(({ name, state, guest }) => ({ name, state, guest })), [{ name: 'Ospite', state: 'invited', guest: true }]);
  await pg.exec('set role anon');
  await assert.rejects(() => call('invites'), /permission denied/);
  await assert.rejects(() => guest('start', { id: guestRoom, token }), /VIDEO_FORBIDDEN/);
  await assert.rejects(() => guest('invites', { token }), /VIDEO_FORBIDDEN/);
  await assert.rejects(() => pg.query('select * from laundry_private.video_participants'), /permission denied/);
  assert.deepEqual(await guest('preview', { token: reuseAttempt }), { ended: true });
  assert.deepEqual(await guest('preview', { token }), { host_name: 'alice' });
  assert.deepEqual(await guest('poll', { session: token }), { ended: true });
  assert.deepEqual(await guest('ice', { session }), { ended: true });
  await assert.rejects(() => guest('join', { token, session, name: ' ' }), /VIDEO_INVALID_NAME/);
  const join = { token, session, name: 'Cliente esterno' };
  assert.deepEqual(await guest('join', join), { ok: true });
  assert.deepEqual(await guest('join', join), { ok: true });
  assert.deepEqual(await guest('preview', { token }), { ended: true });
  assert.deepEqual(await guest('join', { ...join, session: reuseAttempt }), { ended: true });
  const guestState = await guest('poll', { session, id: second });
  assert.equal(guestState.self, hostRoom.people[0].id);
  assert.deepEqual(guestState.people, [{ id: hostRoom.self, name: 'alice', state: 'joined', guest: false }]);
  assert.equal(JSON.stringify(guestState).includes('@'), false);
  assert.equal((await guest('ice', { session }))[0].urls, relay.urls);
  assert.deepEqual(await guest('signal', { session, peer: carlaPeer, kind: 'offer', sdp: 'v=0\r\nwrong room' }), { peer_left: true });
  assert.deepEqual(await guest('signal', { session, peer: hostRoom.self, kind: 'offer', sdp: 'v=0\r\nguest' }), { ok: true });
  await pg.exec('set role authenticated');
  assert.deepEqual((await call('poll', { id: guestRoom })).signals, [{ peer: guestState.self, type: 'offer', sdp: 'v=0\r\nguest' }]);
  await call('leave', { id: guestRoom });
  const expiring = '10000000-0000-0000-0000-000000000004';
  assert.deepEqual(await call('start', { id: expiring, recipients: [], guest_token: reuseAttempt }), { ok: true });
  await pg.exec('reset role');
  await pg.query("update laundry_private.video_rooms set created_at = now() - interval '11 minutes' where id = $1", [expiring]);
  await pg.exec('set role anon');
  assert.deepEqual(await guest('poll', { session }), { ended: true });
  assert.deepEqual(await guest('preview', { token: reuseAttempt }), { ended: true });
  assert.deepEqual(await guest('join', { ...join, token: reuseAttempt }), { ended: true });
  await pg.exec('reset role');
  const cleanup = (await pg.query('select statement from cron.jobs')).rows[0].statement;
  await pg.exec(cleanup);
  assert.deepEqual((await pg.query('select id from laundry_private.video_rooms where host is not null order by id')).rows, [{ id: second }, { id: expiring }]);
  assert.equal((await pg.query('select count(*)::int as count from laundry_private.video_signals where sdp is not null')).rows[0].count, 0);
  assert.equal((await pg.query(`select count(*)::int as count from laundry_private.video_participants q
    join laundry_private.video_rooms r on r.id = q.room_id where r.host is null and
    (q.email <> q.peer_id::text or q.guest_token_hash is not null or q.guest_session_hash is not null or q.guest_name is not null or q.seen_at is not null)`)).rows[0].count, 0);
  await pg.close();
  console.log('PASS: group invites, private guest access, one use, expiry, scoped signaling, relay credentials, and cleanup');
}

if (require.main === module) run().catch(error => { console.error(error); process.exitCode = 1; });
module.exports = { setup, emails, uid };

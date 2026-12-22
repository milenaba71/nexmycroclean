const fs = require('node:fs');
const vm = require('node:vm');
const assert = require('node:assert/strict');

const root = process.argv[2] || require('node:path').resolve(__dirname, '..');
const source = name => fs.readFileSync(root+'/'+name, 'utf8');
const expired = {status:401, error:{code:'PGRST303', message:'JWT expired'}};
const deferred = () => {
 let resolve;
 const promise = new Promise(done=>{resolve=done;});
 return {promise,resolve};
};
const getTestAuth = () => {
 const auth = source('auth.js');
 const start = auth.indexOf('let authRpcAccount,');
 const end = auth.indexOf('function standaloneLogin(',start);
 const callback = auth.slice(auth.indexOf('appSupabase.auth.onAuthStateChange'),auth.indexOf('\nfunction passwordField'));
 const c={appSupabase:{auth:{
  onAuthStateChange(fn){c.emit=fn;},
  async refreshSession(){throw Error('unexpected refresh');}
 }}, setTimeout(fn,delay){if(delay===8000)c.expireRefresh=fn;},clearTimeout(){},console};
 vm.createContext(c);
 vm.runInContext(auth.slice(start,end)+callback,c);
 c.signIn = (id,token) => c.emit('SIGNED_IN',{user:{id}, access_token:token});
 c.signIn('a','old');
 return c;
};
async function testAuth() {
 const c=getTestAuth();
 const gate=deferred();
 let writes=0,refreshes=0,runs=0;
 c.appSupabase.auth.refreshSession=async()=>{
  refreshes++;
  await gate.promise;
  const session={user:{id:'a'},access_token:'new'};
  c.emit('TOKEN_REFRESHED',session);
  return {data:{session}};
 };
 const save=()=>c.authRpcResult(async()=>{
  runs++;
  if(runs<=2)return expired;
  writes++;
  return {data:{saved:true}};
 });
 const first=save(),second=save();
 await new Promise(setImmediate);
 assert.equal(refreshes,1);
 gate.resolve();
 assert.deepEqual(await Promise.all([first,second]),[{data:{saved:true}},{data:{saved:true}}]);
 assert.equal(writes,2);
 assert.equal(refreshes,1);
 console.log('PASS session expiry before SQL: two operations, one refresh, exactly one commit per operation');

 for(const failure of [{status:503,error:{message:'gateway timeout'}},{status:401,error:{code:'PGRST303',message:'invalid claims'}},{status:409,error:{message:'REVISION_CONFLICT'}}]){
  let count=0;
  assert.equal(await c.authRpcResult(async()=>{count++;return failure;}),failure);
  assert.equal(count,1);
 }
 await assert.rejects(c.authRpcResult(async()=>{throw new TypeError('Wi-Fi lost after send');}),/Wi-Fi lost/);
 assert.equal(refreshes,1);
 console.log('PASS network ambiguity, invalid claims and real conflicts do not replay writes');

 const other=getTestAuth(), changing=deferred();
 other.appSupabase.auth.refreshSession=()=>changing.promise;
 const waiting=other.authRpcResult(async()=>expired);
 await new Promise(setImmediate);
 other.emit('SIGNED_OUT',null);
 other.signIn('b','second');
 changing.resolve({data:{session:{user:{id:'a'}}}});
 assert.equal(await waiting,expired);

 const abortTest=getTestAuth(), abort=new AbortController(), interrupted=deferred();
 let sends=0;
 abortTest.appSupabase.auth.refreshSession=()=>interrupted.promise;
 const canceled=abortTest.authRpcResult(async()=>{sends++;return expired;},abort.signal);
 await new Promise(setImmediate);
 abort.abort();
 interrupted.resolve({data:{session:{user:{id:'a'}}}});
 assert.equal(await canceled,expired);
 assert.equal(sends,1);

 const retryTest=getTestAuth();
 let attempts=0;
 retryTest.appSupabase.auth.refreshSession=async()=>({data:{session:{user:{id:'a'}}}});
 assert.equal(await retryTest.authRpcResult(async()=>{attempts++;return expired;}),expired);
 assert.equal(attempts,2);
 retryTest.appSupabase.auth.refreshSession=async()=>({error:Error('session unavailable')});
 attempts=0;
 assert.equal(await retryTest.authRpcResult(async()=>{attempts++;return expired;}),expired);
 assert.equal(attempts,1);
 console.log('PASS account switching and canceled reads stop retry, refresh failure preserves the original response, no retry loop');

 const stalled=getTestAuth();
 let pendingRefreshes=0;
 stalled.appSupabase.auth.refreshSession=()=>{
  pendingRefreshes++;
  return new Promise(()=>{});
 };
 let pendingSends=0;
 const send=()=>stalled.authRpcResult(async()=>{pendingSends++;return expired;});
 const waitingForRenewal=send();
 await new Promise(setImmediate);
 stalled.expireRefresh();
 assert.equal(await waitingForRenewal,expired);
 assert.equal(await send(),expired);
 assert.equal(pendingSends,2);
 assert.equal(pendingRefreshes,1);
 console.log('PASS stalled refresh reaches its deadline without replaying or launching another renewal');
}
async function testCalls() {
 const src=source('product-paging.js');
 const calls=[];
 const metadata=deferred();
 const c={
  appSupabase:{rpc(name,args){calls.push([name,args]);return name==='laundry_products_query'?metadata.promise:{}}},
  authRpcResult:request=>request(),
  productsScreenScope:()=>null,page:'Prodotti',current:null,
  cloudUser:{email:'a@test.invalid'},cloudRevision:7,cloudBase:{garments:[]},
  db:{garments:Array.from({length:500},(_,i)=>({id:'CODE'+String(i).padStart(18,'0')}))},
 };
 vm.createContext(c);
 vm.runInContext(src.slice(0,src.indexOf('async function productsCollect(')),c);
 const rpcs=[
  ['laundry_app','version'],['laundry_wash_batches','read'],['laundry_dry_cycles','read'],
  ['laundry_app','snapshot'],['laundry_app','save'],['laundry_wash_batches','acquire'],
 ];
 for(const [name,action] of rpcs)c.appSupabase.rpc(name,{p_action:action,p_payload:{}});
 assert.deepEqual(calls.map(([name])=>name),rpcs.map(([name],i)=>i<3?name:'laundry_screen'));
 const prior = rpcs.slice(0,3).map(([name,action])=>({
  p_rpc:name,p_args:{p_action:action,p_payload:{}},
  p_ids:c.db.garments.map(g=>g.id),p_scope:null
 }));
 const bytes = entries => entries.reduce((sum,e)=>sum+Buffer.byteLength(JSON.stringify(e)),0);
 console.log('REQUEST BODY BYTES: 3 lightweight RPCs with 500 pinned IDs',bytes(prior),'→',bytes(calls.slice(0,3).map(call=>call[1])));
 const pending=Array.from({length:8},()=>c.productsMetadata());
 assert.equal(calls.filter(([name])=>name==='laundry_products_query').length,1);
 metadata.resolve({data:{revision:7,rows:[],total:80}});
 assert.equal((await Promise.all(pending)).every(result=>result.total===80),true);
 assert.equal((await c.productsMetadata()).total,80);
 console.log('PASS metadata in-flight: 8 simultaneous readers → 1 RPC, fresh metadata stays revision-bound');
}
Promise.resolve().then(testAuth).then(testCalls).catch(error=>{console.error(error);process.exitCode=1;});

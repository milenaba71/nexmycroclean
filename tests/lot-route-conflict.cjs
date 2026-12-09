const fs=require('fs'),vm=require('vm'),assert=require('node:assert/strict');
const source=fs.readFileSync('wash-batches.js','utf8');
const body=source.slice(source.indexOf('async function washUpdateSelectedRoute('),source.indexOf('// Edit a pending cart'));
function fixture(){
 const row={code:'A',state:'Entrato',processingId:'old',notes:'Preserve'},remote={id:112,rows:[{...row},{code:'B',state:'Entrato'}]};
 const calls=[],messages=[];let reads=0;
 const c={current:structuredClone(remote),stage:'Entrata',washChoice:'plain:label',washBusy:false,cloudRevision:1,
 lotMutationAllowed:()=>true,selected:()=>['A'],washOptions:()=>[],ensureProcessing:()=>[{id:'label',active:true,wash:false,name:'Etichettare'}],
 notify:m=>messages.push(m),cloudFlush:async()=>{},cloudRequest:async()=>{reads++;return {revision:40+reads,db:{lots:[structuredClone(remote)]}}},
 washRpc:async(a,p)=>{calls.push({a,p});return {routeUpdated:1}},cloudAccept:()=>{},detail:()=>{},washRender:()=>{},washMessage:e=>e.message};
 vm.createContext(c);vm.runInContext(body,c);return {c,calls,messages,remote,reads:()=>reads};
}
(async()=>{
 let f=fixture();f.remote.rows[1].notes='Another product changed';
 assert.equal(await f.c.washUpdateSelectedRoute(),true);assert.equal(f.calls[0].p.revision,41);assert.equal(f.calls[0].p.codes.join(','),'A');
 f=fixture();f.c.washRpc=async(a,p)=>{f.calls.push({a,p});if(a==='update_route'&&f.calls.length===1)throw Error('ROUTE_CONFLICT');return {routeUpdated:1}};
 assert.equal(await f.c.washUpdateSelectedRoute(),true);assert.deepEqual(f.calls.filter(x=>x.a==='update_route').map(x=>x.p.revision),[41,42]);
 f=fixture();f.remote.rows[0].processingId='changed';assert.equal(await f.c.washUpdateSelectedRoute(),false);assert.equal(f.calls.length,0);assert.match(f.messages.at(-1),/prodotti selezionati sono cambiati/);
 f=fixture();f.c.washRpc=async(a,p)=>{f.calls.push({a,p});f.remote.rows[0].state='In lavaggio';throw Error('ROUTE_CONFLICT')};
 assert.equal(await f.c.washUpdateSelectedRoute(),false);assert.equal(f.calls.length,1);
 for(const message of ['ROUTE_ALREADY_STARTED','Network error']){f=fixture();f.c.washRpc=async(a,p)=>{f.calls.push({a,p});throw Error(message)};assert.equal(await f.c.washUpdateSelectedRoute(),false);assert.equal(f.calls.length,1,'never retry a started cart or uncertain network write');}
 f=fixture();f.c.washRpc=async(a,p)=>{f.calls.push({a,p});throw Error('ROUTE_CONFLICT')};assert.equal(await f.c.washUpdateSelectedRoute(),false);assert.equal(f.calls.length,3);assert.doesNotMatch(f.messages.at(-1),/altro utente/);assert.equal(f.c.washBusy,false);
 f=fixture();f.c.cloudRequest=async()=>{f.c.current.id=113;return {revision:41,db:{lots:[f.remote]}}};assert.equal(await f.c.washUpdateSelectedRoute(),false);assert.equal(f.calls.length,0);
 console.log('PASS fresh global revision, unrelated edits allowed, bounded atomic conflict retry, selected-row conflict protection, started-cart guard, uncertain writes not retried, navigation guard');
})().catch(e=>{console.error(e);process.exit(1)});

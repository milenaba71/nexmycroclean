const vm=require('vm'),fs=require('fs'),assert=require('assert/strict');
const source=fs.readFileSync(__dirname+'/../product-paging.js','utf8');
const noop=()=>{};const ctx={appSupabase:{rpc:noop},db:{garments:[]},cloudBase:{garments:[]},cloudQueue:[],cloudRevision:1,clone:x=>JSON.parse(JSON.stringify(x)),cloudAccept:noop,productFields:()=>[],garments:noop,productCard:noop,openLabelEditor:noop,exportData:noop,previewImport:noop,checkedProcess:noop,render:noop,clientTable:noop,Set,Map,JSON,console,setTimeout,clearTimeout};
vm.createContext(ctx);vm.runInContext(source,ctx);
vm.runInContext(`productsHydrate([{id:'1',history:[{action:'entry'}]}]);`,ctx);
assert.deepEqual(ctx.db.garments,ctx.cloudBase.garments,'read hydration must not become write');
ctx.db.garments[0].notes='unsaved';
vm.runInContext(`productsHydrate([{id:'1',notes:'older'},{id:'2',history:[]}]);`,ctx);
assert.equal(ctx.db.garments[0].notes,'unsaved');assert.equal(ctx.cloudBase.garments[0].notes,undefined);assert.equal(ctx.db.garments.length,2);
ctx.cloudQueue.push({garments:[{id:'1',notes:'unsaved'}]});vm.runInContext(`productsHydrate([{id:'3',history:[]}]);`,ctx);
assert.equal(ctx.cloudQueue[0].garments.find(g=>g.id==='1').notes,'unsaved');assert(ctx.cloudQueue[0].garments.some(g=>g.id==='3'));
console.log('PASS: hydration creates no write delta; preserves dirty edits and queued saves');

async function checkScopedSnapshot(){
 let respond;
 const requests=[];
 const rendered=[];
 const section={};
 ctx.$=()=>section;
 ctx.render=()=>rendered.push('original');
 // Load a separate fixture with a transport that can stay pending during a page change.
 const fixture={...ctx,appSupabase:{rpc:(name,args)=>{
  requests.push({name,args});
  return new Promise(resolve=>{respond=resolve;});
 }},cloudAccept:result=>{fixture.cloudRevision=result.revision;fixture.render();}};
 vm.createContext(fixture);
 vm.runInContext(source,fixture);
 vm.runInContext(`
  let fixtureScope={};
  let loadCount=0;
  productsScreenScope=()=>fixtureScope;
  productsLoadScope=()=>{loadCount++;return new Promise(()=>{});};
 `,fixture);
 const pending=vm.runInContext('productsSnapshotRequest({})',fixture);
 assert.equal(JSON.stringify(requests[0].args.p_scope),'{}');
 assert.equal(requests[0].name,'laundry_screen');
 vm.runInContext(`fixtureScope={client:'B'};`,fixture);
 const result={revision:2,db:{productsPaged:true,garments:[{id:'P1'}]}};
 respond({data:result,error:null});
 await pending;
 fixture.cloudAccept(result,false);
 assert.equal(vm.runInContext('productRemote.scopes.get("{}")',fixture),2);
 assert.equal(vm.runInContext('loadCount',fixture),1,'another scope still loads');
 vm.runInContext('fixtureScope={};render();',fixture);
 assert.equal(vm.runInContext('loadCount',fixture),1,'already loaded scope does not query again');
 assert.equal(rendered.length,1);
 fixture.cloudAccept({revision:3,db:{productsPaged:true,garments:[]}});
 assert.equal(vm.runInContext('loadCount',fixture),2,'a newer unscoped snapshot reloads the scope');
 console.log('PASS: reuse only the scope delivered by the snapshot at its revision');
}
checkScopedSnapshot().catch(error=>{console.error(error);process.exitCode=1;});

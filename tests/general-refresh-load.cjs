const fs=require('node:fs');
const vm=require('node:vm');
const assert=require('node:assert/strict');

const floor=fs.readFileSync('operator-view.js','utf8');
const cloud=fs.readFileSync('cloud.js','utf8');
const user={role:'operator',email:'operator@test.invalid'};
const c={
 F:{active:true,screen:'machines',loading:false,request:0,draw(){},decorate(){}},
 busy:()=>false,document:{hidden:false},cloudCheckingVersion:false,
 cloudViewCanRefresh:()=>!c.document.hidden,cloudUpdatePending:false,cloudBootAttempt:1,
 current:null,page:'Reparto',stage:'Entrata',cloudRevision:1,cloudObservedRevision:1,cloudUser:user,
 cloudStopped:false,cloudQueue:[],AbortController,setTimeout,clearTimeout,
 cloudFlush:async()=>{},cloudBootDeadline:p=>p,pError:e=>e.message
};
c.window={floor:c.F};
let snapshots=0,versions=0,reads=0,revision=1,updates=0;
c.cloudRequest=async action=>{
 if(action==='version'){versions++;return {revision,user};}
 snapshots++;
 return {revision,user};
};
c.cloudAccept=r=>{c.cloudRevision=r.revision};
c.cloudUpdatesAvailable=()=>{updates++};
c.pRpc=c.washRpc=c.dryRpc=async()=>{reads++};
vm.createContext(c);
vm.runInContext(cloud.slice(cloud.indexOf('async function cloudCheckView'),cloud.indexOf("document.addEventListener('visibilitychange'")),c);
vm.runInContext(floor.slice(floor.indexOf('F.refresh=async'),floor.indexOf('\nF.draw=')),c);

(async()=>{
 await c.F.refresh(true);
 assert.equal(versions,1);assert.equal(snapshots,0);assert.equal(reads,0);assert.equal(updates,0);
 revision=2;
 await c.F.refresh(true);
 assert.equal(versions,2);assert.equal(snapshots,0);assert.equal(reads,0);assert.equal(updates,1);
 assert.equal(c.cloudObservedRevision,2);assert.equal(c.cloudRevision,1);

 c.document.hidden=true;
 await c.F.refresh(true);
 c.document.hidden=false;
 c.F.loading=true;
 await c.F.refresh(true);
 c.F.loading=false;
 assert.equal(versions,2);assert.equal(updates,1);

 await c.F.refresh();
 assert.equal(snapshots,1);assert.equal(reads,3);assert.equal(c.cloudRevision,2);

 const original=c.cloudRequest;
 let release;
 c.cloudRequest=()=>new Promise(r=>{release=r});
 const pending=c.F.refresh();
 await new Promise(setImmediate);
 assert(c.F.loading);
 await c.F.refresh(true);
 await c.F.refresh();
 release({revision:2,user});await pending;
 assert.equal(reads,6);assert(!c.F.loading);

 c.cloudRequest=async()=>{throw Error('offline')};
 await c.F.refresh();assert(!c.F.loading);assert.equal(c.F.error,'offline');
 c.cloudRequest=original;
 await c.F.refresh();assert.equal(c.F.error,'');assert.equal(reads,9);
 assert(!/setInterval\(\(\)=>[^\n]*F\.refresh\(true\)/.test(floor),'only the cloud timer polls versions');
 console.log('PASS background notices without snapshots, hidden and busy tabs, manual refresh, overlap and recovery');
})().catch(error=>{console.error(error);process.exitCode=1;});

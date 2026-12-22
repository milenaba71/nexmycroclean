const fs=require('fs'),vm=require('vm'),assert=require('node:assert/strict');
const src=fs.readFileSync('lot-workflow.js','utf8');
(async()=>{
 let calls=[],persisted=[],next=0;
 const journal=new Map();
 const localStorage={
  get length(){return journal.size},
  key:i=>[...journal.keys()][i],
  getItem:key=>journal.get(key)??null,
  setItem:(key,value)=>journal.set(key,value),
  removeItem:key=>journal.delete(key)
 };
 const c={cloudUser:{email:'operator@test.invalid'},localStorage,crypto:{randomUUID:()=>String(++next)},scanningBatch:false,lotActionBusy:false,cloudStopped:false,current:{id:1},stage:'Piegatura',scanQueue:['a','b','c'].map(code=>({code,lotId:1,phase:'Piegatura'})),activeScanJob:null,scanErrors:[],scanResults:[],lotPicks:new Set(),notify(){},redrawLotKeepingScan(){},renderScanFeedback(){},restoreEntryScanFocus(){},$:()=>null,cloudPersistPending(){persisted.push([c.activeScanJob?.code,...c.scanQueue.map(x=>x.code)].filter(Boolean))},async checkedProcess(code){calls.push(code);if(code==='a')c.cloudStopped=true;return c.cloudStopped?'Salvataggio in attesa':null}};
 vm.createContext(c);vm.runInContext(src.slice(src.indexOf('function scanReviewPrefix'),src.indexOf('function renderScanFeedback')),c);
 await c.drainBarcodeQueue();assert.deepEqual(calls,['a']);assert.deepEqual(c.scanQueue.map(x=>x.code),['b','c']);assert(persisted.some(x=>x.join(',')==='a,b,c'));
 await c.drainBarcodeQueue();assert.deepEqual(calls,['a']);c.cloudStopped=false;c.current={id:2};await c.drainBarcodeQueue();assert.equal(c.scanQueue.length,2);assert.deepEqual(calls,['a']);c.current={id:1};await c.drainBarcodeQueue();assert.deepEqual(calls,['a','b','c']);assert.equal(c.scanQueue.length,0);assert.equal(c.activeScanJob,null);assert.equal(c.scanReviewRecords(1)[0].job.code,'a');
 console.log('PASS scans retained while saving is stopped, wrong-lot protection, ordered resume without replaying the submitted job');
})().catch(e=>{console.error(e);process.exit(1)});

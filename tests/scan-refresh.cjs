const fs=require('fs'),vm=require('vm'),assert=require('node:assert/strict');
const s=fs.readFileSync('lot-mismatch-alert.js','utf8');
(async()=>{
 let calls=[],writes=0,serverRevision=7;
 const c={current:{id:1,rows:[{code:'A'}]},stage:'Uscita',db:{garments:[{id:'A'}]},cloudRevision:7,resolveBarcode:x=>x,cloudFlush:async()=>{},cloudRequest:async action=>{calls.push(action||'snapshot');return {revision:serverRevision}},cloudAccept:r=>c.cloudRevision=r.revision,lotMismatchInfo:()=>null,checkedProcess:async()=>{writes++;return null}};
 c.activeScanJob=null;vm.createContext(c);const flow=fs.readFileSync('lot-workflow.js','utf8');vm.runInContext(flow.slice(flow.indexOf('function newEntryLookupIsCurrent('),flow.indexOf('function enqueueBarcode(')),c);vm.runInContext(s.slice(s.indexOf('const checkedBeforeLotMismatch'),s.indexOf('const lotMismatchStyle')),c);
 await c.checkedProcess('A');assert.deepEqual(calls,['version']);assert.equal(writes,1);
 calls=[];serverRevision=8;await c.checkedProcess('A');assert.deepEqual(calls,['version','snapshot']);assert.equal(c.cloudRevision,8);
 calls=[];c.stage='Entrata';await c.checkedProcess('A');assert.deepEqual(calls,['version']);
 calls=[];c.db.garments=[];await c.checkedProcess('UNKNOWN');assert.deepEqual(calls,['snapshot']);
 c.stage='Uscita';c.cloudRequest=async()=>{throw Error('offline')};const before=writes;assert.equal(await c.checkedProcess('A'),'offline');assert.equal(writes,before);
 console.log('PASS known scans avoid snapshot; concurrent updates refresh; known entry avoids snapshot; unknown entry refreshes; read failure prevents write');
})().catch(e=>{console.error(e);process.exit(1)});

(async()=>{
 const src=fs.readFileSync('operator-view.js','utf8');
 let resolveSnapshot,accepted=0,drawn=0,pending=false;
 const scan={value:''},old={id:1,rows:[{code:'A',state:'In lavorazione'}]},saved={id:1,rows:[{code:'A',state:'Uscito'}]};
 const c={F:{active:true,screen:'lot',phase:'out',request:0,decorate:()=>drawn++},current:old,cloudUser:{email:'example@example.test'},cloudRevision:7,cloudQueue:[],cloudStopped:false,
  $:()=>scan,busy:()=>pending,cloudFlush:async()=>{},cloudBootDeadline:promise=>promise,cloudRequest:()=>new Promise(resolve=>{resolveSnapshot=resolve;}),
  cloudAccept:snapshot=>{accepted++;c.current=snapshot.lot;c.cloudRevision=snapshot.revision;},pRpc:async()=>{},washRpc:async()=>{},dryRpc:async()=>{},pError:e=>e.message,
  AbortController,setTimeout,clearTimeout};
 vm.createContext(c);vm.runInContext(src.slice(src.indexOf('F.refresh=async function'),src.indexOf('F.draw=function')),c);
 const progress=()=>new Promise(setImmediate);
 const delayed=c.F.refresh();await progress();
 c.current=saved;c.cloudRevision=8;
 resolveSnapshot({lot:old,revision:7});await delayed;
 assert.equal(accepted,0);assert.equal(c.current.rows[0].state,'Uscito');
 const duringScan=c.F.refresh();await progress();
 pending=true;const beforeDraw=drawn;
 resolveSnapshot({lot:saved,revision:8});await duringScan;
 assert.equal(accepted,0);assert.equal(drawn,beforeDraw);
 pending=false;
 const withText=c.F.refresh();await progress();scan.value='PRINT';
 resolveSnapshot({lot:saved,revision:8});await withText;
 assert.equal(accepted,0);assert.equal(drawn,beforeDraw);assert.equal(scan.value,'PRINT');
 scan.value='';const fresh=c.F.refresh();await progress();
 resolveSnapshot({lot:saved,revision:9});await fresh;
 assert.equal(accepted,1);assert.equal(c.cloudRevision,9);
 console.log('PASS delayed floor refresh preserves confirmed exits, queued scans and reader input; fresh data still applies');
})().catch(e=>{console.error(e);process.exit(1)});

const fs=require('node:fs');
const src=fs.readFileSync('lot-workflow.js','utf8');
const journal=src.slice(src.indexOf('function scanReviewPrefix()'),src.indexOf('\nfunction renderScanFeedback()'));
const atomic=src.slice(src.indexOf('async function lotAtomicRequest('),src.indexOf('\nasync function assignLotProductType('));
const test=`(async()=>{
 const assert=(cond,msg)=>{if(!cond)throw Error(msg)};
 const store=new Map();let blocked=false,notices=[],calls=0,mode='ok',nextId=0;
 const localStorage={get length(){return store.size},key:n=>[...store.keys()][n],getItem:k=>store.get(k)??null,setItem:(k,v)=>{if(blocked)throw Error('quota');store.set(k,v)},removeItem:k=>store.delete(k)};
 const crypto={randomUUID:()=>String(++nextId)};
 let cloudUser={email:'a'},current={id:9,client:'Customer',departmentId:7},db={garments:[{id:'G',type:'A',rental:false}]},stage='Entrata',cloudRevision=1,scanningBatch=false,lotActionBusy=false,cloudStopped=false,scanQueue=[],activeScanJob=null,scanErrors=[],scanResults=[],lotPicks=new Set();
 const $=()=>null,notify=m=>notices.push(m),cloudPendingNotice=e=>notices.push(e.message),cloudPersistPending=()=>{},redrawLotKeepingScan=()=>{},renderScanFeedback=()=>{},restoreEntryScanFocus=()=>{};
 const checkedProcess=async()=>{calls++;if(mode==='throw')throw Error('network');return mode==='fail'?'REVISION_CONFLICT':null};
 let writes=0,reads=0,failures=0,network=false,switchUser=false,requests=[],onRead=null,destinationChanged=false;
 const cloudRequest=async(action,payload)=>{if(!action){reads++;if(switchUser)cloudUser={email:'b'};onRead?.();return {revision:cloudRevision+1,user:{email:'a'}}}writes++;requests.push(payload);if(destinationChanged)throw Error('LOT_DESTINATION_CHANGED');if(network)throw Error('network');if(failures-->0)throw Object.assign(Error('conflict'),{status:409});return {revision:payload.revision+1}};
 const cloudAccept=f=>{cloudRevision=f.revision};const setTimeout=fn=>fn();
 __JOURNAL__
 __ATOMIC__
 const job=code=>({code,lotId:9,phase:'Entrata',washChoice:'p|m'});
 scanQueue=[job('A')];await drainBarcodeQueue();assert(calls===1&&store.size===0,'confirmed scan clears journal');
 mode='fail';scanQueue=[job('B')];await drainBarcodeQueue();assert(scanReviewRecords(9).length===1&&scanReviewRecords(9)[0].job.code==='B','rejected scan retained');
 mode='throw';scanQueue=[job('C')];await drainBarcodeQueue();assert(scanReviewRecords(9).length===2,'thrown transport error retained');
 mode='ok';const restored=job('D');scanReviewBegin(restored);scanQueue=[restored];let before=calls;await drainBarcodeQueue();assert(calls===before&&scanReviewRecords(9).length===3,'uncertain restored scan is not replayed');
 blocked=true;scanQueue=[job('E')];before=calls;await drainBarcodeQueue();assert(calls===before&&scanQueue.length===1&&cloudStopped,'storage failure stops before send');blocked=false;cloudStopped=false;
 cloudUser={email:'other'};assert(scanReviewRecords(9).length===0,'review isolated by account');cloudUser={email:'a'};
 failures=3;await lotAtomicRequest('lot_acquire',{lot_id:9,code:'A'});assert(writes===4&&reads===3,'three safe rebases then success');
 writes=reads=0;failures=10;try{await lotAtomicRequest('lot_acquire_new',{})}catch{}assert(writes===4&&reads===3,'bounded retries');
 writes=reads=0;failures=0;network=true;try{await lotAtomicRequest('lot_acquire',{})}catch{}assert(writes===1&&reads===0,'network uncertainty is not automatically replayed');
 network=false;writes=reads=0;failures=1;switchUser=true;try{await lotAtomicRequest('lot_acquire',{})}catch{}assert(writes===1&&reads===1,'account switch stops retries');
 cloudUser={email:'a'};switchUser=false;writes=reads=0;requests=[];failures=1;onRead=()=>{current.departmentId=8};
 await lotAtomicRequest('lot_acquire',{lot_id:9,code:'G'});
 assert(requests.length===2&&requests.every(p=>p.lot_context.client==='Customer'&&p.lot_context.departmentId==='7'&&p.lot_context.departmentName===null),'retry carries the original destination');
 writes=reads=0;destinationChanged=true;try{await lotAtomicRequest('lot_acquire',{lot_id:9,code:'G'});throw Error('expected refusal')}catch(e){assert(/Cliente o reparto/.test(e.message),'destination conflict is explained')}
 assert(writes===1&&reads===0,'changed destination is not retried');
 destinationChanged=false;onRead=()=>{db.garments[0].name='other operator'};failures=1;writes=reads=0;
 await lotAtomicRequest('lot_set_type',{lot_id:9,codes:['G'],type_id:'B'});assert(writes===2&&reads===1,'unrelated edits allow type retry');
 onRead=()=>{db.garments[0].type='changed'};failures=1;writes=reads=0;
 try{await lotAtomicRequest('lot_set_type',{lot_id:9,codes:['G'],type_id:'B'});throw Error('expected refusal')}catch(e){assert(/modificati/.test(e.message),'genuine product conflict is explained')}
 assert(writes===1&&reads===1,'colleague type change is not overwritten');
 return 'PASS: scan recovery, immutable destination and safe type update retries';
})()`;
new Function('return '+test.replace('__JOURNAL__',()=>journal).replace('__ATOMIC__',()=>atomic))().then(console.log).catch(e=>{console.error(e);process.exitCode=1});

const fs=require('node:fs'),assert=require('node:assert/strict'),{JSDOM}=require('jsdom');
const source=fs.readFileSync('client-profile.js','utf8');

async function attempt({conflict=false,replaced=false,blocked=false,uncertain=false}={}){
 const dom=new JSDOM('<dialog id="modal"></dialog>',{runScripts:'outside-only'});
 const w=dom.window,calls=[];
 let clients=[{id:'C00117',name:'ST AG8071'}],serverRevision=7,deleteCalls=0;
 const owner={role:'admin',email:'admin@example.invalid'};
 const snapshot=()=>({user:owner,revision:serverRevision,clients});
 Object.assign(w,{
  $:s=>w.document.querySelector(s),esc:x=>x,userCan:()=>true,cloudUser:owner,cloudRevision:6,
  ensureClients:()=>clients,lotBusy:()=>false,lotActionBusy:false,clientProfileId:null,clientProfileRequest:0,
  clientView:()=>{},cloudDecorate:()=>{},cloudFlush:async()=>{},
  serviceContracts:()=>[],rentalContracts:()=>[],notify:()=>{},
  show:content=>{w.$('#modal').innerHTML=content;w.$('#modal').open=true},
  cloudAccept:result=>{w.cloudRevision=result.revision;clients=result.clients},
  cloudRequest:async(action,payload)=>{
   calls.push({action,payload});
   if(!action)return snapshot();
   deleteCalls++;
   if(deleteCalls===1&&conflict){
    serverRevision++;
    if(replaced)clients=[{id:'C00117',name:'Ragione sociale aggiornata'}];
    throw Object.assign(Error('I dati sono stati aggiornati'),{status:409});
   }
   if(blocked)throw Error('DELETE_CLIENT_PRODUCTS');
   if(uncertain)throw Object.assign(Error('Connessione non disponibile'),{status:503});
   clients=[];serverRevision++;return snapshot();
  }
 });
 try{
  w.eval(source.slice(0,source.indexOf("document.addEventListener('change'")));
  w.requestClientDeletion(['C00117']);
  assert.match(w.$('#modal').textContent,/programmi ricorrenti/);
  assert.equal(calls.length,0,'opening the confirmation does not send a deletion');
  await w.confirmClientDeletion({preventDefault(){},target:w.$('#modal form')});
  return {calls,summary:w.$('#modal').textContent};
 }finally{w.close()}
}

(async()=>{
 let result=await attempt({conflict:true});
 assert.deepEqual(result.calls.map(x=>x.action),[undefined,'catalog_delete',undefined,'catalog_delete']);
 assert.deepEqual(result.calls.filter(x=>x.action).map(x=>x.payload.revision),[7,8]);
 assert(result.calls.filter(x=>x.action).every(x=>x.payload.include_unused_schedules===true));
 assert.match(result.summary,/1 clienti cancellati su 1/);
 result=await attempt({conflict:true,replaced:true});
 assert.equal(result.calls.filter(x=>x.action).length,1);
 assert.match(result.summary,/ragione sociale è cambiata/);
 result=await attempt({blocked:true});assert.match(result.summary,/prodotti associati/);
 result=await attempt({uncertain:true});assert.equal(result.calls.filter(x=>x.action).length,1);
 assert.match(result.summary,/Operazione interrotta/);
 console.log('PASS client delete confirmation, fresh revision, known conflict retry, identity change, linked products and uncertain outcome');
})().catch(error=>{console.error(error);process.exitCode=1});

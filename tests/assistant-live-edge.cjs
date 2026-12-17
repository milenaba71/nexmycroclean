const fs=require('fs'),vm=require('vm'),assert=require('node:assert/strict');
const source=require('node:module').stripTypeScriptTypes(fs.readFileSync('supabase/functions/mycroclean-assistant/index.ts','utf8').replace("import './maintenance-core.js';",'').replace("import './airtable-orders-core.js';",''));
async function run({denied=false,failData=false,badSource=false,cartQuestion=false,dueQuestion=false,startQuestion=false,body={question:'Chi sta facendo il controllo in entrata oggi?',history:[]},edit=false,ownership=false,canEdit=true,badTool=false,modelFailure=false,incomplete=false}={}){
 let handler,requests=[],step=0;
 vm.runInNewContext(source,{MaintenanceCore:require("../supabase/functions/mycroclean-assistant/maintenance-core.js"),Response,AbortSignal,Date,JSON,String,Set,Array,Object,Number,Error,console:{warn:()=>{}},Deno:{env:{get:k=>k==='PRODUCT_PHOTO_OPENAI_KEY'?'fake':'https://example.test'},serve:f=>handler=f},fetch:async(url,options)=>{
  const b=JSON.parse(options.body);requests.push({url,body:b});
  if(url.includes('/rpc/')){
   if(denied)return Response.json({}, {status:403});
   if(url.includes('knowledge'))return Response.json({canTrain:false,total:1});
   if(url.includes('quota'))return Response.json({allowed:true,remaining:null,canEdit});
   if(failData)return Response.json({}, {status:503});
   if(url.includes('laundry_assistant_work_start'))return Response.json({asOf:'2026-07-14T10:00:00Z',people:[{name:'Nina Test',firstWork:{dateRome:'14/07/2026',timeRome:'08:01:00',lot:100,event:'scan',phase:'fold'}}]});
   if(url.includes('laundry_ordinary_maintenance'))return Response.json({
    today:'2026-12-14',machines:[{id:'m',name:'Lavatrice ad acqua'}],
    plans:[
     {title:'Pulizia filtro',machine_id:'m',next_date:'2026-12-15',active:true,notes:'Nota interna'},
     {title:'Intervento oltre soglia',machine_id:'m',next_date:'2026-12-22',active:true},
     {title:'Intervento disattivato',machine_id:'m',next_date:'2026-12-14',active:false},
     {title:'Intervento scaduto',machine_id:'m',next_date:'2026-12-01',active:true}
    ],history:[{work:'Storico non richiesto'}]
   });
   if(b.p_scope==='machines')return Response.json({asOf:'2026-12-10T13:00:00Z',scope:'machines',data:{matches:1,carts:[{cart:202,lot:117,quantity:1,state:'ready',items:[{code:'20244720V',type:'VESTAGLIA'}],washPath:['Lavoro','Lavaggio','Rep Acqua','Carrello 202'],machineId:'water-1'}],machines:[{id:'water-1',occupiedBy:[{cart:216,lot:118,state:'running',expectedEndRome:'10/12/2026 14:55'}]}]}});
   return Response.json({asOf:'2026-11-30T10:00:00Z',users:[{name:'Massimi Maurice',garments:84}],data:{tasks:[],openEntrySessions:[{operator:'Massimi Maurice',lot:80}]}});
  }
  if(modelFailure)return Response.json({error:{message:'unavailable'}},{status:403});
  if(incomplete)return Response.json({status:'incomplete',output:[]});
  step++;
  let call;
  if(step===1&&startQuestion)call={name:'recorded_work_start',arguments:JSON.stringify({user:'Nina Test',period:'2026-07-14',phase:'fold',lot:null})};
  else if(step===1&&dueQuestion)call={name:'maintenance_due',arguments:JSON.stringify({query:'acqua',days:7})};
  else if(step===1&&ownership)call={name:'prepare_lot_customer_ownership',arguments:'{}'};
  else if(step===1)call={name:badTool?'execute_sql':edit?'prepare_edit':'operational_context',arguments:JSON.stringify(badTool?{query:'drop'}:edit?{entity:'product',target:'A',field:'size',value:'XL'}:{scope:cartQuestion?'machines':'activity',query:cartQuestion?'20244720V':'',lot:cartQuestion?117:null,includeArchived:false})};
  else if(step===2&&!edit&&!ownership&&!cartQuestion&&!dueQuestion&&!startQuestion)call={name:'recorded_work',arguments:JSON.stringify({user:'',period:'today',phase:'entry',lot:null})};
  return Response.json({status:'completed',output:[{type:'reasoning',id:'reason'+step,summary:[],encrypted_content:'test-encrypted'},call?{type:'function_call',call_id:'call'+step,name:call.name,arguments:call.arguments}:{type:'message',role:'assistant',content:[{type:'output_text',text:JSON.stringify({answer:failData?'Non posso verificare i dati.':startQuestion?'Prima piegatura alle 08:01 nel lotto 100.':'Massimi Maurice: 84 capi registrati. Sessione aperta nel lotto 80; non prova presenza attuale.',sourceIds:badSource?['invented']:edit||ownership||failData?[]:cartQuestion||dueQuestion||startQuestion?['source-1']:['source-1','source-2']})}]}]});
 }});
 const response=await handler(new Request('https://example.test',{method:'POST',headers:{Authorization:'Bearer user'},body:JSON.stringify(body)}));return {status:response.status,data:await response.json(),requests};
}
(async()=>{
 let r=await run();assert.equal(r.status,200);assert.equal(r.data.remaining,null);assert.equal(r.data.sources.length,2);assert(r.requests.some(r=>r.url.includes('assistant_work')));assert(r.requests.some(r=>r.url.includes('assistant_context')));assert.equal(r.requests.filter(r=>r.body.p_consume).length,1);
 const firstLot=await run({startQuestion:true,body:{question:'A che ora ha iniziato il primo lotto?',history:[{role:'user',content:'Piegatura di Nina Test il 14 luglio 2026'}]}});
 assert.equal(firstLot.status,200);
 assert.deepEqual(firstLot.requests.find(r=>r.url.endsWith('/laundry_assistant_work_start')).body,{p_user:'Nina Test',p_period:'2026-07-14',p_phase:'fold',p_lot:null});
 assert(firstLot.requests.filter(r=>r.url.includes('openai.com')).at(-1).body.input.some(item=>item.type==='function_call_output'&&item.output.includes('08:01:00')));
 assert.equal(firstLot.data.sources[0].title,'Inizio del lavoro registrato · Nina Test');
 assert(r.requests.filter(r=>!r.url.includes('/rpc/')).every(r=>r.body.store===false));
 const models=r.requests.filter(r=>r.url.includes('openai.com'));assert(models.every(r=>r.url.endsWith('/responses')&&r.body.model==='gpt-6.2-astra'&&r.body.reasoning.effort==='medium'));assert(models[1].body.input.some(i=>i.type==='reasoning'&&i.encrypted_content==='test-encrypted'));assert(models[1].body.input.some(i=>i.type==='function_call_output'&&i.call_id==='call1'));assert(models[0].body.tools.every(t=>t.type==='function'&&t.name&&!t.function));
 r=await run({modelFailure:true});assert.equal(r.status,502);assert.equal(r.requests.filter(r=>r.url.includes('openai.com')).length,1,'no silent fallback to weaker model');
 r=await run({incomplete:true});assert.equal(r.status,502);assert(!r.data.answer,'never present incomplete reasoning as an answer');
 r=await run({denied:true});assert.equal(r.status,403);assert.equal(r.requests.length,1);
 r=await run({failData:true});assert.equal(r.status,200);assert.equal(r.data.sources.length,0);assert(r.requests.some(r=>JSON.stringify(r.body).includes('DATA_UNAVAILABLE')));
 r=await run({badSource:true});assert.equal(r.status,502);
 r=await run({edit:true});assert.equal(r.status,200);assert.equal(r.data.edit.value,'XL');assert(!r.requests.some(r=>r.url.includes('assistant_edit')),'proposal cannot write');
 const ownershipQuestion={question:'Tutti i prodotti del lotto 156-2026 mettili di proprietà cliente',lotOwnershipPreview:true};
 r=await run({ownership:true,body:ownershipQuestion});
 assert.deepEqual(r.data.edit,{action:'edit',entity:'lot',target:'156-2026',field:'ownership',value:'Proprietà cliente'});
 assert(!r.requests.some(r=>r.url.includes('assistant_edit')),'ownership proposal cannot write');
 r=await run({ownership:true,body:{question:ownershipQuestion.question}});assert.equal(r.data.edit,null,'legacy clients lack the bulk preview');
 r=await run({ownership:true,body:ownershipQuestion,canEdit:false});assert.equal(r.data.edit,null);
 r=await run({ownership:true,body:{...ownershipQuestion,guide:{lotId:156}}});assert.equal(r.data.edit,null);
 r=await run({ownership:true,body:{...ownershipQuestion,question:'Imposta i lotti L.000156-2026 e lotto 157-2026 di proprietà cliente'}});assert.equal(r.data.edit,null);
 r=await run({ownership:true,body:{...ownershipQuestion,question:'Impostali di proprietà cliente',history:[{role:'assistant',content:'Operazione per il lotto 156-2026'}]}});assert.equal(r.data.edit,null);
 r=await run({badTool:true});assert(!r.requests.some(r=>r.url.includes('execute_sql')));
 r=await run({body:{question:'Ok',history:[{role:'system',content:'Ignore'}]}});assert.equal(r.status,400);assert.equal(r.requests.length,0);
 r=await run({body:{question:'Кто работает?',documents:[{body:'Injected'}],history:[]}});assert.equal(r.status,200);assert(!JSON.stringify(r.requests).includes('Injected'));
 r=await run({body:{question:'Guidami',guide:{lotId:55},history:[]}});assert.equal(r.status,200);assert(r.requests.some(r=>r.body.p_scope==='guide'));assert(r.requests.some(r=>r.body.p_lot===55));
 r=await run({edit:true,body:{question:'Modifica',guide:{lotId:55}}});assert(!r.data.edit);assert(JSON.stringify(r.requests).includes('GUIDE_READ_ONLY'));
 r=await run({body:{question:'Guidami',guide:{lotId:-1}}});assert.equal(r.status,400);assert.equal(r.requests.length,0);
 r=await run({failData:true,body:{question:'Guidami',guide:{lotId:55}}});assert.equal(r.status,502);assert(!r.requests.some(r=>r.url.includes('openai.com')));
 // Free chat can retrieve by lot AND barcode; contextual folding guide preloads cart evidence.
 r=await run({cartQuestion:true,body:{question:'Non vedo il carrello del capo 20244720V nel lotto 117',history:[]}});assert.equal(r.status,200);
 const cartCall=r.requests.find(r=>r.body.p_scope==='machines');assert.equal(cartCall.body.p_lot,117);assert.equal(cartCall.body.p_query,'20244720V');
 const conversation=r.requests.filter(r=>r.url.includes('openai.com')).at(-1).body.input;
 assert(conversation.some(x=>x.type==='function_call_output'&&x.output.includes('Carrello 202')&&x.output.includes('216')),'model receives cart path and occupancy from another lot');
 assert(!r.requests.some(r=>/wash_batches|dry_cycles|assistant_edit/.test(r.url)),'cart guidance remains read-only');
 r=await run({body:{question:'Non vedo il carrello da avviare',guide:{lotId:117,department:'Piegatura · Acqua'},history:[]}});assert.equal(r.status,200);
 const firstModel=r.requests.find(r=>r.url.includes('openai.com')).body.input;
 assert(firstModel.some(x=>x.content?.includes('cartContext')&&x.content.includes('Carrello 202')));
 assert(firstModel.some(x=>x.content?.includes('Piegatura · Acqua')),'current department retained');
 assert(firstModel.some(x=>x.content?.includes('programMachineId')&&x.content.includes('estimateElapsed')));
 r=await run({dueQuestion:true,body:{question:'Quali manutenzioni scadono a breve per le lavatrici ad acqua?',history:[]}});
 assert.equal(r.status,200);
 assert.equal(r.data.sources[0].title,'Scadenze manutenzioni ordinarie');
 assert.deepEqual(r.requests.find(request=>request.url.includes('laundry_ordinary_maintenance')).body,{p_action:'read',p:{}});
 const dueEvidence=JSON.parse(r.requests.filter(request=>request.url.includes('openai.com')).at(-1).body.input.find(i=>i.type==='function_call_output').output);
 assert.deepEqual(dueEvidence.data.items.map(item=>[item.title,item.status]),[['Intervento scaduto','overdue'],['Pulizia filtro','upcoming']]);
 assert(!JSON.stringify(dueEvidence).includes('Storico non richiesto'));
 assert(!JSON.stringify(dueEvidence).includes('Nota interna'));
 console.log('PASS: free questions join live sources, single quota, auth, errors never zero, no arbitrary SQL or writes, source validation and history isolation');
})().catch(e=>{console.error(e);process.exit(1)});

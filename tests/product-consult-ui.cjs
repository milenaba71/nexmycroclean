const fs=require('fs'),path=require('path'),assert=require('assert');
const {chromium}=require(process.env.PLAYWRIGHT_PATH||'playwright');
(async()=>{const browser=await chromium.launch({headless:true,...(process.env.CHROMIUM_PATH?{executablePath:process.env.CHROMIUM_PATH,args:['--no-sandbox','--disable-dev-shm-usage']}:{} )});try{const p=await browser.newPage({viewport:{width:1440,height:1100}});p.setDefaultTimeout(8000);const errors=[];p.on('pageerror',e=>{errors.push(e.message);console.error(e.message)});
await p.addInitScript(()=>{
 window.dryWrites=0;window.calls=[];window.foldWrites=0;window.testUser={email:'operator@example.invalid',name:'Giulia Rossi',role:'operator',permissions:{lots_work:true,production_execute:true,tickets_manage:true}};
 sessionStorage.setItem('mycroclean-briefing-seen:'+testUser.email,'true');
 const garment=(id,name,client='Cliente esempio')=>({id,barcode:id,name,client,type:'Camice',size:'M',color:'Bianco',wash:2,max:80,raw:{},history:[]});
 const row=(code,more={})=>({code,state:'Entrato',washBatchId:'wash-done',washed:true,completed:false,processingId:'P1',processingName:'Acqua',washRequired:true,...more});
 window.testDb={garments:[...Array.from({length:38},(_,i)=>garment('E'+i,'Utilizzatore '+(i+1))),garment('OK','Giulia Rossi'),garment('REPAIR','Marco Bianchi'),garment('OUT','Elena Verdi'),garment('READY','Anna Neri'),garment('WRONG','Luca Blu','Altro cliente')],lots:[{id:1,client:'Cliente esempio',date:'2026-10-28',due:'2026-10-29',rows:Array.from({length:38},(_,i)=>row('E'+i,{washBatchId:'batch1',washed:false})),events:[],entryWashChoice:'water|w1',entryProcessingId:'P1'},{id:2,client:'Cliente esempio',date:'2026-10-28',rows:[row('OK',{requiresDrying:true,dryState:'done'}),row('REPAIR',{repair:true}),row('OUT',{state:'Uscito',completed:true,foldedAt:'2026-10-28'}),row('READY',{state:'In lavorazione',completed:true,foldedAt:'2026-10-28'})],events:[]}],clientRecords:[{id:'C1',name:'Cliente esempio',active:true}],processing:[{id:'P1',name:'Acqua',wash:true,active:true}],catalogs:{type:[],size:[],color:[],dept:[]},repairs:[],next:3};
 const stations=[{id:'entry',name:'Entrata',kind:'entry',active:true},{id:'water',name:'Lavaggio ad acqua',kind:'entry',active:true},{id:'fold',name:'Piegatura',kind:'clean',active:true}];
 const types=[{id:'water',name:'Lavaggio ad acqua',station:'water',mode:'machine',machineKind:'water',value:45,operatorMinutes:10,active:true},{id:'dry',name:'Asciugatura standard',station:'water',mode:'machine',machineKind:'dryer',value:30,operatorMinutes:5,active:true}];
 const machines=[{id:'w1',name:'Lavatrice 1',kind:'water',capacity:50,active:true},{id:'w2',name:'Lavatrice 2',kind:'water',capacity:50,active:true},{id:'d1',name:'Essiccatoio 1',kind:'dryer',capacity:50,active:true},{id:'d2',name:'Essiccatoio 2',kind:'dryer',capacity:50,active:true}];
 window.testProd={stations,types,machines,operators:[{email:'operator@example.invalid',station:'water',skills:['entry','water','fold'],active:true,days:[1,2,3,4,5],start:'08:00',end:'17:00',breaks:[]}],tasks:[{id:'task-dry',typeId:'dry',status:'pending',quantity:38,items:[{lotId:1,code:'E0'}],dependsOn:[],sessions:[],events:[],due:'2026-10-29T17:00:00'}],tickets:[{machineId:'d2',status:'open',blocking:true}],overrides:[],calendars:[],plan:{allocations:[{taskId:'task-dry',email:'operator@example.invalid',segments:[],labor:5}],issues:[]}};
 window.testWash={types,stations,machines,links:[{program_id:'water',processing_id:'P1'}],batches:[{id:'batch1',lot_id:1,program_id:'water',program_name:'Lavaggio ad acqua',machine_id:'w1',machine_name:'Lavatrice 1',machine_kind:'water',quantity:38,capacity:50,state:'gathering'},{id:'busy',lot_id:3,program_id:'water',program_name:'Lavaggio ad acqua',machine_id:'w2',machine_name:'Lavatrice 2',machine_kind:'water',quantity:40,capacity:50,state:'running',expected_end:new Date(Date.now()+600000).toISOString()}]};
 window.testDry={types:[{id:'missing-duration',name:'Asciugatura senza durata',station:'water',mode:'machine',machineKind:'dryer',value:null,active:true},...types.filter(t=>t.machineKind==='dryer')],stations,machines:machines.filter(m=>m.kind==='dryer'),myStations:['water'],admin:false,carts:[{batchId:'dry-pending',lotId:1,washProgram:'Lavaggio ad acqua',washMachine:'Lavatrice 1',quantity:38,codes:['E0'],cycle:null}]};
 window.snapshot=()=>({db:JSON.parse(JSON.stringify(testDb)),user:testUser,revision:1+(window.savedProducts?.length||0)});
 window.mockRpc=async(name,payload={})=>{if(name==='laundry_screen'){
 const result=await window.mockRpc(payload.p_rpc,payload.p_args);
 const garments=result.data?.db?.garments;
 if(garments){
  const saved=new Set(garments.map(g=>g.id));
  garments.push(...(window.remoteProducts||[]).filter(g=>payload.p_ids?.includes(g.id)&&!saved.has(g.id)));
 }
 return result;
 }if(name==='laundry_products_query'){
 const p=payload.p||{};window.productReads=(window.productReads||[]);productReads.push(p);
 if(window.failProductRead){window.failProductRead=false;return {error:{message:'Connessione non disponibile'}}}
 let rows=window.remoteProducts||testDb.garments;
 if(p.mode==='meta')return {data:{revision:1+(window.savedProducts?.length||0),total:rows.length,clients:{},facets:{client:[...new Set(rows.map(g=>g.client))]},rawKeys:[]}};
 if(p.ids)rows=rows.filter(g=>p.ids.includes(g.id));
 if(p.client)rows=rows.filter(g=>g.client===p.client);
 if(p.filters?.client)rows=rows.filter(g=>g.client===p.filters.client);
 if(p.query)rows=rows.filter(g=>JSON.stringify(g).toLowerCase().includes(p.query.toLowerCase()));
 if(p.query==='lento')await new Promise(r=>setTimeout(r,700));
 return {data:{revision:1+(window.savedProducts?.length||0),rows:rows.slice(p.offset||0,(p.offset||0)+(p.limit||50)),total:rows.length}};
 };calls.push({name,action:payload.p_action});if(name==='laundry_app'){if(payload.p_action==='lot_create'){if(window.failCreate)return {error:{message:'TEST_CREATE_FAILED'}};const lot={id:testDb.next++,client:payload.p_payload.client,colli:payload.p_payload.colli,due:payload.p_payload.due,date:'2026-10-28',rows:[],events:[]};testDb.lots.push(lot);return {data:{lot,revision:1}}}if(payload.p_action==='save'){for(const [key,rows] of Object.entries(payload.p_payload.changes)){for(const row of rows){const i=testDb[key].findIndex(r=>r.id===row.id);if(i>=0)testDb[key][i]=JSON.parse(JSON.stringify(row));else testDb[key].push(JSON.parse(JSON.stringify(row)))}}}return {data:snapshot()}}if(name==='laundry_production'){if(payload.p_action==='task')testProd.tasks[0].status=({start:'running',pause:'paused',complete:'completed'})[payload.p_payload.command];return {data:{data:testProd,revision:1,members:[testUser]}}}if(name==='laundry_assets')return {data:{assets:[],policies:[],charges:[],tags:[],assignments:[],revision:1}};if(name==='laundry_dry_cycles'){const c=testDry.carts[0];if(payload.p_action==='start'){if(window.failDry)return {error:{message:'MACHINE_BUSY'}};dryWrites++;c.cycle={id:'cycle-test',state:'running',machine_id:payload.p_payload.machineId,machine_name:'Essiccatoio 1',program_id:payload.p_payload.programId,expected_end:new Date(Date.now()+1800000).toISOString()}}if(payload.p_action==='interrupt')c.cycle.state='blocked';if(payload.p_action==='reset')c.cycle=null;return {data:JSON.parse(JSON.stringify(testDry))}};if(name==='laundry_wash_batches'){if(payload.p_action==='fold'){foldWrites++;let r=testDb.lots.find(l=>l.id===payload.p_payload.lotId).rows.find(r=>r.code===payload.p_payload.code);r.completed=true;r.foldedAt='2026-10-28';r.state='In lavorazione';return {data:snapshot()}}if(payload.p_action==='finish')testWash.batches[0].state='ready';return {data:testWash}}return {data:[]}};
});
await p.route('**/*',async route=>{const u=new URL(route.request().url());if(u.pathname==='/vendor/supabase-2.57.4.js')return route.fulfill({contentType:'application/javascript',body:`window.supabase={createClient:()=>({auth:{onAuthStateChange:()=>{},getSession:async()=>({data:{session:null}})},storage:{from:()=>({list:async()=>({data:[]})})},rpc:(...args)=>window.mockRpc(...args)})}`});if(u.hostname==='mycroclean.test'){const name=u.pathname==='/'?'index.html':u.pathname.slice(1),file=path.resolve(name);if(!file.startsWith(process.cwd()+path.sep)||!fs.existsSync(file))return route.fulfill({status:404,body:''});return route.fulfill({contentType:name.endsWith('.js')?'application/javascript':name.endsWith('.css')?'text/css':name.endsWith('.jpeg')?'image/jpeg':name.endsWith('.png')?'image/png':'text/html',body:fs.readFileSync(file)})}return route.fulfill({body:''})});
await p.goto('https://mycroclean.test/');await p.waitForFunction(()=>typeof ProductConsult==='object');
await p.evaluate(()=>{
 window.remoteProducts=[...testDb.garments,...Array.from({length:80},(_,i)=>({id:'REMOTE'+i,barcode:'TAG-REMOTE'+i,name:'lento Persona '+i,client:'ST MICROELECTRONICS',dept:'CS2156',type:'TUTA',size:'XL',rental:false,wash:7,max:80,raw:{NOTE:'<img src=x onerror="window.xss=true">',SCARTO:'NO'},history:[{action:'Entrata',lot:'L.000080-2026',time:'01/12/2026 10:00'}]}))];
 testDb.clientRecords.push({id:'C2',name:'ST MICROELECTRONICS',active:true});
 window.beforeConsult=JSON.stringify(testDb);cloudAccept(snapshot());
});
await p.waitForFunction(()=>!!prod&&!floor.loading);
const consult=p.getByRole('button',{name:'Consulta prodotti',exact:true});
for(const width of [320,390,1440]){
 await p.setViewportSize({width,height:844});
 assert(await consult.evaluate(button=>{
  const bounds=button.getBoundingClientRect(),nav=button.closest('nav').getBoundingClientRect();
  return button.textContent.trim()==='Consulta prodotti'&&bounds.left>=nav.left-1&&bounds.right<=nav.right+1;
 }), 'Consulta prodotti should be visible before scrolling at '+width+'px');
}
await p.getByRole('button',{name:'Consulta prodotti',exact:true}).click();
await p.waitForFunction(()=>document.querySelector('[data-consult-status]')?.textContent.includes('123 prodotti'));
assert.equal(await p.locator("[data-consult-new],[data-consult-edit],[data-consult-transfer]").count(),0);
assert.equal(await p.locator('[data-consult-results] tbody tr').count(),50);
assert.equal(await p.locator('[data-consult-previous]').isDisabled(),true);
await p.locator('[data-consult-next]').click();await p.waitForFunction(()=>document.querySelector('[data-consult-page]')?.textContent==='Pagina 2 di 3');
assert.equal(await p.locator('[data-consult-results] tbody tr').count(),50);
await p.locator('[data-consult-client]').selectOption('ST MICROELECTRONICS');
await p.waitForFunction(()=>document.querySelector('[data-consult-status]')?.textContent.includes('80 prodotti'));
await p.locator('[data-consult-search]').fill('TAG-REMOTE79');
await p.waitForFunction(()=>document.querySelector('[data-consult-status]')?.textContent.startsWith('1 prodotti'));
assert.match(await p.locator('[data-consult-results]').innerText(),/CS2156/);
await p.locator('[data-consult-open="REMOTE79"]').first().click();
await p.waitForFunction(()=>document.querySelector('[data-consult-detail]')?.textContent.includes('L.000080-2026'));
assert.equal(await p.locator('[data-consult-detail] input,[data-consult-detail] select,[data-consult-detail] textarea,[data-consult-detail] form').count(),0);
assert.match(await p.locator('[data-consult-detail]').innerText(),/Sola lettura/);
assert.match(await p.locator('[data-consult-detail]').innerText(),/Proprietà cliente/);
assert.equal(await p.locator('[data-consult-detail] img').count(),0);
assert.equal(await p.evaluate(()=>window.xss),undefined);
await p.locator('[data-consult-close]').click();
// Background redraw must preserve search and scroll context.
await p.evaluate(()=>floor.draw());assert.equal(await p.locator('[data-consult-search]').inputValue(),'TAG-REMOTE79');
// Last search wins when old network responses arrive late.
await p.locator('[data-consult-search]').fill('lento');await p.waitForFunction(()=>productReads.some(p=>p.query==='lento'));
await p.locator('[data-consult-search]').fill('TAG-REMOTE78');await p.waitForFunction(()=>document.querySelector('[data-consult-results]')?.textContent.includes('TAG-REMOTE78'));
await p.waitForTimeout(800);assert.equal(await p.locator('[data-consult-results] tbody tr').count(),1);
assert.match(await p.locator('[data-consult-results]').innerText(),/TAG-REMOTE78/);
await p.evaluate(()=>window.failProductRead=true);await p.locator('[data-consult-refresh]').click();await p.locator('[data-consult-retry]').waitFor();await p.locator('[data-consult-retry]').click();await p.waitForFunction(()=>document.querySelector('[data-consult-results]')?.textContent.includes('TAG-REMOTE78'));
await p.setViewportSize({width:390,height:844});
assert.equal(await p.locator('[data-consult-results]').evaluate(el=>el.scrollWidth<=el.clientWidth+1),true);
await p.screenshot({path:'/tmp/product-consult-mobile.png'});
// Links from operational phases also open read-only; administrators retain their editor.
await p.evaluate(()=>showGarment('REMOTE0'));await p.waitForFunction(()=>document.querySelector('[data-consult-detail]')?.textContent.includes('L.000080-2026'));await p.locator('[data-consult-close]').click();
assert.equal(await p.evaluate(()=>JSON.stringify(testDb)===beforeConsult),true);
assert.equal(await p.evaluate(()=>calls.some(c=>['save','lot_create','fold','start'].includes(c.action))),false);
await p.evaluate(()=>{cloudUser.permissions.products_manage=true;showGarment('OK')});await p.locator('#productForm').waitFor();
assert.equal(await p.locator('#productForm button[type="submit"]').first().isEnabled(),true);
await p.locator('#productForm > :first-child').getByRole('button',{name:'Metti in scorta',exact:true}).waitFor();
await p.evaluate(()=>document.querySelector('#modal').close());
await p.evaluate(()=>{testUser.permissions.products_manage=true;cloudUser.permissions.products_manage=true;floor.home()});
await p.waitForFunction(()=>!floor.loading);
await p.getByRole('button',{name:'Consulta prodotti',exact:true}).click();
await p.evaluate(()=>{
 const rpc=window.mockRpc;
 window.savedProducts=[];
 window.mockRpc=async(name,args)=>{
  if(name==='laundry_assets'&&args.p_action==='read'){
   const result=await rpc(name,args);
   result.data.assets=remoteProducts.filter(row=>row.lifecycleState==='stock').map(row=>({product_id:row.id,state:'stock'}));
   return result;
  }
  if(name!=='laundry_product_save')return rpc(name,args);
  const {original_id,product,stock_request_id}=args.p_payload;
  savedProducts.push({original_id,product,stock_request_id});
  const code=product.id||'STOCK-AUTO01';
  const saved={...product,id:original_id||code,barcode:code};
  if(stock_request_id)Object.assign(saved,{lifecycleState:'stock',rentalContract:null});
  remoteProducts=remoteProducts.filter(g=>g.id!==original_id);
  remoteProducts.push(saved);
  return {data:{...snapshot(),revision:1+savedProducts.length,saved_code:code,saved_id:saved.id}};
 };
});
await p.locator('[data-consult-new]').click();
await p.locator('#productForm').waitFor();
assert.equal(await p.locator('#productForm [name=id]').inputValue(),'');
assert(await p.locator('#productForm [type=submit]').first().isEnabled());
assert.equal(await p.getByRole('checkbox',{name:'Metti in scorta',exact:true}).count(),0);
await p.evaluate(()=>{
 const form=document.querySelector('#productForm');
 form.elements.id.value='NUOVO001';
 form.elements.name.value='Test nuovo';
 form.elements.client.value='Cliente esempio';
 return saveProduct({preventDefault(){},target:form},null);
});
assert.equal(await p.evaluate(()=>savedProducts[0]?.product.id),'NUOVO001');
await p.locator('[data-consult-search]').fill('TAG-REMOTE79');
await p.locator('[data-consult-edit="REMOTE79"]').click();
await p.locator('#productForm').waitFor();
assert.equal(await p.locator('#productForm [name=id]').inputValue(),'TAG-REMOTE79');
await p.evaluate(()=>{
 const form=document.querySelector('#productForm');
 form.elements.name.value='Test modifica';
 return saveProduct({preventDefault(){},target:form},'REMOTE79');
});
assert.equal(await p.evaluate(()=>savedProducts[1]?.original_id),'REMOTE79');
await p.getByText('Test modifica',{exact:true}).waitFor();
await p.locator('[data-consult-open="REMOTE79"]').first().click();
await p.locator('[data-consult-modify]').click();
await p.locator('#productForm').waitFor();
await p.evaluate(()=>document.querySelector('#modal').close());
await p.evaluate(async()=>{
 const rpc=window.mockRpc;
 window.holds=[];
 window.mockRpc=async(name,args)=>{
  if(name!=='laundry_set_held')return rpc(name,args);
  holds.push(args);
  const r=testDb.lots.find(l=>l.id===args.p_lot).rows.find(r=>r.code===args.p_code);
  r.held=args.p_held;
  return {data:2};
 };
 testUser.permissions.lots_work=true;cloudUser.permissions.lots_work=true;
 await floor.openLot(2,'entry');
 floor.flags('READY');
});
const hold=p.locator('[data-hold-item]');
await hold.click();
await p.waitForFunction(()=>document.querySelector('#floorFlagStatus')?.innerText.includes('bloccata'));
assert(await hold.isChecked());
assert.equal(await p.evaluate(()=>lotReady(current.rows.find(r=>r.code==='READY'))),false);
p.once('dialog',d=>d.dismiss());
await hold.click();
assert(await hold.isChecked());
assert.equal(await p.evaluate(()=>holds.length),1);
p.once('dialog',d=>d.accept());
await hold.click();
await p.waitForFunction(()=>document.querySelector('#floorFlagStatus')?.innerText.includes('rimosso'));
assert.equal(await hold.isChecked(),false);
assert.deepEqual(await p.evaluate(()=>holds.map(h=>[h.p_lot,h.p_code,h.p_held])),[[2,'READY',true],[2,'READY',false]]);
await p.evaluate(()=>{floor.flags('OUT')});
assert(await hold.isDisabled());
await p.evaluate(()=>{document.querySelector('#modal').close();floor.home()});
await p.waitForFunction(()=>!floor.loading);
// An office filter may hide the same code that the operator consultation finds.
await p.setViewportSize({width:1440,height:1100});
await p.evaluate(()=>{cloudUser.permissions.production_manage=true;floor.office()});
await p.locator('#nav').getByRole('button',{name:/^[^A-Za-z]*Prodotti$/}).click();
const officeSearch=p.getByRole('textbox',{name:'Cerca prodotti',exact:true});
await p.getByRole('combobox',{name:'Filtra Cliente',exact:true}).fill('Cliente esempio');
await officeSearch.fill('  TAG-REMOTE79  ');
const searchAll=p.getByRole('button',{name:'Cerca in tutti i prodotti',exact:true});
await searchAll.waitFor();
assert(await p.evaluate(()=>productReads.some(p=>p.query==='TAG-REMOTE79'&&p.filters?.client==='Cliente esempio')));
await searchAll.click();
await p.locator('#garmentTable [data-product-card="REMOTE79"]').waitFor();
assert.equal((await officeSearch.inputValue()).trim(),'TAG-REMOTE79');
assert.equal(await p.locator('#garmentTable tbody tr').count(),1);
assert(await p.evaluate(()=>productReads.some(p=>p.query==='TAG-REMOTE79'&&!p.filters?.client)));
const officeStock=p.locator('#garmentTable').getByRole('button',{name:'Stato scorta',exact:true});
await p.evaluate(()=>{cloudUser.permissions.products_manage=false});
await officeStock.click();
await p.getByRole('heading',{name:'Stato scorta',exact:true}).waitFor();
assert(await p.locator('#modal').getByText('Non in scorta',{exact:true}).isVisible());
assert(await p.locator('#modal').getByText('Per modificare la scorta serve il permesso di modifica delle schede prodotto.',{exact:true}).isVisible());
assert.equal(await p.locator('#assetForm').count(),0);
await p.locator('#modal').getByRole('button',{name:'Chiudi',exact:true}).click();
await p.evaluate(()=>{cloudUser.permissions.products_manage=true});
await officeStock.click();
await p.getByRole('heading',{name:'Scorta per sostituzioni · TAG-REMOTE79',exact:true}).waitFor();
assert.equal(await p.getByRole('combobox',{name:'Stato del capo',exact:true}).inputValue(),'Scorta');
await p.getByRole('button',{name:'Annulla',exact:true}).click();
assert(await p.evaluate(()=>!calls.some(c=>c.name==='laundry_assets'&&c.action==='configure')));
await p.locator('#garmentTable [data-product-card="REMOTE79"]').click();
await p.locator('#productForm > :first-child').getByRole('button',{name:'Metti in scorta',exact:true}).click();
await p.getByRole('heading',{name:'Scorta per sostituzioni · TAG-REMOTE79',exact:true}).waitFor();
assert.equal(await p.getByRole('combobox',{name:'Stato del capo',exact:true}).inputValue(),'Scorta');
await p.getByRole('button',{name:'Annulla',exact:true}).click();
await officeSearch.fill('CODICE-ASSENTE');
await p.locator('#garmentTable').getByText('Nessun prodotto trovato',{exact:true}).waitFor();
assert.equal(await searchAll.count(),0);
await p.evaluate(()=>newGarment());
const newStock=p.getByRole('checkbox',{name:'Metti in scorta',exact:true});
await newStock.waitFor();
assert.equal(await newStock.isChecked(),false);
await newStock.check();
assert.equal(await p.locator('#productRentalPreview').isVisible(),false);
await newStock.uncheck();
assert.equal(await p.locator('#productRentalPreview').isVisible(),true);
await newStock.check();
await p.evaluate(()=>{
 const form=document.querySelector('#productForm');
 form.elements.client.value='Cliente esempio';
 return saveProduct({preventDefault(){},target:form},null);
});
assert.equal(await p.locator('#modal').evaluate(dialog=>dialog.open),false);
assert(await p.evaluate(()=>{
 const saved=savedProducts.at(-1),garment=remoteProducts.find(row=>row.id==='STOCK-AUTO01');
 return !!saved.stock_request_id&&!saved.product.id&&garment.lifecycleState==='stock'&&garment.rentalContract===null;
}));
await p.evaluate(async()=>{
 const stock=remoteProducts.find(row=>row.id==='STOCK-AUTO01');
 const original=remoteProducts.find(row=>row.id==='OK');
 Object.assign(original,{type:stock.type,size:stock.size,color:stock.color});
 await assetReplace(original.id);
});
assert(await p.locator('#assetForm [name=replacementId] option[value="STOCK-AUTO01"]').count());
await p.getByRole('button',{name:'Annulla',exact:true}).click();
await p.evaluate(async()=>{
 const rpc=window.mockRpc;
 testDb.catalogs.type=[{id:'T1',name:'Tuta',active:true}];
 window.mockRpc=async(name,args)=>{
  if(name==='laundry_products_query'&&args.p.mode==='lookup'&&args.p.code.startsWith('NEW-'))return {data:{rows:[],revision:cloudRevision}};
  if(name!=='laundry_scan_new_entry')return rpc(name,args);
  const entry=window.testEntry=args.p_payload;
  await new Promise(resolve=>{window.finishTestEntry=resolve});
  const product={id:entry.code,barcode:entry.code,type:'Tuta',rental:entry.rental,client:'Cliente esempio',wash:0,max:80,raw:{},history:[]};
  testDb.garments.push(product);
  testDb.lots[0].rows.push({code:entry.code,state:'Entrato',relabel:entry.relabel,processingId:entry.processing_id});
  const repair={lot_id:1,product_code:entry.code,kind:'relabel',status:'open'};
  return {data:{lot:testDb.lots[0],products:[product],repairs:[repair],user:testUser,baseRevision:cloudRevision,revision:cloudRevision+3}};
 };
 cloudAccept(snapshot(),false);
 await floor.openLot(1,'entry');
});
await p.waitForFunction(()=>floor.entryReady()&&!washBusy);
await p.locator('#scan').fill('NEW-ENTRY-TEST');
await p.locator('#scan').press('Enter');
const newProduct=p.locator('#modal');
const register=newProduct.getByRole('button',{name:'Registra prodotto',exact:true});
await register.waitFor();
assert(await register.isDisabled());
await newProduct.getByText('Scegli il tipo di prodotto e la proprietà per registrare il capo.',{exact:true}).waitFor();
await newProduct.getByRole('combobox',{name:'Tipo prodotto da abbinare al codice'}).fill('Tut');
await newProduct.getByRole('option',{name:'Tuta',exact:true}).click();
assert(await register.isDisabled());
await newProduct.getByText('Scegli la proprietà per registrare il capo.',{exact:true}).waitFor();
await newProduct.getByRole('combobox',{name:'Proprietà del nuovo prodotto'}).selectOption('client');
await newProduct.getByRole('checkbox',{name:'Da etichettare'}).check();
await register.click();
await p.waitForFunction(()=>!!window.finishTestEntry);
await p.locator('#floorScanOutcome').getByText('REGISTRAZIONE IN CORSO',{exact:true}).waitFor();
assert.deepEqual(await p.evaluate(()=>[testEntry.code,testEntry.type_id,testEntry.rental,testEntry.relabel,testEntry.response_scope]),['NEW-ENTRY-TEST','T1',false,true,'lot']);
const beforeEntry=await p.evaluate(()=>({revision:cloudRevision,lots:db.lots.length}));
await p.evaluate(()=>finishTestEntry());
await p.locator('#floorScanOutcome').getByText('PRODOTTO REGISTRATO',{exact:true}).waitFor();
assert.match(await p.locator('#floorScanOutcome').innerText(),/NEW-ENTRY-TEST/);
assert.equal(await p.evaluate(()=>current.rows.filter(row=>row.code==='NEW-ENTRY-TEST').length),1);
assert.equal(await p.evaluate(()=>cloudRevision),beforeEntry.revision+3);
assert.equal(await p.evaluate(()=>db.lots.length),beforeEntry.lots);
assert(await p.evaluate(()=>[db,cloudBase].every(state=>state.repairs.some(row=>row.product_code==='NEW-ENTRY-TEST'&&row.status==='open'))));
await p.locator('#scan').fill('NEW-CANCEL-TEST');
await p.locator('#scan').press('Enter');
await newProduct.getByRole('button',{name:'Annulla',exact:true}).click();
await p.locator('#floorScanOutcome').getByText(/Acquisizione annullata/).waitFor();
assert.equal(await p.evaluate(()=>testEntry.code),'NEW-ENTRY-TEST');
assert(await p.locator('#entryBatchTransferButton').isVisible());
await p.setViewportSize({width:390,height:844});
await p.evaluate(()=>{
 const rpc=window.mockRpc;
 window.transferWrites=[];
 window.mockRpc=async(name,args)=>{
  if(name!=='laundry_transfer_scanned_products')return rpc(name,args);
  const batch=args.p;
  transferWrites.push(batch);
  const results=batch.codes.map(code=>{
   const garment=remoteProducts.find(g=>g.barcode===code&&g.client===batch.source);
   if(!garment)return {code,status:'skipped',message:'Codice non in anagrafica'};
   garment.client=batch.target;
   garment.dept=batch.dept;
   return {code,status:'updated',message:'Cliente trasferito'};
  });
  return {data:{results}};
 };
 floor.home();
});
await p.waitForFunction(()=>!floor.loading);
await consult.click();
const transferButton=p.getByRole('button',{name:'Trasferisci cliente in massa',exact:true});
await transferButton.click();
await p.getByLabel('Cliente di origine (A)').selectOption('ST MICROELECTRONICS');
await p.getByLabel('Cliente di destinazione (B)').selectOption('Cliente esempio');
assert.equal(await p.locator('#entryBatchRegister').count(),0);
const scanned=p.locator('#entryBatchInput');
await scanned.fill('TAG-REMOTE0');
await scanned.press('Enter');
await scanned.evaluate(input=>{
 const codes=['TAG-REMOTE0',...Array.from({length:19},(_,i)=>'TAG-REMOTE'+(i+1)),'ASSENTE'];
 const data=new DataTransfer();
 data.setData('text/plain',codes.join('\n'));
 input.dispatchEvent(new ClipboardEvent('paste',{clipboardData:data,bubbles:true,cancelable:true}));
});
assert.match(await p.locator('#entryBatchCount').innerText(),/21 codici distinti · 1 duplicati ignorati/);
const doTransfer=p.getByRole('button',{name:'Trasferisci tutti',exact:true});
p.once('dialog',dialog=>dialog.dismiss());
await doTransfer.click();
assert.equal(await p.evaluate(()=>transferWrites.length),0);
p.once('dialog',dialog=>dialog.accept());
await doTransfer.click();
await p.getByRole('heading',{name:'Trasferimento cliente · riepilogo'}).waitFor();
assert.match(await p.locator('#modal').innerText(),/20 \/ 21 confermati/);
assert.match(await p.locator('#modal').innerText(),/ASSENTE · Da verificare · Codice non in anagrafica/);
assert.deepEqual(await p.evaluate(()=>transferWrites.map(batch=>[batch.codes.length,batch.source,batch.target,batch.dept,batch.lot_id])),[
 [20,'ST MICROELECTRONICS','Cliente esempio','',undefined],
 [1,'ST MICROELECTRONICS','Cliente esempio','',undefined]
]);
await p.locator('#entryBatchClose').click();
await p.locator('[data-consult-search]').fill('TAG-REMOTE0');
await p.getByRole('row').filter({hasText:'TAG-REMOTE0'}).filter({hasText:'Cliente esempio'}).waitFor();
await transferButton.click();
await p.getByRole('heading',{name:'Trasferimento cliente · riepilogo'}).waitFor();
await p.locator('#entryBatchClose').click();
assert.deepEqual(errors,[]);console.log('PASS full app: operator consultation, saving and cancellation of a scanned new product, search, permissions, reversible lot hold and office search without filters');
}finally{await browser.close()}})().catch(e=>{console.error(e);process.exit(1)});

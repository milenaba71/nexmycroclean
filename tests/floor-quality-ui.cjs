const assert=require('node:assert/strict'),path=require('node:path');
const {chromium}=require('playwright');
(async()=>{
 const browser=await chromium.launch({executablePath:process.env.CHROMIUM_PATH});
 try{
  const p=await browser.newPage();
  p.setDefaultTimeout(4500);
  const errors=[];
  p.on('pageerror',e=>errors.push(e.message));
  await p.route('**/*',route=>{
   const url=new URL(route.request().url());
   if(url.pathname==='/office-assistant.js')return route.fulfill({contentType:'application/javascript',body:''});
   if(url.hostname!=='mycroclean.test')return route.abort();
   if(url.pathname.startsWith('/vendor/supabase-'))return route.fulfill({contentType:'application/javascript',body:`
    window.supabase={createClient:()=>({auth:{onAuthStateChange(){},getSession:async()=>({data:{session:null}})},rpc:async(name,args)=>window.mock(name,args)})}`});
   return route.fulfill({path:path.resolve(url.pathname.slice(1)||'index.html')});
  });
  await p.goto('https://mycroclean.test/');
  await p.evaluate(()=>{
   const lot=(id,state)=>({id,client:'Test '+id,date:'2026-12-10',rows:[{code:'TAG'+id,state,washed:true,completed:true}],events:[]});
   const db={lots:[lot(1,'In lavorazione'),lot(2,'Entrato'),lot(3,'Uscito'),lot(4,'Dismesso'),{...lot(5,'Entrato'),archived:true},{...lot(6),rows:[]}],garments:[],repairs:[],processing:[],clientRecords:[],catalogs:{type:[],dept:[],color:[],size:[]}};
   const user={role:'operator',email:'test@example.invalid',name:'Test',permissions:{lots_work:true}};
   window.reads=[];
   window.mock=async(name,args)=>{
    if(name==='laundry_screen')return mock(args.p_rpc,args.p_args);
    if(name==='laundry_app')return {data:{db,user,revision:1}};
    if(name==='laundry_quality'){
     reads.push([args.p_action,args.p.lot_id]);
     return {data:{enabled:true,rows:db.lots[0].rows,eligible:['TAG1'],released:[],checks:[],samples:[{code:'TAG1',outcome:'fail'}],sample_target:1}};
    }
    return {data:{operators:[],stations:[],machines:[],tasks:[],tickets:[],types:[],batches:[],carts:[],links:[]}};
   };
   cloudAccept({db,user,revision:1},false);
   floor.home();
  });
  for(const width of [1440,390]){
   await p.setViewportSize({width,height:844});
   await p.waitForFunction(()=>!floor.loading);
   const button=p.getByRole('button',{name:/Controllo qualità/});
   assert.equal(await button.locator('strong').innerText(),'2');
   await button.click();
   assert.equal(await p.locator('#floorLotResults button[data-floor-lot-id]').count(),2);
   await p.locator('#floorLotSearch').fill('TAG1');
   await p.locator('#floorLotResults button[data-floor-lot-id]').click();
   await p.getByRole('button',{name:'Ricontrolla capo sistemato'}).click();
   assert.equal(await p.locator('#qualityForm [name=sample_code]').inputValue(),'TAG1');
   if(width===390)await p.evaluate(()=>{db.lots[0].rows[0].state='Uscito';cloudRevision++});
   await p.getByRole('button',{name:'Chiudi',exact:true}).click();
   if(width===390)await p.locator('#floorLotResults .floor-empty').waitFor();
   await p.locator('#floorLotSearch').fill('');
   await p.getByRole('button',{name:/Indietro/}).first().click();
  }
  assert.deepEqual(await p.evaluate(()=>reads),[['read',1],['read',1]]);
  await p.evaluate(()=>{
   const lot=db.lots[0];
   lot.rows=[{code:'TAG1',state:'Dismesso',replacedBy:'NEW'},{
    code:'NEW',state:'Entrato',processingId:'P008',washRequired:false,completed:false,
    substituteFor:'TAG1',substituteTag:'TAG1',substituteLot:1}];
   db.garments=[{id:'NEW',barcode:'TAG1',type:'Polo',client:lot.client}];
   floor.selectFoldDepartment(null);
  });
  await p.getByText('Sostitutivo da piegare · TAG1',{exact:true}).first().waitFor();
  assert.equal(await p.evaluate(()=>resolveBarcode('TAG1')),'NEW');
  assert.equal(await p.evaluate(()=>lotReady(db.lots[0].rows[1])),false);
  await p.evaluate(()=>ReplacementDispatch.list());
  assert.match(await p.locator('#subResults').innerText(),/Da piegare/);
  assert.equal(await p.locator('#subResults button').count(),0);
  await p.evaluate(()=>{
   Object.assign(db.lots[0].rows[1],{state:'Uscito',completed:true,foldedAt:new Date().toISOString()});
   const original=window.mock;
   window.mock=async(name,args)=>{
    if(name!=='laundry_confirm_replacement_delivery')return original(name,args);
    window.submitted=args;
    return {data:{}};
   };
   ReplacementDispatch.list();
  });
  await p.locator('#subResults button').click();
  await p.locator('#subDelivery input[name=reference]').fill('DDT 12');
  await p.locator('#subDelivery input[type=checkbox]').check();
  await p.locator('#subDelivery button[type=submit]').click();
  await p.waitForFunction(()=>window.submitted);
  assert.equal(await p.evaluate(()=>submitted.p_product),'NEW');
  assert.equal(await p.evaluate(()=>submitted.p_reference),'DDT 12');
  assert.deepEqual(errors,[]);
  console.log('PASS Vista reparto → Controllo qualità, ricerca e ricontrollo desktop e mobile');
 }finally{await browser.close()}
})().catch(err=>{console.error(err);process.exitCode=1});

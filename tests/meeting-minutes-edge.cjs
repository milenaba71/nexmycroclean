const assert=require('node:assert/strict');
const fs=require('node:fs');
const {stripTypeScriptTypes}=require('node:module');
const pdfLib=require(process.env.MEETING_PDF_LIB);

(async()=>{
 const id='00000000-0000-0000-0000-000000000033';
 const claim='00000000-0000-0000-0000-000000000044';
 let handle,task,pdf;
 const writes=[];
 let allow=false;
 const source=stripTypeScriptTypes(fs.readFileSync('supabase/functions/mycroclean-meeting-minutes/index.ts','utf8'),{mode:'transform'})
  .replace(/^import .*?;\n/,'');
 const ctx={
  ...pdfLib,AbortSignal,Request,Response,FormData,Blob,encodeURIComponent,
  EdgeRuntime:{waitUntil:promise=>{task=promise}},
  Deno:{serve:fn=>{handle=fn},env:{get:key=>({
   SUPABASE_URL:'https://local.test',SUPABASE_ANON_KEY:'test-public',
   SUPABASE_SERVICE_ROLE_KEY:'test-service',PRODUCT_PHOTO_OPENAI_KEY:'test-ai',
  })[key]}},
  console,
 };
 ctx.fetch=async(url,request)=>{
  if(url.endsWith('/rest/v1/rpc/laundry_meeting_minutes')){
   assert.equal(request.headers.authorization,'Bearer organizer');
   return allow?Response.json({state:'queued'}):Response.json({}, {status:403});
  }
  if(url.endsWith('/rest/v1/rpc/laundry_meeting_worker')){
   assert.equal(request.headers.authorization,'Bearer test-service');
   const {p_action,p}=JSON.parse(request.body);
   assert.equal(p.id,id);
   writes.push(p_action);
   if(p_action==='claim')return Response.json({claim,title:'Riunione con qualità',audio_path:id+'/audio.webm'});
   assert.equal(p.claim,claim);
   if(p_action==='transcript')assert.equal(p.text,'Ordine riunione: verifica e consegna martedì.');
   return Response.json({ok:true});
  }
  if(url.includes('/object/authenticated/meeting-minutes/'))return new Response(new Blob(['test audio'],{type:'audio/webm'}));
  if(url.endsWith('/audio/transcriptions')){
   assert.equal(request.body.get('file').name,'audio.webm');
   return Response.json({text:'Ordine riunione: verifica e consegna martedì.'});
  }
  if(url.endsWith('/v1/responses')){
   const body=JSON.parse(request.body);
   assert.equal(body.store,false);
   const payload={'Sintesi':['Verifica qualità.'], 'Decisioni':['Consegna martedì.'],
    'Azioni e scadenze':['Controllare la merce. '.repeat(350)],'Punti aperti':[]};
   return Response.json({status:'completed',output:[{content:[{type:'output_text',text:JSON.stringify(payload)}]}]});
  }
  if(url.endsWith('/meeting-minutes/'+id+'/verbale.pdf')){
   pdf=request.body;
   return Response.json({});
  }
  throw Error(url);
 };
 new Function(...Object.keys(ctx),source)(...Object.values(ctx));
 const req=()=>new Request('https://local.test',{method:'POST',headers:{authorization:'Bearer organizer'},body:JSON.stringify({id})});
 assert.equal((await handle(req())).status,403);
 assert.equal(task,undefined);
 allow=true;
 assert.equal((await handle(req())).status,202);
 await task;
 assert.deepEqual(writes,['claim','transcript','ready']);
 assert.equal(Buffer.from(pdf).subarray(0,5).toString(),'%PDF-');
 const doc=await pdfLib.PDFDocument.load(pdf);
 assert(doc.getPageCount()>1);
 assert.equal(doc.getTitle(),'Riunione con qualità');
 console.log('PASS Edge authorization, transcription, structured minutes, multipage PDF and private upload');
})().catch(error=>{console.error(error);process.exit(1)});

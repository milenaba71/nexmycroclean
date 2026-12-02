const fs=require('node:fs'),vm=require('node:vm'),assert=require('node:assert/strict'),{EventEmitter}=require('node:events');
const source=require('node:module').stripTypeScriptTypes(fs.readFileSync('supabase/functions/mycroclean-voice/index.ts','utf8').replace(/^import .*;\n/gm,''));
async function run({body={text:'Lotto 12: completa la piegatura.'},token=true,denied=false,mode='ok',method='POST',aborted=false}={}){
 let handler,requests=[],sockets=[];
 class Socket extends EventEmitter{
  constructor(url,options){super();this.url=url;this.options=options;this.sent=[];sockets.push(this);setImmediate(()=>this.emit('message',Buffer.from(JSON.stringify({type:'session.created'}))));}
  terminate(){this.terminated=true;}
  send(raw){const message=JSON.parse(raw);this.sent.push(message);setImmediate(()=>{
   const emit=data=>this.emit('message',Buffer.from(JSON.stringify(data)));
   if(mode==='error')return this.emit('error',new Error('secret upstream error'));
   if(mode==='close')return this.emit('close');
   if(mode!=='empty')emit({type:'response.output_audio.delta',delta:Buffer.from([1,0,2,0]).toString('base64')});
   emit({type:'response.done',response:{status:mode==='incomplete'?'incomplete':'completed'}});
  });}
 }
 vm.runInNewContext(source,{WebSocket:Socket,Buffer,Response,AbortSignal,TextEncoder,Uint8Array,DataView,JSON,String,Error,setTimeout,clearTimeout,console,Deno:{serve:f=>handler=f,env:{get:k=>k==='PRODUCT_PHOTO_OPENAI_KEY'?'test-provider-key':'https://example.invalid'}},fetch:async(url,options)=>{requests.push({url,options});return Response.json({}, {status:denied?403:200});}});
 const controller=new AbortController();if(aborted)controller.abort();
 const response=await handler(new Request('https://example.invalid',{method,headers:token?{Authorization:'Bearer test-user'}:{},...(method==='POST'?{body:typeof body==='string'?body:JSON.stringify(body)}:{}),signal:controller.signal}));
 return {response,requests,sockets};
}
(async()=>{
 let r=await run();assert.equal(r.response.status,200);assert.equal(r.response.headers.get('Cache-Control'),'no-store');
 const wav=Buffer.from(await r.response.arrayBuffer());assert.equal(wav.toString('ascii',0,4),'RIFF');assert.equal(wav.readUInt32LE(24),24000);assert.equal(wav.readUInt32LE(40),4);assert.deepEqual([...wav.subarray(44)],[1,0,2,0]);
 assert.equal(r.requests.length,1);assert.equal(r.requests[0].options.headers.Authorization,'Bearer test-user');assert.equal(JSON.parse(r.requests[0].options.body).p_action,'status');
 const s=r.sockets[0];assert(s.terminated);assert(s.url.endsWith('gpt-realtime-2.1-mini'));assert.equal(s.sent[0].response.audio.output.voice,'marin');assert.equal(s.sent[0].response.input[0].content[0].text,'Lotto 12: completa la piegatura.');assert.equal(s.sent[0].response.conversation,'none');assert(!s.sent[0].response.tools);
 for(const args of [{token:false},{denied:true},{body:{text:''}},{body:{text:'x'.repeat(1601)}},{body:'{'},{body:{text:12}},{body:null},{method:'GET'},{method:'OPTIONS'}]){r=await run(args);assert.equal(r.sockets.length,0);assert(args.method==='OPTIONS'?r.response.ok:!r.response.ok);}
 for(const mode of ['error','close','empty','incomplete']){r=await run({mode});assert.equal(r.response.status,502);assert(r.sockets[0].terminated);assert(!(await r.response.text()).includes('secret'));}
 r=await run({aborted:true});assert.equal(r.response.status,502);assert(r.sockets[0].terminated);
 console.log('PASS voice Edge: membership gate, bounds, WAV bytes, provider errors, cancellation, no tools/writes');
})().catch(e=>{console.error(e);process.exit(1)});

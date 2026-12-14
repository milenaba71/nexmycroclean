import { normalizePickPayload } from './normalize.mjs';

const reply=(body:unknown,status=200)=>Response.json(body,{status,headers:{'Cache-Control':'no-store'}});
Deno.serve(async (request:Request)=>{
 if(request.method!=='POST')return reply({error:'METHOD_NOT_ALLOWED'},405);
 const key=request.headers.get('X-Mycroclean-Sync')||'';
 if(!/^[a-f0-9]{64}$/.test(key))return reply({error:'UNAUTHORIZED'},401);
 try{
  if(Number(request.headers.get('content-length')||0)>1000000)return reply({error:'PAYLOAD_TOO_LARGE'},413);
  const raw=await request.text();
  if(raw.length>1000000)return reply({error:'PAYLOAD_TOO_LARGE'},413);
  const payload=normalizePickPayload(JSON.parse(raw));
  const serviceKey=Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!;
  const response=await fetch(Deno.env.get('SUPABASE_URL')+'/rest/v1/rpc/laundry_airtable_pick_ingest',{
   method:'POST',headers:{apikey:serviceKey,Authorization:'Bearer '+serviceKey,'Content-Type':'application/json'},
   body:JSON.stringify({p_key:key,p_payload:payload}),signal:AbortSignal.timeout(15000)
  });
  const result=await response.json();
  if(!response.ok)return result.message==='UNAUTHORIZED_PICK_SYNC'
   ?reply({error:'UNAUTHORIZED'},401):reply({error:'IMPORT_FAILED'},502);
  return reply(result);
 }catch{return reply({error:'INVALID_PAYLOAD'},400);}
});

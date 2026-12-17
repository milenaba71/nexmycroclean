'use strict';
const $=id=>document.getElementById(id);
const db=window.supabase.createClient(window.MYCRO_CONFIG.url,window.MYCRO_CONFIG.key,{auth:{detectSessionInUrl:false}});
let members=[],revision=0,account;
const fmt=new Intl.DateTimeFormat('it-IT',{dateStyle:'short',timeStyle:'short',timeZone:'Europe/Rome'});
const when=t=>t?fmt.format(new Date(t)):'—';
function node(tag,parent,value=''){
 const e=document.createElement(tag);e.textContent=value;parent.append(e);return e;
}
for(const [id,title] of courses)$('course').add(new Option(title,id));
function activity(visits,[id,title,,duration]){
 const video=visits[id+'mp4'],pdf=visits[id+'pdf'];
 const [min,sec]=duration.split(':').map(Number);
 const pct=video?Math.min(100,Math.floor(video.seconds*100/(min*60+sec))):0;
 return {video,pdf,pct,title};
}
function cell(parent,label,value,date){
 const e=node('span',parent,value);e.dataset.label=label;
 if(date)node('small',e,when(date));return e;
}
function videoCell(parent,{video,pct}){
 const e=cell(parent,'Video',video?(pct?pct+'%':'<1%'):'Mai avviato',video?.at);
 if(video){const bar=node('progress',e);bar.max=100;bar.value=pct;bar.setAttribute('aria-label','Quota riprodotta')}
}
function draw(){
 const selected=$('course').value,filter=$('status').value,q=$('search').value.trim().toLowerCase();
 const modules=courses.filter(([id])=>!selected||selected===id);
 const totals=[0,0,0,0,0],list=$('list');list.replaceChildren();
 const header=node('div',list);header.className='head';
 for(const name of ['Persona','Ultimo accesso ai corsi',selected?'Video':'Video avviati',selected?'PDF':'PDF aperti'])node('span',header,name);
 let count=0;
 for(const {name,email,visits} of members){
  const rows=modules.map(c=>activity(visits,c));
  const videos=rows.filter(r=>r.video).length,pdfs=rows.filter(r=>r.pdf).length,full=rows.some(r=>r.pct>=90);
  const last=visits.catalog?.at;
  [true,!!last,pdfs>0,videos>0,full].forEach((ok,i)=>{if(ok)totals[i]++});
  const flags={absent:!last,none:!videos&&!pdfs,pdf:pdfs,started:videos,full,missing:!videos};
  if((filter&&!flags[filter])||!(name+' '+email).toLowerCase().includes(q))continue;
  count++;
  const details=node('details',list),summary=node('summary',details);
  const who=node('b',summary,name||email);if(name)node('small',who,email);
  cell(summary,'Ultimo accesso ai corsi',last?when(last):'Mai registrato');
  if(selected){
   videoCell(summary,rows[0]);cell(summary,'PDF',pdfs?'Aperto':'—',rows[0].pdf?.at);
   const detail=node('p',details,rows[0].title+' · '+(videos?Math.floor(rows[0].video.seconds)+' secondi riprodotti senza contare le ripetizioni.':'Nessuna riproduzione registrata.'));
   detail.className='note';
  }else{
   cell(summary,'Video avviati',videos+' di '+courses.length);cell(summary,'PDF aperti',pdfs+' di '+courses.length);
   for(const r of rows.filter(r=>r.video||r.pdf)){
    const d=node('div',details);d.className='detail';node('b',d,r.title);
    cell(d,'PDF',r.pdf?'PDF aperto':'—',r.pdf?.at);videoCell(d,r);
   }
   if(!videos&&!pdfs)node('p',details,'Nessuna consultazione registrata.').className='note';
  }
 }
 $('count').textContent=count+' persone su '+members.length+' · Seleziona un nome per i dettagli.';
 $('totals').replaceChildren();
 ['Account abilitati','Entrati nei corsi',selected?'Hanno aperto il PDF':'Almeno un PDF aperto',selected?'Hanno avviato il video':'Almeno un video avviato',selected?'Hanno visto almeno il 90%':'Almeno un video al 90%'].forEach((label,i)=>{
  const div=node('div',$('totals'));div.className='metric';node('b',div,totals[i]);div.append(label);
 });
 $('info').textContent='I totali contano le persone una sola volta. Accessi e abilitazioni riguardano il catalogo intero. I filtri per persona e attività si applicano solo all’elenco.';
}
function reset(){
 revision++;account=null;members=[];$('panel').hidden=true;$('auth').hidden=true;$('leave').hidden=true;
 $('list').replaceChildren();$('totals').replaceChildren();$('count').textContent='';$('search').value='';$('status').value='';
}
async function load(){
 const stamp=++revision;$('panel').hidden=true;$('error').hidden=false;$('error').textContent='Verifica accesso…';
 try{
  const {data:{session}}=await db.auth.getSession();if(stamp!==revision)return;
  if(!session){reset();$('auth').hidden=false;$('error').hidden=true;return}
  account=session.user.id;$('auth').hidden=true;$('leave').hidden=false;
  const {data,error}=await db.rpc('nex_training',{action:'report'});
  if(stamp!==revision)return;
  if(error)throw error;
  members=data;draw();$('panel').hidden=false;$('error').hidden=true;
 }catch(e){
  if(stamp!==revision)return;
  reset();$('leave').hidden=false;$('error').hidden=false;
  $('error').textContent=e.code==='42501'?'Pagina riservata al super amministratore. Per la formazione apri Tutti i corsi.':'Dati non disponibili. Verifica la connessione o accedi nuovamente.';
 }
}
$('course').onchange=$('status').onchange=$('search').oninput=draw;
$('reload').onclick=load;
$('login').onsubmit=async e=>{
 e.preventDefault();const f=e.target,b=f.querySelector('button');b.disabled=true;$('notice').textContent='';
 try{const r=await db.auth.signInWithPassword({email:f.elements.email.value.trim(),password:f.elements.password.value});if(r.error)throw r.error;await load()}
 catch{$('notice').textContent='Accesso non riuscito. Controlla email, password e connessione.'}
 finally{f.elements.password.value='';b.disabled=false}
};
$('leave').onclick=async()=>{reset();await db.auth.signOut({scope:'local'});await load()};
db.auth.onAuthStateChange((event,session)=>{
 if(event==='SIGNED_OUT'){reset();$('auth').hidden=false;$('error').hidden=true}
 if(event==='SIGNED_IN'&&account&&session?.user.id!==account){reset();setTimeout(load,0)}
});
window.addEventListener('pagehide',reset);
window.addEventListener('pageshow',e=>{if(e.persisted)load()});
load();

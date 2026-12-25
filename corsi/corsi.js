'use strict';
const $=id=>document.getElementById(id);
let db,serial=0,localURL,transfer,account;
const topics={"In reparto": "entrata lavaggio acqua asciugatura piegatura qualita uscita cucito manutenzioni finiti", "Magazzino e ordini": "magazzino mascherine ddt sacchetti ordini", "Prodotti e noleggio": "codifica consulta prodotti anagrafiche noleggio caricanoleggi resi", "Organizzazione e report": "dashboard pianificazione macchine report utenti", "Guide e comunicazione": "generale chat verbali aiuto"};
const normalize=s=>s.toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g,'');
function filterCatalog(){
 const query=normalize($('find').value).trim().split(/\s+/);
 const area=$('area').value;
 let count=0;
 for(const card of $('grid').children){
  card.hidden=!!(area&&area!==card.dataset.topic)||!query.every(q=>card.dataset.find.includes(q));
  if(!card.hidden)count++;
 }
 $('matches').textContent=count===0?'Nessun corso trovato. Prova con un’altra parola.':count===1?'1 corso trovato':count+' corsi';
}
for(const key of Object.keys(topics))$('area').add(new Option(key,key));
$('area').onchange=filterCatalog;$('find').oninput=filterCatalog;
$('all').onclick=()=>{$('find').value='';$('area').value='';filterCatalog()};
let finishView;
async function record(action,extra={}){
 const user=account;
 try{
  const {data,error}=await db.rpc('nex_training',{action,...extra});
  if(error)throw error;
  if(user===account&&action==='visit')$('stats').hidden=!data?.admin;
 }catch{if(user===account)$('syncError').hidden=false}
}
function trackMedia(el,asset,version_id,video){
 const owner=account,detail={item:asset,version_id};
 if(!video){
  el.onload=()=>{if(owner===account&&el.src===localURL)record('pdf',detail)};
  return ()=>{el.onload=null};
 }
 let last='',next=0;
 function save(){
  if(owner!==account||!account)return;
  const segments=[];
  for(let i=0;i<el.played.length;i++){
   const a=Math.round(el.played.start(i)*1000),b=Math.round(el.played.end(i)*1000);
   if(b>a)segments.push([a,b]);
  }
  const key=JSON.stringify(segments);
  if(!segments.length||last===key)return;
  last=key;
  for(let i=0;i<segments.length;i+=200)record('mp4',{...detail,segments:segments.slice(i,i+200)});
 }
 function tick(){if(el.currentTime>0&&Date.now()>=next){save();next=Date.now()+10000}}
 el.ontimeupdate=tick;el.onpause=el.onended=save;
 document.addEventListener('visibilitychange',save);
 return ()=>{save();document.removeEventListener('visibilitychange',save);el.ontimeupdate=el.onpause=el.onended=null};
}
function clearMedia(){
 finishView?.();finishView=null;
 serial++; transfer?.abort(); transfer=null;
 const v=$('stage').querySelector('video');if(v){v.pause();v.removeAttribute('src');v.load()}
 $('stage').replaceChildren();$('save').hidden=true;$('save').removeAttribute('href');
 if(localURL)URL.revokeObjectURL(localURL);localURL=null;
}
function reset(){
 $('testModulo').close();
 $('stats').hidden=$('syncError').hidden=true;clearMedia();account=null;$('area').value='';$('find').value='';$('viewer').close();$('grid').replaceChildren();$('catalog').hidden=true;
}
function signedOut(message=''){
 reset();$('leave').hidden=true;$('auth').hidden=false;$('error').hidden=true;$('notice').textContent=message;
}
async function available(id){
 let q=db.from('nex_course_files').select(id?'key_b64,file_name':'asset_id');
 if(id)q=q.eq('asset_id',id);
 const r=await q;if(r.error||!r.data?.length)throw Error('access');return r.data;
}
async function readVideo(response,stamp){
 const total=Number(response.headers.get('content-length'));
 if(!total || !response.body || response.headers.has('content-encoding'))return new Uint8Array(await response.arrayBuffer());
 const reader=response.body.getReader(),bytes=new Uint8Array(total);
 let offset=0,previous=-1;
 while(true){
  const {done,value}=await reader.read();
  if(done)break;
  if(stamp!==serial)throw new Error('cancelled');
  bytes.set(value,offset);offset+=value.length;
  const percent=Math.floor(offset*100/total);
  if(percent!==previous)$('stage').textContent='Caricamento video · '+percent+'%';
  previous=percent;
 }
 if(offset!==total)throw new Error('incomplete');
 return bytes;
}
function startVideo(el,stamp){
 const play=document.createElement('button');
 play.textContent='Avvia video';play.className='primary';play.hidden=true;
 const message=document.createElement('p');message.hidden=true;
 $('stage').prepend(message,play);
 function failed(){
  if(stamp!==serial)return;
  message.textContent='Riproduzione non riuscita. Scarica il video per aprirlo sul dispositivo.';
  message.hidden=false;play.hidden=true;
 }
 el.onerror=failed;
 el.onplaying=()=>{play.hidden=true;message.hidden=true};
 function start(){
  el.play().catch(error=>{
   if(stamp!==serial || error.name==='AbortError')return;
   if(el.error || error.name==='NotSupportedError')failed();
   else play.hidden=false;
  });
 }
 play.onclick=start;
 start();
}
async function media(course,ext){
 const [id,title]=course,video=ext==='mp4',viewer=$('viewer');
 clearMedia();const stamp=serial;transfer=new AbortController();
 $('heading').textContent=title+' · '+(video?'Video':'Manuale PDF');
 $('stage').textContent='Verifica accesso e caricamento…';viewer.showModal();
 try{
 const asset=id+ext;
 const [row]=await available(asset);
 if(stamp!==serial)return;
 if(!/^[a-f0-9]{26}[.]bin$/.test(row.file_name))throw Error();
 const key=await crypto.subtle.importKey('raw',Uint8Array.from(atob(row.key_b64),c=>c.charCodeAt(0)),'AES-GCM',false,['decrypt']);
 if(stamp!==serial)return;
 if(video)$('stage').textContent='Caricamento video…';
 const r=await fetch('./files/'+row.file_name,{signal:transfer.signal,credentials:'omit'});
 if(!r.ok)throw Error();
 const bytes=video?await readVideo(r,stamp):new Uint8Array(await r.arrayBuffer());
 if(stamp!==serial)return;
 if(video)$('stage').textContent='Preparazione video…';
 const decoded=await crypto.subtle.decrypt({name:'AES-GCM',iv:bytes.slice(0,12),additionalData:new TextEncoder().encode(asset)},key,bytes.subarray(12));
 if(stamp!==serial||!viewer.open)return;
 localURL=URL.createObjectURL(new Blob([decoded],{type:video?'video/mp4':'application/pdf'}));
 const el=document.createElement(video?'video':'iframe');el.title=title;finishView=trackMedia(el,asset,row.file_name,video);el.src=localURL;
 if(video){el.controls=true;el.playsInline=true;el.preload='metadata'}
 $('stage').replaceChildren(el);
 if(video)startVideo(el,stamp);
 if(video && (id==='entrata'||id==='chat')){
  const chapters=id==='entrata'?[[259.9,'4:20 · Scansione multipla'],[318.8,'5:19 · Trasferisci cliente'],[407.7,'6:48 · Trasferimento fuori lotto'],[739.95,'12:20 · Cerca in anagrafica']]:[[53.2,'0:53 · Invita un ospite'],[101.5,'1:42 · Condividi schermo'],[119.0,'1:59 · Registra e gestisci i verbali'],[190.5,'3:11 · Modifica messaggio']];
  el.addEventListener('loadedmetadata',()=>{
   if(stamp!==serial||Math.abs(el.duration-(id==='entrata'?801:228))>1)return;
   const links=document.createElement('div');links.className='row';
   for(const [time,label] of chapters){
    const jump=document.createElement('button');jump.type='button';jump.textContent=label;
    jump.onclick=()=>{el.currentTime=time;el.play().catch(()=>el.focus())};
    links.append(jump);
   }
   $('stage').append(links);
  },{once:true});
 }
 const save=$('save');save.href=localURL;save.download='NEX-Mycroclean-'+id+'.'+ext;save.textContent=video?'Scarica video':'Scarica PDF';save.hidden=false;
 }catch(e){if(stamp===serial)$('stage').textContent=e.message==='access'?'Accesso non disponibile. Ricarica la pagina e verifica la sessione.':'Caricamento non riuscito. Chiudi e riprova.'}
}
function apriScheda([id,title]){
 clearMedia();
 $('heading').textContent=title;
 const section=document.createElement('section');section.className='scheda-corso';
 for(const [label,text] of schede[id]){
  const heading=document.createElement('h3'),paragraph=document.createElement('p');
  heading.textContent=label;paragraph.textContent=text;section.append(heading,paragraph);
 }
 $('stage').append(section);
 $('viewer').showModal();
}
async function showCatalog(session){
 reset();const stamp=serial;
 if(!session){signedOut();return}
 account=session.user.id;$('auth').hidden=true;$('leave').hidden=false;$('error').hidden=false;$('error').textContent='Verifica accesso…';
 try{
 const rows=await available();if(stamp!==serial)return;
 const ids=new Set(rows.map(r=>r.asset_id));
 for(const course of courses){
 const [id,title,description,time,pages]=course;
 const scheda=Object.hasOwn(schede,id);
 const card=document.createElement('article');
 const topic=Object.keys(topics).find(key=>topics[key].split(' ').includes(id))||'';
 card.dataset.topic=topic;
 card.dataset.find=normalize([id,title,description,topic].join(' '));

 const band='<div class="band"><svg width="32" height="32" aria-hidden="true" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><use href="./icone.svg#'+id+'"></use></svg><span>'+topic+'</span><b>'+String(courses.indexOf(course)+1).padStart(2,'0')+'</b></div>';
 const meta=scheda?'Scheda operativa · '+time:'Video '+time+'　·　PDF '+pages+' pagine';
 card.innerHTML=band+'<div class="copy"><h2>'+title+'</h2><p>'+description+'</p><div class="meta">'+meta+'</div><div class="row"></div></div>';
 if(scheda){
  const button=document.createElement('button');button.className='primary';button.textContent='Apri scheda';
  button.setAttribute('aria-label','Apri scheda · '+title);button.onclick=()=>apriScheda(course);
  card.querySelector('.row').append(button);
 }else for(const ext of ['mp4','pdf']){
 const b=document.createElement('button');b.textContent=ext==='mp4'?'Guarda video':'Apri PDF';b.setAttribute('aria-label',b.textContent+' · '+title);
 if(ext==='mp4')b.className='primary';b.disabled=!ids.has(id+ext);b.onclick=()=>media(course,ext);card.querySelector('.row').append(b)
 }
 aggiungiTest(card,course,ids,scheda);
 $('grid').append(card)
 }
 record('visit');filterCatalog();$('catalog').hidden=false;$('error').hidden=true;
 }catch{if(stamp===serial)$('error').textContent='Accesso ai corsi non disponibile. Verifica la connessione o rientra con un account attivo del gestionale.'}
}
$('viewer').onclose=clearMedia;$('closeBtn').onclick=()=>$('viewer').close();
$('login').onsubmit=async e=>{
 e.preventDefault();const f=e.target,b=f.querySelector('button');b.disabled=true;$('notice').textContent='';
 try{const r=await db.auth.signInWithPassword({email:f.elements.email.value.trim(),password:f.elements.password.value});if(r.error)throw r.error;await showCatalog(r.data.session)}
 catch{$('notice').textContent='Accesso non riuscito. Controlla email, password e connessione.'}
 finally{f.elements.password.value='';b.disabled=false}
};
$('leave').onclick=async()=>{reset();const r=await db.auth.signOut({scope:'local'});if(r.error){$('error').hidden=false;$('error').textContent='Disconnessione non riuscita. Riprova.'}else signedOut()};
window.addEventListener('pagehide',reset);
window.addEventListener('pageshow',e=>{if(e.persisted)location.reload()});
(async()=>{
 try{
 db=window.supabase.createClient(window.MYCRO_CONFIG.url,window.MYCRO_CONFIG.key,{auth:{persistSession:true,autoRefreshToken:true,detectSessionInUrl:false}});
 db.auth.onAuthStateChange((event,session)=>{if(event==='SIGNED_OUT'){account=null;signedOut()}else if(event==='SIGNED_IN'&&account&&session?.user.id!==account){account=null;reset();setTimeout(()=>showCatalog(session),0)}});
 const r=await db.auth.getSession();await showCatalog(r.data.session)
 }catch{$('error').textContent='Impossibile collegarsi al gestionale. Ricarica la pagina.'}
})();

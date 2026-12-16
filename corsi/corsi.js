'use strict';
const $=id=>document.getElementById(id);
const courses=[
 ['generale','Guida generale','Orientati in Vista reparto, consulta i prodotti e usa la chat. Include le funzioni per l’ufficio.','11:15',54,'clean-room-operatore'],
 ['entrata','Controllo in entrata','Registra gli arrivi, scegli il percorso e gestisci codici nuovi, carrelli e segnalazioni.','8:41',32,'controllo-entrata'],
 ['uscita','Controllo in uscita','Verifica i mancanti, il controllo qualità e le uscite singole o con lettore RFID.','6:47',25,'uscita-operatore'],
 ['cucito','Reparto cucito','Segui una riparazione, applica le etichette e controlla i tempi nello storico.','4:36',18,'cucito-operatore'],
 ['noleggio','Noleggio e sostituzioni','Distingui scarti e sostituzioni. Gestisci tag, scorte, contratti e dotazioni.','8:59',31,'piegatura-operatore'],
 ['piegatura','Piegatura','Scegli il reparto, registra i capi e gestisci gli avvisi di scarto e le letture RFID.','3:28',18,'piegatura-acqua'],
 ['qualita','Controllo qualità','Controlla il campione, registra i difetti e ricontrolla il capo dopo la riparazione.','3:34',18,'qualita']
];
let db,serial=0,localURL,transfer,account;
function clearMedia(){
 serial++; transfer?.abort(); transfer=null;
 const v=$('stage').querySelector('video');if(v){v.pause();v.removeAttribute('src');v.load()}
 $('stage').replaceChildren();$('save').hidden=true;$('save').removeAttribute('href');
 if(localURL)URL.revokeObjectURL(localURL);localURL=null;
}
function reset(){
 account=null;clearMedia();$('viewer').close();$('grid').replaceChildren();$('catalog').hidden=true;
}
function signedOut(message=''){
 reset();$('leave').hidden=true;$('auth').hidden=false;$('error').hidden=true;$('notice').textContent=message;
}
async function available(id){
 let q=db.from('nex_course_files').select(id?'key_b64,file_name':'asset_id');
 if(id)q=q.eq('asset_id',id);
 const r=await q;if(r.error||!r.data?.length)throw Error('access');return r.data;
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
 const r=await fetch('./files/'+row.file_name,{signal:transfer.signal,credentials:'omit'});
 if(!r.ok)throw Error();
 const bytes=new Uint8Array(await r.arrayBuffer());
 const decoded=await crypto.subtle.decrypt({name:'AES-GCM',iv:bytes.slice(0,12),additionalData:new TextEncoder().encode(asset)},key,bytes.subarray(12));
 if(stamp!==serial||!viewer.open)return;
 localURL=URL.createObjectURL(new Blob([decoded],{type:video?'video/mp4':'application/pdf'}));
 const el=document.createElement(video?'video':'iframe');el.title=title;el.src=localURL;
 if(video){el.controls=true;el.playsInline=true;el.preload='metadata'}
 $('stage').replaceChildren(el);
 const save=$('save');save.href=localURL;save.download='NEX-Mycroclean-'+id+'.'+ext;save.textContent=video?'Scarica video':'Scarica PDF';save.hidden=false;
 }catch(e){if(stamp===serial)$('stage').textContent=e.message==='access'?'Accesso non disponibile. Ricarica la pagina e verifica la sessione.':'Caricamento non riuscito. Chiudi e riprova.'}
}
async function showCatalog(session){
 reset();const stamp=serial;
 if(!session){signedOut();return}
 account=session.user.id;$('auth').hidden=true;$('leave').hidden=false;$('error').hidden=false;$('error').textContent='Verifica accesso…';
 try{
 const rows=await available();if(stamp!==serial)return;
 const ids=new Set(rows.map(r=>r.asset_id));
 for(const course of courses){
 const [id,title,description,time,pages,image]=course;
 const card=document.createElement('article');
 const ext=image==='qualita'?'svg':image==='piegatura-acqua'?'png':'jpeg';
 card.innerHTML='<img alt="" src="/assets/reparto-'+image+'.'+ext+'"><div class="copy"><h2>'+title+'</h2><p>'+description+'</p><div class="meta">Video '+time+'　·　PDF '+pages+' pagine</div><div class="row"></div></div>';
 for(const ext of ['mp4','pdf']){
 const b=document.createElement('button');b.textContent=ext==='mp4'?'Guarda video':'Apri PDF';b.setAttribute('aria-label',b.textContent+' · '+title);
 if(ext==='mp4')b.className='primary';b.disabled=!ids.has(id+ext);b.onclick=()=>media(course,ext);card.querySelector('.row').append(b)
 }
 $('grid').append(card)
 }
 $('catalog').hidden=false;$('error').hidden=true;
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
 db.auth.onAuthStateChange((event,session)=>{if(event==='SIGNED_OUT')signedOut();else if(event==='SIGNED_IN'&&account&&session?.user.id!==account){reset();setTimeout(()=>showCatalog(session),0)}});
 const r=await db.auth.getSession();await showCatalog(r.data.session)
 }catch{$('error').textContent='Impossibile collegarsi al gestionale. Ricarica la pagina.'}
})();

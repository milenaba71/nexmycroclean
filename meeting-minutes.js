/* Capture meeting audio separately from the live screen share. */
(() => {
 'use strict';
 const bucket = 'meeting-minutes';
 const audioLimit = 18 * 1024 * 1024;
 const stopAtBytes = 16 * 1024 * 1024;
 const maxDuration = 60 * 60 * 1000;
 const owner = () => cloudUser?.email?.toLowerCase();
 const pending = new Map();
 const saving = new Set();
 let archive;
 let distribution;
 let database;
 let listing = 0;
 let refreshTimer;
 const states = {
  recording: 'Registrazione in corso', uploading: 'Audio da salvare', queued: 'In attesa dell’IA',
  processing: 'L’IA sta preparando il verbale', ready: 'Verbale pronto', failed: 'Verbale da riprovare',
  interrupted: 'Registrazione interrotta',
 };

 async function rpc(action, p = {}, user = owner()) {
  if (!user || owner() !== user) throw Error('MEETING_FORBIDDEN');
  const {data,error} = await appSupabase.rpc('laundry_meeting_minutes',{p_action:action,p});
  if (owner() !== user) throw Error('MEETING_FORBIDDEN');
  if (error) throw Error(error.message);
  return data;
 }

 async function delivery(action,p,user) {
  if (owner()!==user) throw Error('MEETING_FORBIDDEN');
  const {data,error}=await appSupabase.rpc('laundry_meeting_delivery',{p_action:action,p});
  if (owner()!==user||error) throw Error(error?.message||'MEETING_FORBIDDEN');
  return data;
 }

 function localAudioDb() {
  database ||= new Promise((resolve,reject) => {
   const request = indexedDB.open('mycroclean-meeting-audio',1);
   request.onupgradeneeded = () => request.result.createObjectStore('audio',{keyPath:'id'});
   request.onsuccess = () => resolve(request.result);
   request.onerror = () => reject(request.error);
  });
  return database;
 }

 async function localAudio(action, value) {
  const db = await localAudioDb();
  return new Promise((resolve,reject) => {
   const transaction = db.transaction('audio',action==='getAll'?'readonly':'readwrite');
   const request = transaction.objectStore('audio')[action](...(value===undefined?[]:[value]));
   transaction.oncomplete = () => resolve(request.result);
   transaction.onerror = transaction.onabort = () => reject(transaction.error);
  });
 }

 async function startJob(id,user) {
  await rpc('submit',{id},user);
  if (user !== owner()) return;
  const {error} = await appSupabase.functions.invoke('mycroclean-meeting-minutes',{body:{id}});
  if (error) throw error;
 }

 async function saveAudio(item) {
  if (saving.has(item.id)||item.user!==owner()) return;
  saving.add(item.id);
  try {
   const result = await rpc('stop',{id:item.id,format:item.format},item.user);
   if (result.state==='uploading') {
    const {error} = await appSupabase.storage.from(bucket).upload(result.path,item.blob,{contentType:item.blob.type,upsert:false});
    // A previous attempt can have uploaded the audio before losing its response.
    if (error && String(error.statusCode)!=='409' && error.error!=='Duplicate') throw error;
   }
   await rpc('submit',{id:item.id},item.user);
   pending.delete(item.id);
   await localAudio('delete',item.id).catch(() => {});
   await startJob(item.id,item.user);
   if (item.user===owner()) notify('Audio salvato. Il verbale è in preparazione in Verbali e riunioni.');
  } catch {
   if (item.user===owner()) notify(pending.has(item.id)
    ?'Audio da salvare. Riprova in Verbali e riunioni da questo dispositivo.'
    :'Audio salvato. Riprova a generare il verbale da Verbali e riunioni.');
  } finally {
   saving.delete(item.id);
   if (archive?.open && item.user===owner()) void refreshArchive();
  }
 }

 function supported() {
  return typeof MediaRecorder==='function' && typeof (window.AudioContext||window.webkitAudioContext)==='function';
 }

 function sync(call) {
  const meeting=call.minutes;
  if (!meeting?.recorder || !['starting','recording'].includes(meeting.state)) return;
  const wanted=new Set([call.stream,...Array.from(call.peers.values(),peer=>peer.stream)]
   .flatMap(stream=>stream?.getAudioTracks()||[]).filter(track=>track.readyState==='live'));
  for (const [track,source] of meeting.sources) {
   if (wanted.has(track)) continue;
   source.disconnect();
   meeting.sources.delete(track);
  }
  for (const track of wanted) {
   if (meeting.sources.has(track)) continue;
   const source=meeting.context.createMediaStreamSource(new MediaStream([track]));
   source.connect(meeting.mix);
   meeting.sources.set(track,source);
  }
 }

 function clean(meeting) {
  clearTimeout(meeting.timer);
  meeting.sources.clear();
  void meeting.context.close().catch(()=>{});
 }

 async function finish(call,meeting) {
  clean(meeting);
  const mime=(meeting.recorder.mimeType||meeting.chunks[0]?.type||'audio/webm').split(';')[0];
  const format=mime.includes('mp4')?'mp4':'webm';
  const blob=new Blob(meeting.chunks,{type:'audio/'+format});
  meeting.chunks.length=0;
  try {
   if (!blob.size||blob.size>audioLimit) {
    await rpc('interrupt',{id:meeting.id},meeting.user).catch(()=>{});
    if (owner()===meeting.user) notify('La registrazione non contiene audio utilizzabile oppure supera il limite di upload.');
    return;
   }
   const item={id:meeting.id,user:meeting.user,blob,format};
   if (owner()===meeting.user) pending.set(item.id,item);
   await localAudio('put',item).catch(()=>{});
   await saveAudio(item);
  } finally {
   if (call.minutes===meeting) call.minutes=null;
   meeting.update();
  }
 }

 async function start(call,update) {
  if (!supported()||!call.host||!call.ready||call.ending||call.minutes) return;
  const user=owner();
  const Context=window.AudioContext||window.webkitAudioContext;
  let meeting;
  try {
   const context=new Context();
   meeting=call.minutes={context,user,state:'starting',sources:new Map(),chunks:[],size:0,update};
   update();
   await context.resume();
   const destination=context.createMediaStreamDestination();
   destination.channelCount=1;
   meeting.mix=context.createDynamicsCompressor();
   meeting.mix.connect(destination);
   const mime=['audio/webm;codecs=opus','audio/mp4','audio/webm'].find(type=>MediaRecorder.isTypeSupported?.(type));
   const recorder=meeting.recorder=new MediaRecorder(destination.stream,{audioBitsPerSecond:32000,...(mime?{mimeType:mime}:{})});
   const info=await rpc('start',{room_id:call.id},user);
   meeting.id=info.id;
   if (call.ending || owner()!==user) throw Error('MEETING_ENDED');
   sync(call);
   recorder.ondataavailable=event=>{
    if (!event.data.size) return;
    meeting.chunks.push(event.data);
    meeting.size+=event.data.size;
    if (meeting.size>=stopAtBytes&&meeting.state==='recording') {
     notify('Limite della registrazione raggiunto. L’audio verrà salvato per preparare il verbale.');
     stop(call);
    }
   };
   recorder.onstop=()=>void finish(call,meeting);
   recorder.onerror=()=>{if(meeting.state==='recording')stop(call);};
   recorder.start(1000);
   meeting.state='recording';
   meeting.timer=setTimeout(()=>{
    if (meeting.state!=='recording') return;
    notify('Registrazione di un’ora completata. L’audio verrà salvato per preparare il verbale.');
    stop(call);
   },maxDuration);
   update();
  } catch {
   if (meeting) {
    if (meeting.id) await rpc('interrupt',{id:meeting.id},user).catch(()=>{});
    clean(meeting);
    if (call.minutes===meeting) call.minutes=null;
    update();
   }
   if (!call.ending&&owner()===user) notify('Impossibile iniziare la registrazione audio. Riprova.');
  }
 }

 function stop(call) {
  const meeting=call.minutes;
  if (meeting?.state!=='recording') return;
  meeting.state='stopping';
  meeting.update();
  if (meeting.recorder.state!=='inactive') meeting.recorder.stop();
 }

 function button(label,action) {
  const element=document.createElement('button');
  element.type='button';
  element.className='btn secondary';
  element.textContent=label;
  element.onclick=action;
  return element;
 }

 async function download(path,name,trigger,user) {
  trigger.disabled=true;
  try {
   const {data,error}=await appSupabase.storage.from(bucket).download(path);
   if (owner()!==user) return;
   if (error) throw error;
   const url=URL.createObjectURL(data);
   const link=document.createElement('a');
   link.href=url;
   link.download=name;
   document.body.append(link);
   link.click();
   link.remove();
   setTimeout(()=>URL.revokeObjectURL(url),60000);
  } catch {
   if (owner()===user) notify('Download non disponibile. Riprova.');
  } finally { trigger.disabled=false; }
 }

 function downloadPdf(id,trigger) {
  const user=owner();
  if (user&&id) return download(id+'/verbale.pdf','Verbale - '+id.slice(0,8)+'.pdf',trigger,user);
 }

 async function openDistribution(meeting,opener) {
  const user=owner();
  if (!user||distribution?.open) return;
  const dialog=distribution=document.createElement('dialog');
  dialog.className='meeting-archive meeting-delivery';
  dialog.setAttribute('aria-labelledby','meetingDeliveryTitle');
  dialog.innerHTML=`<div class="meeting-archive-bar"><h2 id="meetingDeliveryTitle">Destinatari e conferme</h2>
   <button type="button" class="btn secondary" data-return autofocus>← Torna ai verbali</button></div>
   <div class="meeting-archive-body"><p role="status">Caricamento…</p><ul data-receipts></ul>
   <form hidden><label>Cerca colleghi interessati<input type="search" placeholder="Nome o indirizzo email"></label>
   <div class="meeting-delivery-people" data-choices></div><button type="submit" class="btn">Salva destinatari</button></form></div>`;
  const form=dialog.querySelector('form'),status=dialog.querySelector('[role=status]');
  const list=dialog.querySelector('[data-receipts]'),choices=dialog.querySelector('[data-choices]');
  const search=form.querySelector('input'),submit=form.querySelector('button');
  const current=()=>dialog===distribution&&dialog.open&&owner()===user;
  const selected=new Set();
  let colleagues=[],details;
  const returned=dialog.querySelector('[data-return]');
  returned.onclick=()=>dialog.close();
  dialog.addEventListener('close',()=>{
   if (distribution===dialog) distribution=null;
   dialog.remove();
   if (opener?.isConnected) opener.focus({preventScroll:true});
  },{once:true});
  document.body.prepend(dialog);
  dialog.showModal();

  function renderChoices() {
   const assigned=new Set(details.recipients.map(recipient=>recipient.email));
   const query=search.value.trim().toLocaleLowerCase('it');
   choices.replaceChildren();
   for (const colleague of colleagues) {
    if (assigned.has(colleague.email)) continue;
    if (!selected.has(colleague.email)&&!(colleague.name+' '+colleague.email).toLocaleLowerCase('it').includes(query)) continue;
    const label=document.createElement('label'),check=document.createElement('input');
    check.type='checkbox';check.checked=selected.has(colleague.email);
    check.onchange=()=>{
     if (check.checked&&selected.size>=20) {
      check.checked=false;status.textContent='Puoi aggiungere al massimo 20 colleghi per invio.';return;
     }
     if (check.checked) selected.add(colleague.email); else selected.delete(colleague.email);
    };
    label.append(check,document.createTextNode(colleague.name||colleague.email));
    choices.append(label);
   }
   if (!choices.children.length) choices.textContent='Nessun collega da aggiungere.';
  }

  function renderDetails() {
   list.replaceChildren();
   for (const recipient of details.recipients) {
    const row=document.createElement('li'),name=document.createElement('strong'),read=document.createElement('small');
    name.textContent=recipient.name+(recipient.attended?' · Partecipante':' · Interessato');
    read.textContent=recipient.read_at?'Lettura confermata · '+new Date(recipient.read_at).toLocaleString('it-IT')
     :recipient.sent_at?'Inviato · Da confermare':!recipient.active?'Utente disattivato':'Da inviare';
    row.append(name,read);list.append(row);
   }
   submit.textContent=details.state==='ready'?'Invia verbale':'Salva destinatari';
   renderChoices();
  }

  search.oninput=renderChoices;
  form.onsubmit=async event=>{
   event.preventDefault();
   submit.disabled=search.disabled=true;
   for (const check of choices.querySelectorAll('input')) check.disabled=true;
   try {
    const result=await delivery('send',{id:meeting.id,recipients:[...selected]},user);
    if (!current()) return;
    selected.clear();details=result;renderDetails();
    status.textContent=result.state==='ready'
     ?result.sent?'Verbale inviato in chat. Le conferme compariranno in questo elenco.':'Tutti i destinatari selezionati hanno già ricevuto il verbale.'
     :'Destinatari salvati. Riceveranno il verbale quando il PDF sarà pronto.';
    void window.LotChat?.poll();
   } catch {
    if (current()) status.textContent='Invio non riuscito. Verifica che i destinatari siano attivi e riprova.';
   } finally {
    if (current()) {
     submit.disabled=search.disabled=false;
     for (const check of choices.querySelectorAll('input')) check.disabled=false;
    }
   }
  };
  try {
   [details,colleagues]=await Promise.all([delivery('details',{id:meeting.id},user),window.LotChat.rpc('users')]);
   if (!current()) return;
   renderDetails();form.hidden=false;
   status.textContent='Il PDF viene inviato in chat ai partecipanti interni. Qui puoi aggiungere colleghi interessati e vedere le conferme.';
  } catch {
   if (current()) status.textContent='Impossibile caricare i destinatari. Riapri la finestra per riprovare.';
  }
 }

 async function refreshArchive() {
  if (distribution?.open) return;
  const ticket=++listing,user=owner();
  const dialog=archive;
  const sameView=()=>dialog===archive&&dialog.open&&listing===ticket&&owner()===user;
  try {
   const items=await rpc('list',{},user);
   const stored=await localAudio('getAll').catch(()=>[]);
   if (!sameView()) return;
   for (const item of stored) if (item.user===user) pending.set(item.id,item);
   const list=dialog.querySelector('[data-meeting-list]');
   const rows=[];
   for (const meeting of items) {
    const row=document.createElement('li');
    const heading=document.createElement('strong');
    heading.textContent=meeting.title;
    const state=document.createElement('small');
    state.textContent=saving.has(meeting.id)?'Salvataggio audio in corso…':states[meeting.state]||meeting.state;
    const actions=document.createElement('div');
    actions.className='meeting-archive-actions';
    if (meeting.state==='ready') {
     actions.append(button('Scarica PDF',event=>void downloadPdf(meeting.id,event.currentTarget)));
    }
    if (meeting.can_manage&&meeting.state!=='interrupted') actions.append(button('Destinatari e conferme',event=>void openDistribution(meeting,event.currentTarget)));
    const audio=pending.get(meeting.id);
    // A completed local recording remains recoverable on this device after a network error.
    if (meeting.can_manage&&audio?.user===user&&!saving.has(meeting.id)) {
     actions.append(button('Salva audio e genera verbale',()=>void saveAudio(audio)));
    } else if (meeting.can_manage&&['queued','failed'].includes(meeting.state)) {
     actions.append(button('Genera verbale',async event=>{
      event.currentTarget.disabled=true;
      try { await startJob(meeting.id,user); }
      catch { if (owner()===user) notify('Impossibile avviare l’IA. Riprova.'); }
      finally { if (archive?.open&&owner()===user) void refreshArchive(); }
     }));
    }
    if (meeting.audio_path&&['queued','processing','failed','ready'].includes(meeting.state)) {
     actions.append(button('Scarica audio',event=>void download(meeting.audio_path,meeting.audio_path.split('/').at(-1),event.currentTarget,user)));
    }
    row.append(heading,state,actions);
    rows.push(row);
   }
   list.replaceChildren(...rows);
   dialog.querySelector('[role=status]').textContent=items.length?'':'Nessun verbale disponibile.';
  } catch {
   if (sameView()) dialog.querySelector('[role=status]').textContent='Impossibile caricare i verbali. Premi Aggiorna per riprovare.';
  }
 }

 function openArchive() {
  if (!owner()||archive?.open) return;
  const opener=document.activeElement,user=owner();
  const dialog=archive=document.createElement('dialog');
  dialog.className='meeting-archive';
  dialog.setAttribute('aria-labelledby','meetingArchiveTitle');
  dialog.innerHTML=`<div class="meeting-archive-bar">
   <h2 id="meetingArchiveTitle">Verbali e riunioni</h2>
   <button type="button" class="btn secondary" data-meeting-close autofocus>← Torna alla chat</button>
  </div><div class="meeting-archive-body">
   <p role="status">Caricamento…</p><ul data-meeting-list></ul>
   <button type="button" class="btn secondary" data-meeting-refresh>Aggiorna</button>
  </div>`;
  dialog.querySelector('[data-meeting-close]').onclick=()=>dialog.close();
  dialog.querySelector('[data-meeting-refresh]').onclick=()=>void refreshArchive();
  dialog.addEventListener('close',()=>{
   clearInterval(refreshTimer);
   archive=null;
   dialog.remove();
   if (opener?.isConnected) opener.focus({preventScroll:true});
  },{once:true});
  document.body.prepend(dialog);
  dialog.showModal();
  refreshTimer=setInterval(()=>{
   if (owner()===user) {
    if (!dialog.contains(document.activeElement)||document.activeElement?.matches('[data-meeting-close],[data-meeting-refresh]')) void refreshArchive();
   } else { distribution?.close();dialog.close(); }
  },8000);
  void refreshArchive();
 }

 function mount(toolbar) {
  if (toolbar.querySelector('[data-meeting-archive]')) return;
  const link=button('Verbali e riunioni',openArchive);
  link.className='floor-button secondary';
  link.dataset.meetingArchive='';
  toolbar.append(link);
 }

 window.MeetingMinutes={supported,start,stop,sync,mount,downloadPdf};
})();

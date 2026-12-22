/* Durable, participant-only messages. Polling never takes scanner focus. */
(function(){
 const C=window.LotChat={owner:null,box:'inbox',offset:0,unread:0,messages:[],seen:new Set(),loading:false,loaded:false,request:0};
 const el=id=>document.getElementById(id),html=esc;
 const renderedLists=new WeakMap();
 const folders=[['inbox','Ricevuti','Messaggi ricevuti'],['sent','Inviati','Messaggi inviati'],['archived','Storico','Messaggi archiviati']];
 const paths={
  write:'<path d="M4 5h16v12H9l-5 3V5Z"/><path d="M8 9h8m-8 4h6"/>',
  voice:'<rect x="9" y="3" width="6" height="12" rx="3"/><path d="M5 11v1a7 7 0 0 0 14 0v-1m-7 8v3m-3 0h6"/>',
  video:'<rect x="3" y="6" width="13" height="12" rx="2"/><path d="m16 10 5-3v10l-5-3"/>',
  refresh:'<path d="M20 7v5h-5M4 17v-5h5"/><path d="M6 8a7 7 0 0 1 11-2l3 6M4 12l3 6a7 7 0 0 0 11-2"/>',
  sound:'<path d="M18 8a6 6 0 0 0-12 0c0 7-3 7-3 9h18c0-2-3-2-3-9m-8 12a2 2 0 0 0 4 0"/>',
  attach:'<path d="m8 13 6-6a3 3 0 0 1 4 4l-7 7a5 5 0 0 1-7-7l7-7m0 11 5-5"/>',
  play:'<path d="m9 5 11 7-11 7V5Z"/>',
  back:'<path d="m14 6-6 6 6 6M8 12h12"/>'
 };
 C.icon=name=>`<svg class="chat-icon" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${paths[name]||''}</svg>`;

 const errorText=e=>({INVALID_RECIPIENTS:'Scegli da 1 a 20 utenti attivi, diversi da te.',INVALID_MESSAGE:'Scrivi un messaggio da 1 a 4000 caratteri.',INVALID_ATTACHMENTS:'Allegato non valido o non caricato. Rimuovilo e selezionalo nuovamente.',LOT_NOT_FOUND:'Il lotto non è più disponibile.',FORBIDDEN:'Accesso non consentito.',UNAUTHORIZED:'Accedi nuovamente al gestionale.'})[e.message]||'Operazione non riuscita. Riprova: il testo è conservato.';
 C.rpc=async function(action,p={}){const owner=cloudUser?.email;if(!owner)throw Error('UNAUTHORIZED');const {data,error}=await appSupabase.rpc('laundry_chat',{p_action:action,p});if(cloudUser?.email!==owner)throw Error('UNAUTHORIZED');if(error)throw Error(error.message);return data};
 C.reset=function(){C.owner=cloudUser?.email||null;window.ChatSound?.sync(C.owner);C.request++;C.loading=false;C.loaded=false;C.error='';C.messages=[];C.unread=0;C.seen.clear();C.box='inbox';C.offset=0;C.compose=null;el('chatAlert')?.remove();if(el('chatCompose'))el('modal')?.close()};
 C.sync=function(){if(C.owner!==(cloudUser?.email||null))C.reset();C.mountNotes();C.badges()};
 C.badges=function(){document.querySelectorAll('[data-chat-count]').forEach(n=>{const value=C.unread?(n.hasAttribute('data-chat-unread')?'':' · ')+C.unread:'';if(n.textContent!==value)n.textContent=value})};
 C.open=function(){if(window.floor)floor.chat()};
 C.poll=async function(){C.sync();if(!C.owner||C.loading)return;C.loading=true;const request=++C.request,owner=C.owner,box=C.box,offset=C.offset;
  try{const data=await C.rpc('list',{box,offset});if(request!==C.request||owner!==C.owner)return;C.unread=Number(data.unread)||0;if(box===C.box&&offset===C.offset){C.messages=data.messages||[];C.loaded=true;C.error='';C.renderList()}C.badges();window.ChatSound?.receive(data.alerts||[]);C.alert(data.alerts||[])}catch(e){if(request===C.request&&owner===C.owner){C.error='Messaggi non aggiornati. Premi Aggiorna per riprovare.';C.renderList()}}finally{if(request===C.request)C.loading=false}
 };
 C.alert=function(rows){if(el('chatAlert')||(el('modal')?.open&&el('chatCompose')))return;const m=rows.find(m=>!C.seen.has(m.id));if(!m)return;C.seen.add(m.id);const box=document.createElement('div');box.id='chatAlert';box.dataset.messageId=m.id;box.className='chat-alert';box.setAttribute('role','status');box.setAttribute('aria-live','polite');box.innerHTML='<b>Messaggio da '+html(m.sender_name)+'</b>'+(m.lot_label?'<small>'+html(m.lot_label)+'</small>':'')+'<p>'+html(m.body)+'</p><div class="tools"><button type="button" class="btn" id="chatAlertOpen">Apri Chatta</button><button type="button" class="btn secondary" id="chatAlertClose">Chiudi avviso</button></div>';document.body.append(box);el('chatAlertOpen').onclick=()=>{box.remove();C.box='inbox';C.offset=0;C.open()};el('chatAlertClose').onclick=()=>box.remove()};
 C.render=function(){
  const root=el('lotChatRoot');if(!root)return;
  if(!el('chatMessages'))root.innerHTML=`
   <div class="chat-main-toolbar" aria-label="Nuova comunicazione">
    <button type="button" class="chat-action chat-action-write" onclick="LotChat.newMessage()">${C.icon('write')}<span>Scrivi</span></button>
    <button type="button" class="chat-action chat-action-voice" data-chat-new-voice hidden onclick="LotChat.newMessage(null,'',[],'voice')">${C.icon('voice')}<span>Vocale</span></button>
    <button type="button" class="chat-action chat-action-video" data-video-launch hidden>${C.icon('video')}<span>Videochiamata</span></button>
   </div>
   <section class="chat-inbox" aria-labelledby="chatBoxTitle">
    <div class="chat-inbox-bar">
     <div class="chat-folders" role="group" aria-label="Cartelle messaggi">${folders.map(([box,label])=>`<button type="button" class="chat-folder" data-chat-box="${box}" onclick="LotChat.setBox('${box}')">${label}${box==='inbox'?'<span data-chat-count data-chat-unread></span>':''}</button>`).join('')}</div>
     <div class="chat-inbox-tools">
      <button type="button" class="chat-tool" data-chat-sound onclick="ChatSound.toggle()">${C.icon('sound')}<span data-chat-sound-caption>Attiva suoneria</span></button>
      <button type="button" class="chat-tool" aria-label="Aggiorna messaggi" title="Aggiorna messaggi" onclick="LotChat.poll()">${C.icon('refresh')}</button>
     </div>
    </div>
    <h2 id="chatBoxTitle" class="chat-visually-hidden"></h2>
    <div id="chatMessages"></div>
    <div class="chat-pagination" data-chat-pagination hidden><button type="button" class="chat-tool" id="chatPrev" onclick="LotChat.page(-1)">Precedenti</button><span id="chatPage"></span><button type="button" class="chat-tool" id="chatNext" onclick="LotChat.page(1)">Successivi</button></div>
   </section>`;
  const voiceAction=root.querySelector('[data-chat-new-voice]');
  voiceAction.hidden=!C.voice;
  C.renderList();C.badges();window.ChatSound?.render();window.VideoChat?.mount(root);void C.poll();
 };
 const displayTime=new Intl.DateTimeFormat('it-IT',{dateStyle:'short',timeStyle:'short'});
 function messageCard(m,i){
  const unread=C.box==='inbox'&&!m.read_at,voice=C.voice?.isVoice?.(m);
  const attachmentOnly=m.attachments?.length&&m.body==='📎 Allegato';
  const kind=m.meeting_id?'Verbale':voice?'Vocale':attachmentOnly?'Allegato':'Scritto';
  const recipient=C.box==='inbox'||(m.meeting_id&&C.box==='archived'&&m.sender_email!==C.owner);
  const at=new Date(m.created_at),validDate=Number.isFinite(at.getTime());
  const placeholder=attachmentOnly||(voice&&m.body==='🎙 Messaggio vocale');
  const text=placeholder?'':m.body;
  return `<article class="chat-message${unread?' unread':''}">
   <div class="chat-message-heading">
    <div class="chat-message-author"><span class="chat-message-kind${voice?' is-voice':''}">${C.icon(voice?'voice':(kind==='Allegato'||kind==='Verbale')?'attach':'write')}${kind}</span><b>${html(m.sender_name)}</b></div>
    <div class="chat-message-meta">${m.edited_at?'<span>Modificato</span>':''}${unread?'<span class="chat-unread-dot" aria-label="Da leggere" role="img"></span>':''}${validDate?`<time datetime="${html(m.created_at)}">${html(displayTime.format(at))}</time>`:''}</div>
   </div>
   <div class="chat-message-context"><p class="chat-recipients">A: ${m.recipients.map(r=>'@'+html(r.name)+(C.box==='sent'?(r.read_at?' · letto':' · da leggere'):'')).join(', ')}</p>${m.lot_label?`<button type="button" class="chat-lot-link" onclick="LotChat.openLot(${i})">${html(m.lot_label)}</button>`:''}</div>
   ${text?`<p class="chat-body">${html(text)}</p>`:''}${C.attachmentHtml(m,i)}${m.meeting_id?`<button type="button" class="btn secondary" onclick="LotChat.downloadMeeting(${i},this)">Scarica verbale PDF</button>`:''}
   <div class="chat-message-actions">${m.sender_email===C.owner&&!m.meeting_id&&!placeholder?`<button type="button" class="chat-tool chat-reply" onclick="LotChat.edit(${i})">Modifica</button>`:''}${recipient?`<button type="button" class="chat-tool chat-reply" onclick="LotChat.reply(${i})">Rispondi</button>${!m.read_at?`<button type="button" class="chat-tool" onclick="LotChat.read(${i},this)">${m.meeting_id?'Conferma lettura':'Segna come letto'}</button>`:`<span class="chat-read-status">${m.meeting_id?'Lettura confermata':'Letto'}</span>`}`:''}<button type="button" class="chat-tool chat-archive" onclick="LotChat.archive(${i},this)">${C.box==='archived'?'Ripristina':'Archivia'}</button></div>
  </article>`;
 }
 C.renderList=function(){
  const root=el('chatMessages');if(!root)return;
  const title=folders.find(([box])=>box===C.box)?.[2]||folders[0][2];
  if(el('chatBoxTitle').textContent!==title)el('chatBoxTitle').textContent=title;
  const state=JSON.stringify([C.box,C.offset,C.loaded,C.error,C.messages]);
  if(renderedLists.get(root)!==state){
   renderedLists.set(root,state);
   root.innerHTML=(C.error?`<p class="chat-list-error" role="alert">${html(C.error)}</p>`:'')+
    (C.messages.length?C.messages.map(messageCard).join(''):C.error?'':`<p class="chat-empty" role="status">${C.loaded?'Nessun messaggio.':'Caricamento dei messaggi…'}</p>`);
  }
  document.querySelectorAll('[data-chat-box]').forEach(button=>{
   const active=button.dataset.chatBox===C.box;button.classList.toggle('chat-box-active',active);button.setAttribute('aria-pressed',String(active));
  });
  el('chatPrev').disabled=C.offset===0;el('chatNext').disabled=C.messages.length<50;
  el('chatPage').textContent='Pagina '+(C.offset/50+1);
  el('chatPage').parentElement.hidden=C.offset===0&&C.messages.length<50;
 };
 C.setBox=function(box){C.box=box;C.offset=0;C.messages=[];C.request++;C.loading=false;C.loaded=false;C.error='';C.renderList();void C.poll()};
 C.page=function(delta){C.offset=Math.max(0,C.offset+delta*50);C.messages=[];C.request++;C.loading=false;C.loaded=false;C.error='';C.renderList();void C.poll()};
 C.read=async function(index,button){const m=C.messages[index];if(!m)return;if(button)button.disabled=true;try{await C.rpc('read',{id:m.id});m.read_at=new Date().toISOString();await C.poll()}catch(e){notify(errorText(e));if(button)button.disabled=false}};
 C.downloadMeeting=function(index,button){const id=C.messages[index]?.meeting_id;if(id)void window.MeetingMinutes?.downloadPdf(id,button)};
 C.openLot=function(index){const m=C.messages[index];if(!m?.lot_id)return;if(!db.lots.some(l=>Number(l.id)===Number(m.lot_id)))return notify('Lotto non disponibile nell’elenco attuale. Aggiorna i dati.');floor.openLot(Number(m.lot_id),'entry')};
 C.reply=function(index){const m=C.messages[index];if(m)C.newMessage(m.lot_id,'',[m.sender_email])};
 C.edit=function(index){
  const m=C.messages[index],modal=el('modal'),owner=C.owner;
  if(!m||m.meeting_id||!owner||m.sender_email!==owner||cloudUser?.email!==owner||modal.open)return;
  show(`<form id="chatCompose" data-mode="text">
   <h2>Modifica messaggio</h2>
   <label id="chatBodyLabel">Messaggio<textarea id="chatBody" rows="6" required maxlength="4000"></textarea></label>
   <small>I destinatari vedranno il testo aggiornato con la dicitura «Modificato».</small>
   <p id="chatComposeError" role="alert"></p>
   <div class="chat-compose-footer"><button type="button" class="btn secondary" id="chatCancel">Annulla</button><button type="submit" class="btn" id="chatSaveEdit">Salva modifiche</button></div>
  </form>`);
  const form=el('chatCompose'),input=el('chatBody'),cancel=el('chatCancel'),save=el('chatSaveEdit'),error=el('chatComposeError');
  input.value=m.body;
  input.focus();
  cancel.onclick=()=>modal.close();
  form.onsubmit=async event=>{
   event.preventDefault();
   const body=input.value.trim();
   if(save.disabled||cloudUser?.email!==owner)return;
   if(!body){error.textContent='Scrivi un messaggio.';return}
   if(body===m.body)return modal.close();
   save.disabled=cancel.disabled=input.readOnly=true;
   const preventClose=e=>e.preventDefault();
   modal.addEventListener('cancel',preventClose);
   try{
    const updated=await C.rpc('edit',{id:m.id,body,edited_at:m.edited_at||null});
    if(C.owner!==owner)return;
    if(form.isConnected)modal.close();
    C.request++;C.loading=false;
    C.messages=C.messages.map(row=>row.id===m.id?{...row,body:updated.body,edited_at:updated.edited_at}:row);
    C.renderList();void C.poll();
   }catch(e){
    error.textContent=e.message==='EDIT_CONFLICT'?'Il messaggio è già stato modificato. Copia la tua correzione, annulla e aggiorna l’elenco.':errorText(e);
   }finally{
    modal.removeEventListener('cancel',preventClose);
    save.disabled=cancel.disabled=input.readOnly=false;
   }
  };
 };
 C.newMessage=async function(lotId=null,body='',selected=[],mode='text'){
  if(!cloudUser)return;
  if(el('modal')?.open)return notify('Chiudi la finestra aperta prima di scrivere il messaggio.');
  const owner=cloudUser.email;
  show('<h2>Nuovo messaggio</h2><p>Caricamento destinatari…</p>');
  try{
   const users=await C.rpc('users');if(cloudUser?.email!==owner||!el('modal').open)return;
   C.compose={lotId,users,selected:new Set(selected),owner,id:crypto.randomUUID(),signature:null,sending:false,files:[]};
   const lot=db.lots.find(l=>Number(l.id)===Number(lotId));
   show(`<form id="chatCompose">
    <h2>Nuovo messaggio</h2>${lotId?`<p class="chat-compose-lot">${html(lot?'Lotto '+lot.id+' · '+lot.client:'Lotto '+lotId)}</p>`:''}
    <div class="chat-compose-layout">
     <section class="chat-compose-recipient" aria-labelledby="chatRecipientsTitle">
      <h3 id="chatRecipientsTitle">Destinatari</h3>
      <label class="chat-recipient-search"><span class="chat-visually-hidden">Cerca destinatari</span><input id="chatUserSearch" type="search" placeholder="Cerca per nome" autocomplete="off"></label>
      <div id="chatUsers" class="chat-user-list"></div><p id="chatSelected" class="chat-selected" aria-live="polite"></p>
     </section>
     <section class="chat-compose-editor" aria-label="Contenuto del messaggio">
      <div class="chat-compose-modes" role="group" aria-label="Tipo di messaggio"${C.voice?'':' hidden'}>
       <button type="button" class="chat-folder" data-chat-compose-mode="text">${C.icon('write')}Scritto</button>
       <button type="button" class="chat-folder" data-chat-compose-mode="voice">${C.icon('voice')}Vocale</button>
      </div>
      <div id="chatVoiceSlot"></div>
      <button type="button" class="chat-tool chat-add-text" id="chatAddText" hidden>Aggiungi testo</button>
      <label id="chatBodyLabel">Messaggio<textarea id="chatBody" rows="4" maxlength="4000" placeholder="Scrivi qui…"></textarea></label>
      <label class="chat-file-label">${C.icon('attach')}<span>Allega file</span><input id="chatFiles" type="file" multiple></label>
      <small class="chat-file-hint">Fino a 5 allegati da 10 MB ciascuno</small><div id="chatFileList"></div>
     </section>
    </div>
    <p id="chatComposeError" role="alert"></p>
    <div class="chat-compose-footer"><button type="button" class="btn secondary" id="chatCancel">Annulla</button><button type="submit" class="btn" id="chatSend">Invia messaggio</button></div>
   </form>`);
   el('chatBody').value=body;
   el('chatUserSearch').oninput=C.renderUsers;
   el('chatCompose').onsubmit=C.send;
   el('chatFiles').onchange=()=>C.addFiles(el('chatFiles').files);
   el('chatCancel').onclick=()=>{if(!C.compose?.sending){C.compose=null;el('modal').close()}};
   el('chatCompose').querySelectorAll('[data-chat-compose-mode]').forEach(button=>button.onclick=()=>C.composeMode(button.dataset.chatComposeMode));
   el('chatAddText').onclick=()=>{el('chatAddText').hidden=true;el('chatBodyLabel').hidden=false;el('chatBody').focus()};
   C.composeMode(mode);C.renderUsers();
  }catch(e){if(cloudUser?.email===owner)show(`<h2>Chatta</h2><p>${html(errorText(e))}</p><button class="btn secondary" onclick="document.getElementById('modal').close()">Chiudi</button>`)}
 };
 C.composeMode=function(mode){
  const form=el('chatCompose');if(!form||C.voice?.session||C.compose?.sending)return;
  const voice=mode==='voice'&&!!C.voice;
  form.dataset.mode=voice?'voice':'text';
  const showText=!voice||!!el('chatBody').value.trim();
  el('chatBodyLabel').hidden=!showText;
  el('chatAddText').hidden=showText;
  form.querySelectorAll('[data-chat-compose-mode]').forEach(button=>button.setAttribute('aria-pressed',String(button.dataset.chatComposeMode===form.dataset.mode)));
 };
 C.renderSelected=function(){
  const d=C.compose;if(!d||!el('chatSelected'))return;
  const names=d.users.filter(u=>d.selected.has(u.email)).map(u=>'@'+u.name);
  el('chatSelected').textContent=names.join(' · ')||'Seleziona uno o più destinatari';
 };
 C.renderUsers=function(){
  const d=C.compose;if(!d||!el('chatUsers'))return;
  const query=el('chatUserSearch').value.replace(/^@/,'').trim().toLocaleLowerCase('it');
  el('chatUsers').innerHTML=d.users.filter(u=>(u.name+' '+u.email).toLocaleLowerCase('it').includes(query)).map(u=>
   `<label><input type="checkbox" value="${html(u.email)}" ${d.selected.has(u.email)?'checked':''}><span>${html(u.name)}<small>${html(u.email)}</small></span></label>`).join('')||'<p>Nessun utente trovato.</p>';
  el('chatUsers').querySelectorAll('input').forEach(input=>input.onchange=()=>{if(input.checked)d.selected.add(input.value);else d.selected.delete(input.value);C.renderSelected()});
  C.renderSelected();
 };
 C.attachmentHtml=function(m,index){return (m.attachments||[]).length?'<div class="chat-attachments">'+m.attachments.map((f,j)=>'<button type="button" class="btn secondary" onclick="LotChat.download('+index+','+j+',this)">' + C.icon('attach') + html(f.name)+' · '+Math.ceil(f.size/1024)+' KB · Scarica</button>').join('')+'</div>':''};
 C.addFiles=function(files){const d=C.compose;if(!d||d.sending)return;const incoming=[...files];if(d.files.length+incoming.length>5||incoming.some(f=>!f.size||f.size>10*1024*1024||f.name.length>255)){el('chatComposeError').textContent='Puoi allegare al massimo 5 file non vuoti, da 10 MB ciascuno.';el('chatFiles').value='';return}d.files.push(...incoming.map(file=>({file,name:file.name,size:file.size,path:null})));el('chatFiles').value='';el('chatComposeError').textContent='';C.renderFiles()};
 C.renderFiles=function(){if(!C.compose||!el('chatFileList'))return;el('chatFileList').innerHTML=C.compose.files.map((f,i)=>'<div class="chat-file-item"><span>' + C.icon('attach') + html(f.name)+' · '+Math.ceil(f.size/1024)+' KB</span><button type="button" class="link" onclick="LotChat.removeFile('+i+')">Rimuovi</button></div>').join('')};
 C.removeFile=function(i){if(!C.compose||C.compose.sending)return;C.compose.files.splice(i,1);C.renderFiles()};
 C.download=async function(index,fileIndex,button){const file=C.messages[index]?.attachments?.[fileIndex],owner=cloudUser?.email;if(!file||!owner)return;if(button)button.disabled=true;try{const {data,error}=await appSupabase.storage.from('chat-attachments').download(file.path);if(error)throw error;if(cloudUser?.email!==owner)return;const url=URL.createObjectURL(data),link=document.createElement('a');link.href=url;link.download=file.name;document.body.append(link);link.click();link.remove();setTimeout(()=>URL.revokeObjectURL(url),60000)}catch{notify('Allegato non scaricato. Verifica la connessione e riprova.')}finally{if(button)button.disabled=false}};
 C.archive=async function(index,button){const m=C.messages[index],restore=C.box==='archived';if(!m)return;if(button)button.disabled=true;try{await C.rpc(restore?'restore':'archive',{id:m.id});if(el('chatAlert')?.dataset.messageId===m.id)el('chatAlert').remove();C.request++;C.loading=false;C.messages=C.messages.filter(x=>x.id!==m.id);if(!C.messages.length&&C.offset>0)C.offset=Math.max(0,C.offset-50);C.renderList();await C.poll();notify(restore?'Messaggio ripristinato.':'Messaggio archiviato nello Storico.')}catch(e){notify(errorText(e));if(button)button.disabled=false}};
 C.send=async function(event){
  event.preventDefault();const d=C.compose;if(!d||d.sending)return;const body=el('chatBody').value.trim()||(d.files.length?'📎 Allegato':''),recipients=[...d.selected].sort();
  if(!body||recipients.length<1||recipients.length>20){el('chatComposeError').textContent='Scrivi un messaggio o aggiungi un allegato e seleziona da 1 a 20 destinatari.';return}
  d.sending=true;const form=el('chatCompose'),modal=el('modal'),prevent=e=>e.preventDefault();modal.addEventListener('cancel',prevent);form.querySelectorAll('button,input,textarea').forEach(x=>x.disabled=true);el('chatComposeError').textContent='Invio in corso…';
  try{
   if(d.files.some(f=>!f.path)){
    const {data,error}=await appSupabase.auth.getUser();if(error||!data?.user?.id||data.user.email?.toLowerCase()!==d.owner.toLowerCase())throw Error('UNAUTHORIZED');
    for(const f of d.files){if(C.compose!==d||cloudUser?.email!==d.owner)throw Error('UNAUTHORIZED');if(f.path)continue;el('chatComposeError').textContent='Caricamento allegato: '+f.name;const path=data.user.id+'/'+crypto.randomUUID();const upload=await appSupabase.storage.from('chat-attachments').upload(path,f.file,{contentType:'application/octet-stream',upsert:false});if(upload.error)throw upload.error;f.path=path}
   }
   if(C.compose!==d||cloudUser?.email!==d.owner)throw Error('UNAUTHORIZED');
   const payload={lot_id:d.lotId,body,recipients,attachments:d.files.map(({path,name,size})=>({path,name,size}))},signature=JSON.stringify(payload);if(d.signature&&d.signature!==signature)d.id=crypto.randomUUID();d.signature=signature;
   el('chatComposeError').textContent='Invio del messaggio…';await C.rpc('send',{...payload,id:d.id});if(C.compose!==d||cloudUser?.email!==d.owner)return;C.compose=null;modal.close();notify('Messaggio inviato ai destinatari selezionati.');void C.poll();
  }catch(e){if(C.compose===d)el('chatComposeError').textContent=errorText(e)}finally{modal.removeEventListener('cancel',prevent);d.sending=false;if(C.compose===d)form.querySelectorAll('button,input,textarea').forEach(x=>x.disabled=false)}
 };
 C.mountNotes=function(){if(!cloudUser||!current)return;const notes=el('entryLotNotes');let target=notes?.closest('.entry-lot-note');if(!target)target=document.querySelector('#floorLotHeader .floor-title,#app .lot-workspace');if(!target||el('lotChatSendNote'))return;const b=document.createElement('button');b.type='button';b.id='lotChatSendNote';b.className='btn secondary';b.textContent='@ Tagga utenti · invia nota';b.onclick=()=>C.newMessage(current.id,el('entryLotNotes')?.value??current.notes??'');target.append(b)};
 const accept=cloudAccept;cloudAccept=function(...args){const r=accept(...args);C.sync();return r};
 const login=standaloneLogin;standaloneLogin=function(...args){const r=login(...args);C.reset();return r};
 let queued=false;new MutationObserver(()=>{if(!queued){queued=true;queueMicrotask(()=>{queued=false;C.sync()})}}).observe(el('app'),{childList:true,subtree:true});
 document.addEventListener('visibilitychange',()=>{void C.poll()});setInterval(()=>void C.poll(),10000);C.sync();void C.poll();
})();

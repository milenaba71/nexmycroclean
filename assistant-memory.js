/* Persistent approved knowledge; conversation stays in this open panel only. */
window.openCompanyAssistant=async function(target,{active,showQuota,previewEdit,guide,conversation,support=false,lotOwnershipPreview=false}){
 const compact=!!guide||support;
 const el=(tag,text)=>{const e=document.createElement(tag);if(text!==undefined)e.textContent=text;return e};
 const btn=(text,fn)=>{const b=el('button',text);b.type='button';b.className='btn secondary';b.onclick=fn;return b};
 const label=(text,input)=>{const l=el('label',text);l.append(input);input.style.width='100%';return l};
 const errorText=e=>/KNOWLEDGE_CONFLICT/.test(e?.message||'')?'La regola è stata aggiornata. Il tuo testo resta qui: riapri la memoria per confrontare la versione attuale.':/FORBIDDEN|PERMISSION_DENIED|SUPER_ADMIN|TRAINING_PERMISSION_REQUIRED/.test(e?.message||'')?'Serve un amministratore abilitato a Insegna all’IA.':e?.message||'Operazione non completata.';
 let canTrain=false,epoch=0,sending=false,saving=false,dictating=false;const history=conversation||[];
 const nav=el('div'),view=el('div'),chat=el('div'),thread=el('div'),input=el('textarea'),status=el('p');input.maxLength=2000;input.rows=compact?2:3;input.dir='auto';input.placeholder=compact?'Scrivi qui: ti aiuto io…':'Scrivi la domanda nella tua lingua…';status.setAttribute('role','status');
 let voice;
 const speaker=window.createAssistantVoice?.({active:()=>active()&&view.contains(chat)&&!dictating,beforePlay:()=>voice?.cancel()});
 const teach=btn('Insegna all’IA',()=>edit());teach.hidden=true;
 const chatButton=btn('Conversazione',()=>{epoch++;view.replaceChildren(chat)}),memoryButton=btn('Memoria approvata',()=>list());
 nav.append(chatButton,memoryButton,teach);
 function paragraph(text){const p=el('p',text);p.style.whiteSpace='pre-wrap';p.dir='auto';return p}
 function message(who,text,sources=[],question='',fresh=false){
  const box=el('section');box.style.cssText='border:1px solid #dce2ef;border-radius:10px;padding:12px;margin:12px 0;overflow-wrap:anywhere';box.className=compact?'support-message '+(who==='Tu'?'support-user':'support-assistant'):'';box.append(el('strong',compact&&who==='IA'?'Assistente':who),paragraph(text));
  if(sources.length){const d=el('details');d.append(el('summary','Dati e fonti consultati'));for(const s of sources)d.append(el('p',s.title+(s.revision?' · versione '+s.revision:'')+' · '+new Date(s.updatedAt).toLocaleString('it-IT',{timeZone:'Europe/Rome'})));box.append(d)}
  if(who==='IA'&&canTrain&&!compact)box.append(btn('Correggi / insegna la regola',()=>edit({title:question.slice(0,120),body:'',source:'Correzione approvata da un amministratore abilitato'})));
  if(!(compact&&text.startsWith('Guidami nel lavoro su questo lotto:')))thread.append(box);if(who==='IA')speaker?.add(box,text,{fresh});return box;
 }
 const send=btn('Invia',async()=>{
  const question=input.value.trim();if(!question||sending||dictating||!active())return;speaker?.stop();sending=true;send.disabled=true;status.textContent='';
  const questionBox=message('Tu',question),pending=el('p','L’IA sta verificando i dati del gestionale…');pending.setAttribute('role','status');thread.append(pending);
  if(compact&&questionBox.isConnected)questionBox.scrollIntoView?.({block:'start',behavior:'smooth'});
  try{
   const {data,error}=await appSupabase.functions.invoke('mycroclean-assistant',{body:{question,history:history.slice(-12),...(guide?{guide}:{}),...(support?{support:true}:{}),...(lotOwnershipPreview?{lotOwnershipPreview:true}:{})}});
   if(!active())return;
   if(error){const detail=await error.context?.json?.().catch(()=>null);if(!active())return;showQuota(detail?.remaining);throw Error(detail?.error||'Servizio IA non disponibile.')}
   showQuota(data.remaining);pending.remove();message('IA',data.answer,data.sources,question,true);
   if(data.edit&&previewEdit){const proposal=el('section');thread.append(proposal);await previewEdit(data.edit,proposal)}
   history.push({role:'user',content:question},{role:'assistant',content:data.answer.slice(0,4000)});if(history.length>12)history.splice(0,history.length-12);
   if(input.value.trim()===question)input.value='';status.textContent=compact?'':'Risposta aggiornata. Apri Dati e fonti consultati per verificare la lettura.';
  }catch(e){if(active())pending.textContent=errorText(e)}finally{if(active()){sending=false;send.disabled=false}}
 });
 const clear=btn('Nuova conversazione',()=>{if(sending)return;speaker?.stop();voice?.cancel();history.length=0;thread.replaceChildren();input.value='';status.textContent='Conversazione azzerata. La memoria approvata resta salvata.'});
 if(compact)for(const h of history)message(h.role==='user'?'Tu':'IA',h.content);
 const composer=el('div');composer.className=compact?'support-composer':'';
 if(compact){chat.className='support-chat';thread.className='support-thread';chat.append(thread,composer);composer.append(label('Come posso aiutarti?',input),send,status)}
 else chat.append(el('h3','Cosa vuoi sapere?'),el('p','Chiedi di operatori, lotti, carrelli, guasti o procedure. Puoi scrivere o dettare nella tua lingua.'),el('small','Domanda, conversazione e dati pertinenti vengono elaborati da OpenAI. Le modifiche richiedono anteprima e conferma.'),thread,label('Messaggio',input),send,clear,status);
 voice=window.attachDictation?.(input,{isActive:()=>!sending&&active()&&view.contains(chat),onBusy:busy=>{if(busy)speaker?.stop();dictating=busy;send.disabled=busy||sending}});
 if(voice){if(compact){const microphone=el('details');microphone.className='support-voice';microphone.append(el('summary','🎤 Usa il microfono'),voice.element);composer.append(microphone)}else input.closest('label').after(voice.element)}
 input.onkeydown=e=>{if(e.key==='Enter'&&!e.shiftKey&&!e.isComposing){e.preventDefault();send.click()}};
 if(compact){target.classList.add('support-body');const more=el('details');more.className='support-more';more.append(el('summary','Altre opzioni'),nav,clear,el('small','Le domande e i dati pertinenti sono elaborati da OpenAI. Le priorità sono proposte da verificare con il responsabile.'));target.replaceChildren(view,more)}else target.replaceChildren(nav,view);view.append(chat);if(speaker)chat.prepend(speaker.element);
 async function rpc(action,p={}){const r=await appSupabase.rpc('laundry_assistant_knowledge',{p_action:action,p});if(r.error)throw r.error;return r.data}
 async function list(query=''){
  if(saving)return;speaker?.stop();voice?.cancel();const id=++epoch;view.textContent='Caricamento memoria…';
  try{const data=await rpc('list',{query});if(!active()||id!==epoch)return;canTrain=data.canTrain;teach.hidden=!canTrain;
   const search=el('input');search.value=query;search.maxLength=120;const results=el('div');
   view.replaceChildren(el('h3','Memoria aziendale approvata'),el('p',data.total+' regole attive. Le regole approvate sono consultabili dagli utenti abilitati all’assistente.'),label('Cerca nelle regole',search),btn('Cerca',()=>list(search.value)),results);
   for(const d of data.documents){const box=el('section');box.style.cssText='border-bottom:1px solid #dce2ef;padding:12px 0';const details=el('details');details.append(el('summary',d.title+' · v'+d.revision),paragraph(d.body),el('p','Fonte: '+(d.source||'Inserimento di un amministratore abilitato')));box.append(details);if(canTrain)box.append(btn('Modifica',()=>edit(d)),btn('Disattiva regola',async()=>{if(saving)return;saving=true;try{await rpc('archive',{id:d.id,revision:d.revision});saving=false;if(active()&&id===epoch)list(query)}catch(e){if(active())box.append(paragraph(errorText(e)))}finally{saving=false}}));results.append(box)}
   if(!data.documents.length)results.append(el('p','Nessuna regola trovata. Usa Insegna all’IA per inserire la prima procedura.'));
   if(data.documents.length===100)results.append(el('p','Mostrate le prime 100 regole. Usa la ricerca per restringere l’elenco.'));
  }catch(e){if(active()&&id===epoch)view.replaceChildren(paragraph(errorText(e)),btn('Riprova',()=>list(query)))}
 }
 async function importPdf(){
  if(!canTrain||saving)return;speaker?.stop();voice?.cancel();const id=++epoch;view.textContent='Apertura caricamento PDF…';
  try{await import('./assistant-pdf.js?v=20261127-pdf');if(!active()||id!==epoch)return;
   await window.openAssistantPDF(view,{active:()=>active()&&id===epoch,rpc,back:()=>edit(),setBusy:value=>{saving=value;chatButton.disabled=memoryButton.disabled=teach.disabled=value}});
  }catch(e){if(active()&&id===epoch)view.replaceChildren(paragraph('Caricamento PDF non disponibile. Riprova.'),btn('Torna indietro',()=>edit()))}
 }
 function edit(doc={}){
  if(!canTrain||saving)return;speaker?.stop();voice?.cancel();const id=++epoch,draft={id:doc.id||crypto.randomUUID(),revision:doc.revision||0};
  const form=el('form'),title=el('input'),body=el('textarea'),source=el('input'),result=el('p');
  title.required=true;title.minLength=3;title.maxLength=120;title.value=doc.title||'';body.required=true;body.minLength=10;body.maxLength=4000;body.rows=10;body.value=doc.body||'';source.maxLength=300;source.value=doc.source||'';
  body.placeholder='Scrivi la procedura corretta: quando si applica, cosa fare, eccezioni ed eventuale verifica del responsabile.';
  const save=el('button','Approva e memorizza');save.type='submit';save.className='btn';
  const cancel=btn('Annulla',()=>{if(!saving){epoch++;view.replaceChildren(chat)}});
  form.append(label('Titolo della regola',title),label('Istruzione aziendale verificata',body),label('Fonte / documento di riferimento',source),el('p','Approvando rendi questa regola disponibile all’IA per gli utenti abilitati. Nessun prodotto, lotto o macchina viene modificato.'),save,cancel,result);
  view.replaceChildren(el('h3',doc.id?'Aggiorna ciò che l’IA sa':'Insegna all’IA'),...(!doc.id?[btn('📄 Carica PDF',()=>{if(!title.value&&!body.value&&!source.value)importPdf();else result.textContent='Per conservare il testo scritto, salvalo prima oppure torna a Insegna all’IA per caricare il PDF.'})]:[]),form);
  form.onsubmit=async e=>{e.preventDefault();if(saving||!active()||id!==epoch)return;saving=true;save.disabled=cancel.disabled=chatButton.disabled=memoryButton.disabled=teach.disabled=true;result.textContent='Memorizzazione…';
   try{await rpc('save',{...draft,title:title.value,body:body.value,source:source.value,approved:true});if(active()&&id===epoch){view.replaceChildren(el('h3','Regola approvata e memorizzata'),el('p','L’IA potrà consultarla dalle prossime domande. Non è necessario riaddestrare il modello.'),btn('Torna alla chat',()=>{epoch++;view.replaceChildren(chat)}),btn('Apri memoria',()=>list()))}}
   catch(e){if(active()&&id===epoch)result.textContent=errorText(e)}finally{saving=false;save.disabled=cancel.disabled=chatButton.disabled=memoryButton.disabled=teach.disabled=false}
  };
 }
 try{const data=await rpc('status');if(active()){canTrain=data.canTrain;teach.hidden=!canTrain;status.textContent=compact?'':data.total?'Memoria disponibile: '+data.total+' regole approvate.':'Puoi già chiedere informazioni sui dati operativi. Per aggiungere procedure usa Insegna all’IA.'}}catch(e){if(active())status.textContent=errorText(e)}
 return {ask(question){if(sending||!active())return;input.value=question;send.click()}};
};

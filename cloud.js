function userCan(cap){if(!cloudUser)return false;if(cap==='assistant_train')return cloudUser.isSuperAdmin===true||cloudUser.role==='admin'&&cloudUser.permissions?.assistant_train===true;if(cap==='assistant_edit')return cloudUser.isSuperAdmin===true||cloudUser.permissions?.assistant_edit===true;if(cap==='planning_delete'&&cloudUser.role!=='admin')return false;if(cloudUser.isSuperAdmin)return true;return cloudUser.permissions?cloudUser.permissions[cap]===true:cloudUser.role==='admin'||cloudUser.role==='operator'&&['lots_work','lots_create','production_execute','tickets_manage'].includes(cap)}
let cloudRevision=0,cloudUser=null,cloudBase=null,cloudBusy=false,cloudStopped=false,cloudQueue=[],cloudLocalBackup=null;
const cloudEntities=['garments','clientRecords','processing','lots'];
const clone=x=>JSON.parse(JSON.stringify(x));
async function cloudRequest(action,payload){const {data,error}=await appSupabase.rpc('laundry_app',{p_action:action||'snapshot',p_payload:payload||{}});if(error){let msg=String(error.message||''),e=new Error(msg.includes('REVISION_CONFLICT')?'Un’altra postazione ha aggiornato i dati. Ricarica per continuare.':/ACCESS_DENIED|FORBIDDEN/.test(msg)?'Il tuo utente non è abilitato a questa operazione.':/UNAUTHORIZED|SESSION_REVOKED/.test(msg)?'Sessione scaduta. Accedi nuovamente.':msg.includes('CANNOT_DISABLE_SELF')?'Non puoi disattivare il tuo account amministratore.':msg.includes('INVALID_USER')?'Controlla nome, email e ruolo.':msg.includes('DUPLICATE_SCAN')?'Barcode già presente nel lotto: duplicato non registrato.':msg.includes('PRODUCT_ALREADY_IN_OPEN_LOT')?'Il prodotto è già presente in un altro lotto aperto.':msg.includes('PROCESSING_REQUIRED')?'Seleziona una lavorazione attiva.':msg.includes('INVALID_PRODUCT_TYPE')?'Seleziona un tipo prodotto attivo.':msg.includes('WORK_NOT_COMPLETED')?'Completa la lavorazione prima di registrare l’uscita.':msg.includes('OPEN_INTERVENTIONS')?'Completa riparazioni, etichette, verifiche e rilavaggi prima dell’uscita.':msg.includes('LOT_PRODUCT_CLIENT_MISMATCH')?'Il prodotto appartiene a un altro cliente.':'Operazione non completata. '+msg);e.status=msg.includes('REVISION_CONFLICT')?409:403;throw e}return data}

function cloudStatus(text,error=false){let s=$('#cloudState');if(s){s.textContent=text;s.style.color=error?'#b52255':'#345b9d'}}
function cloudAccept(result,redraw=true){let id=current?.id;db=result.db;cloudUser=result.user;cloudRevision=result.revision;cloudBase=clone(db);current=id?db.lots.find(l=>l.id===id)||null:null;if(redraw){render();cloudDecorate()}}
function cloudDecorate(){let s=$('#cloudState');if(!s){s=document.createElement('div');s.id='cloudState';s.style='position:fixed;right:20px;bottom:14px;background:white;padding:10px 15px;border:1px solid #dce3ef;border-radius:6px;z-index:5;font-size:12px';document.body.appendChild(s)}cloudStatus(cloudBusy?'Salvataggio in corso…':'● Supabase · Dati condivisi');let d=$('aside footer');if(d)d.innerHTML=`● Database Supabase<br>${esc(cloudUser.name)} · ${cloudRole(cloudUser.role)}<br><button class="link" onclick="cloudRefresh()">Aggiorna dati</button><br><button class="link" onclick="standaloneLogout()">Esci</button>`;let label=$('.demo');if(label){label.textContent='CLOUD';label.style.background='#eaf1ff'}let avatar=$('.avatar');if(avatar){avatar.textContent=cloudUser.name.split(' ').map(x=>x[0]).slice(0,2).join('');avatar.title=cloudUser.email}let hdr=$('header');if(hdr&&!$('#roleLabel')){let role=document.createElement('span');role.id='roleLabel';role.className='muted';role.textContent=cloudRole(cloudUser.role);hdr.appendChild(role)}
 if(cloudUser.role==='viewer')document.querySelectorAll('button').forEach(b=>{if(/Nuovo|Nuova|Importa|Modifica|Ripristina|Registra|Simula|Avvia|Conferma lavorazione|Assegna/.test(b.textContent))b.disabled=true});}
function cloudRole(r){return {admin:'Amministratore',operator:'Operatore',viewer:'Sola lettura'}[r]||r}
function cloudDelta(snapshot){let changes={};for(let k of cloudEntities){let old=new Map((cloudBase[k]||[]).map(x=>[String(x.id),JSON.stringify(x)]));let rows=(snapshot[k]||[]).filter(x=>old.get(String(x.id))!==JSON.stringify(x));if(rows.length)changes[k]=rows}return changes}
function save(){if(!cloudBase||cloudStopped)return;cloudQueue.push(clone(db));cloudStatus('Salvataggio in corso…');void cloudDrain()}
// Rebase only independent edits. Conflicting values are never overwritten.
function cloudMergeValue(base,local,remote){
 const same=(a,b)=>JSON.stringify(a)===JSON.stringify(b);
 if(same(local,base))return remote;
 if(same(remote,base)||same(local,remote))return local;
 const object=x=>x!==null&&typeof x==='object'&&!Array.isArray(x);
 if(object(base)&&object(local)&&object(remote)){
  const out={};
  for(const key of new Set([...Object.keys(base),...Object.keys(local),...Object.keys(remote)])){
   const value=cloudMergeValue(base[key],local[key],remote[key]);
   if(value!==undefined)out[key]=value;
  }
  return out;
 }
 throw Error('Lo stesso dato è stato modificato nel frattempo. Conserva le modifiche e ricarica per verificarlo.');
}
function cloudRebaseSnapshot(base,local,remote){
 const result=clone(remote);
 for(const key of cloudEntities){
  const before=new Map((base[key]||[]).map(x=>[String(x.id),x]));
  const latest=new Map((remote[key]||[]).map(x=>[String(x.id),x]));
  for(const row of local[key]||[]){
   const id=String(row.id);
   if(JSON.stringify(row)===JSON.stringify(before.get(id)))continue;
   latest.set(id,cloudMergeValue(before.get(id),row,latest.get(id)));
  }
  result[key]=[...latest.values()];
 }
 return clone(result);
}
// Merge server-completed exits into queued scans without replacing the current screen.
function cloudMergeSavedLots(submitted,local,savedLots){
 const result=clone(local),before=new Map((submitted.lots||[]).map(l=>[String(l.id),l]));
 for(const remote of savedLots){
  const base=before.get(String(remote.id)),index=result.lots.findIndex(l=>String(l.id)===String(remote.id));
  if(!base||index<0)continue;
  const working=result.lots[index],plain=l=>{const {rows,events,...rest}=l;return rest};
  const merged=cloudMergeValue(plain(base),plain(working),plain(remote));
  const oldRows=new Map(base.rows.map(r=>[r.code,r])),serverRows=new Map(remote.rows.map(r=>[r.code,r]));
  merged.rows=working.rows.map(r=>cloudMergeValue(oldRows.get(r.code),r,serverRows.get(r.code)));
  for(const r of remote.rows)if(!merged.rows.some(x=>x.code===r.code))merged.rows.push(r);
  const seen=new Set();merged.events=[];
  for(const e of [...(remote.events||[]),...(working.events||[])]){const key=JSON.stringify(e);if(!seen.has(key)){seen.add(key);merged.events.push(e)}}
  result.lots[index]=merged;
 }
 return result;
}
async function cloudSaveSnapshot(snapshot){
 for(let attempt=0;;attempt++){
  const changes=cloudDelta(snapshot);
  if(!Object.keys(changes).length)return snapshot;
  try{
   const result=await cloudRequest('save',{revision:cloudRevision,changes});
   cloudRevision=result.revision;
   if(result.savedLots?.length){
    const saved=cloudMergeSavedLots(snapshot,snapshot,result.savedLots);
    const working=cloudMergeSavedLots(snapshot,db,result.savedLots);
    const queued=cloudQueue.map(x=>cloudMergeSavedLots(snapshot,x,result.savedLots));
    const lotId=current?.id;db=working;cloudQueue=queued;
    current=lotId?db.lots.find(l=>l.id===lotId)||null:null;
    return saved;
   }
   return snapshot;
  }catch(e){
   if(e.status!==409||attempt>=3)throw e;
   const remote=await cloudRequest();
   const next=cloudRebaseSnapshot(cloudBase,snapshot,remote.db);
   const working=cloudRebaseSnapshot(cloudBase,db,remote.db);
   const queued=cloudQueue.map(x=>cloudRebaseSnapshot(cloudBase,x,remote.db));
   const lotId=current?.id;
   snapshot=next;db=working;cloudQueue=queued;
   cloudBase=clone(remote.db);cloudRevision=remote.revision;cloudUser=remote.user;
   current=lotId?db.lots.find(l=>l.id===lotId)||null:null;
  }
 }
}
async function cloudDrain(){if(cloudBusy||cloudStopped)return;cloudBusy=true;try{while(cloudQueue.length){let snapshot=cloudQueue.shift();cloudBase=await cloudSaveSnapshot(snapshot)}cloudStatus('✓ Salvato su Supabase')}catch(e){cloudStopped=true;cloudStatus('Modifiche non salvate',true);show(`<h2>Salvataggio non completato</h2><p>${esc(e.message)}</p><p>Conserva una copia delle modifiche prima di aggiornare i dati.</p><div class="tools"><button class="btn secondary" onclick="download(JSON.stringify(db,null,2),'mycroclean-recupero.json','application/json')">Scarica copia di recupero</button><button class="btn" onclick="location.reload()">Ricarica dati condivisi</button></div>`)}finally{cloudBusy=false}}
async function cloudFlush(){while(cloudBusy)await new Promise(r=>setTimeout(r,80));if(cloudStopped)throw Error('Il salvataggio è sospeso. Ricarica i dati.');if(cloudQueue.length){await cloudDrain();if(cloudStopped)throw Error('Il salvataggio non è completato.')}}
async function cloudRefresh(){try{await cloudFlush();cloudAccept(await cloudRequest())}catch(e){notify(e.message)}}
async function createLot(e){e.preventDefault();let button=e.submitter;if(button)button.disabled=true;try{await cloudFlush();let f=new FormData(e.target);let r=await cloudRequest('lot_create',{revision:cloudRevision,client:f.get('client'),colli:+f.get('colli'),due:f.get('due')});$('#modal').close();cloudAccept(await cloudRequest(),false);openLot(r.lot.id);cloudDecorate();notify('Lotto creato sul database: '+lotno(r.lot))}catch(err){notify(err.message);if(button)button.disabled=false}}
async function usersView(){if(cloudUser.role!=='admin')return notify('Accesso riservato agli amministratori.');$('#app').innerHTML=heading('Utenti e ruoli','Gestisci gli accessi operativi al gestionale.',`<button class="btn" onclick="editUser()">＋ Nuovo utente</button>`)+`<div class="panel" id="userList"><div class="empty">Caricamento…</div></div><div class="notice">Gli utenti accedono con email e password personali. Il Super amministratore può assegnare una password manuale. Se non la assegna, il collega usa “Primo accesso”. Il salvataggio non invia email.</div>`;try{let users=await cloudRequest('users',{});window.laundryUsers=users;$('#userList').innerHTML=`<div class="scroll"><table><thead><tr><th>Nome</th><th>Email</th><th>Ruolo</th><th>Stato</th><th></th></tr></thead><tbody>${users.map((u,i)=>`<tr><td><b>${esc(u.name)}</b></td><td>${esc(u.email)}</td><td>${cloudRole(u.role)}</td><td>${badge(u.active?'Attivo':'Disattivato')}</td><td><button class="link" onclick="editUser(${i})">Modifica →</button></td></tr>`).join('')}</tbody></table></div>`}catch(e){$('#userList').innerHTML=`<div class="notice">${esc(e.message)}</div>`}}
function editUser(index){let u=Number.isInteger(index)?window.laundryUsers[index]:{name:'',email:'',role:'operator',active:true};show(`<h2>${u.email?'Modifica utente':'Nuovo utente'}</h2><form onsubmit="saveUser(event)"><label>Nome e cognome<input name="name" required value="${esc(u.name)}"></label><label>Email di accesso<input name="email" type="email" required ${u.email?'readonly':''} value="${esc(u.email)}"></label><label>Ruolo<select name="role"><option value="admin" ${u.role==='admin'?'selected':''}>Amministratore</option><option value="operator" ${u.role==='operator'?'selected':''}>Operatore</option><option value="viewer" ${u.role==='viewer'?'selected':''}>Sola lettura</option></select></label><label>Stato<select name="active"><option value="yes" ${u.active?'selected':''}>Attivo</option><option value="no" ${!u.active?'selected':''}>Disattivato</option></select></label><label>Password da assegnare (facoltativa)<input name="manualPassword" type="password" autocomplete="new-password" minlength="12" maxlength="128"><button type="button" class="link" aria-pressed="false" onclick="const input=this.previousElementSibling;const visible=input.type==='password';input.type=visible?'text':'password';this.textContent=visible?'Nascondi password':'Mostra password';this.setAttribute('aria-pressed',String(visible))">Mostra password</button></label><label>Ripeti password<input name="confirmPassword" type="password" autocomplete="new-password" minlength="12" maxlength="128"><button type="button" class="link" aria-pressed="false" onclick="const input=this.previousElementSibling;const visible=input.type==='password';input.type=visible?'text':'password';this.textContent=visible?'Nascondi password':'Mostra password';this.setAttribute('aria-pressed',String(visible))">Mostra password</button></label><p class="wide">Minimo 12 caratteri. Compila per assegnare o sostituire la password. Lascia entrambi i campi vuoti per non cambiarla. Con la password assegnata il collega può accedere direttamente.</p><p class="wide" id="userSaveError" role="alert"></p><p class="wide">Amministratore: anagrafiche, utenti e operazioni.<br>Operatore: lotti, entrata, lavorazione e uscita.<br>Sola lettura: consultazione ed esportazione.</p><div class="wide"><button class="btn">Salva utente</button><button type="button" class="btn secondary" onclick="document.querySelector('dialog').close()">Annulla</button></div></form>`)}
async function saveUser(e){e.preventDefault();let b=e.submitter;b.disabled=true;const form=e.target,errBox=form.querySelector('#userSaveError');errBox.textContent='';let saved=false;try{let f=Object.fromEntries(new FormData(form)),password=f.manualPassword||'';if(password!==f.confirmPassword)throw Error('Le due password non coincidono.');if(password&&(password.length<12||password.length>128))throw Error('La password deve contenere da 12 a 128 caratteri.');if(password&&f.active!=='yes')throw Error('Attiva l’utente prima di assegnare una password.');await cloudRequest('user_save',{name:f.name,email:f.email,role:f.role,active:f.active==='yes'});saved=true;if(password){const {data,error}=await appSupabase.functions.invoke('mycroclean-user-password',{body:{email:f.email,password}});if(error){let message='Password non assegnata. Riprova.';try{const body=await error.context.json();message=body.error||message}catch{}throw Error(message)}if(!data?.ok)throw Error(data?.error||'Password non assegnata.');form.elements.manualPassword.value='';form.elements.confirmPassword.value='';}$('#modal').close();await usersView();notify(password?'Utente salvato e password assegnata.':'Utente salvato su Supabase.')}catch(err){errBox.textContent=(saved?'Dati utente salvati. ':'')+err.message;b.disabled=false}}

function resetDemo(){notify('Il database condiviso è attivo: il ripristino della demo è disabilitato.')}
// Boot reads use the session already obtained, avoiding a second SDK auth-lock wait.
// Only this read is retried by the user; mutations retain their existing queue.
let cloudBootAttempt=0;
function cloudBootDeadline(promise,signal){return new Promise((resolve,reject)=>{const abort=()=>reject(new Error('Il collegamento sta impiegando troppo tempo. Riprova oppure accedi di nuovo.'));if(signal.aborted)return abort();signal.addEventListener('abort',abort,{once:true});Promise.resolve(promise).then(resolve,reject).finally(()=>signal.removeEventListener('abort',abort))})}
async function cloudBootSnapshot(session,signal){
 const response=await fetch(window.MYCRO_CONFIG.url+'/rest/v1/rpc/laundry_screen',{method:'POST',headers:{apikey:window.MYCRO_CONFIG.key,Authorization:'Bearer '+session.access_token,'Content-Type':'application/json'},body:JSON.stringify({p_rpc:'laundry_app',p_args:{p_action:'snapshot',p_payload:{}},p_ids:[]}),signal});
 const result=await response.json();
 if(!response.ok){const message=String(result.message||'');throw Error(/UNAUTHORIZED|SESSION_REVOKED|JWT|expired/i.test(message)||response.status===401?'Sessione scaduta. Premi Accedi di nuovo.':/ACCESS_DENIED|FORBIDDEN/.test(message)?'Il tuo utente non è abilitato al gestionale.':'Caricamento non riuscito. Riprova tra qualche istante.')}
 if(!result?.db||!result?.user)throw Error('Risposta del database incompleta. Riprova.');
 return result;
}
function cloudBootError(message){cloudUser=null;$('#app').innerHTML=`<section class="panel" style="max-width:560px;margin:35px auto;padding:25px"><h1>Collegamento non completato</h1><p role="alert">${esc(message)}</p><div class="tools"><button class="btn" onclick="location.reload()">Riprova</button><button class="btn secondary" onclick="cloudRecoverAccess()">Accedi di nuovo</button></div><p>I dati del gestionale sono conservati su Supabase.</p></section>`}
async function cloudRecoverAccess(){
 ++cloudBootAttempt;if(cloudPoll)clearInterval(cloudPoll);
 // Remove this app's local login only, even if the SDK's session lock is stuck.
 const key='sb-'+new URL(window.MYCRO_CONFIG.url).hostname.split('.')[0]+'-auth-token';
 try{for(const suffix of ['', '-code-verifier', '-user'])localStorage.removeItem(key+suffix)}catch{cloudBootError('Il browser non consente di ripristinare la sessione. Apri il gestionale in una nuova scheda.');return}
 location.reload();
}
// Other workstations may invalidate data, but must never rebuild the current form.
function cloudUpdatesAvailable(){
 if(document.getElementById('cloudUpdatesAvailable'))return;
 const note=document.createElement('div');note.id='cloudUpdatesAvailable';note.setAttribute('role','status');
 note.style='position:fixed;right:max(16px,env(safe-area-inset-right));bottom:calc(120px + env(safe-area-inset-bottom));z-index:20;box-sizing:border-box;max-width:min(320px,calc(100vw - 32px));padding:12px;background:#fff8e6;border:1px solid #d5ab45;border-radius:10px';
 note.innerHTML='Nuovi dati disponibili. La tua pagina resta invariata. <button type="button" class="link" id="cloudApplyUpdates">Aggiorna quando hai finito</button>';
 document.body.append(note);
 document.getElementById('cloudApplyUpdates').onclick=async()=>{
  if(document.querySelector('#modal')?.open)return notify('Completa o chiudi prima la scheda aperta.');
  if(!confirm('Aggiornare la schermata? Prima salva eventuali campi o selezioni ancora in corso.'))return;
  if(window.floor?.active)await window.floor.refresh();else await cloudRefresh();
  note.remove();
 };
}
let cloudCheckingVersion=false;
function cloudViewCanRefresh(){
 const field=document.activeElement;
 return cloudUser&&!document.hidden&&!cloudBusy&&!cloudStopped&&!cloudQueue.length&&
  !(typeof scanningBatch!=='undefined'&&scanningBatch)&&!(typeof lotActionBusy!=='undefined'&&lotActionBusy)&&
  !(typeof washBusy!=='undefined'&&washBusy)&&!(typeof dryBusy!=='undefined'&&dryBusy)&&
  !$('#modal').open&&(!field?.matches('input,textarea,select,[contenteditable="true"]')||(field.id==='scan'&&!field.value));
}
async function cloudCheckView(){
 if(cloudCheckingVersion||window.floor?.loading||!cloudViewCanRefresh())return;
 const revision=cloudRevision,session=cloudUser.email,lot=current?.id,view=page,phase=stage,attempt=cloudBootAttempt;
 const sameView=()=>cloudViewCanRefresh()&&attempt===cloudBootAttempt&&cloudUser.email===session&&cloudRevision===revision&&current?.id===lot&&page===view&&stage===phase;
 cloudCheckingVersion=true;
 try{
  const version=await cloudRequest('version',{});
  if(!sameView()||(version.revision===revision&&version.user.role===cloudUser.role))return;
  cloudUpdatesAvailable();
 }catch{if(cloudUser)cloudStatus('Connessione o accesso da verificare',true)}
 finally{cloudCheckingVersion=false}
}
document.addEventListener('visibilitychange',()=>{if(!document.hidden&&cloudPoll)void cloudCheckView()});
window.addEventListener('focus',()=>{if(cloudPoll)void cloudCheckView()});
async function cloudBoot(){
 const attempt=++cloudBootAttempt;let controller,timer;
 if(cloudPoll){clearInterval(cloudPoll);cloudPoll=null}
 $('#app').innerHTML='<div class="empty" role="status">Collegamento al database Supabase…</div>';
 try{
  controller=new AbortController();timer=setTimeout(()=>controller.abort(),20000);
  window.MycroBoot?.ready();
  try{cloudLocalBackup=JSON.parse(localStorage.getItem('mycro-products-v2')||'null')}catch{}
  const {data,error}=await cloudBootDeadline(appSupabase.auth.getSession(),controller.signal);
  if(attempt!==cloudBootAttempt)return;
  if(typeof authRecoveryScreen==='function'&&authRecoveryScreen(data?.session,error))return;
  if(error)throw error;
  if(!data?.session)return standaloneLogin();
  const result=await cloudBootDeadline(cloudBootSnapshot(data.session,controller.signal),controller.signal);
  if(attempt!==cloudBootAttempt)return;
  cloudStopped=false;cloudAccept(result);
  cloudPoll=setInterval(cloudCheckView,5000);
 }catch(e){if(attempt===cloudBootAttempt)cloudBootError(controller?.signal.aborted?'Il collegamento sta impiegando troppo tempo. Riprova oppure accedi di nuovo.':e.message)}finally{clearTimeout(timer)}
}
// All page extensions must be installed before rendering the authenticated screen.
let cloudInitialBootStarted=false;
function cloudStartOnce(){if(cloudInitialBootStarted)return;cloudInitialBootStarted=true;void cloudBoot()}
if(document.readyState==='loading')document.addEventListener('DOMContentLoaded',cloudStartOnce,{once:true});else cloudStartOnce();

const cloudRender=render;render=function(){cloudRender();if(cloudUser)cloudDecorate()};
const editableProductCard=productCard;productCard=function(id){editableProductCard(id);if(!userCan('products_manage')){document.querySelectorAll('#productForm input,#productForm select,#productForm textarea,#productForm button[type="submit"]').forEach(el=>el.disabled=true);if(id){let b=document.createElement('button');b.className='btn secondary';b.textContent='Prepara etichetta';b.onclick=()=>prepareLabel(db.garments.find(g=>g.id===id));$('#productForm').appendChild(b)}}};
const decoratePermissions=cloudDecorate;cloudDecorate=function(){decoratePermissions();if(cloudUser?.role==='viewer')document.querySelectorAll('#app input[type="checkbox"]:not([data-label-select])').forEach(el=>el.disabled=true)};



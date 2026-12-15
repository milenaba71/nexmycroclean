const permissionLabels={assistant_train:'Insegna all’IA: approvare, modificare e disattivare istruzioni aziendali (solo amministratori)',assistant_edit:'Assistente IA: proporre e confermare modifiche ai dati',products_delete:'Eliminare prodotti selezionati',lots_work:'Lotti: scansioni, note, segnalazioni e riparazioni',lots_create:'Creare nuovi lotti',products_manage:'Modificare schede prodotto e barcode, stampare etichette',masters_manage:'Gestire clienti, anagrafiche, lavorazioni e contratti',production_execute:'Eseguire attività assegnate e avviare macchinate',production_manage:'Pianificare e gestire operatori, turni, macchine e programmi',planning_delete:'Eliminare pianificazioni, attività e lotti non lavorati',production_type_delete:'Eliminare i tempi delle lavorazioni (singoli o in gruppo)',tickets_manage:'Gestire ticket e guasti',airtable_manage:'Abbinare clienti Airtable',documents_manage:'Caricare ed eliminare PDF delle istruzioni'};
const permissionProfiles={admin:'Amministratore',operator:'Operatore',basic:'Operatore base',viewer:'Sola lettura'};
let permissionUsers=[];

function permissionError(e){let msg=e.message||String(e);if(msg.includes('SUPER_ADMIN_ONLY'))return 'Solo il Super amministratore può modificare utenti, ruoli e permessi.';if(msg.includes('PERMISSION_DENIED'))return 'Non hai il permesso per questa operazione. Rivolgiti al Super amministratore.';return ({SUPER_ADMIN_PROTECTED:'L’unico Super amministratore è protetto: il suo ruolo e i suoi poteri non possono essere modificati.',ROLE_PERMISSION_LIMIT:'Per questi poteri occorre il profilo Amministratore.',REVISION_CONFLICT:'Permessi aggiornati da un’altra sessione. Chiudi e riapri la scheda.'})[msg]||msg}
const usersBeforePermissions=usersView;usersView=async function(){await usersBeforePermissions();if(cloudUser?.isSuperAdmin){try{let {data,error}=await appSupabase.rpc('laundry_user_permissions',{p_action:'read'});if(error)throw Error(error.message);permissionUsers=data;document.querySelectorAll('#userList tbody tr').forEach(tr=>{let email=tr.children[1]?.textContent.trim(),u=permissionUsers.find(u=>u.email===email);if(!u)return;tr.children[2].textContent=u.profile==='super'?'Super amministratore':permissionProfiles[u.profile];const preview=document.createElement('button');preview.className='btn secondary';preview.textContent='Vista utente';preview.onclick=()=>userViewPreview(email);tr.lastElementChild.append(preview);if(u.profile!=='super'){let b=document.createElement('button');b.className='link';b.textContent='Ruolo e permessi';b.onclick=()=>userPermissionDialog(email);tr.lastElementChild.append(b);let remove=document.createElement('button');remove.className='link';remove.style.color='#b42318';remove.textContent='Elimina utente';remove.onclick=()=>deleteUserDialog(email);tr.lastElementChild.append(remove)}})}catch(e){notify(permissionError(e))}}else{document.querySelectorAll('#userList button,#app .heading button').forEach(b=>b.disabled=true)}};
const editUserBeforePermissions=editUser;
editUser=function(index){
 if(!cloudUser?.isSuperAdmin)return notify('Solo il Super amministratore può gestire gli utenti.');
 editUserBeforePermissions(index);
 const user=window.laundryUsers?.[index];
 if(!user?.email)return;
 const role=$('#modal select[name="role"]');
 const label=role?.closest('label');
 if(!label)return;
 const savedRole=document.createElement('input');
 savedRole.type='hidden';
 savedRole.name=role.name;
 savedRole.value=role.value;
 label.replaceWith(savedRole);
 const account=permissionUsers.find(item=>item.email===user.email);
 if(!account||account.profile==='super')return;
 const control=document.createElement('button');
 control.type='button';
 control.className='btn secondary';
 control.textContent='Ruolo e permessi';
 control.onclick=()=>userPermissionDialog(user.email);
 savedRole.after(control);
};
function permissionCeiling(profile,key){return profile==='admin'||['operator','basic'].includes(profile)&&!['planning_delete','production_type_delete','products_delete','assistant_train'].includes(key)}
function permissionDefault(profile,key){if(['assistant_edit','assistant_train'].includes(key))return false;return profile==='admin'&&!['production_type_delete','products_delete'].includes(key)||profile==='operator'&&['lots_work','lots_create','production_execute','tickets_manage'].includes(key)||profile==='basic'&&['lots_work','production_execute'].includes(key)}
function userPermissionDialog(email){if(!cloudUser?.isSuperAdmin)return;let u=permissionUsers.find(u=>u.email===email);if(!u||u.profile==='super')return;show(`<h2>Ruolo e permessi · ${esc(u.name)}</h2><p>${esc(u.email)}</p><form id="userPermissionForm"><label class="wide">Profilo<select name="profile" onchange="userPermissionProfile(this.value)">${Object.entries(permissionProfiles).map(([key,label])=>`<option value="${key}" ${u.profile===key?'selected':''}>${label}</option>`).join('')}</select></label><p class="wide">Quando cambi profilo, il modulo propone i permessi standard. Puoi regolare le caselle prima di salvare.</p><div class="wide tools"><button class="btn secondary" type="button" onclick="userPermissionSelect(true)">Seleziona permessi disponibili</button><button class="btn secondary" type="button" onclick="userPermissionSelect(false)">Togli tutte le selezioni</button></div><div class="wide" id="userPermissionChecks">${Object.entries(permissionLabels).map(([key,label])=>`<label style="display:flex;align-items:start;gap:12px;margin:12px 0"><input type="checkbox" name="${key}" style="width:22px;height:22px;flex:none" ${u.permissions[key]?'checked':''} ${permissionCeiling(u.profile,key)?'':'disabled'}><span>${label}</span></label>`).join('')}</div><p class="wide notice">Le caselle regolano le operazioni consentite. La consultazione dei dati resta disponibile. Puoi aggiungere o togliere ogni permesso operativo per questo utente. Solo eliminazioni di pianificazioni/lotti e cancellazioni anagrafiche restano riservate agli amministratori. Tutti i ruoli possono consultare la guida e conversare con l’IA. Solo gli amministratori con Insegna all’IA possono approvare o modificare le istruzioni aziendali. Per modificare dati serve anche il relativo permesso sulle schede prodotto o sui lotti. Ogni modifica richiede conferma. Solo tu, Super amministratore, puoi cambiare ruoli e permessi.</p><p id="userPermissionError" class="wide" role="status"></p><div class="wide tools"><button class="btn" type="submit">Salva permessi</button><button class="btn secondary" type="button" onclick="$('#modal').close()">Annulla</button></div></form>`);$('#userPermissionForm').onsubmit=async e=>{e.preventDefault();let b=e.submitter;b.disabled=true;try{let f=e.target,permissions=Object.fromEntries(Object.keys(permissionLabels).map(k=>[k,f.elements[k].checked]));let {error}=await appSupabase.rpc('laundry_user_permissions',{p_action:'save',p:{email,profile:f.elements.profile.value,permissions,revision:u.revision}});if(error)throw Error(error.message);$('#modal').close();await usersView();notify('Ruolo e permessi salvati. I controlli sul database sono già attivi.')}catch(err){$('#userPermissionError').textContent=permissionError(err);b.disabled=false}}}
function userPermissionProfile(profile){
 const fields=$('#userPermissionForm').elements;
 for(const key of Object.keys(permissionLabels)){
  const input=fields[key];
  const allowed=permissionCeiling(profile,key);
  input.disabled=!allowed;
  input.checked=allowed&&permissionDefault(profile,key);
 }
}
const lotWritableBeforePermissions=lotWritable;lotWritable=function(){return lotWritableBeforePermissions()&&userCan('lots_work')};
const newLotBeforePermissions=newLot;newLot=function(...args){if(!userCan('lots_create'))return notify('Non hai il permesso di creare lotti.');return newLotBeforePermissions(...args)};
const bulkDialogBeforePermissions=productionBulkDialog;productionBulkDialog=function(...args){if(!userCan('planning_delete'))return notify('Non hai il permesso di eliminare pianificazioni o attività.');return bulkDialogBeforePermissions(...args)};
const planningDeleteBeforePermissions=planningDeleteDialog;planningDeleteDialog=function(...args){if(!userCan('planning_delete'))return notify('Non hai il permesso di eliminazione.');return planningDeleteBeforePermissions(...args)};
const pErrorBeforePermissions=pError;pError=function(e){return /PERMISSION_DENIED|SUPER_ADMIN_ONLY/.test(e.message)?permissionError(e):pErrorBeforePermissions(e)};
const cloudRequestBeforePermissions=cloudRequest;cloudRequest=async function(action,payload){try{return await cloudRequestBeforePermissions(action,payload)}catch(e){if(/PERMISSION_DENIED|SUPER_ADMIN_ONLY/.test(e.message))e.message=permissionError(e);throw e}};
function userPermissionDecorate(){if(!cloudUser)return;let actions={taskStart:'production_execute',taskPause:'production_execute',taskComplete:'production_execute',handoff:'production_manage',taskCancel:'production_manage',taskEdit:'production_manage',plan:'production_manage',route:'production_manage',operatorEdit:'production_manage',overrideEdit:'production_manage',overrideDelete:'production_manage',stationEdit:'production_manage',stationDelete:'production_manage',typeEdit:'production_manage',machineEdit:'production_manage',machineDelete:'production_manage',ticketNew:'tickets_manage',ticketEdit:'tickets_manage',importRepairs:'production_manage'};for(let b of document.querySelectorAll('[data-prod-action]'))if(actions[b.dataset.prodAction]&&!userCan(actions[b.dataset.prodAction]))b.disabled=true;
 let tests=[[/productionBulkDialog|planningDeleteDialog/,'planning_delete'],[/newLot\(/,'lots_create'],[/editProcessing|toggleProcessing|editClient|deleteMaster|editCatalog|editRepairType|toggleRepairType|rentalNew|rentalEdit/,'masters_manage'],[/washLinkDialog/,'production_manage'],[/washStartDialog|washInterrupt/,'production_execute']];for(let b of document.querySelectorAll('button[onclick]'))for(let [pattern,cap] of tests)if(pattern.test(b.getAttribute('onclick'))&&!userCan(cap))b.disabled=true;
 for(let form of document.querySelectorAll('form[onsubmit]')){let action=form.getAttribute('onsubmit'),cap=/saveProduct/.test(action)?'products_manage':/saveProcessing|saveClient|saveCatalog|saveRepairType|saveRental/.test(action)?'masters_manage':null;if(cap&&!userCan(cap))form.querySelectorAll('button:not([type=button]),input[type=submit]').forEach(b=>b.disabled=true)}
 if(!userCan('planning_delete'))document.querySelectorAll('[data-production-pick],[data-production-bulk-button]').forEach(b=>b.disabled=true);
 if($('#roleLabel')&&cloudUser.profile){let label=cloudUser.isSuperAdmin?'Super amministratore':permissionProfiles[cloudUser.profile]||cloudRole(cloudUser.role);if($('#roleLabel').textContent!==label)$('#roleLabel').textContent=label;}
}
let permissionDecorationQueued=false;new MutationObserver(()=>{if(permissionDecorationQueued)return;permissionDecorationQueued=true;queueMicrotask(()=>{permissionDecorationQueued=false;userPermissionDecorate()})}).observe(document.querySelector('#app'),{childList:true,subtree:true});
const cloudDecorateBeforePermissions=cloudDecorate;cloudDecorate=function(){cloudDecorateBeforePermissions();userPermissionDecorate()};

function userPermissionSelect(value){for(let input of document.querySelectorAll('#userPermissionChecks input'))if(!input.disabled)input.checked=value}

function deleteUserDialog(email){
 if(!cloudUser?.isSuperAdmin)return;
 const user=permissionUsers.find(u=>u.email===email);
 if(!user||user.profile==='super')return;
 show(`<h2>Elimina utente</h2><p><b>${esc(user.name)}</b><br>${esc(email)}</p><p>L’utente verrà rimosso dall’elenco e non potrà più accedere. Le sessioni aperte saranno revocate. Lo storico delle sue lavorazioni rimarrà disponibile.</p><form id="deleteUserForm"><p class="wide" id="deleteUserError" role="alert"></p><div class="wide tools"><button type="submit" class="btn" style="background:#b42318">Elimina questo utente</button><button type="button" class="btn secondary" onclick="$('#modal').close()">Annulla</button></div></form>`);
 $('#deleteUserForm').onsubmit=async e=>{
  e.preventDefault();const button=e.submitter;if(button.disabled)return;button.disabled=true;
  try{
   await cloudFlush();
   const {data,error}=await appSupabase.rpc('laundry_user_delete',{p_email:email});
   if(error)throw Error(error.message);
   if(!data?.ok)throw Error('Eliminazione non confermata.');
   $('#modal').close();await usersView();notify('Utente eliminato. Storico delle lavorazioni conservato.');
  }catch(error){$('#deleteUserError').textContent=permissionError(error);button.disabled=false;}
 };
}

async function userViewPreview(email){
 if(!cloudUser?.isSuperAdmin)return;
 const u=permissionUsers.find(x=>x.email===email);if(!u)return;
 show('<h2>Vista utente · '+esc(u.name||email)+'</h2><p>Caricamento attività…</p>');
 try{
  await pRpc('read');if(!cloudUser?.isSuperAdmin)return;
  const tasks=pVisibleTasks().filter(t=>!['completed','cancelled'].includes(t.status)&&(t.assignee===email||prod.plan?.allocations?.some(a=>a.taskId===t.id&&a.email===email))).sort((a,b)=>taskDeliveryKey(a).localeCompare(taskDeliveryKey(b)));
  const permissions=Object.entries(permissionLabels).filter(([key])=>u.profile==='super'||u.permissions?.[key]===true);
  show('<div><h2>Vista utente · '+esc(u.name||email)+'</h2><p>'+esc(permissionProfiles[u.profile]||'Super amministratore')+' · '+esc(email)+'</p><button class="btn" onclick="this.closest(&quot;dialog&quot;).close()">Torna alla vista Super Admin</button></div><p class="notice">Anteprima in sola lettura delle attività e delle abilitazioni. La tua sessione resta Super Admin; nessuna operazione viene registrata come questo utente.</p><h3>Il suo lavoro · prima le scadenze</h3>'+(prod.plan?.stale?'<p class="prod-risk">Piano da aggiornare: assegnazioni precedenti.</p>':'')+'<div id="userPreviewWork" class="prod-grid">'+(tasks.map(t=>pTaskCard(t)).join('')||'<p>Nessun lavoro assegnato nel piano salvato.</p>')+'</div><h3>Funzioni abilitate</h3><ul><li>Consultazione prodotti e dati</li><li>Responsabile IA: assistenza e domande</li>'+permissions.map(([,label])=>'<li>'+esc(label)+'</li>').join('')+'</ul>');
  document.querySelectorAll('#userPreviewWork button,#userPreviewWork a,#userPreviewWork input,#userPreviewWork select').forEach(el=>{el.removeAttribute('onclick');el.removeAttribute('href');if(['BUTTON','INPUT','SELECT'].includes(el.tagName))el.disabled=true;el.setAttribute('aria-disabled','true')});
 }catch(e){show('<h2>Vista utente non disponibile</h2><p>'+esc(e.message)+'</p><button class="btn" onclick="this.closest(&quot;dialog&quot;).close()">Chiudi</button>')}
}

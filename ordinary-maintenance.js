/* Recurring maintenance; execution identity and due dates are calculated server-side. */
window.OrdinaryMaintenance=(function(){
 let data,busy=false,viewToken=0,alerts=null,alertOwner='',alertBusy=false,lastAlertAt=0;
 const photoUrls=new Set(),bucket=()=>appSupabase.storage.from('maintenance-photos');
 const units={days:'giorni',weeks:'settimane',months:'mesi',years:'anni'};
 const date=s=>s?String(s).split('-').reverse().join('/'):'—';
 const machine=id=>data.machines.find(m=>m.id===id)?.name||id;
 const btn=(text,action,id='')=>`<button type="button" class="btn secondary" data-om="${action}" data-id="${esc(id)}">${text}</button>`;
 const error=e=>({REVISION_CONFLICT:'La scheda è stata aggiornata da un altro operatore. Riapri l’elenco prima di riprovare.',INVALID_EXECUTION_DATE:'La data non può essere futura o precedente all’ultima manutenzione.',INVALID_FIELDS:'Compila il lavoro svolto e le problematiche, oppure scrivi Nessuna.',PLAN_NOT_ACTIVE:'Questo programma non è attivo.',PHOTO_REQUIRED:'Allega da 1 a 3 foto dell’intervento prima di confermare.',INVALID_PHOTO:'La foto non risulta caricata correttamente. Selezionala e riprova.'})[e.message]||e.message;
 async function rpc(action,p={}){const r=await appSupabase.rpc('laundry_ordinary_maintenance',{p_action:action,p});if(r.error)throw Error(r.error.message);return r.data;}
 async function showUpcoming(host,active){
  if(!active())return;
  host.textContent='Verifica delle scadenze di manutenzione…';
  const node=(tag,text)=>{const element=document.createElement(tag);element.textContent=text;return element;};
  try{
   const state=await rpc('read');
   if(!active())return;
   const {items}=globalThis.MaintenanceCore.upcoming(state);
   host.replaceChildren(node('h3','Manutenzioni da eseguire'));
   if(!items.length){host.append(node('p','Nessuna manutenzione scaduta o in scadenza nei prossimi 7 giorni.'));return;}
   const list=document.createElement('ul');
   for(const item of items){
    const row=document.createElement('li');
    const label=item.status==='overdue'?'Scaduta':item.status==='today'?'Da fare oggi':'In scadenza';
    const due=node('strong',label+' · '+date(item.due));
    if(item.status==='overdue')due.style.color='#9e1b16';
    row.append(due,document.createTextNode(' · '+item.machine+' · '+item.title));
    list.append(row);
   }
   host.append(list);
  }catch{
   if(!active())return;
   const retry=node('button','Riprova');
   retry.type='button';retry.className='btn secondary';retry.onclick=()=>showUpcoming(host,active);
   host.replaceChildren(node('h3','Manutenzioni da eseguire'),node('p','Scadenze non disponibili.'),retry);
  }
 }
 function clearPhotos(){for(const url of photoUrls)URL.revokeObjectURL(url);photoUrls.clear();}
 function render(html){clearPhotos();show(`<h2>Manutenzioni ordinarie</h2>${html}<p id="omError" role="alert" style="color:#a32222"></p>`);$('#modal').style.maxWidth='1100px';}
 async function open(){if(busy)return;const token=++viewToken;render('<p>Caricamento…</p>');try{const result=await rpc('read');if(token!==viewToken||!$('#modal').open)return;data=result;list();}catch(e){if(token===viewToken)render(`<p role="alert">${esc(error(e))}</p>${btn('Riprova','open')}${btn('Chiudi','close')}`)}}
 function list(){
 const soon=new Date(data.today+'T12:00:00Z');soon.setUTCDate(soon.getUTCDate()+7);const edge=soon.toISOString().slice(0,10);
 render(`<div class="tools">${userCan('production_manage')?btn('Nuova manutenzione','edit'):''}${btn('Aggiorna','open')}${btn('Chiudi','close')}</div><p>Le scadenze si aggiornano dopo la conferma dell’intervento. In scadenza = entro 7 giorni.</p><div class="scroll"><table><thead><tr><th>Macchina</th><th>Tipo manutenzione</th><th>Frequenza</th><th>Ultima esecuzione</th><th>Prossima manutenzione</th><th>Stato</th><th>Azioni</th></tr></thead><tbody>${data.plans.map(p=>`<tr><td>${esc(machine(p.machine_id))}</td><td>${esc(p.title)}</td><td>Ogni ${p.every_n} ${units[p.unit]}</td><td>${date(p.last_date)}</td><td><strong>${date(p.next_date)}</strong></td><td style="color:${p.active&&p.next_date<data.today?'#a32222':'#173955'}">${!p.active?'Disattivata':p.next_date<data.today?'SCADUTA':p.next_date===data.today?'DA ESEGUIRE OGGI':p.next_date<=edge?'IN SCADENZA':'Da eseguire'}</td><td>${p.active&&userCan('tickets_manage')?btn('Registra esecuzione','complete',p.id):''}${userCan('production_manage')?btn('Modifica','edit',p.id):''}${btn('Storico e note','history',p.id)}</td></tr>`).join('')||'<tr><td colspan="7">Nessuna manutenzione programmata. Aggiungi macchina, intervento e frequenza.</td></tr>'}</tbody></table></div>`);
 }
 function history(id){const p=data.plans.find(p=>p.id===id);render(`<h3>${esc(machine(p.machine_id))} · ${esc(p.title)}</h3><p style="white-space:pre-wrap">${esc(p.notes||'Nessuna nota sul programma.')}</p>${data.history.filter(h=>h.plan_id===id).map(h=>`<article class="panel" style="padding:16px"><b>Eseguita il ${date(h.executed_on)} · ${esc(h.actor_name)}</b><p>Tipo: ${esc(h.plan_snapshot.title)} · Ogni ${h.plan_snapshot.every_n} ${units[h.plan_snapshot.unit]}</p><p style="white-space:pre-wrap"><b>Lavoro svolto:</b> ${esc(h.work)}</p><p style="white-space:pre-wrap"><b>Problematiche:</b> ${esc(h.problems)}</p><p style="white-space:pre-wrap"><b>Note:</b> ${esc(h.notes||'—')}</p><p>Prossima scadenza calcolata: ${date(h.next_date)}</p><div>${(h.photos||[]).map((path,i)=>btn(`Apri foto ${i+1}`,'photo',path)).join('')||'<p>Intervento precedente all’obbligo delle foto.</p>'}</div></article>`).join('')||'<p>Nessun intervento registrato.</p>'}${btn('Torna all’elenco','list')}`)}
 function nextDate(value,n,unit){if(!value||!Number.isInteger(n)||n<1)return '';const d=new Date(value+'T12:00:00Z');if(unit==='days'||unit==='weeks')d.setUTCDate(d.getUTCDate()+n*(unit==='weeks'?7:1));else{const day=d.getUTCDate();d.setUTCDate(1);d.setUTCMonth(d.getUTCMonth()+n*(unit==='years'?12:1));const last=new Date(Date.UTC(d.getUTCFullYear(),d.getUTCMonth()+1,0)).getUTCDate();d.setUTCDate(Math.min(day,last));}return d.toISOString().slice(0,10)}
 function edit(id,complete=false){
 const p=data.plans.find(p=>p.id===id)||{id:crypto.randomUUID(),every_n:1,unit:'months',active:true,next_date:data.today};
 const input=(name,label,value='',type='text',extra='')=>`<label>${label}<input name="${name}" type="${type}" value="${esc(value)}" ${extra}></label>`;
 const area=(name,label,value='',required=false)=>`<label style="grid-column:1/-1">${label}<textarea name="${name}" maxlength="4000" ${required?'required':''}>${esc(value)}</textarea></label>`;
 render(`<h3>${complete?'Registra manutenzione eseguita':'Programma manutenzione'}</h3><form id="omForm">${complete?`<p>${esc(machine(p.machine_id))} · ${esc(p.title)}</p><p>Operatore: ${esc(cloudUser.name||cloudUser.email)}</p>${input('executed_on','Data di esecuzione',data.today,'date',`required max="${data.today}" ${p.last_date?`min="${p.last_date}"`:''}`)}${area('work','Cosa hai fatto','',true)}${area('problems','Eventuali problematiche (scrivi Nessuna se assenti)','',true)}${area('notes','Note')}<label>Foto dell’intervento (obbligatorie)<input name="photos" type="file" accept="image/jpeg,image/png,image/webp" multiple required></label><p>Allega da 1 a 3 foto: JPG, PNG o WebP, massimo 5 MB ciascuna. Da telefono puoi scattare una foto o sceglierla dalla galleria.</p><div id="omPhotoPreview"></div><p id="omUploadStatus" role="status"></p><p>Prossima manutenzione: <strong id="omNext"></strong></p><label><input type="checkbox" required> Confermo di aver eseguito l’intervento descritto</label>`:`<label>Macchina / attrezzatura<select name="machine_id" required>${data.machines.map(m=>`<option value="${esc(m.id)}" ${m.id===p.machine_id?'selected':''}>${esc(m.name)}</option>`).join('')}</select></label>${input('title','Tipo manutenzione',p.title||'','text','required maxlength="200"')}${input('every_n','Ogni',p.every_n,'number','required min="1" max="3650" step="1"')}<label>Frequenza<select name="unit">${Object.entries(units).map(([v,n])=>`<option value="${v}" ${v===p.unit?'selected':''}>${n}</option>`).join('')}</select></label>${p.last_date?`<p>Ultima esecuzione: ${date(p.last_date)} · Prossima: <strong id="omNext"></strong></p>`:input('next_date','Prima scadenza',p.next_date,'date','required')}${area('notes','Note / istruzioni',p.notes||'')}<label><input name="active" type="checkbox" ${p.active?'checked':''}> Programma attivo</label>`}<div class="tools"><button class="btn" type="submit">${complete?'Conferma manutenzione eseguita':'Salva programma'}</button>${btn('Annulla','list')}</div></form>`);
 const form=$('#omForm'),request=crypto.randomUUID(),owner=cloudUser.email,uploaded=new Map();
 if(complete)form.elements.photos.onchange=()=>{
  clearPhotos();const holder=$('#omPhotoPreview');holder.replaceChildren();
  for(const file of form.elements.photos.files){if(!['image/jpeg','image/png','image/webp'].includes(file.type))continue;const img=document.createElement('img'),url=URL.createObjectURL(file);photoUrls.add(url);img.src=url;img.alt=file.name;img.style.cssText='max-width:160px;max-height:120px;margin:6px';holder.append(img);}
 };
 const preview=()=>{const el=$('#omNext');if(el)el.textContent=date(complete?nextDate(form.elements.executed_on.value,p.every_n,p.unit):nextDate(p.last_date,Number(form.elements.every_n.value),form.elements.unit.value));};form.addEventListener('input',preview);preview();
 form.onsubmit=async e=>{e.preventDefault();if(busy)return;if(!form.reportValidity())return;busy=true;const modal=$('#modal'),guard=e=>e.preventDefault();modal.addEventListener('cancel',guard);const f=new FormData(form),payload=Object.fromEntries(f);delete payload.photos;Object.assign(payload,{id:p.id,revision:p.revision,request_id:request});if(!complete){payload.every_n=Number(f.get('every_n'));payload.active=f.has('active');}form.querySelectorAll('button,input,textarea,select').forEach(b=>b.disabled=true);try{if(complete)payload.photos=await uploadPhotos(form,request,owner,uploaded);if(cloudUser?.email!==owner)throw Error('Sessione cambiata: accedi nuovamente.');await rpc(complete?'complete':'save',payload);busy=false;await refreshAlerts(true);await open();}catch(e){$('#omError').textContent=error(e);}finally{busy=false;modal.removeEventListener('cancel',guard);form.querySelectorAll('button,input,textarea,select').forEach(b=>b.disabled=false);}};
 }
 async function uploadPhotos(form,request,owner,uploaded){
  const files=Array.from(form.elements.photos.files);
  if(files.length<1||files.length>3)throw Error('PHOTO_REQUIRED');
  for(const f of files){if(!['image/jpeg','image/png','image/webp'].includes(f.type)||!f.size||f.size>5242880)throw Error('Usa foto JPG, PNG o WebP fino a 5 MB ciascuna.');}
  const auth=await appSupabase.auth.getUser();
  if(auth.error||!auth.data?.user?.id||auth.data.user.email?.toLowerCase()!==owner.toLowerCase())throw Error('Sessione scaduta: accedi nuovamente.');
  const paths=[];
  for(const file of files){
   if(cloudUser?.email!==owner)throw Error('Sessione cambiata: accedi nuovamente.');
   if(!uploaded.has(file)){
    // Decode before upload to catch corrupt files, rather than accepting an extension alone.
    const url=URL.createObjectURL(file);
    try{await new Promise((resolve,reject)=>{const img=new Image();img.onload=resolve;img.onerror=()=>reject(Error('Foto non leggibile. Scegli un’altra immagine.'));img.src=url;});}finally{URL.revokeObjectURL(url);}
    $('#omUploadStatus').textContent=`Caricamento foto ${paths.length+1} di ${files.length}…`;
    const path=auth.data.user.id+'/'+request+'/'+crypto.randomUUID();
    const result=await bucket().upload(path,file,{contentType:file.type,upsert:false});
    if(result.error)throw Error('Foto non caricata. Controlla la connessione e riprova: il testo inserito resta disponibile.');
    uploaded.set(file,path);
   }
   paths.push(uploaded.get(file));
  }
  $('#omUploadStatus').textContent='Foto caricate. Salvataggio intervento…';return paths;
 }
 async function showPhoto(button,path){
  const owner=cloudUser?.email;button.disabled=true;
  try{const r=await bucket().download(path);if(r.error)throw r.error;if(cloudUser?.email!==owner||!button.isConnected)return;
   const url=URL.createObjectURL(r.data);photoUrls.add(url);const figure=document.createElement('figure'),img=document.createElement('img');img.src=url;img.alt='Foto allegata alla manutenzione';img.style.cssText='max-width:100%;max-height:70vh;object-fit:contain';figure.append(img);button.replaceWith(figure);
  }catch{if(button.isConnected){button.disabled=false;$('#omError').textContent='Foto non disponibile. Controlla la connessione e riprova.';}}
 }
 function paintAlerts(){
  if(!alerts||alertOwner!==cloudUser?.email)return;
  const due=Number(alerts.due)||0,overdue=Number(alerts.overdue)||0,total=due+overdue;
  for(const id of ['ordinaryMaintenanceNav','ordinaryMaintenanceFloor']){
   const b=document.getElementById(id);if(!b)continue;const label='Manutenzioni ordinarie'+(total?` · ${total} da fare`:'');if(b.textContent!==label)b.textContent=label;
  }
  let notice=document.getElementById('ordinaryMaintenanceNotice');
  if(!total){notice?.remove();return;}
  const label=`Manutenzioni: ${overdue} scadute · ${due} da fare oggi. Apri elenco`;
  if(!notice){notice=document.createElement('button');notice.type='button';notice.id='ordinaryMaintenanceNotice';notice.setAttribute('role','status');notice.setAttribute('aria-live','polite');notice.dataset.om='open';notice.style.cssText='position:fixed;left:12px;bottom:12px;z-index:980;max-width:min(360px,calc(100vw - 24px));padding:12px;border:2px solid #ad7200;border-radius:12px;background:#fff3ce;color:#513500;font-weight:700;box-shadow:0 2px 8px #0002';document.body.append(notice);}
  if(notice.textContent!==label)notice.textContent=label;
 }
 async function refreshAlerts(force=false){
  if(typeof cloudUser==='undefined'||!cloudUser){mountAccess();return;}
  if(alertBusy||(!force&&alertOwner===cloudUser.email&&Date.now()-lastAlertAt<55000))return;
  const owner=cloudUser.email;alertBusy=true;lastAlertAt=Date.now();
  try{const result=await rpc('alerts');if(cloudUser?.email!==owner)return;alerts=result;alertOwner=owner;paintAlerts();}
  catch{/* Existing alerts stay visible during a network interruption; retry on the next poll. */}
  finally{alertBusy=false;}
 }
 document.addEventListener('click',e=>{const b=e.target.closest('[data-om]');if(!b||busy)return;const a=b.dataset.om,id=b.dataset.id;if(a==='photo')showPhoto(b,id);if(a==='open')open();if(a==='list')list();if(a==='edit')edit(id);if(a==='complete')edit(id,true);if(a==='history')history(id);if(a==='close'){viewToken++;clearPhotos();$('#modal').close();}});
 const old=pTickets;pTickets=function(...args){const result=old(...args);const host=$('#prodBody');if(host&&!host.querySelector('[data-om="open"]'))host.insertAdjacentHTML('afterbegin','<div class="tools">'+btn('Manutenzioni ordinarie','open')+'</div>');return result;};
 // Persistent entry points: do not require opening the fault-ticket list first.
 function mountAccess(){
  if(typeof cloudUser==='undefined'||!cloudUser){alerts=null;alertOwner='';lastAlertAt=0;document.getElementById('ordinaryMaintenanceNotice')?.remove();return;}
  for(const [selector,id,label,style] of [['#nav','ordinaryMaintenanceNav','Manutenzioni ordinarie',''],['.floor-tabs','ordinaryMaintenanceFloor','Manutenzioni ordinarie','floor-button secondary']]){
   const host=document.querySelector(selector);if(!host||document.getElementById(id))continue;
   const button=document.createElement('button');button.type='button';button.id=id;button.textContent=label;button.className=style;
   button.onclick=()=>open();
   if(selector==='#nav'&&document.getElementById('productionNav'))document.getElementById('productionNav').after(button);else host.append(button);
  }
  paintAlerts();if(!alertBusy&&(alertOwner!==cloudUser.email||Date.now()-lastAlertAt>60000))refreshAlerts();
 }
 const accessObserver=new MutationObserver(mountAccess);
 for(const selector of ['#app','#nav']){const host=document.querySelector(selector);if(host)accessObserver.observe(host,{childList:true,subtree:true});}
 mountAccess();
 setInterval(()=>{if(!document.hidden)refreshAlerts();},60000);
 document.addEventListener('visibilitychange',()=>{if(!document.hidden)refreshAlerts();});
 return {open,nextDate,refreshAlerts,showUpcoming};
})();

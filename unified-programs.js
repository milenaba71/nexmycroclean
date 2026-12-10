/* One entry point for machine programs, durations and compatible machines. */
prodTabs.programs='Programmi e macchine';
let unifiedShowInactive=false;
function openUnifiedPrograms(){prodTab='programs';go('Produzione')}
const goBeforeUnifiedPrograms=go;go=function(name){if(name==='Lavorazioni'){prodTab='programs';return goBeforeUnifiedPrograms('Produzione')}return goBeforeUnifiedPrograms(name)};
function unifiedProgramsView(){
 const programs=prod.types.filter(t=>t.mode==='machine'&&(unifiedShowInactive||t.active!==false));
 $('#prodBody').innerHTML=heading('Programmi di lavaggio e macchine','Imposta il programma una sola volta: il collegamento alla lavorazione di entrata è automatico.',pAdmin()?'<button class="btn" onclick="unifiedNewProgram()">＋ Nuovo programma</button>':'')+`<p class="notice">Puoi associare ogni programma a una macchina specifica oppure a tutte le macchine dello stesso tipo. In entrata scegli programma e macchina disponibile. La capacità appartiene alla macchina, la durata al programma.</p><label class="prod-check" style="margin:12px 0"><input type="checkbox" id="unifiedShowInactive" ${unifiedShowInactive?'checked':''} onchange="unifiedShowInactive=this.checked;unifiedProgramsView()">Mostra programmi disattivati</label><section class="panel"><div class="scroll"><table><thead><tr><th>Programma</th><th>Tipo</th><th>Durata ciclo</th><th>Macchine compatibili</th><th>Stato</th><th></th></tr></thead><tbody>${programs.map(t=>{const machines=prod.machines.filter(m=>m.active!==false&&m.kind===t.machineKind&&(!t.machineId||m.id===t.machineId));return `<tr><td>${pAdmin()?`<button type="button" class="link" data-prod-action="typeEdit" data-prod-id="${esc(t.id)}">${esc(t.name)}</button>`:`<b>${esc(t.name)}</b>`}<div style="margin-top:10px">${unifiedCanRemoveProgram()&&t.active!==false?`<button type="button" class="btn secondary" style="color:#b4232b;border-color:#b4232b" data-remove-program="${esc(t.id)}">Elimina programma</button>`:''}</div></td><td>${esc(prodKinds[t.machineKind]||'—')}</td><td>${t.value?esc(t.value)+' min':'Da definire'}</td><td>${machines.map(m=>esc(m.name)+' · '+esc(MachineCapacity.summary(m))).join('<br>')||'Nessuna macchina configurata'}</td><td>${t.active===false?'Disattivato':'Attivo'}</td><td>${pAdmin()?pBtn('typeEdit',t.id,'Modifica programma'):''}</td></tr>`}).join('')||'<tr><td colspan="6">Nessun programma. Premi Nuovo programma.</td></tr>'}</tbody></table></div></section><section class="panel"><div class="panelhead"><h2>Macchine e capacità</h2>${pAdmin()?pBtn('machineEdit','','＋ Nuova macchina'):''}</div><div class="scroll"><table><thead><tr><th>Macchina</th><th>Tipo</th><th>Capacità</th><th>Stato</th><th></th></tr></thead><tbody>${prod.machines.map(m=>`<tr><td>${esc(m.name)}</td><td>${esc(prodKinds[m.kind]||m.kind)}</td><td>${esc(MachineCapacity.summary(m))}</td><td>${m.active===false?'Disattivata':'Attiva'}</td><td>${pAdmin()?pBtn('machineEdit',m.id,'Modifica macchina'):''}</td></tr>`).join('')}</tbody></table></div></section><details class="panel" style="padding:16px;margin-top:20px"><summary>Altre lavorazioni e configurazione precedente</summary><p>Le lavorazioni senza macchina e i collegamenti storici restano disponibili. Per i nuovi lavaggi usa Nuovo programma.</p><button class="btn secondary" onclick="unifiedLegacyProcessing()">Altre lavorazioni / storico</button></details>`;
 $('#prodBody').querySelectorAll('[data-remove-program]').forEach(button=>button.onclick=()=>unifiedRemoveProgram(button.dataset.removeProgram));
}
const drawBeforeUnifiedPrograms=pDraw;pDraw=function(){drawBeforeUnifiedPrograms();if(page==='Produzione'&&!current&&prodTab==='programs'&&prod)unifiedProgramsView()};
const renderBeforeUnifiedPrograms=render;render=function(){renderBeforeUnifiedPrograms();const button=[...document.querySelectorAll('#nav button')].find(b=>b.textContent.replace(/^[^A-Za-zÀ-ÿ]+/,'').trim()==='Lavorazioni');if(button){button.textContent='≋ Programmi e macchine';button.onclick=openUnifiedPrograms}};
function unifiedNewProgram(){pEditType();const f=$('#productionForm');f.elements.mode.value='machine';f.elements.machineKind.value='water';f.elements.station.value=pDefaultStation('entry');for(const n of ['mode','machineKind','station'])f.elements[n].dispatchEvent(new Event('change',{bubbles:true}));$('#modal h2').textContent='Nuovo programma di lavaggio';f.elements.value.required=true;f.elements.mode.closest('label').hidden=true;}
const editTypeBeforeUnified=pEditType;pEditType=function(id){editTypeBeforeUnified(id);const t=pType(id);if(t?.mode==='machine'){if(prodTab==='programs')$('#productionForm').elements.mode.closest('label').hidden=true;$('#modal h2').textContent='Programma · '+t.name;const duplicate=document.createElement('button');duplicate.type='button';duplicate.className='btn secondary';duplicate.id='duplicateProgram';duplicate.textContent='Duplica';duplicate.onclick=unifiedDuplicateProgram;if(pAdmin())$('#productionForm .prod-actions').append(duplicate);unifiedMountProgramRemoval($('#productionForm'),t);$('#productionForm').insertAdjacentHTML('beforeend','<p class="wide notice">Scegli in Macchina associata la macchina che esegue questo programma. Se scegli Tutte le macchine di questo tipo, il programma sarà disponibile su tutte le macchine compatibili. Il collegamento per l’entrata viene gestito automaticamente al salvataggio.</p>')}};
const commitBeforeUnified=pCommit;pCommit=async function(...args){await commitBeforeUnified(...args);await washRpc('read');cloudAccept(await cloudRequest(),false);if(page==='Produzione'&&prodTab==='programs')unifiedProgramsView()};
const linkBeforeUnified=washLinkDialog;washLinkDialog=function(){openUnifiedPrograms()};
const entryBeforeUnified=entryProcessing;entryProcessing=function(){return entryBeforeUnified().replace('Configura collegamenti','Programmi e macchine')};
const legacyProcessingView=processingView;function unifiedLegacyProcessing(){legacyProcessingView();$('#app .heading').insertAdjacentHTML('beforeend','<button class="btn secondary" onclick="openUnifiedPrograms()">← Programmi e macchine</button>')}

/* Duplicate the editable settings as a new draft. Saving allocates a new ID. */
function unifiedDuplicateProgram(){
 if(!pAdmin()||prodBusy)return;
 const form=$('#productionForm');
 if(!form||form.dataset.kind!=='types'||!form.dataset.id||form.elements.mode.value!=='machine')return;
 const sourceName=form.elements.name.value.trim()||'Programma';
 const names=new Set(prod.types.map(t=>t.name.trim().toLocaleLowerCase('it')));
 let suffix=' · Copia',name=sourceName.slice(0,120-suffix.length)+suffix,n=2;
 while(names.has(name.toLocaleLowerCase('it'))){suffix=' · Copia '+n++;name=sourceName.slice(0,120-suffix.length)+suffix;}
 form.dataset.id='';
 form.elements.name.value=name;
 $('#modal h2').textContent='Duplica programma';
 const submit=form.querySelector('button[type="submit"]');if(submit)submit.textContent='Salva copia';
 document.getElementById('duplicateProgram')?.remove();
 document.getElementById('removeProgramFromEditor')?.remove();
 const info=document.createElement('p');info.className='wide notice';info.textContent='Stai creando un nuovo programma con queste impostazioni. Modifica nome e valori, poi premi Salva copia. Il programma originale rimane invariato.';
 form.prepend(info);form.elements.name.focus();form.elements.name.select();
}

function unifiedMountProgramRemoval(form,program){
 if(!form||!program?.id||program.mode!=='machine'||program.active===false||!unifiedCanRemoveProgram())return;
 const actions=form.querySelector('.prod-actions');if(!actions)return;
 form.querySelector('#removeProgramFromEditor')?.remove();
 const remove=document.createElement('button');remove.id='removeProgramFromEditor';remove.type='button';remove.className='btn secondary';remove.style.color='#b4232b';remove.style.borderColor='#b4232b';remove.textContent='Elimina programma';
 remove.onclick=()=>{if(form.dataset.id===program.id&&unifiedCanRemoveProgram())unifiedRemoveProgram(program.id)};
 actions.append(remove);
}

function unifiedCanRemoveProgram(){return pAdmin()&&canDeleteProductionTypes()}
function unifiedRemoveProgram(id){
 if(!unifiedCanRemoveProgram()||prodBusy)return;
 const program=prod.types.find(t=>t.id===id&&t.mode==='machine'&&t.active!==false);
 if(!program)return notify('Il programma non è più attivo. Aggiorna l’elenco.');
 const revision=prodRevision,next=clone(prod);
 next.types=next.types.map(t=>t.id===id?{...t,active:false}:t);
 show(`<h2>Elimina programma</h2><p><b>${esc(program.name)}</b></p>
 <p>Il programma verrà disattivato: scomparirà dall’elenco attivo e non sarà più selezionabile per nuovi lavaggi. I lotti e lo storico delle lavorazioni saranno conservati.</p>
 <p>Per recuperarlo, seleziona “Mostra programmi disattivati”, apri “Modifica programma” e riattivalo.</p>
 <p id="unifiedRemoveError" role="alert"></p><div class="prod-actions">
 <button type="button" class="btn" id="unifiedRemoveConfirm">Conferma eliminazione</button>
 <button type="button" class="btn secondary" id="unifiedRemoveCancel">Annulla</button></div>`);
 const confirm=$('#unifiedRemoveConfirm'),cancel=$('#unifiedRemoveCancel'),error=$('#unifiedRemoveError');
 cancel.onclick=()=>$('#modal').close();
 confirm.onclick=async()=>{
  if(prodBusy||!unifiedCanRemoveProgram())return;
  prodBusy=true;confirm.disabled=true;cancel.disabled=true;error.textContent='';
  try{
   await cloudFlush();pValidate(next);
   await pRpc('save',{revision,data:next});
   $('#modal').close();pDraw();notify('Programma eliminato dall’elenco attivo. Storico conservato.');
   try{await washRpc('read');cloudAccept(await cloudRequest(),false)}
   catch{notify('Programma disattivato. Premi Aggiorna dati per aggiornare i percorsi disponibili.')}
  }catch(e){
   error.textContent=e.message==='REVISION_CONFLICT'?'I dati sono cambiati. Chiudi questa finestra, aggiorna l’elenco e riprova.':pError(e);
  }finally{prodBusy=false;confirm.disabled=false;cancel.disabled=false}
 };
}

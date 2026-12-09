/* Lot-level entry notes beside the existing scanner; preserve live scan handlers. */
(function(){
 // Compare the source we rendered, not browser-normalized HTML (e.g. &#39;).
 const renderedHtml=new WeakMap();
 function setHtml(node,html){if(renderedHtml.get(node)!==html){node.innerHTML=html;renderedHtml.set(node,html)}}

 const N=window.LotEntryNotes={drafts:new Map(),saving:false};
 const $id=id=>document.getElementById(id);
 function draft(lot){const key=String(lot.id);if(!N.drafts.has(key))N.drafts.set(key,{base:lot.notes||'',text:lot.notes||'',dirty:false,status:''});return N.drafts.get(key)}
 function text(el,value){if(el&&el.textContent!==value)el.textContent=value}
 N.mount=function(){
  if(N.owner!==cloudUser?.email){N.drafts.clear();N.owner=cloudUser?.email}
  if(!current||stage!=='Entrata')return;
  const scan=$id('scan'),row=scan?.closest('.scan');if(!row)return;
  const d=draft(current),key=String(current.id);let grid=$id('entryIdentityNotes');
  if(!grid){grid=document.createElement('div');grid.id='entryIdentityNotes';grid.className='entry-identity-notes';const panel=row.closest('.lot-workspace');(panel||row.parentElement).prepend(grid);const identity=document.createElement('div');identity.className='entry-identity';grid.append(identity);const aside=document.createElement('section');aside.className='entry-lot-note';aside.innerHTML='<label for="entryLotNotes">Note del lotto</label><textarea id="entryLotNotes" rows="5" maxlength="4000" placeholder="Scrivi qui le note e le istruzioni per questo lotto…"></textarea><div class="entry-note-actions"><button type="button" class="btn" id="entryNotesSave">Salva note</button><button type="button" class="btn secondary" id="entryNotesReset">Annulla modifiche</button><span id="entryNotesStatus" role="status" aria-live="polite"></span></div>';grid.append(aside);
   $id('entryLotNotes').oninput=()=>{const value=draft(current);value.text=$id('entryLotNotes').value;value.dirty=value.text!==value.base;value.status=value.dirty?'Note da salvare':'';N.mount()};
   $id('entryNotesSave').onclick=N.save;$id('entryNotesReset').onclick=N.reset;
  }
  if(!d.dirty&&!N.saving){d.base=current.notes||'';d.text=d.base}
  const area=$id('entryLotNotes');if(area.value!==d.text)area.value=d.text;
  grid.dataset.lotId=key;
  const identity=grid.querySelector('.entry-identity'),identityHtml='<span>Entrata · Lotto</span><strong>'+esc(lotno(current))+(window.LotActors?LotActors.creatorMarkup(current):'')+'</strong><span>Cliente</span><b>'+esc(current.client)+'</b><span>Reparto</span><b>'+esc(current.departmentName||'Reparto non indicato')+'</b>'+lotOrderMarkup(current);
  setHtml(identity,identityHtml);
  N.arrange(row,grid);
  const allowed=userCan('lots_work')&&!current.archived;
  area.disabled=N.saving||!allowed;
  $id('entryNotesSave').disabled=N.saving||!allowed||!d.dirty;
  $id('entryNotesReset').disabled=N.saving||!d.dirty;
  text($id('entryNotesStatus'),N.saving?'Salvataggio…':d.status||(!allowed?'Sola lettura':d.base?'Note salvate':''));
 };
 N.arrange=function(row,grid){
  const panel=row.closest('.lot-workspace'),scan=row.closest('.lot-work-section'),route=$id('entryProcessing')?.closest('.lot-work-section');if(!panel||!scan||!route||scan===route)return;
  let line=panel.querySelector('.office-entry-line');if(!line){line=document.createElement('div');line.className='office-entry-line';panel.append(line)}line.classList.add('entry-path-scan');
  const title=route.querySelector('.lot-work-title h2');if(title&&title.textContent!=='Scegli il percorso')title.textContent='Scegli il percorso';
  if(route.parentElement!==line)line.append(route);if(scan.parentElement!==line)line.append(scan);
  let counts=$id('entryLotCounts');if(!counts){counts=document.createElement('div');counts.id='entryLotCounts';counts.setAttribute('role','status');counts.setAttribute('aria-live','polite');panel.append(counts)}
  if(counts.previousElementSibling!==grid)counts.before(grid);
  // Restore the complete order after floor refreshes move individual live controls.
  const steps=panel.querySelector(':scope > .steps');
  if(steps){if(steps.nextElementSibling!==grid)steps.after(grid)}
  else if(panel.firstElementChild!==grid)panel.prepend(grid);
  if(grid.nextElementSibling!==counts)grid.after(counts);
  const carts=$id('washCarts');
  if(carts&&counts.nextElementSibling!==carts)counts.after(carts);
  const beforeLine=carts||counts;
  if(beforeLine.nextElementSibling!==line)beforeLine.after(line);
  const list=document.body.classList.contains('floor-mode')?$id('floorProducts'):panel.querySelector('.lot-products-section');
  if(list&&line.nextElementSibling!==list)line.after(list);
  const started=$id('washStartedCarts'),anchor=list||line;
  if(started&&anchor.nextElementSibling!==started)anchor.after(started);
  const products=new Map(db.garments.map(g=>[String(g.id),g])),seen=new Set(),types=new Map();
  for(const r of current.rows||[]){if(r.state==='Dismesso'||seen.has(String(r.code)))continue;seen.add(String(r.code));const type=products.get(String(r.code))?.type||'Da definire';types.set(type,(types.get(type)||0)+1)}
  const html='<b>Capi entrati nel lotto <strong>'+seen.size+'</strong></b><div>'+([...types].map(([name,n])=>'<span><b>'+n+'</b> '+esc(name)+'</span>').join('')||'<span>Nessun capo acquisito</span>')+'</div>';
  const summary=html+(window.floor?.entryPendingSummary?.(current.rows)||'');
  setHtml(counts,summary);
 };
 N.reset=function(){if(!current||N.saving)return;N.drafts.delete(String(current.id));N.mount()};
 N.save=async function(){
  if(N.saving||!current||!userCan('lots_work')||current.archived)return;
  if(lotBusy()||washBusy||dryBusy||prodBusy)return notify('Attendi il completamento dell’operazione in corso, poi salva le note.');
  const id=current.id,d=draft(current),value=d.text;if(!d.dirty)return;
  N.saving=true;lotActionBusy=true;N.mount();
  try{
   await cloudFlush();
   const snapshot=await cloudRequest(),lot=snapshot.db.lots.find(l=>l.id===id);
   if(!lot||lot.archived)throw Error('Il lotto non è più modificabile.');
   if((lot.notes||'')!==d.base){cloudAccept(snapshot,false);throw Error('Note aggiornate da un’altra postazione. Il tuo testo è conservato: copialo oppure premi Annulla modifiche per leggere le note aggiornate.')}
   const updated={...lot,notes:value,events:[...(lot.events||[]),{at:new Date().toISOString(),time:new Date().toLocaleString('it-IT'),action:'Note del lotto aggiornate',code:'',actor:cloudUser.name||cloudUser.email,actorEmail:cloudUser.email}]};
   const result=await cloudRequest('save',{revision:snapshot.revision,changes:{lots:[updated]}});
   cloudAccept({...snapshot,revision:result.revision,db:{...snapshot.db,lots:snapshot.db.lots.map(l=>l.id===id?updated:l)}},false);
   d.base=value;d.text=value;d.dirty=false;d.status='Note salvate';
  }catch(e){d.status='Non salvate: '+e.message;notify(e.message)}
  finally{N.saving=false;lotActionBusy=false;N.mount()}
 };
 let scheduled=false;
 const observer=new MutationObserver(()=>{if(scheduled)return;scheduled=true;queueMicrotask(()=>{scheduled=false;N.mount()})});
 const app=$id('app');if(app)observer.observe(app,{childList:true,subtree:true});
 window.addEventListener('beforeunload',e=>{if([...N.drafts.values()].some(d=>d.dirty)){e.preventDefault();e.returnValue=''}});
 N.mount();
})();

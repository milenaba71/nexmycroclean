/* Explicit field patches; stable product IDs and selection across pages. */
let productEditPending=[],productEditBusy=false,productEditContext=null;
const productEditFields=[['client','Cliente / azienda'],['dept','Reparto'],['type','Tipo prodotto'],['size','Taglia'],['color','Colore'],['name','Nome utilizzatore'],['ARMADIO','Armadio'],['POSIZIONE','Posizione'],['ESTERNA','Etichetta esterna'],['LOTTO','Lotto identificativo del prodotto'],['estimatedBirthDate','Data presunta nascita indumento'],['personalization','Data di personalizzazione'],['NOTE','Note']];
const productEditLinks={airtableOrderId:'Ordine cliente / CO (Airtable)',rentalContract:'Contratto di noleggio'};
const productEditRemoveLink='__remove__';
const selectionBeforeBulkEdit=updateProductSelection;
updateProductSelection=function(){selectionBeforeBulkEdit();const bar=$('#productSelectionTools');if(!bar)return;let b=$('#editSelectedProducts');if(!userCan('products_manage')){b?.remove();return}if(!b){b=document.createElement('button');b.id='editSelectedProducts';b.type='button';b.className='btn secondary';b.onclick=productEditDialog;bar.append(b)}b.textContent='Modifica selezionati ('+labelSelection.size+')';b.disabled=productEditBusy||!labelSelection.size};
function productEditOptions(key){
 if(key==='client')return ensureClients().filter(c=>c.active!==false).map(c=>c.name);
 if(key==='dept')return [...new Set(catalogRows('dept').filter(d=>d.active).map(d=>d.name))].sort((a,b)=>a.localeCompare(b,'it'));
 return catalogRows(key).filter(r=>r.active).map(r=>r.name);
}
function productEditLinkControl(key,airtableAvailable){
 const isAirtable=key==='airtableOrderId';
 const clients=new Map(db.clientRecords.filter(c=>c.active!==false).map(c=>[c.id,c]));
 const choices=isAirtable ? (airtableAvailable?airtableOrders.flatMap(order=>{
  const c=clients.get(airtableOrderClientId(order));
  return c?[[order.id,[c.name,order.code||'Ordine '+(order.number??order.id),order.customerOrder].filter(Boolean).join(' · ')]]:[];
 }):[]) : [...clients.values()].flatMap(c=>rentalContracts(c).filter(rentalAssignableContract).map(k=>[
  JSON.stringify({clientId:c.id,contractId:k.id}),
  [c.name,k.number,rentalScheduledContract(k)?'Decorrenza '+lotDate(k.start):'Attivo'].join(' · ')
 ]));
 choices.sort((a,b)=>a[1].localeCompare(b[1],'it'));
 const removeLabel=isAirtable?'Rimuovi il collegamento al CO':'Scorta · senza contratto';
 const hint=isAirtable
  ? (airtableAvailable?'Il CO deve appartenere al cliente del capo.':'Elenco CO non disponibile. Riapri la modifica per ricaricarlo.')
  : 'L’assegnazione riguarda i capi già a noleggio con una dotazione compatibile.';
 return `<select name="${key}" aria-label="${productEditLinks[key]}"><option value="">Seleziona…</option>
  <option value="${productEditRemoveLink}">${removeLabel}</option>${choices.map(([value,label])=>`<option value="${esc(value)}">${esc(label)}</option>`).join('')}</select><small>${hint}</small>`;
}
function productEditControl(key,label,airtableAvailable){
 if(Object.hasOwn(productEditLinks,key))return productEditLinkControl(key,airtableAvailable);
 if(['client','dept','type','size','color'].includes(key))return `<select name="${key}" aria-label="${label}"><option value="">${key==='dept'?'Nessun reparto (svuota)':'Seleziona…'}</option>${productEditOptions(key).map(v=>`<option value="${esc(v)}">${esc(v)}</option>`).join('')}</select>`;
 if(key==='NOTE')return '<textarea name="NOTE" aria-label="Note" maxlength="5000" rows="3"></textarea>';
 return `<input name="${key}" type="${['estimatedBirthDate','personalization'].includes(key)?'date':'text'}" aria-label="${label}" maxlength="150">`;
}
async function productEditDialog(ids,onComplete){
 if(!userCan('products_manage')||productEditBusy)return;
 if(lotBusy())return notify('Attendi le operazioni in corso.');
 productEditContext=Array.isArray(ids)?{onComplete}:null;
 productEditPending=[...new Set(Array.isArray(ids)?ids:labelSelection)];if(!productEditPending.length)return notify('Seleziona almeno un prodotto.');
 productEditBusy=true;
 const canEditCO=!productEditContext&&userCan('airtable_manage');
 const canEditRental=!productEditContext&&userCan('masters_manage');
 const fields=productEditFields.slice(0,2);
 if(canEditCO)fields.push(['airtableOrderId',productEditLinks.airtableOrderId]);
 if(canEditRental)fields.push(['rentalContract',productEditLinks.rentalContract]);
 fields.push(...productEditFields.slice(2).filter(([key])=>key!=='LOTTO'||!productEditContext));
 try{
  const owner=cloudUser?.email;
  await cloudFlush();
  const [snapshot,airtableAvailable]=await Promise.all([
   cloudRequest(),canEditCO?loadAirtableOrders(true).then(()=>true,()=>false):false
  ]);
  if(cloudUser?.email!==owner||!userCan('products_manage'))return;
  cloudAccept(snapshot,false);
 show(`<h2>Modifica ${productEditPending.length} prodotti selezionati</h2><p>La selezione comprende tutte le pagine, anche i prodotti nascosti dai filtri attuali.</p><p><b>Spunta soltanto i campi da modificare.</b> Un campo spuntato e lasciato vuoto cancella quel valore, dove consentito. Gli altri campi restano invariati.</p><form id="productBulkEditForm" onsubmit="confirmProductEdit(event)" style="display:block">${fields.map(([key,label])=>`<div style="margin:14px 0"><label style="display:flex;align-items:center;gap:8px;margin-bottom:6px"><input type="checkbox" name="apply" value="${key}" style="width:auto"> Modifica ${label}</label>${productEditControl(key,label,airtableAvailable)}</div>`).join('')}<p>Per cambiare cliente, verifica anche il reparto. I capi in lotti aperti o collegati a noleggi e ordini non verranno trasferiti. Barcode, RFID e date di creazione restano invariati.</p><p id="productEditStatus" role="status"></p><div class="tools"><button type="submit" class="btn">Rivedi e applica modifiche</button><button type="button" class="btn secondary" onclick="$('#modal').close()">Annulla</button></div></form>`);
 }catch(e){notify(e.message)}finally{productEditBusy=false;updateProductSelection()}
}
function productEditPatch(form){
 const data=new FormData(form),patch={};
 for(const key of data.getAll('apply')){
  const value=String(data.get(key)||'').trim();
  if(Object.hasOwn(productEditLinks,key)){
   if(!value)throw Error('Scegli un valore per '+productEditLinks[key]+'.');
   patch[key]=key==='rentalContract' ? (value===productEditRemoveLink?null:JSON.parse(value))
    : (value===productEditRemoveLink?'':value);
   continue;
  }
  const field=productEditFields.find(([name])=>name===key);
  if(!field)throw Error('Campo non valido.');
  if(['client','type','size','color'].includes(key)&&!value)throw Error('Seleziona un valore per '+field[1]+'.');
  patch[key]=value;
 }
 if(!Object.keys(patch).length)throw Error('Spunta almeno un campo da modificare.');
 return patch;
}
async function confirmProductEdit(e){
 e.preventDefault();if(productEditBusy||!userCan('products_manage'))return;
 let patch;try{patch=productEditPatch(e.target)}catch(error){$('#productEditStatus').textContent=error.message;return}
 const ids=productEditPending.slice();
 const summary=Object.entries(patch).map(([key,value])=>{
  const label=productEditLinks[key];
  if(label)return label+': '+e.target.elements.namedItem(key).selectedOptions[0].textContent;
  return productEditFields.find(([k])=>k===key)[1]+': '+(value||'(svuota)');
 }).join('\n');
 if(!confirm('Applicare queste modifiche a '+ids.length+' prodotti?\n\n'+summary))return;
 productEditBusy=true;lotActionBusy=true;let updated=0,unchanged=0,processed=0,skipped=[],completedIds=[],errorText='';
 const editContext=productEditContext;
 e.target.querySelectorAll('button,input,select,textarea').forEach(el=>el.disabled=true);
 try{await cloudFlush();for(let offset=0;offset<ids.length;offset+=500){$('#productEditStatus').textContent='Salvataggio: '+processed+' di '+ids.length+' prodotti elaborati…';const {data,error}=await appSupabase.rpc('laundry_edit_products',{p_ids:ids.slice(offset,offset+500),p_patch:patch,p_revision:cloudRevision});if(error)throw Error(error.message);if(!Array.isArray(data?.updated_ids)||!Array.isArray(data?.unchanged_ids)||!Array.isArray(data?.skipped))throw Error('Risposta incompleta. Aggiorna i dati per verificare il risultato.');cloudAccept(data,false);for(const id of [...data.updated_ids,...data.unchanged_ids]){completedIds.push(id);if(!editContext)labelSelection.delete(id);}updated+=data.updated_ids.length;unchanged+=data.unchanged_ids.length;skipped.push(...data.skipped);processed+=Math.min(500,ids.length-offset);}}
 catch(error){errorText=/REVISION_CONFLICT/.test(error.message)?'I dati sono cambiati da un’altra postazione. Aggiorna prima di riprovare.':/INVALID_CATALOG_VALUE|INVALID_CLIENT|INVALID_AIRTABLE_ORDER|INVALID_RENTAL_CONTRACT/.test(error.message)?'Una voce anagrafica non è più disponibile. Aggiorna e selezionala nuovamente.':/FORBIDDEN|PERMISSION_DENIED/.test(error.message)?'Non hai il permesso di modificare i prodotti.':error.message;}
 finally{productEditBusy=false;lotActionBusy=false;productEditPending=[];productEditContext=null}
 if(editContext){if(typeof editContext.onComplete==='function')editContext.onComplete(completedIds)}else{render();cloudDecorate()}show(`<h2>Modifica multipla prodotti</h2><p>${updated} aggiornati · ${unchanged} già conformi · ${skipped.length} non modificati.</p>${skipped.length?`<ul style="max-height:260px;overflow:auto">${skipped.map(p=>`<li>${esc(p.id)} · ${esc(p.reason)}</li>`).join('')}</ul>`:''}${errorText?`<p role="alert">Operazione interrotta. ${esc(errorText)} Le modifiche già confermate restano salvate. In caso di errore di rete, aggiorna i dati per verificare l’esito.</p>`:''}<p>I prodotti non modificati rimangono selezionati.</p><button class="btn secondary" onclick="$('#modal').close()">Chiudi</button>`);
}

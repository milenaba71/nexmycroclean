/* A product and its customer/contract link use the same existing atomic product save. */
function productRentalContractRecord(g){let ref=g?.rentalContract,c=ref&&db.clientRecords.find(c=>c.id===ref.clientId);return c?.name===g.client&&rentalContracts(c).find(k=>k.id===ref.contractId)}
function productRentalContractLabel(g){if(g.rental!==true)return '';if(!Object.hasOwn(g,'rentalContract'))return 'Associazione automatica preesistente';return g.rentalContract?productRentalContractRecord(g)?.number||'Contratto non disponibile':'Scorta · senza contratto'}
function rentalProductScope(g){return {client:g?.client||'',rental:g?.rental??null,type:g?.type||'',dept:g?.dept||'',wearer:g?.name||'',size:g?.size||'',color:g?.color||''}}
function rentalUpdateProductContract(g,ref,previous){let before=previous&&Object.hasOwn(previous,'rentalContract')?previous.rentalContract:'legacy',scope=rentalProductScope(g),oldScope=rentalProductScope(previous),changed=JSON.stringify(before)!==JSON.stringify(ref)||JSON.stringify(scope)!==JSON.stringify(oldScope);g.rentalContract=ref;let k=productRentalContractRecord(g);g.raw={...g.raw,'CONTRATTO NOLEGGIO':k?.number||''};if(changed&&(g.rental===true||previous?.rental===true||ref||previous?.rentalContract)){(g.rentalAssignmentEvents??=[]).push({at:new Date().toISOString(),actor:cloudUser.name,actorEmail:cloudUser.email,action:ref?'Prodotto associato alla dotazione del contratto '+(k?.number||ref.contractId):'Associazione al contratto rimossa · '+(g.rental===true?'scorta':'proprietà aggiornata'),before,after:ref,contractNumber:k?.number||'',beforeScope:previous?oldScope:null,scope})}}
function rentalFormProduct(form,id){let f=new FormData(form),old=db.garments.find(g=>g.id===id);return {...old,id:id||'',client:f.get('client')||'',name:f.get('name')||'',dept:f.get('dept')||'',type:f.get('type')||'',size:f.get('size')||'',color:f.get('color')||'',rental:f.get('rental')==='yes',wash:Number(f.get('wash')),max:Number(f.get('max')),raw:{...old?.raw,SCARTO:f.has('SCARTO')?'SI':'NO',SMARRITO:f.has('SMARRITO')?'SI':'NO'}}}
function rentalFormClient(form){return clientByName(form.elements.namedItem('client').value)}
function rentalFormActiveContracts(form){return rentalContracts(rentalFormClient(form)).filter(rentalEffective)}
function rentalScheduledContract(contract){
 return contract.status==='active'&&contract.start>rentalToday()&&(!contract.end||contract.end>=contract.start);
}
function rentalAssignableContract(contract){
 return rentalEffective(contract)||rentalScheduledContract(contract);
}
function rentalPartialLineMatch(g,l){let constraints=[['type',rentalMaster('type',l.typeId,l.typeName)],['dept',l.deptId?rentalMaster('dept',l.deptId,l.deptName):''],['name',l.wearer||''],['size',l.sizeId?rentalMaster('size',l.sizeId,l.sizeName):''],['color',l.colorId?rentalMaster('color',l.colorId,l.colorName):'']];return constraints.every(([key,value])=>!value||!g[key]||g[key]==='Da definire'||rentalNormalize(g[key])===rentalNormalize(value))}
function rentalRefreshProductContracts(form,reset=false){
 const select=form.elements.namedItem('rentalContractId'),c=rentalFormClient(form);
 const g=rentalFormProduct(form,form._rentalOriginalId),old=db.garments.find(g=>g.id===form._rentalOriginalId);
 const active=rentalFormActiveContracts(form),scheduled=rentalContracts(c).filter(rentalScheduledContract);
 const choices=[...active,...scheduled];
 const existing=old?.rentalContract&&old.rentalContract.clientId===c?.id?rentalContract(c,old.rentalContract.contractId):null;
 const inStock=old&&Object.hasOwn(old,'rentalContract')&&!old.rentalContract;
 const legacy=old&&!Object.hasOwn(old,'rentalContract');
 let value=reset?'':select.value;
 if(existing&&!choices.some(k=>k.id===existing.id))choices.push(existing);
 if(!choices.some(k=>k.id===value)&&value!=='__stock__'&&value!=='__legacy__')value='';
 if(!reset&&!select.dataset.initialized){
  if(existing)value=existing.id;
  if(inStock)value='__stock__';
 }
 if(!value&&g.rental){
  // Contracts with future start dates are selectable by the operator.
  const matching=active.filter(k=>(k.lines||[]).some(l=>rentalLineMatch(g,l)));
  if(matching.length===1)value=matching[0].id;
  else if(active.length===1)value=active[0].id;
  else if(!active.length&&!scheduled.length)value=legacy?'__legacy__':'__stock__';
 }
 if(!value&&inStock)value='__stock__';
 select.innerHTML='<option value="">Scegli il contratto di noleggio</option><option value="__stock__">Scorta · senza contratto</option>'
  +(legacy?'<option value="__legacy__">Mantieni associazione automatica preesistente</option>':'')
  +choices.map(k=>`<option value="${esc(k.id)}">${esc(k.number)} · ${esc(c?.name||'Cliente non disponibile')} · ${esc(rentalScheduledContract(k)?'Decorrenza '+lotDate(k.start):rentalStatus(k))}</option>`).join('');
 select.value=value;
 select.dataset.initialized='true';
 select.dispatchEvent(new Event('change'));
 rentalProductPreview(form);
}
function rentalAutofillProduct(form){let c=rentalFormClient(form),k=rentalContract(c,form.elements.namedItem('rentalContractId').value),g=rentalFormProduct(form,form._rentalOriginalId),lines=(k?.lines||[]).filter(l=>rentalPartialLineMatch(g,l));if(lines.length!==1)return;let l=lines[0],values={type:rentalMaster('type',l.typeId,l.typeName),dept:l.deptId?rentalMaster('dept',l.deptId,l.deptName):'',name:l.wearer||'',size:l.sizeId?rentalMaster('size',l.sizeId,l.sizeName):'',color:l.colorId?rentalMaster('color',l.colorId,l.colorName):''};for(let [key,value] of Object.entries(values)){let el=form.elements.namedItem(key);if(!value||el.value&&el.value!=='Da definire')continue;el.value=value;el.dispatchEvent(new Event('change',{bubbles:true}))}}
function rentalProductPreview(form){
 const box=form.querySelector('#productRentalPreview');
 if(!box)return;
 const g=rentalFormProduct(form,form._rentalOriginalId),c=rentalFormClient(form);
 const value=form.elements.namedItem('rentalContractId').value,k=rentalContract(c,value);
 let text;
 if(!c)text='Scegli prima il cliente / azienda.';
 else if(!g.rental)text='Scegli un contratto per impostare automaticamente “Mycroclean · Noleggio”.';
 else if(value==='__stock__')text='Prodotto a noleggio in scorta: non associato alle quantità previste di un contratto.';
 else if(value==='__legacy__')text='Mantiene il conteggio preesistente in base a cliente, tipo e ambito della dotazione. Puoi scegliere un contratto per rendere esplicito il collegamento.';
 else if(!k)text=rentalContracts(c).some(rentalAssignableContract)?'Scegli un contratto del cliente oppure “Scorta · senza contratto”.':'Il cliente non ha contratti attivi o programmati. Configura prima contratto e dotazione in Noleggi e dotazioni, oppure salva il prodotto in scorta.';
 else if(!rentalAssignableContract(k))text='Contratto '+k.number+' · '+rentalStatus(k)+'. Il collegamento storico viene conservato; non contribuisce alle dotazioni attive.';
 else {
  const lines=(k.lines||[]).filter(l=>rentalLineMatch(g,l));
  if(lines.length===1){
   const l=lines[0],t=rentalLineTotals(c,l),old=t.products.find(p=>p.id===g.id);
   const assigned=t.assigned-(old&&rentalUsable(old)?1:0)+(rentalUsable(g)?1:0);
   const timing=rentalScheduledContract(k)?' Nei riepiloghi attivi dal '+lotDate(k.start)+'.':'';
   text='Associazione automatica: '+rentalScopeLabel(l)+'. Dopo il salvataggio: '+assigned+' assegnati utilizzabili / '+t.expected+' previsti · '+Math.max(t.expected-assigned,0)+' mancanti'+(assigned>t.expected?' · '+(assigned-t.expected)+' in eccedenza':'')+'.'+timing+(!rentalUsable(g)?' Questo prodotto è escluso dagli utilizzabili perché mancante, reso o scarto.':'');
  }else text=lines.length?'Più dotazioni compatibili: controlla le previsioni del contratto.':'Completa tipo, reparto, utilizzatore, taglia e colore secondo una dotazione prevista del contratto. Se non è ancora prevista, configurala in Noleggi e dotazioni.';
 }
 box.textContent=text;
}
function prepareProductRental(g,form,id){
 const select=form.elements.namedItem('rentalContractId');
 if(!select)return;
 const value=select.value,c=clientByName(g.client),previous=id?db.garments.find(g=>g.id===id):null;
 if(g.rental!==true){rentalUpdateProductContract(g,null,previous);return}
 if(value==='__legacy__'&&previous&&!Object.hasOwn(previous,'rentalContract'))return;
 if(value==='__stock__'||!value&&!rentalContracts(c).some(rentalAssignableContract)){rentalUpdateProductContract(g,null,previous);return}
 const k=rentalContract(c,value);
 if(!k)throw Error('Scegli un contratto di noleggio del cliente oppure “Scorta · senza contratto”.');
 if(form._rentalContractVersions?.[c.id+'|'+k.id]!==JSON.stringify(k))throw Error('Il contratto è cambiato. Riapri la scheda prodotto prima di salvarla.');
 if(!rentalAssignableContract(k)){
  if(previous?.rentalContract?.clientId!==c.id||previous?.rentalContract?.contractId!==k.id||JSON.stringify(rentalProductScope(g))!==JSON.stringify(rentalProductScope(previous)))throw Error('Per una nuova assegnazione scegli un contratto attivo o programmato, oppure salva il prodotto in scorta.');
 }else if((k.lines||[]).filter(l=>rentalLineMatch(g,l)).length!==1)throw Error('Il prodotto non corrisponde a una sola dotazione prevista del contratto. Controlla tipo, reparto, utilizzatore, taglia e colore oppure configura la dotazione.');
 rentalUpdateProductContract(g,{clientId:c.id,contractId:k.id},previous);
}
let rentalProductCardRequest=0;
const productCardBeforeRentalLink=productCard;productCard=async function(id){let request=++rentalProductCardRequest;await productCardBeforeRentalLink(id);if(request!==rentalProductCardRequest)return;let form=$('#productForm');if(!form||!$('#modal').open)return;form._rentalOriginalId=id;form._rentalContractVersions=Object.fromEntries(db.clientRecords.flatMap(c=>rentalContracts(c).map(k=>[c.id+'|'+k.id,JSON.stringify(k)])));let label=document.createElement('label');label.className='wide';label.innerHTML='Contratto di noleggio<select name="rentalContractId" '+(rentalAdmin()?'':'disabled')+'></select>';form.elements.namedItem('rental').parentNode.after(label);let box=document.createElement('p');box.id='productRentalPreview';box.className='wide notice';box.setAttribute('aria-live','polite');label.after(box);form._rentalUpdating=true;rentalRefreshProductContracts(form);form._rentalUpdating=false;let select=label.querySelector('select');select.addEventListener('change',()=>{if(form._rentalUpdating)return;form._rentalUpdating=true;if(rentalContract(rentalFormClient(form),select.value)){let ownership=form.elements.namedItem('rental');ownership.value='yes';ownership.dispatchEvent(new Event('change'));rentalAutofillProduct(form)}form._rentalUpdating=false;rentalProductPreview(form)});for(let field of ['client','rental'])form.elements.namedItem(field).addEventListener('change',()=>{if(form._rentalUpdating)return;form._rentalUpdating=true;if(field==='rental'&&form.elements.namedItem('rental').value!=='yes')select.value='__stock__';rentalRefreshProductContracts(form,field==='client');form._rentalUpdating=false});for(let field of ['name','dept','type','size','color','wash','max','SCARTO']){let el=form.querySelector(`[name="${field}"]:not([type="hidden"])`);el?.addEventListener('input',()=>rentalProductPreview(form));el?.addEventListener('change',()=>rentalProductPreview(form))}let events=db.garments.find(g=>g.id===id)?.rentalAssignmentEvents||[];if(events.length){let details=document.createElement('details');details.className='wide';details.innerHTML='<summary>Storico assegnazioni a contratto · '+events.length+'</summary><div style="max-height:200px;overflow:auto">'+events.slice().reverse().map(e=>`<div class="bottom"><b>${esc(e.action)}</b><br>${esc(new Date(e.at).toLocaleString('it-IT',{timeZone:'Europe/Rome'}))} · ${esc(e.actor)} · ${esc(e.actorEmail)}<br>${esc([e.scope?.client,e.scope?.type,e.scope?.wearer,e.scope?.dept,e.scope?.size,e.scope?.color].filter(Boolean).join(' · '))}</div>`).join('')+'</div>';form.appendChild(details)}};
const garmentTableBeforeRentalLink=garmentTable;garmentTable=function(){garmentTableBeforeRentalLink();let rows=filteredGarments().slice(garmentPage*officePageSize('products'),(garmentPage+1)*officePageSize('products'));document.querySelectorAll('#garmentTable tbody tr').forEach((tr,i)=>{let g=rows[i];if(g?.rental===true&&g.rentalContract&&tr.cells[6]){let text=document.createElement('small');text.style='display:block;color:#546c9d;margin-top:4px';text.textContent='Contratto '+productRentalContractLabel(g);tr.cells[6].appendChild(text)}})};
const mappedBeforeRentalLink=mapped;mapped=function(row){let g=mappedBeforeRentalLink(row),old=db?.garments?.find(p=>p.id===g.id);if(old){for(let key of ['rentalContract','rentalAssignmentEvents'])if(Object.hasOwn(old,key))g[key]=clone(old[key]);if(g.rental===true&&g.rentalContract)g.raw['CONTRATTO NOLEGGIO']=productRentalContractRecord(g)?.number||''}return g};
const labelRowBeforeRentalLink=labelRow;labelRow=function(g){let row=labelRowBeforeRentalLink(g);if(Object.hasOwn(g,'rentalContract'))row['CONTRATTO NOLEGGIO']=productRentalContractRecord(g)?.number||'';return row};
if(window.XLSX?.utils){let jsonToSheet=XLSX.utils.json_to_sheet;XLSX.utils.json_to_sheet=function(rows,...args){return jsonToSheet.call(this,rows.map(row=>{let g=row.CODICE!=null?db.garments.find(p=>p.id===resolveBarcode(row.CODICE)):null;return g&&Object.hasOwn(g,'rentalContract')?{...row,'CONTRATTO NOLEGGIO':productRentalContractRecord(g)?.number||''}:row}),...args)}}
if(cloudUser)render();

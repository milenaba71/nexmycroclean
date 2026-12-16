/* A tag can move from a retired item to a new one. Always address the lot row by internal ID. */
window.ReplacementDispatch=(()=>{
 const text=v=>esc(String(v??''));
 function status(r){
  if(r.deliveryReceipt)return 'Consegnato';
  if(r.state==='Dismesso')return 'Dismesso';
  if(r.state==='Uscito')return 'Uscito · consegna da confermare';
  if(r.held)return 'Trattenuto';
  if(!r.foldedAt)return 'Da piegare';
  return 'Piegato · in attesa di uscita';
 }
 function receiptText(r){
  const d=r.deliveryReceipt;
  return d?[new Date(d.at).toLocaleString('it-IT',{timeZone:'Europe/Rome'}),d.actor,d.reference].join(' · '):'';
 }
 function report(lot){
  const rows=lot.rows.filter(r=>r.substituteFor);
  if(!rows.length)return '';
  return '<section class="panel"><div class="panelhead"><h2>Consegna capi sostitutivi</h2></div>'+rows.map(r=>
   `<p style="padding:10px;overflow-wrap:anywhere"><b>Tag ${text(r.substituteTag)}</b> · ${text(status(r))} ${text(receiptText(r))}<br><small>Lotto di origine ${text(lotno({id:r.substituteLot}))} · ID precedente ${text(r.substituteFor)} · ID sostitutivo ${text(r.code)}</small></p>`).join('')+'</section>';
 }
 function card(lot,r){
  const product=db.garments.find(g=>g.id===r.code);
  const title=[r.substituteTag,product?.type,product?.size,product?.name].filter(Boolean).join(' · ');
  return `<section class="notice" style="overflow-wrap:anywhere;margin:10px 0">
   <strong>Sostitutivo · ${text(title)}</strong><p>${text(lotno(lot))} · ${text(lot.client)} · <b>${text(status(r))}</b></p>
   ${r.deliveryReceipt?'<p>'+text(receiptText(r))+'</p>':''}
   ${!lot.archived&&userCan('lots_work')&&r.state==='Uscito'&&!r.deliveryReceipt?`<button type="button" class="btn" onclick="ReplacementDispatch.confirmDelivery(${Number(lot.id)},${assetArg(r.code)})">Conferma consegna al cliente</button>`:''}</section>`;
 }
 function summary(lot){
  let html=lot.rows.filter(r=>r.substituteFor).map(r=>card(lot,r)).join('');
  for(const old of lot.rows.filter(r=>r.replacedBy&&!lot.rows.some(n=>n.code===r.replacedBy))){
   const other=db.lots.find(l=>l.rows.some(n=>n.code===old.replacedBy&&n.substituteLot===lot.id));
   if(other)html+=card(other,other.rows.find(n=>n.code===old.replacedBy));
  }
  return html;
 }
 function list(){
  if(lotBusy())return notify('Attendi la registrazione in corso.');
  const items=db.lots.filter(l=>!l.archived).flatMap(l=>l.rows.filter(r=>r.substituteFor).map(r=>({l,r})));
  items.sort((a,b)=>Number(!!a.r.deliveryReceipt)-Number(!!b.r.deliveryReceipt)||b.l.id-a.l.id);
  show('<h2>Consegne sostitutivi</h2><p>Conferma la consegna solo dopo il passaggio al cliente. La scansione di uscita è separata.</p><label>Cerca lotto, cliente o tag<input id="subSearch" type="search"></label><div id="subResults"></div><button type="button" class="btn secondary" onclick="this.closest(\'dialog\').close()">Chiudi</button>');
  const input=$('#subSearch');
  input.oninput=()=>{
   const q=input.value.trim().toLowerCase();
   $('#subResults').innerHTML=items.filter(({l,r})=>[lotno(l),l.client,r.substituteTag,r.deliveryReceipt?.reference].join(' ').toLowerCase().includes(q)).map(({l,r})=>card(l,r)).join('')||'<p>Nessun sostitutivo trovato.</p>';
  };
  input.oninput();
 }
 function confirmDelivery(id,code){
  const l=db.lots.find(l=>l.id===id),r=l?.rows.find(r=>r.code===code);
  if(!userCan('lots_work')||!r?.substituteFor||r.state!=='Uscito'||l.archived||r.deliveryReceipt||lotBusy())return notify('Aggiorna il lotto e controlla lo stato del sostitutivo.');
  const revision=cloudRevision;
  show(`<h2>Consegna al cliente</h2><p>${text(l.client)} · ${text(lotno(l))} · Tag ${text(r.substituteTag)}</p>
   <form id="subDelivery"><label class="wide">Destinatario o riferimento DDT<input name="reference" minlength="2" maxlength="160" required></label>
   <label class="wide"><input type="checkbox" required> Confermo che il capo sostitutivo è stato consegnato al cliente.</label>
   <p role="alert" class="wide"></p><div class="tools wide"><button class="btn" type="submit">Registra consegna</button><button type="button" class="btn secondary" onclick="this.closest('dialog').close()">Annulla</button></div></form>`);
  const form=$('#subDelivery');
  form.onsubmit=async e=>{
   e.preventDefault();
   const btn=form.querySelector('[type=submit]'),ref=form.elements.reference.value.trim(),msg=form.querySelector('[role=alert]');
   if(btn.disabled||!userCan('lots_work'))return;
   if(ref.length<2){msg.textContent='Indica il destinatario o il DDT.';return}
   btn.disabled=true;
   let saved=false;
   try{
    await cloudFlush();
    if(!form.isConnected||!form.closest('dialog').open)return;
    const {error}=await appSupabase.rpc('laundry_confirm_replacement_delivery',{p_lot:id,p_product:code,p_reference:ref,p_revision:revision});
    if(error)throw Error(error.message);
    saved=true;
    cloudAccept(await cloudRequest(),false);
    if(form.isConnected)form.closest('dialog').close();
    render();notify('Consegna del sostitutivo registrata.');
   }catch(err){
    msg.textContent=saved?'Consegna registrata. Aggiorna i dati.':/REVISION_CONFLICT/.test(err.message)?'I dati sono cambiati. Aggiorna e verifica la consegna.':'Impossibile confermare la consegna. Verifica lo stato del capo e i permessi.';
    if(!saved)btn.disabled=false;
   }
  };
 }
 return {status,report,summary,list,confirmDelivery};
})();

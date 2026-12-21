/* Authenticated, server-backed consultation. Editors use the same permission and form as the office. */
(function(){
 'use strict';
 const P=window.ProductConsult={};
 const text=value=>esc(String(value??''));
 const value=v=>v===undefined||v===null||v===''?'—':String(v);
 const owner=()=>cloudUser?.email;
 const button=(label,action)=>`<button type="button" class="btn secondary" data-consult-${action}>${label}</button>`;
 async function read(params,identity){
  if(!identity||owner()!==identity)throw Error('Accedi di nuovo per consultare i prodotti.');
  try{return await productsRead(params)}catch(error){
   if(!/REVISION_CONFLICT|dati sono cambiati/i.test(error.message))throw error;
   if(owner()!==identity)throw error;
   await cloudFlush();
   const snapshot=await cloudRequest();
   if(owner()!==identity)throw error;
   cloudAccept(snapshot,false);
   return productsRead(params);
  }
 }
 P.mount=function(root){
  const identity=owner();if(!root||!identity)return;
  const names=[...new Set((db.clientRecords||[]).map(c=>c.name).filter(Boolean))].sort((a,b)=>a.localeCompare(b,'it'));
  const manage=userCan('products_manage'),transfer=manage&&userCan('lots_work');
  root.innerHTML=`<p class="product-consult-notice">Consulta le schede e lo storico degli indumenti. ${manage?'Seleziona Modifica per aggiornare un prodotto.':'Questa vista è in sola lettura.'}</p>
   <div class="product-consult-filters"><label>Cerca prodotto<input type="search" data-consult-search placeholder="Codice, tag, utilizzatore, tipo o reparto…" autocomplete="off"></label>
   <label>Cliente<select data-consult-client data-native-select><option value="">Tutti i clienti</option>${names.map(n=>`<option value="${text(n)}">${text(n)}</option>`).join('')}</select></label>${button('Aggiorna elenco','refresh')}${manage?button('Aggiungi prodotto','new'):''}${transfer?button('Trasferisci cliente in massa','transfer'):''}</div>
   ${transfer?'<p id="productTransferProgress" role="status" hidden></p>':''}
   <p data-consult-status role="status" aria-live="polite"></p><div data-consult-results></div>
   <div class="product-consult-pager">${button('Precedenti','previous')}<span data-consult-page></span>${button('Successivi','next')}</div>`;
  let pageIndex=0,request=0,timer,total=0;
  const search=root.querySelector('[data-consult-search]'),client=root.querySelector('[data-consult-client]');
  const results=root.querySelector('[data-consult-results]'),status=root.querySelector('[data-consult-status]');
  const previous=root.querySelector('[data-consult-previous]'),next=root.querySelector('[data-consult-next]');
  const valid=token=>root.isConnected&&owner()===identity&&request===token;
  function schedule(delay=0){
   clearTimeout(timer);const token=++request;
   results.replaceChildren();results.setAttribute('aria-busy','true');status.textContent='Ricerca in corso…';
   previous.disabled=true;next.disabled=true;
   timer=setTimeout(()=>load(token),delay);
  }
  async function load(token){
   if(!valid(token))return;
   const params={query:search.value.trim(),limit:50,offset:pageIndex*50};if(client.value)params.client=client.value;
   try{
    const response=await read(params,identity);if(!valid(token))return;
    total=Number(response.total)||0;
    const last=Math.max(0,Math.ceil(total/50)-1);
    if(pageIndex>last){pageIndex=last;return schedule()}
    const rows=response.rows||[];
    status.textContent=total+' prodotti trovati · '+rows.length+' visualizzati';
    root.querySelector('[data-consult-page]').textContent='Pagina '+(pageIndex+1)+' di '+(last+1);
    previous.disabled=pageIndex===0;next.disabled=pageIndex>=last;
    results.innerHTML=rows.length?`<div class="product-consult-table"><table><thead><tr><th>Codice / tag</th><th>Utilizzatore</th><th>Cliente / reparto</th><th>Tipo / taglia</th><th>Lavaggi</th><th></th></tr></thead><tbody>${rows.map(g=>`<tr><td data-label="Codice / tag"><button type="button" class="link" data-consult-open="${text(g.id)}">${text(productBarcode(g))}</button></td><td data-label="Utilizzatore">${text(value(g.name))}</td><td data-label="Cliente / reparto">${text(value(g.client))}<small>${text(value(g.dept))}</small></td><td data-label="Tipo / taglia">${text(value(g.type))}<small>${text(value(g.size))}</small></td><td data-label="Lavaggi">${text(value(g.wash))} / ${text(value(g.max))}${yes(g.raw?.SCARTO)?'<strong class="product-consult-discard">SCARTO</strong>':''}</td><td><button type="button" class="btn secondary" data-consult-open="${text(g.id)}">Consulta scheda</button>${manage?` <button type="button" class="btn" data-consult-edit="${text(g.id)}">Modifica</button>`:''}</td></tr>`).join('')}</tbody></table></div>`:'<p class="empty">Nessun prodotto trovato. Prova un altro codice o cambia i filtri.</p>';
   }catch(error){
    if(!valid(token))return;
    status.textContent='Consultazione non riuscita.';
    results.innerHTML=`<p role="alert">${text(error.message)}</p>${button('Riprova','retry')}`;
   }finally{if(valid(token))results.removeAttribute('aria-busy')}
  }
  search.addEventListener('input',()=>{pageIndex=0;schedule(250)});
  search.addEventListener('keydown',event=>{if(event.key==='Enter'){event.preventDefault();pageIndex=0;schedule()}});
  client.addEventListener('change',()=>{pageIndex=0;schedule()});
  root.addEventListener('product-transfer',()=>schedule());
  root.addEventListener('click',event=>{
   if(event.target.closest('[data-consult-transfer]')&&owner()===identity)return window.EntryBarcodeBatch.openProductTransfer();
   const edit=event.target.closest('[data-consult-edit],[data-consult-new]');
   if(edit){
    if(owner()!==identity||!userCan('products_manage'))return notify('Permesso di gestione prodotti necessario.');
    const revision=cloudRevision;
    const modal=document.querySelector('#modal');
    edit.disabled=true;
    Promise.resolve(productCard(edit.dataset.consultEdit||null)).then(()=>{
     if(modal.open&&modal.querySelector('#productForm'))modal.addEventListener('close',()=>{
      if(root.isConnected&&owner()===identity&&cloudRevision!==revision)schedule();
     },{once:true});
    }).catch(e=>notify(e.message)).finally(()=>{edit.disabled=false});
    return;
   }
   const open=event.target.closest('[data-consult-open]');
   if(open){
    const revision=cloudRevision;
    void P.open(open.dataset.consultOpen);
    document.querySelector('#modal').addEventListener('close',()=>{
     if(root.isConnected&&owner()===identity&&cloudRevision!==revision)schedule();
    },{once:true});
    return;
   }
   if(event.target.closest('[data-consult-previous]')){pageIndex=Math.max(0,pageIndex-1);schedule()}
   if(event.target.closest('[data-consult-next]')){pageIndex++;schedule()}
   if(event.target.closest('[data-consult-refresh],[data-consult-retry]'))schedule();
  });
  schedule();
 };
 P.open=async function(id,{showStock=false}={}){
  const identity=owner();if(!identity)return;
  show(`<section data-consult-detail class="product-consult"><h2>Scheda prodotto</h2><p role="status">Caricamento…</p>${button('Chiudi','close')}</section>`);
  const host=document.querySelector('[data-consult-detail]'),modal=host.closest('dialog');
  modal.style.maxWidth='1000px';
  host.addEventListener('click',event=>{if(event.target.closest('[data-consult-modify]')&&owner()===identity&&userCan('products_manage'))return productCard(id);if(event.target.closest('[data-consult-close]'))modal.close();if(event.target.closest('[data-consult-retry]'))void P.open(id,{showStock})});
  const valid=()=>host.isConnected&&modal.open&&owner()===identity;
  try{
   const response=await read({ids:[id],limit:1},identity);if(!valid())return;
   const g=response.rows?.find(row=>row.id===id);if(!g)throw Error('Prodotto non trovato. Aggiorna l’elenco.');
   const raw=g.raw||{},fields=[['Codice / tag',productBarcode(g)],['Utilizzatore',g.name],['Cliente',g.client],['Reparto',g.dept],['Tipo',g.type],['Taglia',g.size],['Colore',g.color],['Proprietà',ownership(g)],['Lavaggi',value(g.wash)+' / '+value(g.max)],['Armadio',raw.ARMADIO],['Posizione',raw.POSIZIONE],['Matricola',raw.MATRICOLA],['Scarto',yes(raw.SCARTO)?'Sì':'No'],['Data di creazione',raw['DATA DI CREAZIONE']||raw.DATA],['Data di personalizzazione',raw['DATA DI PERSONALIZZAZIONE']]];
   host.innerHTML=`<h2>Scheda prodotto · ${text(productBarcode(g))}</h2><p class="product-consult-notice">Sola lettura</p>${userCan('products_manage')?button('Modifica prodotto','modify'):''}
    ${showStock?`<h3>Stato scorta</h3><p><strong>${text(assetStockStatus(g))}</strong></p><p>Per modificare la scorta serve il permesso di modifica delle schede prodotto.</p>`:''}
    <dl class="product-consult-fields">${fields.map(([label,v])=>`<div><dt>${text(label)}</dt><dd>${text(value(v))}</dd></div>`).join('')}</dl>
    <h3>Note</h3><p class="product-consult-notes">${text(raw.NOTE||'Nessuna nota.')}</p>
    <details><summary>Altri dati della scheda</summary><dl class="product-consult-fields">${Object.entries(raw).map(([k,v])=>`<div><dt>${text(k)}</dt><dd>${text(value(v))}</dd></div>`).join('')}</dl></details>
    <h3>Storico prodotto</h3><div class="product-consult-history">${ProductHistory.render(g.history)}</div>${button('Chiudi','close')}`;
  }catch(error){if(valid())host.innerHTML=`<h2>Scheda prodotto</h2><p role="alert">${text(error.message)}</p>${button('Riprova','retry')}${button('Chiudi','close')}`}
 };
 // Product links in every phase use the same read-only detail for users without edit rights.
 const editable=productCard;
 productCard=function(id){
  if(!cloudUser)return;
  if(!userCan('products_manage'))return id?P.open(id):notify('Non hai il permesso di creare prodotti.');
  return editable.apply(this,arguments);
 };
})();

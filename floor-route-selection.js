/* Select existing entry garments without changing the route for future scans. */
(()=>{
 const F=window.floor;
 let lotId=null,selection=new Set(),saving=false;
 const enabled=()=>F.active&&F.screen==='lot'&&F.phase==='entry'&&current&&!current.archived&&userCan('lots_work');
 function eligible(row){
  const batch=(washState?.batches||[]).find(b=>b.id===row.washBatchId);
  return row.state==='Entrato'&&!row.washed&&!row.completed&&!row.foldedAt&&
   (!batch||!batch.started_at&&!batch.archived_at&&!batch.load_group_id&&['gathering','ready'].includes(batch.state));
 }
 function candidates(){
  const q=(F.productQuery||'').trim().toLocaleLowerCase('it'),products=new Map(db.garments.map(g=>[g.id,g]));
  return (current?.rows||[]).filter(r=>{
   const g=products.get(r.code);
   return eligible(r)&&F.matchesProductStatus(r)&&[r.code,productBarcode(g),g?.name,g?.type,g?.size,g?.dept,r.notes].join(' ').toLocaleLowerCase('it').includes(q);
  });
 }
 function sync(){
  if(lotId!==current?.id){lotId=current?.id;selection.clear()}
  const allowed=new Set(enabled()?candidates().map(r=>r.code):[]);
  for(const code of selection)if(!allowed.has(code))selection.delete(code);
 }
 function count(){
  const n=selection.size,button=$('#floorRouteChange');
  if(button)button.disabled=!n||saving||washBusy;
  if($('#floorRouteCount'))$('#floorRouteCount').textContent=n+' capi selezionati';
 }
 function decorate(){
  sync();$('#floorRouteTools')?.remove();
  if(!enabled()||!$('#floorProductCards'))return;
  const bar=document.createElement('div');bar.id='floorRouteTools';bar.className='tools';
  bar.innerHTML='<button type="button" class="floor-button secondary" id="floorRouteAll">Seleziona tutti i risultati</button><button type="button" class="floor-button secondary" id="floorRouteClear">Deseleziona tutto</button><button type="button" class="floor-button primary" id="floorRouteChange">Cambia percorso selezionati</button><span id="floorRouteCount" role="status"></span><p style="width:100%">Seleziona i capi ancora in entrata. I capi già avviati non possono cambiare percorso.</p>';
  $('#floorProductCards').before(bar);
  $('#floorRouteAll').onclick=()=>{candidates().forEach(r=>selection.add(r.code));F.drawProducts()};
  $('#floorRouteClear').onclick=()=>{selection.clear();F.drawProducts()};
  $('#floorRouteChange').onclick=open;
  const products=new Map(db.garments.map(g=>[g.id,g])),rows=new Map(current.rows.map(r=>[r.code,r]));
  for(const tr of document.querySelectorAll('#floorProductCards [data-floor-product-code]')){
   const code=tr.dataset.floorProductCode,row=rows.get(code);
   const label=document.createElement('label');label.style.cssText='display:flex;align-items:center;gap:8px;margin-bottom:10px';
   const input=document.createElement('input');input.type='checkbox';input.dataset.floorRoutePick=code;
   input.setAttribute('aria-label','Seleziona '+(productBarcode(products.get(code))||code));
   input.checked=selection.has(code);input.disabled=!row||!eligible(row)||saving;
   if(input.disabled)label.title='Percorso non modificabile: lavorazione già avviata o carrello non disponibile';
   input.onchange=()=>{if(input.checked)selection.add(code);else selection.delete(code);count()};
   label.append(input,document.createTextNode('Seleziona'));tr.firstElementChild.prepend(label);
  }
  count();
 }
 function open(){
  sync();if(!enabled()||!selection.size||saving||!lotMutationAllowed()||washBusy)return;
  const id=current.id,codes=[...selection],options=washOptions(),plain=ensureProcessing().filter(p=>p.active&&!p.wash);
  show('<h2>Cambia percorso di lavaggio</h2><p>'+codes.length+' capi selezionati · '+esc(lotno(current))+'</p><form id="floorRouteForm"><label class="wide">Nuovo programma e macchina<select id="floorRouteChoice" data-native-select required><option value="">Scegli il nuovo percorso…</option>'+options.map(o=>'<option value="'+esc(o.key)+'">'+esc(o.t.name)+' · '+esc(o.m.name)+'</option>').join('')+plain.map(p=>'<option value="plain:'+esc(p.id)+'">'+esc(p.name)+' · Senza macchina</option>').join('')+'</select></label><p class="wide">Il nuovo percorso verrà applicato soltanto ai capi selezionati.</p><div class="wide"><button class="btn" type="submit">Salva percorso</button> <button class="btn secondary" type="button" id="floorRouteCancel">Annulla</button></div><p class="wide" id="floorRouteError" role="alert"></p></form>');
  const form=$('#floorRouteForm'),dialog=$('#modal');
  $('#floorRouteCancel').onclick=()=>dialog.close();
  form.onsubmit=async event=>{
   event.preventDefault();if(saving)return;
   if(!enabled()||current.id!==id){$('#floorRouteError').textContent='Lotto cambiato. Chiudi e ripeti la selezione.';return}
   const choice=$('#floorRouteChoice').value;if(!choice)return;
   $('#floorRouteError').textContent='';
   saving=true;form.querySelectorAll('button,select').forEach(el=>el.disabled=true);
   try{
    const ok=await washUpdateSelectedRoute(codes,choice,id,message=>{if(form.isConnected)$('#floorRouteError').textContent=message});
    if(ok){selection.clear();if(form.isConnected)dialog.close()}
   }finally{
    saving=false;form.querySelectorAll('button,select').forEach(el=>el.disabled=false);
    if(F.active&&F.screen==='lot')F.drawProducts();
   }
  };
 }
 const draw=F.drawProducts;
 F.drawProducts=function(...args){const result=draw.apply(this,args);decorate();return result};
})();

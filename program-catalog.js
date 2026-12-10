/* Fetch the catalog at the explicit user action, never replace an open selection. */
let programCatalogLoading=false;
async function openFreshProgramDialog(render,kind,id){
 if(programCatalogLoading||washBusy||dryBusy||lotBusy())return notify('Attendi l’operazione in corso.');
 programCatalogLoading=true;
 show('<h2>Programmi e macchine</h2><p id="programCatalogLoading" role="status">Aggiornamento dell’elenco programmi…</p><button class="btn secondary" onclick="$(\'#modal\').close()">Annulla</button>');
 const marker=$('#programCatalogLoading'),modal=$('#modal');
 const active=()=>modal.open&&marker.isConnected&&$('#programCatalogLoading')===marker;
 try{
  await cloudFlush();
  if(!active())return;
  if(kind==='dryer')await dryRpc('read');else await washRpc('read',{lotId:current?.id});
  if(!active())return;
  cloudAccept(await cloudRequest(),false);
  if(!active())return;
  modal.close();
  render(id);
 }catch(e){
  if(!active())return;
  marker.textContent='Impossibile aggiornare i programmi: '+washMessage(e);
  const retry=document.createElement('button');retry.type='button';retry.className='btn';retry.textContent='Riprova';
  retry.onclick=()=>openFreshProgramDialog(render,kind,id);marker.after(retry);
 }finally{programCatalogLoading=false}
}
const changeProgramBeforeCatalog=washChangeProgramDialog;
washChangeProgramDialog=id=>openFreshProgramDialog(changeProgramBeforeCatalog,'wash',id);
const startWashBeforeCatalog=washStartDialog;
washStartDialog=id=>openFreshProgramDialog(batchId=>{
 const batch=washState?.batches.find(b=>b.id===batchId);
 if(!batch||batch.archived_at||!['gathering','ready','blocked'].includes(batch.state))return notify('Il carrello non è più da avviare. Aggiorna la schermata.');
 return startWashBeforeCatalog(batchId);
},'wash',id);
const startDryBeforeCatalog=dryStartDialog;
dryStartDialog=id=>openFreshProgramDialog(batchId=>{
 const cart=dryState?.carts.find(c=>c.batchId===batchId);
 if(!cart||cart.cycle&&!['blocked'].includes(cart.cycle.state))return notify('Il carrello non è più da avviare in asciugatura. Aggiorna la schermata.');
 return startDryBeforeCatalog(batchId);
},'dryer',id);

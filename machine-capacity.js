/* Capacities are configured by garment type; no garment weight is inferred. */
(function(root){
 const positive=v=>Number.isInteger(Number(v))&&Number(v)>0?Number(v):0;
 const profiles=m=>Array.isArray(m?.productCapacities)?m.productCapacities:[];
 function forTypes(m,types=[]){const base=positive(m?.capacity);return types.length?Math.min(...types.map(t=>positive(profiles(m).find(p=>p.typeId===t.id)?.capacity)||base)):base}
 function forBatches(m,batches){return forTypes(m,(batches||[]).flatMap(b=>b.productTypes||[]))}
 function summary(m){const rows=typeof catalogRows==='function'?catalogRows('type'):[];return [String(m.capacity||'Da definire')+' capi standard',...profiles(m).map(p=>(rows.find(t=>t.id===p.typeId)?.name||'Tipo non disponibile')+': '+p.capacity)].join(' · ')}
 function row(profile={}){
  const types=catalogRows('type').filter(t=>t.active!==false||t.id===profile.typeId);
  return `<div data-machine-capacity-row style="display:flex;gap:12px;align-items:end;flex-wrap:wrap;margin:12px 0"><label style="flex:2;min-width:180px">Tipo prodotto<select data-capacity-type required><option value="">Scegli il tipo…</option>${types.map(t=>`<option value="${esc(t.id)}" ${t.id===profile.typeId?'selected':''}>${esc(t.name)}</option>`).join('')}</select></label><label style="flex:1;min-width:130px">Massimo capi<input data-capacity-value type="number" min="1" max="100000" step="1" required value="${esc(profile.capacity||'')}"></label><button class="btn secondary" type="button" onclick="this.closest('[data-machine-capacity-row]').remove()">Rimuovi</button></div>`;
 }
 function fields(m){return `<fieldset class="wide"><legend>Capacità per tipo di prodotto</legend><p>Seleziona il tipo e imposta quanti capi può contenere questa macchina, tenendo conto del peso. I tipi senza un limite specifico usano la capacità standard. Nei carrelli misti vale il limite più basso tra i tipi presenti.</p><div id="machineCapacityRows">${profiles(m).map(row).join('')}</div><button type="button" class="btn secondary" onclick="MachineCapacity.addRow()">+ Aggiungi tipo prodotto</button></fieldset>`}
 function collect(form){const seen=new Set();return [...form.querySelectorAll('[data-machine-capacity-row]')].map(row=>{const typeId=row.querySelector('[data-capacity-type]').value,capacity=positive(row.querySelector('[data-capacity-value]').value);if(!typeId||!catalogRows('type').some(t=>t.id===typeId))throw Error('Seleziona un tipo prodotto presente in anagrafica.');if(seen.has(typeId))throw Error('Ogni tipo prodotto deve avere un solo limite.');if(!capacity||capacity>100000)throw Error('Inserisci un numero intero di capi maggiore di zero.');seen.add(typeId);return {typeId,capacity}})}
 root.MachineCapacity={forTypes,forBatches,summary,fields,collect,addRow:()=>document.querySelector('#machineCapacityRows').insertAdjacentHTML('beforeend',row())};
 if(typeof module!=='undefined')module.exports=root.MachineCapacity;
})(globalThis);

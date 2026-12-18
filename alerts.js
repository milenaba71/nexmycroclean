let scanningBatch=false;
function productWarnings(g,allowDiscard=false){
 const raw=g.raw||{},warnings=[];
 if(yes(raw.ALLERGICO))warnings.push('Prodotto associato a un utilizzatore segnalato come ALLERGICO.');
 if(yes(raw.SCARTO)&&!allowDiscard)warnings.push('Prodotto segnato come SCARTO.');
 if(Number(g.wash)>=Number(g.max))warnings.push(`Limite lavaggi RAGGIUNTO O SUPERATO: ${g.wash} lavaggi eseguiti, massimo ${g.max}.`);
 return warnings;
}
function timedProductAlert(title,lines,seconds,code){return new Promise(resolve=>{let dialog=$('#modal'),timer,end=Date.now()+seconds*1000;show(`<div role="alert" style="border-left:6px solid #dc1264;padding:10px 16px"><h2 style="color:#b40d52;font-size:22px">⚠ ${esc(title)}</h2><p style="margin:15px 0"><b>Prodotto: ${esc(code)}</b></p>${lines.map(line=>`<p style="font-size:16px;color:#733044;margin:10px 0">${esc(line)}</p>`).join('')}<p style="margin-top:22px">L’avviso si chiude automaticamente tra <b id="alertCountdown">${seconds}</b> secondi.</p><button id="cancelAlert" class="btn secondary" style="margin-top:16px" type="button">Annulla operazione</button></div>`);dialog.style.maxWidth='680px';const cancel=e=>e.preventDefault();dialog.addEventListener('cancel',cancel);let finished=false;const finish=accepted=>{if(finished)return;finished=true;clearInterval(timer);dialog.removeEventListener('cancel',cancel);dialog.close();resolve(accepted)};$('#cancelAlert').onclick=()=>finish(false);timer=setInterval(()=>{let left=Math.max(0,Math.ceil((end-Date.now())/1000));if($('#alertCountdown'))$('#alertCountdown').textContent=left;if(left===0)finish(true)},200)})}
async function warningCheck(code){
 const garment=db.garments.find(g=>g.id===code);
 if(!garment)return null;
 let allowDiscard=stage==='Entrata'&&garment.rental===false;
 if(stage==='Entrata'&&garment.rental==null&&yes(garment.raw?.SCARTO)){
  if(!await confirmCustomerDiscard(garment,false))return 'Entrata annullata.';
  allowDiscard=true;
 }
 const warnings=productWarnings(garment,allowDiscard);
 if(warnings.length&&!await timedProductAlert('Attenzione prodotto',warnings,5,code))return 'Operazione annullata.';
 const row=current?.rows.find(r=>r.code===code);
 if(row?.repair&&(stage==='Lavorazione'||stage==='Uscita')){
  const message=stage==='Uscita'?'Uscita bloccata: completa prima la riparazione nella tabella Riparazioni.':'La riparazione del capo è ancora aperta. Il capo resterà segnalato nella tabella Riparazioni.';
  if(!await timedProductAlert('Attenzione: indumento non riparato',[message],30,code))return 'Operazione annullata.';
 }
 return null;
}
async function checkedProcess(code){try{await cloudFlush()}catch(e){return e.message}let warning=await warningCheck(code);return warning||process(code)}
async function scanCode(){if(scanningBatch)return notify('Attendi la fine della registrazione in corso.');let code=$('#scan').value.trim().toUpperCase();if(!code)return notify('Inserisci un codice.');scanningBatch=true;try{let err=await checkedProcess(code);detail();cloudDecorate();notify(err||'Passaggio registrato: '+code);$('#scan')?.focus()}finally{scanningBatch=false}}
async function simulate(){if(scanningBatch)return;let code;if(stage==='Entrata')code=db.garments.find(g=>g.client===current.client&&!current.rows.some(r=>r.code===g.id)&&!db.lots.some(l=>l.rows.some(r=>r.code===g.id&&r.state!=='Uscito')))?.id;else code=current.rows.find(r=>stage==='Lavorazione'?r.state==='Entrato':r.state==='In lavorazione'&&(r.completed||r.washed))?.code;if(!code)return notify('Nessun capo disponibile per questo passaggio.');scanningBatch=true;try{let err=await checkedProcess(code);detail();cloudDecorate();notify(err||'Lettura simulata registrata: '+code)}finally{scanningBatch=false}}
async function bulk(){if(scanningBatch)return;if(stage==='Entrata'){document.querySelectorAll('.pick').forEach(x=>x.checked=true);return}let ids=selected();if(!ids.length)return notify('Seleziona almeno un prodotto.');scanningBatch=true;try{let n=0,errors=[];for(let id of ids){let err=await checkedProcess(id);if(err){errors.push(err);if(err==='Operazione annullata.')break}else n++}detail();cloudDecorate();notify(n+' passaggi registrati.'+(errors.length?' '+errors[0]:''))}finally{scanningBatch=false}}

const completeWithoutAlert=completeWash;completeWash=async function(){if(scanningBatch)return;let ids=selected();if(!ids.length)return notify('Seleziona i capi del ciclo completato.');scanningBatch=true;try{await cloudFlush();for(let id of ids){let warning=await warningCheck(id);if(warning)return notify(warning)}completeWithoutAlert();cloudDecorate()}catch(e){notify(e.message)}finally{scanningBatch=false}};

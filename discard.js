// Reaching the configured wash limit marks a return; it does not retire the garment or tag.
function productAtWashLimit(g){
 if(!g)return false;
 const wash=Number(g.wash??0),limit=Number(g.max??80);
 return Number.isFinite(wash)&&Number.isFinite(limit)&&limit>0&&wash>=limit;
}
function productIsDiscard(g){return !!g&&(yes(g.raw?.SCARTO)||productAtWashLimit(g))}
function lotDiscardCell(g,row){let discard=row.discardForReturn||row.discard||productIsDiscard(g);return `<td>${discard?'<span role="img" aria-label="Scarto" title="Scarto: segnalato nel lotto, nella scheda prodotto o per limite lavaggi raggiunto" style="display:inline-flex;align-items:center;gap:7px;color:#b91343;font-weight:700"><span style="width:13px;height:13px;border-radius:50%;background:#e52242;display:inline-block"></span>SCARTO'+(productAtWashLimit(g)?' · Da restituire al cliente':'')+'</span>':'<span class="muted">—</span>'}</td>`}

function normalizeDiscardFlags(){for(let g of db.garments){if(productAtWashLimit(g)){g.raw={...g.raw,SCARTO:'SI'}}}}
const saveBeforeDiscardFlag=save;save=function(){normalizeDiscardFlags();return saveBeforeDiscardFlag()};

// Show the server's automatic rule immediately when editing wash counts.
// This is a discard for return, never an implicit lifecycle retirement.
function bindAutomaticProductDiscard(form){
 if(!form)return;
 const flag=form.querySelector('input[type="checkbox"][name="SCARTO"]'),wash=form.elements.wash,max=form.elements.max;
 if(!flag||!wash||!max||form.querySelector('[data-auto-discard-note]'))return;
 let manual=flag.checked;const originallyDisabled=flag.disabled;
 const note=document.createElement('p');note.className='wide notice';note.dataset.autoDiscardNote='true';note.setAttribute('role','status');
 const value=document.createElement('input');value.type='hidden';value.name='SCARTO';value.value='SI';value.disabled=true;
 flag.closest('div').after(note);form.append(value);
 const update=()=>{
  const automatic=productAtWashLimit({wash:wash.value,max:max.value});
  flag.checked=automatic||manual;flag.disabled=automatic||originallyDisabled;value.disabled=!automatic;
  note.hidden=!automatic;
  note.textContent='SCARTO automatico · Limite di '+Number(max.value)+' lavaggi raggiunto o superato. Non serve indicare un motivo. Il capo resta registrabile nel lotto e può essere piegato e restituito al cliente con la normale uscita, dopo i controlli previsti.';
 };
 flag.addEventListener('change',()=>{manual=flag.checked;update()});wash.addEventListener('input',update);max.addEventListener('input',update);update();
}
const productCardBeforeAutomaticDiscard=productCard;
productCard=function(...args){const result=productCardBeforeAutomaticDiscard(...args);bindAutomaticProductDiscard(document.querySelector('#productForm'));return result};

// A customer-owned garment is returned physically, without retiring its tag.
const customerDiscardNote='SCARTO · Da restituire al cliente';
function setCustomerDiscardReturn(row,garment,value){
 if(garment?.rental!==false)throw Error('Questa opzione è riservata ai capi di proprietà del cliente.');
 const lines=String(row.notes||'').split('\n').filter(line=>line.trim()!==customerDiscardNote);
 const notes=lines.join('\n').trim();
 const next=value?[notes,customerDiscardNote].filter(Boolean).join('\n'):notes;
 if(next.length>2000)throw Error('Le note sono troppo lunghe: accorciale per aggiungere la segnalazione di scarto.');
 row.discardForReturn=!!value;
 row.notes=next;
}
function customerDiscardOption(row,garment,writable){
 const owned=garment?.rental===false;
 const reason=owned?'':garment?.rental===true?'Non disponibile per capi a noleggio.':'Imposta prima Proprietà cliente nella scheda prodotto.';
 return `<label><input type="checkbox" data-floor-flag="discardForReturn" ${row.discardForReturn?'checked':''} ${writable&&owned?'':'disabled'} onchange="floor.flag(${assetArg(row.code)},'discardForReturn',this.checked)"> Scarto · da restituire al cliente</label>${reason?`<p class="muted">${reason}</p>`:''}`;
}

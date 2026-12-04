const fields={tag:['id','Tag · barcode lungo'],INIZIALI:['INIZIALI','Iniziali · vecchio barcode'],name:['name','Utilizzatore'],size:['size','Taglia'],personalization:['personalization','Data di personalizzazione'],client:['client','Azienda'],dept:['dept','Reparto'],ARMADIO:['ARMADIO','Armadio'],POSIZIONE:['POSIZIONE','Posizione'],MATRICOLA:['MATRICOLA','Matricola'],type:['type','Tipo'],color:['color','Colore']};
const norm=s=>String(s||'').trim().replace(/\s+/g,' ').toLocaleLowerCase('it');
export function photoDate(value){
 let v=String(value||'').trim();const m=v.match(/^(\d{2})\/(\d{2})\/(\d{4})$/);if(m)v=`${m[3]}-${m[2]}-${m[1]}`;
 if(!/^\d{4}-\d{2}-\d{2}$/.test(v))return '';
 const d=new Date(v+'T12:00:00Z');return !Number.isNaN(d.getTime())&&d.toISOString().slice(0,10)===v?v:'';
}
function snapshot(form){return Object.fromEntries([...form.elements].filter(e=>e.name).map(e=>[e.name,e.value]))}
function matchingOption(field,value,key){
 const choices=[...field.options].filter(o=>!o.disabled&&o.value),exact=choices.filter(o=>norm(o.value)===norm(value));
 if(exact.length===1)return exact[0].value;
 // A short company name may match the already-selected branch, but never choose
 // between multiple branches. Department suffixes are scoped to that company.
 const compatible=o=>key==='client'?norm(o.value).startsWith(norm(value)+' '):key==='dept'?norm(o.value).endsWith('-'+norm(value)):false;
 const current=choices.find(o=>o.value===field.value);if(current&&compatible(current))return current.value;
 const candidates=choices.filter(compatible);return candidates.length===1?candidates[0].value:null;
}
export function applyPhotoFields(form,data,before,{keepTag=false}={}){
 const report=[],edited=new Set([...form.elements].filter(el=>el.name&&el.value!==before[el.name]).map(el=>el.name));let clientUnresolved=false;
 // Company change rebuilds the department choices, so apply it before department.
 const order=['tag','INIZIALI','name','size','personalization','client','dept','ARMADIO','POSIZIONE','MATRICOLA','type','color'];
 for(const key of order){
  const [name,label]=fields[key],value=typeof data?.[key]==='string'?data[key].trim():'';
  if(!value)continue;
  const el=form.elements.namedItem(name);let result='Inserito';
  if(!el||el.disabled||el.readOnly||(key==='tag'&&keepTag))result='Conservato nella scheda';
  else if(edited.has(name)||(key==='client'&&edited.has('dept')))result='Campo modificato da te: conservato';
  else {
   let next=key==='personalization'?photoDate(value):value;
   if(key==='tag'&&!/^[A-Za-z0-9][A-Za-z0-9._-]{2,127}$/.test(next))next=null;
   if(el.tagName==='SELECT')next=key==='dept'&&clientUnresolved?null:matchingOption(el,value,key);
   if(next===null||next===''){result='Da verificare e scegliere nella scheda';if(key==='client')clientUnresolved=true}
   else if(el.value!==next){el.value=next;el.dispatchEvent(new Event('input',{bubbles:true}));el.dispatchEvent(new Event('change',{bubbles:true}))}
  }
  if(key==='client'&&result!=='Inserito')clientUnresolved=true;
  report.push({label,value,result});
 }
 return report;
}
async function jpeg(file){
 if(!file.type.startsWith('image/')||file.size>20000000)throw Error('Scegli una foto di massimo 20 MB.');
 const url=URL.createObjectURL(file);
 try{
  const image=new Image();image.src=url;await image.decode();
  const scale=Math.min(1,2400/Math.max(image.width,image.height));
  const canvas=document.createElement('canvas');canvas.width=Math.max(1,Math.round(image.width*scale));canvas.height=Math.max(1,Math.round(image.height*scale));
  canvas.getContext('2d').drawImage(image,0,0,canvas.width,canvas.height);
  const blob=await new Promise(resolve=>canvas.toBlob(resolve,'image/jpeg',0.88));
  if(!blob||blob.size>3000000)throw Error('Fotografa più da vicino una sola etichetta.');return blob;
 }finally{URL.revokeObjectURL(url)}
}
function finishReview(form,data,before,options={}){
 const panel=form.querySelector('[data-product-photo]'),status=panel.querySelector('output'),review=panel.querySelector('.photo-review');review.replaceChildren();
 const report=applyPhotoFields(form,data,before,options);
 form.productPhotoRead=true;const tag=form.elements.namedItem('id');if(tag)tag.required=true;
 const list=document.createElement('dl');list.style.cssText='display:grid;grid-template-columns:minmax(110px,1fr) 2fr;gap:8px;margin:8px 0';
 for(const r of report){const dt=document.createElement('dt'),dd=document.createElement('dd');dt.textContent=r.label;dd.textContent=r.value+' · '+r.result;dd.style.margin='0';dd.style.overflowWrap='anywhere';list.append(dt,dd)}review.append(list);
 status.textContent=report.length?'Dati letti e inseriti nella scheda. Controlla i valori prima di confermare.':'Nessun dato leggibile. Riprova con una foto più nitida.';
 if(!data.tag)status.textContent+=' Tag non leggibile: scansiona o inserisci il tag nel campo dedicato.';
 if(!report.length)return;
 const button=document.createElement('button');button.type='button';button.className='btn';button.textContent=options.keepTag?'Conferma aggiornamento e prepara etichetta':'Conferma prodotto e prepara etichetta';
 button.onclick=()=>{if(form.productPhotoBusy||form.productSaving)return;const print=form.querySelector('button[name="print"]');if(print)form.requestSubmit(print)};review.append(button);
}
export async function readPhoto(input,api,bridge={}){
 const file=input.files?.[0],form=input.form;if(!file||!form||form.productPhotoBusy||form.productSaving)return;
 const panel=input.closest('section'),status=panel.querySelector('output'),review=panel.querySelector('.photo-review'),before=snapshot(form);
 review.replaceChildren();input.disabled=true;form.productPhotoBusy=true;status.textContent='Lettura di tag, vecchio barcode e dati dell’etichetta…';
 let timer;
 try{
  const body=await jpeg(file);
  const {data,error}=await Promise.race([api.functions.invoke('product-photo',{body,headers:{'Content-Type':'image/jpeg'}}),new Promise((_,reject)=>{timer=setTimeout(()=>reject(Error('Lettura troppo lunga. Nessun prodotto salvato: riprova.')),60000)})]);
  if(error||data?.error)throw Error(data?.error||'Lettura non disponibile. Riprova oppure compila la scheda a mano.');
  if(!form.isConnected)return;
  if(data?.tag){
   if(!bridge.lookup)throw Error('Controllo del tag non disponibile. Riapri la scheda.');
   status.textContent='Controllo se il tag è già presente nei prodotti…';
   const rows=await bridge.lookup(data.tag);if(!form.isConnected)return;
   if(rows.length>1)throw Error('Il tag corrisponde a più prodotti. Verifica prima di salvare.');
   const original=form.productSaveOriginal;
   if(rows.length===1&&rows[0].id!==original?.id){
    const existing=rows[0];status.textContent='Tag già presente: '+(existing.name||'utilizzatore non indicato')+' · '+(existing.client||'azienda non indicata')+'. Non verrà creato un duplicato.';
    const open=document.createElement('button');open.type='button';open.className='btn secondary';open.textContent='Usa il prodotto esistente';review.append(open);
    open.onclick=async()=>{if(open.disabled||!form.isConnected)return;open.disabled=true;try{const next=await bridge.openExisting(existing);if(next?.isConnected)finishReview(next,data,snapshot(next),{keepTag:true})}catch(e){if(form.isConnected){status.textContent=e.message;open.disabled=false}}};return;
   }
   if(original&&norm(data.tag)!==norm(bridge.tag?.(original)||original.barcode||original.id))throw Error('Il tag della foto è diverso da quello della scheda aperta. Apri Nuovo prodotto per cercarlo senza cambiare il tag attuale.');
  }
  finishReview(form,data,before,{keepTag:!!form.productSaveOriginal});
 }catch(err){if(form.isConnected)status.textContent=/TAG_NOT_IN_USE/.test(err.message)?'Il tag della foto non è attivo. Verifica la sua assegnazione in Capi e tag; nessun prodotto creato.':err.message}
 finally{clearTimeout(timer);input.value='';input.disabled=false;form.productPhotoBusy=false}
}

/* Shared layout for Pick and customer order summaries. */
window.AirtableCards=(function(){
 const validId=id=>/^rec[A-Za-z0-9]{14}$/.test(id);
 const date=value=>value?value.split('-').reverse().join('/'):'—';
 const stamp=value=>value&&Number.isFinite(Date.parse(value))
  ?new Date(value).toLocaleString('it-IT',{timeZone:'Europe/Rome'}):'';
 const normalize=value=>String(value??'').normalize('NFD').replace(/[\u0300-\u036f]/g,'').trim().toLowerCase();
 const link=([label,href])=>`<a href="${esc(href)}" target="_blank" rel="noopener noreferrer">${esc(label)} ↗</a>`;

 function card({title,subtitle,status,due,overdue,details,articles,quantities,links,notes=[]}){
  return `<article class="pick-summary-card">
   <div class="pick-summary-heading">
    <div><h4>${esc(title)}</h4>${subtitle?`<p>${esc(subtitle)}</p>`:''}</div>
    <div class="pick-summary-status"><strong>${esc(status||'—')}</strong>
    <span${overdue?' class="pick-summary-overdue"':''}>${esc(due)}</span></div>
   </div>
   <div class="pick-summary-details">${details.map(({label,value,description,emphasis})=>
    `<div><span class="pick-summary-label">${esc(label)}</span>${emphasis?`<strong>${esc(value)}</strong>`:`<p>${esc(value)}</p>`}
     ${description?`<p>${esc(description)}</p>`:''}</div>`).join('')}</div>
   ${articles?`<div class="pick-summary-articles"><span class="pick-summary-label">Articoli ordinati</span>${articles.length?
    `<ul>${articles.map(({code,description})=>`<li>${code?`<strong>${esc(code)}</strong>`:''}${description?`<span>${esc(description)}</span>`:''}</li>`).join('')}</ul>`:
    '<p>Dettaglio articoli non disponibile.</p>'}</div>`:''}
   <dl class="pick-summary-quantities">${quantities.map(([label,value])=>`<div><dt>${esc(label)}</dt><dd>${esc(value??'—')}</dd></div>`).join('')}</dl>
   ${notes.map(note=>`<p class="pick-summary-note">${esc(note)}</p>`).join('')}
   ${links.length?`<div class="pick-summary-links">${links.map(link).join('')}</div>`:''}
  </article>`;
 }

 function list(host,{key,name,heading,placeholder,listUrl,listLabel,searchText,renderCard,read,initial}){
  const owner=cloudUser?.email,size=25;
  host.innerHTML=`<h3>${esc(heading)}</h3><div class="tools pick-summary-controls">
   <label>Cerca ${esc(name)}<input type="search" data-${key}-search placeholder="${esc(placeholder)}"></label>
   <button class="btn secondary" type="button" data-${key}-refresh>Aggiorna elenco</button>
   <a class="btn secondary" href="${esc(listUrl)}" target="_blank" rel="noopener noreferrer">${esc(listLabel)} ↗</a>
   </div><p data-${key}-source role="status"></p><div class="tools" data-${key}-pages></div><div class="pick-summary-list" data-${key}-results></div>`;
  const element=suffix=>host.querySelector(`[data-${key}-${suffix}]`);
  const search=element('search'),refresh=element('refresh'),source=element('source'),results=element('results'),pages=element('pages');
  let records=[],offset=0,reading=false;
  const unavailable=name==='Pick'?'Pick non disponibili. Riprova.':'Ordini Airtable non disponibili. Riprova.';

  function paint(){
   const terms=normalize(search.value).split(/\s+/).filter(Boolean);
   const filtered=records.filter(row=>{const value=normalize(searchText(row));return terms.every(term=>value.includes(term));});
   const visible=filtered.slice(offset,offset+size);
   results.innerHTML=visible.length?visible.map(renderCard).join(''):`<p>Nessun ${esc(name)} corrisponde alla ricerca.</p>`;
   pages.replaceChildren();
   if(filtered.length){
    const summary=document.createElement('span');
    summary.textContent=(offset+1)+'–'+(offset+visible.length)+' di '+filtered.length+' '+name;
    pages.append(summary);
   }
   for(const [label,start] of [['Precedenti',offset-size],['Successivi',offset+size]]){
    if(start<0||start>=filtered.length)continue;
    const button=document.createElement('button');
    button.type='button';button.className='btn secondary';button.textContent=label;
    button.onclick=()=>{offset=start;paint();};
    pages.append(button);
   }
  }
  function accept(snapshot){
   records=snapshot.items;offset=0;paint();
   const updated=stamp(snapshot.sourceReadAt);
   source.textContent=updated?'Ultimo aggiornamento Airtable · '+updated:'In attesa della prima sincronizzazione.';
  }
  async function load(){
   if(reading||!owner||cloudUser?.email!==owner)return;
   reading=true;refresh.disabled=true;source.textContent='Caricamento '+name+'…';
   try{
    const snapshot=await read();
    if(host.isConnected&&cloudUser?.email===owner)accept(snapshot);
   }catch{if(host.isConnected&&cloudUser?.email===owner)source.textContent=unavailable;}
   finally{reading=false;refresh.disabled=false;}
  }
  search.oninput=()=>{offset=0;paint();};
  refresh.onclick=()=>void load();
  if(initial)accept(initial);
  else if(initial===null)source.textContent=unavailable;
  else void load();
 }
 return {card,list,date,stamp,validId};
})();

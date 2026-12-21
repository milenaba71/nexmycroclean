/* Pick rows mirrored from Airtable for authenticated consultation. */
window.AirtablePick=(function(){
 const base='https://airtable.com/appfq4D7MKC9YxUZi';
 const listUrl=base+'/pag320knNSrLxdU0u';
 const recordUrl=id=>base+'/tblb6h1b7LJw0zOQk/viw4ybZe5h7GqEtt5/'+encodeURIComponent(id);
 const date=value=>value?value.split('-').reverse().join('/'):'—';
 const joined=values=>values?.join(' · ')||'—';
 const normalized=value=>String(value??'').normalize('NFD').replace(/[\u0300-\u036f]/g,'').trim().toLowerCase();
 const size=25;
 const quantity=new Intl.NumberFormat('it-IT',{maximumFractionDigits:1});

 function rowMarkup(row){
  const remaining=Number.isFinite(row.requested)
   ?quantity.format(Math.max(0,row.requested-(row.departing??0))):'—';
  const validId=/^rec[A-Za-z0-9]{14}$/.test(row.id);
  const links=(row.orderIds||[]).filter(id=>/^rec[A-Za-z0-9]{14}$/.test(id));
  const orderLinks=links.slice(0,3).map((id,index)=>'<a href="'+esc(airtableOrderUrl(id))+'" target="_blank" rel="noopener noreferrer">Apri CEO'+(links.length>1?' '+(index+1):'')+' ↗</a>').join(' · ');
  return '<tr><td><strong>'+esc(row.number||'—')+'</strong><br>'+
   (validId?'<a href="'+recordUrl(row.id)+'" target="_blank" rel="noopener noreferrer">Apri Pick ↗</a>':'')+'</td>'+
   '<td>'+esc(joined(row.orders))+(orderLinks?'<br>'+orderLinks:'')+'</td><td>'+esc(joined(row.clients))+'</td>'+
   '<td><strong>'+esc(joined(row.articles))+'</strong><br>'+esc(joined(row.descriptions))+'</td>'+
   '<td>'+esc(date(row.pickDate))+'</td><td>'+esc(date(row.due))+'</td>'+
   '<td>'+esc(row.requested??'—')+'</td><td>'+esc(row.departing??'—')+'</td><td><strong>'+esc(remaining)+'</strong></td><td>'+esc(row.status||'—')+'</td></tr>';
 }

 function render(host){
  const owner=cloudUser?.email;
  host.innerHTML=`<h3>Pick da consegnare · Airtable</h3><div class="tools">
   <label>Cerca Pick<input type="search" data-pick-search placeholder="Numero, CEO, cliente o articolo"></label>
   <button class="btn secondary" type="button" data-pick-refresh>Aggiorna elenco</button>
   <a class="btn secondary" href="${listUrl}" target="_blank" rel="noopener noreferrer">Apri Pick in Airtable ↗</a>
   </div><p data-pick-source role="status"></p><div class="scroll" data-pick-results></div><div class="tools" data-pick-pages></div>`;
  const search=host.querySelector('[data-pick-search]'),refresh=host.querySelector('[data-pick-refresh]');
  const source=host.querySelector('[data-pick-source]'),results=host.querySelector('[data-pick-results]'),pages=host.querySelector('[data-pick-pages]');
  let records=[],offset=0,reading=false;
  function paint(){
   const terms=normalized(search.value).split(/\s+/).filter(Boolean);
   const filtered=records.filter(row=>{
    const value=normalized([row.number,...row.orders,...row.clients,...row.articles,...row.descriptions,row.status].join(' '));
    return terms.every(term=>value.includes(term));
   });
   const visible=filtered.slice(offset,offset+size);
   results.innerHTML=visible.length?'<table><thead><tr><th>Pick</th><th>Ordine</th><th>Cliente</th><th>Articolo</th>'+
    '<th>Data Pick</th><th>Consegna prevista</th><th>Qty. richiesta</th><th>Qty. in partenza</th><th>Qtà residua</th><th>Stato</th></tr></thead><tbody>'+
    visible.map(rowMarkup).join('')+'</tbody></table>':'<p>Nessun Pick corrisponde alla ricerca.</p>';
   pages.replaceChildren();
   if(filtered.length){
    const summary=document.createElement('span');
    summary.textContent=(offset+1)+'–'+(offset+visible.length)+' di '+filtered.length+' Pick';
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
  async function load(){
   if(reading||!owner||cloudUser?.email!==owner)return;
   reading=true;refresh.disabled=true;source.textContent='Caricamento Pick…';
   try{
    const data=await window.PickDeliveries.read();
    if(!host.isConnected||cloudUser?.email!==owner)return;
    records=data.items;offset=0;paint();
    source.textContent=data.sourceReadAt
     ?'Ultimo aggiornamento Airtable · '+new Date(data.sourceReadAt).toLocaleString('it-IT',{timeZone:'Europe/Rome'})
     :'In attesa della prima sincronizzazione.';
   }catch{if(host.isConnected&&cloudUser?.email===owner)source.textContent='Pick non disponibili. Riprova.';}
   finally{reading=false;refresh.disabled=false;}
  }
  search.oninput=()=>{offset=0;paint();};
  refresh.onclick=()=>void load();
  void load();
 }
 function open(){
  show('<section id="airtablePick"></section><button class="btn secondary" type="button" data-pick-close>Chiudi</button>');
  $('#modal [data-pick-close]').onclick=()=>$('#modal').close();
  render($('#airtablePick'));
 }
 return {open,render};
})();

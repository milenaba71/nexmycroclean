/* Visible deliveries list: Airtable orders and laundry lots share date priority,
   but their quantities are separate and must never be added together. */
(function(root){
'use strict';
function render(host,{briefing,orders,lotError=false,orderError=false}){
 const text=(tag,value,parent=host)=>{const e=document.createElement(tag);e.textContent=value;parent.append(e);return e;};
 const data=briefing||{},today=data.today||new Intl.DateTimeFormat('sv-SE',{timeZone:'Europe/Rome',year:'numeric',month:'2-digit',day:'2-digit'}).format(new Date());
 const lots=(data.deliveries||[]).map(l=>({...l,kind:'lot',due:l.due?.slice(0,10)||null}));
 let orderRows=[];
 if(lotError)text('p','Lotti non disponibili: impossibile confermare le loro priorità.');
 if(orderError)text('p','Ordini Airtable non disponibili: impossibile confermare cosa resta da consegnare.');
 if(orders){
  const first=root.AirtableOrdersCore.evidence(orders),pages=Math.ceil(first.totalMatches/first.pageSize);
  orderRows=first.orders;
  for(let page=1;page<pages;page++)orderRows.push(...root.AirtableOrdersCore.evidence(orders,{page}).orders);
  orderRows=orderRows.map(o=>({...o,kind:'order'}));
  text('p','Ordini Airtable · '+first.totalPendingOrders+' con quantità ancora da consegnare. Ultimo aggiornamento ricevuto: '+(first.asOf?new Date(first.asOf).toLocaleString('it-IT',{timeZone:'Europe/Rome'}):'non disponibile')+'.');
  text('small','Le quantità degli ordini e quelle dei lotti sono riferimenti diversi: non sommarle. I residui Airtable si riferiscono all’aggiornamento indicato.');
 }
 const pending=[...lots,...orderRows.filter(o=>o.remaining!==null)].sort((a,b)=>(a.due===null)-(b.due===null)||(a.due||'').localeCompare(b.due||'')||String(a.id).localeCompare(String(b.id)));
 const draw=(rows,target)=>{for(const l of rows){
  const row=text('section','',target);row.className='support-message support-assistant';row.dataset.deliveryKind=l.kind;row.dataset.deliveryId=l.id;
  text('strong',l.kind==='order'?'Ordine Airtable '+(l.code||l.id)+' · '+(l.clients.join(' · ')||'Cliente non indicato'):'Lotto '+l.id+' · '+(l.client||'Cliente non indicato'),row);
  const due=l.due,overdue=due&&due<today,days=overdue?Math.round((Date.parse(today)-Date.parse(due))/86400000):0;
  text('p',due?(overdue?'IN RITARDO DI '+days+' GIORNI · PRIORITÀ. Consegna scaduta: ':due===today?'DA CONSEGNARE OGGI · ':'Consegna: ')+due.split('-').reverse().join('/'):'Data di consegna da definire',row).style.color=overdue?'#9e1b16':'#172b4d';
  if(l.kind==='order'){
   text('p',l.remaining===null?'Quantità ancora da consegnare non disponibile: da verificare.':l.remaining+' ancora da consegnare'+(l.quantity!==null?' su '+l.quantity+' ordinati':'')+'.',row);
   if(l.customerOrder)text('p','Riferimento cliente: '+l.customerOrder,row);
   if(l.status)text('small','Stato Airtable: '+l.status,row);
   if(l.quantityWarning)text('p',l.quantityWarning,row);
   if(l.remaining>0&&/consegnat|chius|annullat|evas[oa]|completat/i.test(l.status))text('p','Stato e residuo da verificare in Airtable prima di organizzare la consegna.',row);
   if(l.sourceReadAt)text('small','Dati ordine letti il '+new Date(l.sourceReadAt).toLocaleString('it-IT',{timeZone:'Europe/Rome'}),row);
   if(/^rec[A-Za-z0-9]{14}$/.test(l.id)){const a=text('a','Apri ordine Airtable ↗',row);a.href='https://airtable.com/appfq4D7MKC9YxUZi/pagPFIePC47l1NB46/'+encodeURIComponent(l.id)+'?home=paglslFP5nICtXGqY';a.target='_blank';a.rel='noopener noreferrer';a.className='btn secondary';}
  }else{
   if(overdue){const next=l.nextDelivery;if(next?.status==='scheduled'){text('p','PROSSIMA CONSEGNA UTILE: '+next.date.split('-').reverse().join('/')+(next.time?' · ore '+next.time:' · orario da definire'),row).style.cssText='color:#12653d;font-weight:800';text('small',next.scope+' · '+next.source+'. Data proposta: da confermare in base al lavoro ancora da fare e al trasporto.',row)}else text('p',next?.reason||'Prossima consegna da verificare nel programma arrivi e consegne del cliente e reparto.',row);}
   text('p',l.total===0?'Lotto senza capi caricati: verifica il carico.':l.remaining+' capi ancora da registrare in uscita su '+l.total+'.',row);
  }
 }};
 const groups=[['Consegne in ritardo',pending.filter(l=>l.due&&l.due<today)],['Consegne di oggi',pending.filter(l=>l.due===today)],['Prossime consegne',pending.filter(l=>l.due&&l.due>today)],['Date di consegna da definire',pending.filter(l=>!l.due)],['Ordini con quantità da verificare',orderRows.filter(l=>l.remaining===null)]];
 for(const [title,rows] of groups){if(!rows.length)continue;text('h3',title+' · '+rows.length);draw(rows,host);}
 if(!pending.length&&!orderRows.length&&!lotError&&!orderError)text('p','Nessuna consegna residua nei dati disponibili.');
}
function renderViews(host,options){
 const controls=document.createElement('div');controls.setAttribute('aria-label','Vista consegne');controls.style.cssText='display:flex;gap:8px;flex-wrap:wrap;margin:12px 0';
 const lotsPanel=document.createElement('div'),ceoPanel=document.createElement('div');
 lotsPanel.dataset.deliveryView='lots';ceoPanel.dataset.deliveryView='ceo';
 const lotsButton=document.createElement('button'),ceoButton=document.createElement('button');
 lotsButton.textContent='Lotti';ceoButton.textContent='CEO';ceoButton.title='Ordini Airtable ancora da consegnare';
 for(const b of [lotsButton,ceoButton])b.type='button';
 const views=[[lotsButton,lotsPanel],[ceoButton,ceoPanel]];
 if(root.AirtablePick){
  const button=document.createElement('button'),panel=document.createElement('div');
  button.type='button';button.textContent='Pick';panel.dataset.deliveryView='pick';
  views.push([button,panel,()=>root.AirtablePick.render(panel)]);
 }
 function select(index){
  views.forEach(([button,panel],i)=>{
   const selected=index===i;
   panel.hidden=!selected;
   button.setAttribute('aria-pressed',String(selected));
   button.className=selected?'btn':'btn secondary';
  });
  const [,panel,load]=views[index];
  if(load&&!panel.firstChild)load();
 }
 host.append(controls);
 views.forEach(([button,panel],i)=>{button.onclick=()=>select(i);controls.append(button);host.append(panel);});
 render(lotsPanel,{briefing:options.briefing,lotError:options.lotError});
 const heading=document.createElement('h3');heading.textContent='CEO · Ordini Airtable da consegnare';ceoPanel.append(heading);
 render(ceoPanel,{briefing:{today:options.briefing?.today},orders:options.orders,orderError:options.orderError});
 select(0);return {lotsPanel,ceoPanel};
}
root.AssistantDeliveries={render,renderViews};
})(globalThis);

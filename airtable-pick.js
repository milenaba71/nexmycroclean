/* Pick rows mirrored from Airtable for authenticated consultation. */
window.AirtablePick=(function(){
 const base='https://airtable.com/appfq4D7MKC9YxUZi';
 const listUrl=base+'/pag320knNSrLxdU0u';
 const recordUrl=id=>base+'/tblb6h1b7LJw0zOQk/viw4ybZe5h7GqEtt5/'+encodeURIComponent(id);
 const joined=values=>values?.join(' · ')||'—';
 const quantity=new Intl.NumberFormat('it-IT',{maximumFractionDigits:1});

 function cardMarkup(row){
  const {card,date,validId}=window.AirtableCards;
  const remaining=Number.isFinite(row.requested)
   ?quantity.format(Math.max(0,row.requested-(row.departing??0))):'—';
  const orders=(row.orderIds||[]).filter(validId);
  const links=orders.slice(0,3).map((id,index)=>['Apri CEO'+(orders.length>1?' '+(index+1):''),airtableOrderUrl(id)]);
  if(validId(row.id))links.unshift(['Apri Pick',recordUrl(row.id)]);
  return card({title:'Pick '+(row.number||'—'),
   subtitle:'Data Pick '+date(row.pickDate)+(row.orders?.length?' · CEO '+joined(row.orders):''),
   status:row.status,due:row.due?'Consegna prevista '+date(row.due):'Consegna da programmare',
   details:[{label:'Cliente / indirizzo',value:joined(row.clients)},
    {label:'Prodotto',value:joined(row.articles),description:row.descriptions?.length?joined(row.descriptions):'',emphasis:true}],
   quantities:[['Richiesta',row.requested],['In partenza',row.departing],['Residua',remaining]],links});
 }
 function render(host){
  window.AirtableCards.list(host,{key:'pick',name:'Pick',heading:'Pick da consegnare · Airtable',
   placeholder:'Numero, CEO, cliente o articolo',listUrl,listLabel:'Apri Pick in Airtable',
   searchText:row=>[row.number,...row.orders,...row.clients,...row.articles,...row.descriptions,row.status].join(' '),
   renderCard:cardMarkup,read:()=>window.PickDeliveries.read()});
 }
 function open(){
  show('<section id="airtablePick"></section><button class="btn secondary" type="button" data-pick-close>Chiudi</button>');
  $('#modal [data-pick-close]').onclick=()=>$('#modal').close();
  render($('#airtablePick'));
 }
 return {open,render};
})();

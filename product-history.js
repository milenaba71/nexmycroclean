/* Shared presentation for product consultation and the editable product card. */
(function(root){
 'use strict';
 const text=v=>String(v??'').trim();
 const escape=v=>text(v).replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
 function operator(event){
  const actor=event.actor;
  return (typeof actor==='string'?text(actor):text(actor?.name)||text(actor?.email))||text(event.actorName)||text(event.actorEmail)||'Utente non registrato';
 }
 function timestamp(event){
  if(text(event.time))return text(event.time);
  const at=new Date(event.at);
  return event.at&&!Number.isNaN(at.getTime())?at.toLocaleString('it-IT',{timeZone:'Europe/Rome'}):'Data non registrata';
 }
 function render(history){
  const events=Array.isArray(history)?history.filter(e=>e&&typeof e==='object'):[];
  if(!events.length)return '<p>Nessun movimento registrato.</p>';
  return '<p class="product-history-caption">Passaggi registrati dal più recente, con l’utente che ha eseguito ogni operazione.</p><ol class="product-history-list">'+events.slice().reverse().map(e=>{
   const lot=text(e.lot)||(e.lotId!=null?'Lotto '+text(e.lotId):'');
   return '<li><strong>'+escape(e.action||'Movimento')+'</strong><span class="product-history-meta">'+escape(timestamp(e))+(lot?' · '+escape(lot):'')+'</span><span class="product-history-operator"><b>Utente:</b> '+escape(operator(e))+'</span></li>';
  }).join('')+'</ol>';
 }
 root.ProductHistory={render,operator,timestamp};
})(typeof window!=='undefined'?window:globalThis);

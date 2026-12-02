const fs=require('node:fs'),assert=require('node:assert/strict');
const {JSDOM}=require('jsdom');
const dom=new JSDOM('<dialog id="modal"></dialog>',{runScripts:'outside-only'}),w=dom.window;
const history=[{action:'Entrata',actor:'Operatrice Uno',time:'02/12/2026, 08:00:00',lot:'L.000001-2026'},{action:'Piegatura',actor:'',actorEmail:'operatore@example.test',at:'2026-12-02T08:00:00Z',lotId:1},{action:'Uscita',time:'02/12/2026, 10:00:00'},{action:'<img src=x>',actor:'<script>bad()</script>',time:'oggi'}];
const before=JSON.stringify(history);
w.eval(fs.readFileSync('product-history.js','utf8'));
w.document.body.insertAdjacentHTML('beforeend',w.ProductHistory.render(history));
assert.equal(w.document.querySelectorAll('.product-history-list li').length,4);
assert(w.document.body.textContent.includes('Operatrice Uno'));
assert(w.document.body.textContent.includes('operatore@example.test'));
assert(w.document.body.textContent.includes('Utente non registrato'));
assert(w.document.body.textContent.includes('Lotto 1'));
assert.equal(w.document.querySelector('img,script'),null);
assert.equal(JSON.stringify(history),before,'display must not change history');
Object.assign(w,{cloudUser:{email:'reader@example.test'},esc:s=>String(s).replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c])),productBarcode:g=>g.id,ownership:()=> 'Proprietà cliente',yes:()=>false,userCan:()=>false,productCard:()=>{},
 productsRead:async()=>({rows:[{id:'P1',history,raw:{},wash:1,max:80}]}),
 show:html=>{const modal=w.document.querySelector('dialog');modal.innerHTML=html;modal.setAttribute('open','');modal.close=()=>modal.removeAttribute('open');}
});
w.eval(fs.readFileSync('product-consult.js','utf8'));
(async()=>{await w.ProductConsult.open('P1');const host=w.document.querySelector('[data-consult-detail]');assert.equal(host.querySelectorAll('.product-history-operator').length,4);assert(host.textContent.includes('Operatrice Uno'));assert.equal(host.querySelector('input,form,img,script'),null);dom.window.close();console.log('PASS product history users: names, email fallback, absent identity, lot/date fallback, escaping, read-only consultation and unchanged source history.');})().catch(e=>{console.error(e);dom.window.close();process.exitCode=1;});

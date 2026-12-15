/* Run with jsdom available on NODE_PATH. All records here are synthetic. */
const fs=require('node:fs'),assert=require('node:assert/strict');
const {JSDOM}=require('jsdom');
const escape=v=>String(v??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const pause=ms=>new Promise(r=>setTimeout(r,ms));
function fixture(){
 const dom=new JSDOM('<body class="floor-mode"><div id="app"><div class="lot-workspace"><div class="steps"></div><section class="lot-work-section"><select id="entryProcessing"></select><div class="lot-work-title"><h2></h2></div></section><section class="lot-work-section"><div class="scan"><input id="scan"></div></section><div id="washCarts"></div></div><div id="lotRows"></div></div>',{runScripts:'outside-only',url:'https://example.invalid'});
 const w=dom.window;
 Object.assign(w,{stage:'Entrata',cloudUser:{email:'test@example.invalid',role:'operator'},current:{id:1,client:'Cliente d\'esempio & "Figli"',rows:[{code:'A',state:'Entrato'}],events:[{action:'Controllo d\'entrata & "verifica"',code:'A',actor:'Operatore'}]},db:{garments:[{id:'A',type:'Camice d\'esempio'}]},prod:{operators:[]},washState:{batches:[]},dryCard:()=>'',washLotIdentity:()=>'',lotno:l=>'L'+l.id,lotOrderMarkup:()=>'',userCan:()=>true,productBarcode:g=>g?.barcode||g?.id||'',esc:escape,$:s=>w.document.querySelector(s)});
 return dom;
}
async function observers(){
 const dom=fixture(),w=dom.window;let calls=0;
 w.db.garments[0].barcode='BAR-A';w.$('#lotRows').innerHTML='<table><tbody><tr><td class="code"><button>BAR-A</button></td></tr></tbody></table>';
 w.db.garments.find=()=>{throw Error('Do not scan the product catalog inside each history row')};const observers=[];const MO=w.MutationObserver;
 w.MutationObserver=class extends MO{constructor(cb){super(records=>{if(++calls>30){observers.forEach(x=>x.disconnect());return}cb(records)});observers.push(this)}};
 w.eval(fs.readFileSync('lot-entry-notes.js','utf8'));w.eval(fs.readFileSync('lot-actors.js','utf8'));
 await pause(40);assert(calls<10,'Observers must settle, including encoded quotes/apostrophes');
 const area=w.document.getElementById('entryLotNotes');area.value='Nota non ancora salvata';area.dispatchEvent(new w.Event('input'));area.focus();
 const before=calls;w.document.getElementById('lotRows').append(w.document.createElement('span'));await pause(40);
 assert(calls-before<6,'Unrelated list changes must not cause a mutation loop');assert.equal(w.document.activeElement,area);assert.equal(area.value,'Nota non ancora salvata');
 w.current.client='Cliente aggiornato';w.current.events.push({action:'Uscita',code:'A',actor:'Secondo operatore'});w.LotEntryNotes.mount();w.LotActors.mount();await pause(40);
 assert.match(w.document.querySelector('.entry-identity').textContent,/Cliente aggiornato/);assert.match(w.document.querySelector('.lot-actor-content').textContent,/Secondo operatore/);assert.match(w.$('.office-row-actors').textContent,/Secondo operatore/);
 assert.equal(area.value,'Nota non ancora salvata');assert(calls<20);dom.window.close();
 console.log('PASS observer settlement, encoded data, live history updates, unsaved notes and focus');
}
async function search(){
 const dom=fixture(),w=dom.window;
 const garments=Array.from({length:20000},(_,i)=>({id:'P'+i,barcode:'TAG'+i,name:'Utilizzatore '+i,type:'Camice',size:'M'}));
 w.db.garments=garments;w.current.rows=garments.slice(-183).map(g=>({code:g.id,state:'Entrato',processingName:'Percorso d\'esempio'}));w.current.rows[0].washed=true;
 Object.assign(w,{floor:{active:true,screen:'lot',phase:'entry',productsOpen:true,productPageSize:100},foldScope:l=>({rows:l.rows}),lotRowStatus:r=>r.state,lotCopyCodeButton:()=>'',flagBadges:()=>'',badge:escape,button:()=>'',arg:JSON.stringify,renderLotRows:()=>{},washBusy:false,productPageSizes:[10,50,100,1000]});w.F=w.floor;
 const source=fs.readFileSync('operator-view.js','utf8');w.eval(source.slice(source.indexOf('// Coalesce keyboard/scanner bursts'),source.indexOf('\nconst floorRows=')));
 w.eval(fs.readFileSync('lot-wash-list.js','utf8'));w.eval(fs.readFileSync('floor-route-selection.js','utf8'));
 const draw=w.F.drawProducts;let draws=0;w.F.drawProducts=function(...args){draws++;return draw.apply(this,args)};w.F.productList();
 assert.equal(w.document.querySelectorAll('[data-floor-product-code]').length,100);assert.match(w.$('#floorProductPage').textContent,/1 di 2/);
 w.F.productPage=2;w.F.drawProducts();assert.equal(w.document.querySelectorAll('[data-floor-product-code]').length,83);
 const input=w.$('#floorProductSearch');input.focus();const before=draws;
 for(const c of 'TAG19999'){input.value+=c;input.dispatchEvent(new w.Event('input'))}
 assert.equal(draws,before,'No synchronous table rebuilding per scanner character');await pause(160);assert.equal(draws,before+1);
 assert.equal(w.document.querySelectorAll('[data-floor-product-code]').length,1);assert.match(w.$('#floorProductCount').textContent,/1 capi trovati \/ 183/);assert.equal(w.document.activeElement,input);assert.equal(w.F.productPage,1);
 w.$('#floorRouteAll').click();assert.match(w.$('#floorRouteCount').textContent,/1 capi selezionati/);
 input.value='Utilizzatore 198';input.dispatchEvent(new w.Event('input'));await pause(160);assert.equal(w.document.querySelectorAll('[data-floor-product-code]').length,83);assert.match(w.$('#floorRouteCount').textContent,/0 capi selezionati/);
 input.value='';input.dispatchEvent(new w.Event('input'));await pause(160);w.$('#floorRouteAll').click();assert.match(w.$('#floorRouteCount').textContent,/182 capi selezionati/,'Select all eligible records across both pages');
 w.current.rows[1].state='Uscito';w.F.drawProducts();assert(w.$('#floorProductStatus').textContent.includes('Uscito'),'State options update after data changes');
 input.value='no matches';input.dispatchEvent(new w.Event('input'));await pause(160);assert.match(w.$('#floorProductCards').textContent,/Nessun capo trovato/);
 const detailStart=source.indexOf('const oldDetail=detail;');
 w.detail=()=>w.$('#floorProducts')?.remove();
 w.F.decorate=()=>w.F.productList();
 w.eval(source.slice(detailStart,source.indexOf('\nconst ',detailStart+1)));
 const panel=w.$('#floorProducts');
 panel.open=false;
 await pause(20);
 panel.open=true;
 input.focus();
 input.value='TAG19999';
 input.setSelectionRange(3,5);
 input.dispatchEvent(new w.Event('input'));
 w.detail();
 const restored=w.$('#floorProductSearch');
 assert.equal(w.$('#floorProducts').open,true,'A redraw before the native toggle event must preserve an open result list');
 assert.equal(restored.value,'TAG19999');
 assert.equal(w.document.activeElement,restored,'A redraw must keep focus in the search field');
 assert.equal(restored.selectionStart,3);assert.equal(restored.selectionEnd,5);
 assert.equal(w.document.querySelectorAll('[data-floor-product-code]').length,1);
 w.$('#floorProducts').open=false;
 w.detail();
 assert.equal(w.$('#floorProducts').open,false,'An intentional close must also survive redraw');
 w.$('#floorProducts').open=true;
 const latest=w.$('#floorProductSearch');
 latest.value='TAG';latest.dispatchEvent(new w.Event('input'));const last=draws;w.current={id:2,rows:[]};await pause(160);assert.equal(draws,last,'Pending search cannot redraw another lot');
 w.current={id:3,rows:[]};latest.dispatchEvent(new w.Event('input'));latest.remove();await pause(160);assert.equal(draws,last,'Detached search cannot redraw a new screen');
 dom.window.close();console.log('PASS 183 lot rows / 20,000 master records: burst search, focus, pagination, names/barcodes, selection, state refresh, no results and navigation');
}
(async()=>{await observers();await search()})().catch(error=>{console.error(error);process.exit(1)});

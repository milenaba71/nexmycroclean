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
 w.db.garments[0].barcode='BAR-A';
 w.$('#lotRows').after(w.document.createElement('span'));
 w.$('#lotRows').nextElementSibling.id='lotSelectionCount';
 w.current.events.push({action:'Entrata · Lavaggio',code:'A',actor:'Operatrice <Entrata>'});
 Object.assign(w,{filteredLotRows:()=>w.current.rows,lotWritable:()=>true,lotPicks:new Set(),
  lotDiscardCell:()=>'<td></td>',productCodeLink:()=>'<button>BAR-A</button>',lotCopyCodeButton:()=>'',lotRowStatus:r=>r.state,
  badge:value=>'<span class="badge">'+value+'</span>',repairDiscardPending:()=>false,productIsDiscard:()=>false,
  assetArg:JSON.stringify,repairAvailableKinds:()=>[]});
 const workflow=fs.readFileSync('lot-workflow.js','utf8');
 w.eval(workflow.slice(workflow.indexOf('function renderLotRows(){'),workflow.indexOf('\nfunction toggleLotPick')));
 w.renderLotRows();
 const observers=[];const MO=w.MutationObserver;
 w.MutationObserver=class extends MO{constructor(cb){super(records=>{if(++calls>30){observers.forEach(x=>x.disconnect());return}cb(records)});observers.push(this)}};
 w.eval(fs.readFileSync('lot-entry-notes.js','utf8'));w.eval(fs.readFileSync('lot-actors.js','utf8'));
 await pause(40);assert(calls<10,'Observers must settle, including encoded quotes/apostrophes');
 const area=w.document.getElementById('entryLotNotes');area.value='Nota non ancora salvata';area.dispatchEvent(new w.Event('input'));area.focus();
 const before=calls;w.document.getElementById('lotRows').append(w.document.createElement('span'));await pause(40);
 assert(calls-before<6,'Unrelated list changes must not cause a mutation loop');assert.equal(w.document.activeElement,area);assert.equal(area.value,'Nota non ancora salvata');
 w.current.client='Cliente aggiornato';
 Object.assign(w.current.rows[0],{state:'Uscito',foldedAt:'2026-12-21T11:00:00Z'});
 w.current.events.push(
  {action:'Piegatura completata · Pronto per l’uscita',code:'A',actor:'Operatrice cucito'},
  {action:'Uscita automatica dopo piegatura',code:'A',actor:'Sistema · uscita automatica'},
  {action:'Note sulla piegatura',code:'A',actor:'Secondo operatore'}
 );
 w.renderLotRows();w.LotEntryNotes.mount();w.LotActors.mount();await pause(40);
 assert.match(w.document.querySelector('.entry-identity').textContent,/Cliente aggiornato/);
 assert.match(w.document.querySelector('.lot-actor-content').textContent,/Secondo operatore/);
 const attribution=w.$('#lotRows .badge + .lot-row-actors');
 assert.deepEqual([...attribution.querySelectorAll('b')].map(e=>e.textContent),
  ['Operatrice <Entrata>','Operatrice cucito','Sistema · uscita automatica']);
 assert.equal(attribution.querySelector('entrata'),null);
 assert.equal(w.document.querySelectorAll('#lotRows .lot-row-actors').length,1);
 assert.equal(area.value,'Nota non ancora salvata');assert(calls<20);
 const list=w.document.createElement('details');
 list.id='floorProducts';list.open=true;list.innerHTML='<summary>Capi</summary><input type="search" value="BAR-A">';
 w.$('.lot-workspace').append(list);
 const search=list.querySelector('input');search.focus();search.setSelectionRange(2,4);
 w.LotEntryNotes.mount();
 assert.equal(list.nextElementSibling?.id,'washCarts');
 assert.equal(w.document.activeElement,search,'Moving the list below the scan section must preserve the search focus');
 assert.equal(search.selectionStart,2);assert.equal(search.selectionEnd,4);
 observers.forEach(x=>x.disconnect());await pause(0);
 dom.window.close();
 console.log('PASS observer settlement, encoded data, live history updates, unsaved notes and focus');
}
async function search(){
 const dom=fixture(),w=dom.window;
 const garments=Array.from({length:20000},(_,i)=>({id:'P'+i,barcode:'TAG'+i,name:'Utilizzatore '+i,type:'Camice',size:'M'}));
 Object.assign(garments.at(-1),{name:'D’Ambròsi Anna',barcodeAliases:['VECCHIO-19'],raw:{INIZIALI:'20241960C'}});
 w.db.garments=garments;w.current.rows=garments.slice(-183).map(g=>({code:g.id,state:'Entrato',processingName:'Percorso d\'esempio'}));w.current.rows[0].washed=true;
 Object.assign(w,{floor:{active:true,screen:'lot',phase:'entry',productsOpen:true,productPageSize:100},foldScope:l=>({rows:l.rows}),lotRowStatus:r=>r.state,lotCopyCodeButton:()=>'',flagBadges:()=>'',badge:escape,button:()=>'',arg:JSON.stringify,renderLotRows:()=>{},washBusy:false,productPageSizes:[10,50,100,1000]});w.F=w.floor;
 const workflow=fs.readFileSync('lot-workflow.js','utf8');
 w.eval(workflow.slice(workflow.indexOf('function lotProductSearch'),workflow.indexOf('\ndetail=function')));
 const source=fs.readFileSync('operator-view.js','utf8');w.eval(source.slice(source.indexOf('// Coalesce keyboard/scanner bursts'),source.indexOf('\nconst floorRows=')));
 w.eval(fs.readFileSync('lot-wash-list.js','utf8'));w.eval(fs.readFileSync('floor-route-selection.js','utf8'));
 w.eval(fs.readFileSync('lot-actors.js','utf8'));
 w.current.events.push({action:'Entrata · Senza lavaggio',code:'P19999',actor:'Operatore entrata'});
 const draw=w.F.drawProducts;let draws=0;w.F.drawProducts=function(...args){draws++;return draw.apply(this,args)};w.F.productList();
 assert.equal(w.document.querySelectorAll('[data-floor-product-code]').length,100);assert.match(w.$('#floorProductPage').textContent,/1 di 2/);
 w.F.productPage=2;w.F.drawProducts();assert.equal(w.document.querySelectorAll('[data-floor-product-code]').length,83);
 const input=w.$('#floorProductSearch');input.focus();const before=draws;
 for(const c of 'TAG19999'){input.value+=c;input.dispatchEvent(new w.Event('input'))}
 assert.equal(draws,before,'No synchronous table rebuilding per scanner character');await pause(160);assert.equal(draws,before+1);
 assert.equal(w.document.querySelectorAll('[data-floor-product-code]').length,1);assert.match(w.$('#floorProductCount').textContent,/1 capi trovati \/ 183/);assert.equal(w.document.activeElement,input);assert.equal(w.F.productPage,1);
 w.$('#floorRouteAll').click();assert.match(w.$('#floorRouteCount').textContent,/1 capi selezionati/);
 input.value='20241960C';input.dispatchEvent(new w.Event('input'));await pause(160);
 assert.equal(w.$('#floorProductCards [data-floor-product-code]')?.dataset.floorProductCode,'P19999','The legacy code kept in Iniziali must find the lot row');
 w.lotFilters={query:'20241960C',types:[],notes:'',state:'',flag:''};
 assert.equal(w.filteredLotRows()[0]?.code,'P19999','The office lot uses the same lookup');
 w.$('#floorRouteAll').click();assert.match(w.$('#floorRouteCount').textContent,/1 capi selezionati/);
 for(const query of ['VECCHIO 19','  anna d ambrosi  ','2024\u200b1960C']){
  input.value=query;input.dispatchEvent(new w.Event('input'));await pause(160);
  assert.equal(w.$('#floorProductCards [data-floor-product-code]')?.dataset.floorProductCode,'P19999');
 }
 w.F.setProductStatus('state:Uscito');
 assert.match(w.$('#floorProductCards').textContent,/esclusi dal filtro di stato/);
 w.F.setProductStatus('');
 assert.equal(w.$('#floorProductCards [data-floor-product-code]')?.dataset.floorProductCode,'P19999');
 const statusCell=w.$('#floorProductCards td[data-label="Stato e segnalazioni"]');
 assert.match(statusCell.textContent,/Entrato[\s\S]*Entrata: Operatore entrata/);
 assert.equal(w.$('#floorProductCards td[data-label="Codice"] .lot-row-actors'),null);
 input.value='Utilizzatore 198';input.dispatchEvent(new w.Event('input'));await pause(160);assert.equal(w.document.querySelectorAll('[data-floor-product-code]').length,83);assert.match(w.$('#floorRouteCount').textContent,/0 capi selezionati/);
 input.value='';input.dispatchEvent(new w.Event('input'));await pause(160);w.$('#floorRouteAll').click();assert.match(w.$('#floorRouteCount').textContent,/182 capi selezionati/,'Select all eligible records across both pages');
 w.current.rows[1].state='Uscito';w.F.drawProducts();assert(w.$('#floorProductStatus').textContent.includes('Uscito'),'State options update after data changes');
 input.value='no matches';input.dispatchEvent(new w.Event('input'));await pause(160);assert.match(w.$('#floorProductCards').textContent,/Nessun capo trovato/);
 // A note is not a lot row. Offer only a read-only link to the catalogue.
 let opened=null,release,lookups=0;
 w.current.notes='Da verificare\nTEST42AC';w.cloudRevision=5;
 w.ProductConsult={open:id=>opened=id};
 w.productsLookupForScan=async code=>{
  lookups++;
  if(code==='SLOW')return new Promise(resolve=>{release=resolve});
  return {rows:[{id:code,client:w.current.client,type:'Vestaglia AC'}]};
 };
 const find=code=>{
  input.value=code;input.dispatchEvent(new w.Event('input'));
  input.dispatchEvent(new w.KeyboardEvent('keydown',{key:'Enter',bubbles:true,cancelable:true}));
 };
 find('test42ac');await pause(280);
 const cards=w.$('#floorProductCards');
 assert.match(cards.textContent,/presente nelle note/);
 assert.match(cards.textContent,/non inserito nel lotto/);
 assert.equal(cards.querySelectorAll('[data-floor-product-code]').length,0);
 assert.equal(w.current.rows.length,183);
 cards.querySelector('button').click();assert.equal(opened,'TEST42AC');
 w.F.drawProducts();await pause(10);assert.equal(lookups,1);
 find('SLOW');await pause(280);find('TAG19999');
 release({rows:[{id:'SLOW'}]});await pause(20);
 assert.equal(cards.querySelector('[data-floor-product-code]').dataset.floorProductCode,'P19999');
 assert.doesNotMatch(cards.textContent,/SLOW/);
 assert(w.$('#floorProducts').open);
 w.$('#floorClearProductSearch').click();assert.equal(input.value,'');
 assert.equal(cards.querySelectorAll('[data-floor-product-code]').length,100);
 assert.equal(w.document.activeElement,input);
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
 Object.assign(w,{scanTimer:null,scrollTo:()=>{},requestAnimationFrame:()=>{}});
 w.eval(workflow.slice(workflow.indexOf('function redrawLotKeepingScan'),workflow.indexOf('async function lotAtomicRequest')));
 const scanner=w.$('#scan');
 scanner.value='NEXT-PARTIAL';
 w.redrawLotKeepingScan();
 const afterScan=w.$('#floorProductSearch');
 assert.equal(w.$('#floorProducts').open,true);
 assert.equal(w.document.activeElement,afterScan,'A scan finishing in the background must keep focus on the lot search');
 assert.equal(afterScan.value,'TAG19999');
 assert.equal(afterScan.selectionStart,3);assert.equal(afterScan.selectionEnd,5);
 assert.equal(scanner.value,'NEXT-PARTIAL');
 Object.assign(w.current.rows.at(-1),{state:'Uscito',foldedAt:'2026-12-21T11:00:00Z',foldedBy:'Operatore piegatura'});
 w.current.events.push({action:'Uscita · Restituzione al cliente come scarto',code:'P19999',actor:'Operatrice uscita'});
 w.F.drawProducts();
 const finished=w.$('#floorProductCards td[data-label="Stato e segnalazioni"] .lot-row-actors');
 assert.deepEqual([...finished.querySelectorAll('b')].map(e=>e.textContent),
  ['Operatore entrata','Operatore piegatura','Operatrice uscita']);
 scanner.focus();
 w.redrawLotKeepingScan();
 assert.equal(w.document.activeElement,scanner,'Sequential scans must keep scanner focus');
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

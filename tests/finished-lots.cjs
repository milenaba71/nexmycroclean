const fs=require('fs'),assert=require('node:assert/strict'),{JSDOM}=require('jsdom');
const dom=new JSDOM('<div id="floorLotSearchCount"></div><div id="floorLotResults" class="floor-lots"></div>',{runScripts:'outside-only'}),w=dom.window,d=w.document;
Object.assign(w,{$:s=>d.querySelector(s),F:{phase:'entry'},lotSearchText:s=>s.toLowerCase(),esc:String,lotno:l=>'L.'+l.id,lotOrderMarkup:()=>'',lotDate:String,openRows:l=>l.rows.filter(r=>!['Uscito','Dismesso'].includes(r.state)),deliveryKey:l=>l.due||'9999',lotDeliveryDate:String});
const history=fs.readFileSync('lot-history.js','utf8');w.eval(history.slice(history.indexOf('function lotStatus('),history.indexOf('\nsummary=lotStatus')));
const source=fs.readFileSync('operator-view.js','utf8');w.eval(source.slice(source.indexOf('function lotSignal('),source.indexOf('\n',source.indexOf('function lotSignal('))));w.eval(source.slice(source.indexOf('F.drawLotResults=function(){'),source.indexOf('F.openLot=async')));
const lots=[{id:1,client:'Finito',rows:[{state:'Uscito'}]},{id:2,client:'Vuoto',rows:[]},{id:80,client:'Agrate',rows:[...Array.from({length:182},()=>({state:'Uscito'})),{state:'Entrato',completed:true,repair:false,relabel:false}]},{id:4,client:'Dismesso',rows:[{state:'Dismesso'}]},{id:5,client:'Piegato',rows:[{state:'In lavorazione',completed:true,foldedAt:'2026-12-04'}]}];
const before=JSON.stringify(lots);w.F.lotSearchRows=lots.map(lot=>({lot,text:lot.client.toLowerCase()}));w.F.drawLotResults();
const ids=()=>Array.from(d.querySelectorAll('[data-floor-lot-id]'),b=>Number(b.dataset.floorLotId));
assert.deepEqual(ids(),[2,80,5]);assert.match(d.querySelector('[data-floor-lot-id="80"]').textContent,/182 usciti · 1 da completare/);
w.F.phase='finished';w.F.drawLotResults();assert.deepEqual(ids(),[1,4]);assert.match(d.querySelector('[data-floor-lot-id="1"]').getAttribute('onclick'),/'finished'/);assert.match(d.querySelector('#floorLotSearchCount').textContent,/2 lotti trovati su 2/);
w.F.lotQuery='dismesso';w.F.drawLotResults();assert.deepEqual(ids(),[4]);assert.equal(JSON.stringify(lots),before,'Views must not mark pending garments as delivered');
w.F.lotQuery='';lots[2].rows.at(-1).state='Uscito';w.F.drawLotResults();assert.deepEqual(ids(),[1,80,4]);w.F.phase='entry';w.F.drawLotResults();assert.deepEqual(ids(),[2,5]);
// Office uses the same completion classification; the default excludes finished lots.
Object.assign(w,{db:{lots,garments:[]},lotListState:'active',lotMetric:'',lotListSearch:'',lotDeliveryOrder:(a,b)=>a.id-b.id,matchesLotMetric:()=>true});const office=fs.readFileSync('office-lots.js','utf8');w.eval(office.slice(0,office.indexOf('const officePreviousLotListRows')));assert.deepEqual(Array.from(w.officeLotRows(),l=>l.id),[2,5]);w.lotListState='Chiuso';assert.deepEqual(Array.from(w.officeLotRows(),l=>l.id),[1,4,80]);w.lotListState='';assert.equal(w.officeLotRows().length,5);

// Uscita shows the remaining garments beside the total, including garments still in work.
const partialLot={id:81,client:'Parziale',rows:[
 {state:'Uscito'},{state:'Dismesso'},{state:'Entrato',repair:true},{state:'In lavorazione',completed:true}
]};
const card81=()=>d.querySelector('[data-floor-lot-id="81"]');
w.F.phase='out';
w.F.lotSearchRows=[{lot:partialLot,text:'parziale'}];
w.F.drawLotResults();
assert.match(card81().textContent,/4 capi nel lotto · 2 capi mancanti/);
partialLot.rows[3].state='Uscito';
w.F.drawLotResults();
assert.match(card81().textContent,/4 capi nel lotto · 1 capo mancante/);
w.F.phase='entry';w.F.drawLotResults();
assert.doesNotMatch(card81().textContent,/capo mancante/);
partialLot.rows[2].state='Uscito';
w.F.phase='out';w.F.drawLotResults();
assert.equal(card81(),null);
console.log('PASS Uscita shows the current remaining count, excludes delivered and dismissed garments, and hides completed lots');
dom.window.close();console.log('PASS dedicated finished list and office filters: completed/discarded only, empty and folded lots stay active, 182/183 stays active until last exit, search, no record mutations');

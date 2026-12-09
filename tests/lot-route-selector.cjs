const fs=require('fs'),assert=require('node:assert/strict'),{JSDOM}=require('jsdom');
(async()=>{
const dom=new JSDOM('<main id="app"></main><input id="scan"><dialog id="modal"></dialog>',{runScripts:'dangerously'}),w=dom.window;
Object.assign(w,{$:s=>w.document.querySelector(s),esc:String,washChoice:'old|m',washState:{},washBusy:false,stage:'Entrata',cloudRevision:9,chosenProcessing:'oldProcessing',current:{id:112,rows:[{code:'A',state:'Entrato'},{code:'B',state:'Entrato'}]},lotWritable:()=>true,userCan:()=>true,lotBusy:()=>false,lotMutationAllowed:()=>true,washMachineBusy:()=>false,washOptions:()=>[{key:'old|m',processingId:'oldProcessing',t:{id:'old',name:'Lavaggio attuale',value:50},m:{id:'m',name:'LS 1',capacity:50}},{key:'new|m',processingId:'newProcessing',t:{id:'new',name:'DEC 2',value:0.1},m:{id:'m',name:'LS 1',capacity:50}}],ensureProcessing:()=>[{id:'label',name:'Etichettare',wash:false,active:true}],selected:()=>['A'],calls:[],save:()=>{},washRender:()=>{},notify:m=>w.notice=m,cloudFlush:async()=>{},cloudRequest:async()=>({revision:9,db:{lots:[JSON.parse(JSON.stringify(w.current))]}}),cloudAccept:()=>{},detail:()=>{},washMessage:e=>e.message,washRpc:async(a,p)=>{w.calls.push({a,p});if(a==='update_route'){if(w.fail)throw Error('ROUTE_ALREADY_STARTED');return {routeUpdated:1}}return {}}});
const src=fs.readFileSync('wash-batches.js','utf8');w.eval(src.split('\n').filter(l=>l.startsWith('entryProcessing=function()')||l.startsWith('function washSelect(')).join('\n'));
w.eval(src.split('// Apply the chosen entry route atomically to the selected garments.')[1].split('// Edit a pending cart')[0]);
w.$('#app').innerHTML=w.entryProcessing();w.eval(fs.readFileSync('searchable-selects.js','utf8'));await new Promise(r=>setTimeout(r,0));
const select=w.$('#entryProcessing');assert.equal(select.hidden,false);assert.equal(select.hasAttribute('data-search-enhanced'),false);
function choose(value){select.value=value;select.dispatchEvent(new w.Event('change',{bubbles:true}))}
choose('new|m');await w.washUpdateSelectedRoute();assert.deepEqual(JSON.parse(JSON.stringify(w.calls.find(c=>c.a==='update_route').p)),{lotId:112,codes:['A'],revision:9,programId:'new',machineId:'m'});
w.calls=[];choose('plain:label');await w.washUpdateSelectedRoute();assert.deepEqual(JSON.parse(JSON.stringify(w.calls.find(c=>c.a==='update_route').p)),{lotId:112,codes:['A'],revision:9,processingId:'label'});
w.calls=[];w.selected=()=>[];await w.washUpdateSelectedRoute();assert.match(w.notice,/Seleziona i capi/);assert.equal(w.calls.length,0);
// Reparto: actual product checkbox and modal, with searchable-selects still active.
w.db={garments:[{id:'A',type:'CASACCA'},{id:'B',type:'PANTALONE'}]};w.productBarcode=g=>g?.id||'';w.lotno=l=>'L.'+l.id;
w.floor={active:true,screen:'lot',phase:'entry',matchesProductStatus:()=>true,drawProducts(){w.$('#app').innerHTML='<div id="floorProductCards"><table><tbody><tr data-floor-product-code="A"><td>A</td></tr><tr data-floor-product-code="B"><td>B</td></tr></tbody></table></div>'}};
w.show=html=>w.$('#modal').innerHTML=html;w.$('#modal').close=()=>w.$('#modal').removeAttribute('open');
w.eval(fs.readFileSync('floor-route-selection.js','utf8'));w.floor.drawProducts();
const pick=w.$('[data-floor-route-pick="B"]');pick.checked=true;pick.dispatchEvent(new w.Event('change'));w.$('#floorRouteChange').click();await new Promise(r=>setTimeout(r,0));
const route=w.$('#floorRouteChoice');assert.equal(route.hidden,false);assert.equal(route.hasAttribute('data-search-enhanced'),false);route.value='new|m';w.fail=true;
await w.$('#floorRouteForm').onsubmit({preventDefault(){}});assert.match(w.$('#floorRouteError').textContent,/già avviati/);assert.match(w.$('#floorRouteCount').textContent,/1 capi/);assert.equal(w.$('#floorRouteChoice').disabled,false);
w.fail=false;w.calls=[];await w.$('#floorRouteForm').onsubmit({preventDefault(){}});assert.deepEqual(JSON.parse(JSON.stringify(w.calls.find(c=>c.a==='update_route').p)),{lotId:112,codes:['B'],revision:9,programId:'new',machineId:'m'});assert.match(w.$('#floorRouteCount').textContent,/0 capi/);
w.stage='Uscita';w.calls=[];let error='';await w.washUpdateSelectedRoute(['A'],'new|m',112,m=>error=m);assert.match(error,/fase Entrata/);assert.equal(w.calls.length,0);
dom.window.close();console.log('PASS office and department native route selectors with enhancer, exact selected-product payloads, no-wash route, empty selection, visible server errors and preserved selection, phase guard');
})().catch(e=>{console.error(e);process.exit(1)});

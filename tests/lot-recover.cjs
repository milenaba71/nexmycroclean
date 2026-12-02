const fs=require('node:fs'),assert=require('node:assert/strict'),vm=require('node:vm');
const {JSDOM}=require('jsdom');
const dom=new JSDOM('<nav id="nav"></nav><main id="app"><div id="historyLotTable"></div></main>',{runScripts:'outside-only'}),w=dom.window;
const run=code=>vm.runInContext(code,dom.getInternalVMContext());
const lot={id:7,client:'Esempio',archived:true,archivedAt:'2026-12-01',archiveReason:'Completato',rows:[{code:'P1',state:'Uscito',washed:true,repairWork:[{completedAt:'2026-12-01'}]}],events:[{action:'Uscita',actor:'Operatrice Uno'}]};
Object.assign(w,{db:{lots:[lot]},cloudUser:null,current:null,page:'Lotti',lotActionBusy:false,scanQueue:[],messages:[],flushes:0,permitted:true,
 $:s=>w.document.querySelector(s),esc:s=>String(s||''),lotno:l=>'L.'+l.id,lotWritable:()=>w.permitted,userCan:()=>w.permitted,lotMutationAllowed:()=>!w.lotActionBusy,
 render:()=>{},detail:()=>{},cloudDecorate:()=>{},notify:s=>w.messages.push(s),cloudFlush:async()=>{w.flushes++;},log:action=>w.current.events.push({action,actor:'Operatrice Due'}),floor:{active:false}
});
run(fs.readFileSync('lot-history.js','utf8'));w.cloudUser={email:'operator@example.test'};
w.renderLotList(true);assert(w.$('#historyLotTable').textContent.includes('Recupera lotto'));assert(w.$('#historyLotTable').textContent.includes('Esempio'),'completed archived lots visible by default');
const rows=JSON.stringify(lot.rows),event=JSON.stringify(lot.events[0]);
(async()=>{
 run("lotListSearch='esclude';lotListState='Aperto';lotMetric='entry';");
 await w.restoreArchivedLot(7);assert.equal(lot.archived,false);assert.equal(JSON.stringify(lot.rows),rows);assert.equal(JSON.stringify(lot.events[0]),event);assert.equal(lot.archiveReason,'Completato');assert.equal(lot.events.length,2);assert.equal(lot.events[1].actor,'Operatrice Due');assert(lot.restoredAt);assert.equal(w.page,'Lotti');assert.equal(run('lotListSearch+lotListState+lotMetric'),'');assert.equal(w.lotActionBusy,false);
 await w.restoreArchivedLot(7);assert.equal(lot.events.length,2,'repeat recovery must not add another event');
 lot.archived=true;w.permitted=false;const calls=w.flushes;await w.restoreArchivedLot(7);assert.equal(lot.archived,true);assert.equal(w.flushes,calls);
 w.permitted=true;w.floor={active:true,phase:'fold',screen:'lot',draw(){w.drawn=true;}};await w.restoreArchivedLot(7);assert.equal(w.page,'Reparto');assert.equal(w.floor.screen,'lots');assert.equal(w.floor.phase,'fold');assert.equal(w.drawn,true);
 await w.restoreArchivedLot(999);assert(w.messages.at(-1).includes('non trovato'));assert.equal(w.lotActionBusy,false);
 lot.archived=true;w.cloudFlush=async()=>{throw Error('Connessione non disponibile');};await w.restoreArchivedLot(7);assert.equal(lot.archived,true);assert.equal(w.lotActionBusy,false);assert.equal(w.messages.at(-1),'Connessione non disponibile');
 dom.window.close();console.log('PASS recover lot: visible completed archives, preserved rows/history, audit event, filters, permissions, idempotency, department navigation and errors.');
})().catch(e=>{console.error(e);dom.window.close();process.exitCode=1;});

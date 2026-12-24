const fs=require('fs'),vm=require('vm'),assert=require('node:assert/strict'),{JSDOM}=require('jsdom');
const src=fs.readFileSync('cloud.js','utf8'),core=src.slice(0,src.indexOf('async function createLot('));
const clone=x=>JSON.parse(JSON.stringify(x));
const initial={garments:[{id:'p',wash:4,history:[],name:'old'}],clientRecords:[],processing:[],lots:[{id:1,notes:'old',rows:[{code:'a',state:'In lavorazione',completed:false},{code:'b',state:'In lavorazione',completed:false}],events:[]}]};
function server(){return {db:clone(initial),revision:1,saves:0,fail:false,drop:false,async request(action,p){if(!action)return {db:clone(this.db),revision:this.revision,user:{email:'a@test.invalid'}};if(this.fail)throw new TypeError('Failed to fetch');if(p.revision!==this.revision)throw Object.assign(Error('conflict'),{status:409});this.saves++;for(const [key,rows] of Object.entries(p.changes)){let m=new Map(this.db[key].map(r=>[r.id,r]));for(const r of rows)m.set(r.id,clone(r));this.db[key]=[...m.values()]}this.revision++;if(this.drop){this.drop=false;throw new TypeError('Connection lost after commit')}return {revision:this.revision,savedLots:p.changes.lots?.map(l=>clone(this.db.lots.find(x=>x.id===l.id)))||[]}}}}
function app(s,email='a@test.invalid'){
 const dom=new JSDOM('<div id="app"><input id="draft" value="bozza"><textarea id="notes">testo aperto</textarea></div><dialog id="modal" open><input id="modalDraft" value="scheda aperta"></dialog><div id="cloudState"></div>',{runScripts:'outside-only',url:'https://test.invalid'}),w=dom.window;
 Object.assign(w,{$:q=>w.document.querySelector(q),db:clone(s.db),current:null,esc:x=>String(x??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c])),show(){throw Error('must not replace open modal')},notify(){},download(){},render(){throw Error('must not redraw')},appSupabase:{}});
 w.eval=code=>vm.runInContext(code,dom.getInternalVMContext());w.eval(core);w.data=clone(s.db);w.eval(`cloudBase=clone(data);db=clone(data);cloudRevision=${s.revision};cloudUser={email:${JSON.stringify(email)}};current=db.lots[0]`);w.cloudRequest=(...args)=>s.request(...args);return {w,dom,close:()=>dom.window.close()};
}
const tick=()=>new Promise(r=>setTimeout(r,0));async function settle(w){for(let i=0;i<500;i++){await tick();if(!w.eval('cloudBusy'))return}throw Error('save did not settle')}
(async()=>{
 const s=server(),a=app(s),b=app(s),field=a.w.document.querySelector('#draft'),modal=a.w.document.querySelector('#modalDraft');field.value='bozza non inviata';field.focus();
 a.w.eval("db.lots[0].rows[0].completed=true;db.lots[0].events.push({code:'a',action:'fold',actor:'a'});save()");
 b.w.eval("db.lots[0].rows[1].completed=true;db.lots[0].events.push({code:'b',action:'fold',actor:'b'});save()");
 await settle(a.w);await settle(b.w);assert(s.db.lots[0].rows.every(r=>r.completed));assert.equal(s.db.lots[0].events.length,2);assert.equal(s.db.garments[0].wash,4);assert(!b.w.eval('cloudStopped'));assert.equal(a.w.document.querySelector('#draft'),field);assert.equal(field.value,'bozza non inviata');assert.equal(a.w.document.querySelector('#modalDraft'),modal);assert.equal(a.w.document.activeElement,field);
 // New rows and append-only history from two operators merge; actual collisions do not.
 let base=clone(initial),local=clone(base),remote=clone(base);local.lots[0].rows.push({code:'c'});remote.lots[0].rows.push({code:'d'});local.garments[0].history.push({at:1,actor:'a'});remote.garments[0].history.push({at:2,actor:'b'});
 let merged=a.w.cloudRebaseSnapshot(base,local,remote);assert.equal(merged.lots[0].rows.length,4);assert.equal(merged.garments[0].history.length,2);
 remote.lots[0].rows[0].completed=true;local.lots[0].rows[0].completed='other';assert.throws(()=>a.w.cloudRebaseSnapshot(base,local,remote),/stesso dato/);
 // Network failure retains the failed first snapshot and edits made while stopped.
 const n=server(),c=app(n);n.fail=true;c.w.eval("db.lots[0].notes='first edit';save()");await settle(c.w);assert(c.w.eval('cloudStopped'));assert.equal(c.w.eval('cloudQueue.length'),1);assert(c.w.sessionStorage.getItem('mycro-pending-v1:a@test.invalid'));assert(c.w.document.querySelector('#modal').open);
 c.w.eval("db.lots[0].rows[0].completed=true;save()");assert.equal(c.w.eval('cloudQueue.length'),2);
 const journal=c.w.sessionStorage.getItem('mycro-pending-v1:a@test.invalid');c.close();
 // The same user's reload can restore both queued operations; another user cannot.
 const other=app(n,'other@test.invalid');other.w.sessionStorage.setItem('mycro-pending-v1:a@test.invalid',journal);other.w.cloudOfferRecovery();assert.equal(other.w.eval('cloudQueue.length'),0);other.close();
 const d=app(n);d.w.sessionStorage.setItem('mycro-pending-v1:a@test.invalid',journal);d.w.cloudOfferRecovery();assert.equal(d.w.eval('cloudQueue.length'),2);assert.equal(d.w.db.lots[0].notes,'first edit');d.w.eval("db.lots[0].rows[1].completed=true;save()");assert.equal(d.w.eval('cloudQueue.length'),3);
 n.fail=false;await d.w.cloudRetrySave();assert.equal(n.db.lots[0].notes,'first edit');assert(n.db.lots[0].rows.every(r=>r.completed));assert.equal(d.w.eval('cloudQueue.length'),0);assert.equal(d.w.sessionStorage.getItem('mycro-pending-v1:a@test.invalid'),null);
 // An acknowledged-lost save is reconciled, not applied twice.
 const u=server(),e=app(u);u.drop=true;e.w.eval("db.garments[0].wash=5;db.garments[0].history.push({at:1,action:'wash'});save()");await settle(e.w);assert.equal(u.saves,1);assert(e.w.eval('cloudStopped'));await e.w.cloudRetrySave();assert.equal(u.saves,1);assert.equal(u.db.garments[0].wash,5);assert.equal(u.db.garments[0].history.length,1);
 // Same-field conflicts require one explicit choice, with the original screen intact.
 const q=server(),f=app(q);q.db.lots[0].notes='colleague';q.revision++;f.w.eval("db.lots[0].notes='my note';save()");await settle(f.w);assert(f.w.eval('cloudStopped'));assert.equal(q.db.lots[0].notes,'colleague');assert(f.w.document.querySelector('[data-choice="remote"]'));
 f.w.document.querySelector('[data-choice="remote"]').click();await settle(f.w);assert.equal(q.db.lots[0].notes,'colleague');assert.equal(f.w.db.lots[0].notes,'colleague');assert(!f.w.eval('cloudStopped'));assert(f.w.document.querySelector('#modal').open);
 // Compact snapshots cannot misclassify an edited product as deleted.
 const p=server(),g=app(p);p.db.lots[0].notes='another update';p.revision++;g.w.cloudRequest=async(action,arg)=>{const r=await p.request(action,arg);if(!action)r.db.garments=[];return r};g.w.productsRead=async args=>({revision:p.revision,rows:p.db.garments.filter(r=>args.ids.includes(r.id))});g.w.eval("db.garments[0].name='changed';save()");await settle(g.w);assert(!g.w.eval('cloudStopped'));assert.equal(p.db.garments[0].name,'changed');
 // Another save may invalidate the product read between the two rebase requests.
 const h=server(),hydrating=app(h);h.revision++;
 let reads=0;
 hydrating.w.cloudRequest=async(action,arg)=>{
  const result=await h.request(action,arg);
  if(!action)result.db.garments=[];
  return result;
 };
 hydrating.w.productsRead=async ()=>{
  if(++reads===1){
   h.db.lots[0].notes='updated during hydration';h.revision++;
   throw Object.assign(Error('I dati sono cambiati. Aggiorna e riprova.'),{status:409});
  }
  return {revision:h.revision,rows:clone(h.db.garments)};
 };
 hydrating.w.eval("db.garments[0].name='kept after hydration conflict';save()");
 await settle(hydrating.w);assert.equal(reads,2);assert.equal(h.saves,1);
 assert.equal(h.db.garments[0].name,'kept after hydration conflict');
 assert.equal(h.db.lots[0].notes,'updated during hydration');assert(!hydrating.w.eval('cloudStopped'));hydrating.close();
 // A newly created record survives reload after a lost acknowledgement.
 const ns=server(),na=app(ns);ns.drop=true;na.w.eval("db.garments.push({id:'new',name:'new product'});save()");await settle(na.w);const nj=na.w.sessionStorage.getItem('mycro-pending-v1:a@test.invalid');na.close();const nb=app(ns);nb.w.sessionStorage.setItem('mycro-pending-v1:a@test.invalid',nj);nb.w.cloudOfferRecovery();await nb.w.cloudRetrySave();assert.equal(ns.saves,1);assert.equal(ns.db.garments.filter(r=>r.id==='new').length,1);assert.equal(nb.w.eval('cloudRevision'),ns.revision);nb.close();
 // Ten simultaneous operators updating separate rows retain every edit.
 const many=server();many.db.lots[0].rows=Array.from({length:10},(_,i)=>({code:String(i),completed:false}));const clients=Array.from({length:10},()=>app(many));clients.forEach((c,i)=>c.w.eval(`db.lots[0].rows[${i}].completed=true;save()`));await Promise.all(clients.map(c=>settle(c.w)));for(const c of clients)if(c.w.eval('cloudStopped'))await c.w.cloudRetrySave();assert(many.db.lots[0].rows.every(r=>r.completed));for(const c of clients)c.close();
 // A newer revision already observed by polling is reconciled before sending a write.
 const running=server(),stats={conflicts:0,recovered:0,stopped:0};
 const browser1=app(running),browser2=app(running);
 browser2.w.cloudRequest=async(action,arg)=>{
  try{return await running.request(action,arg)}
  catch(error){if(error.status===409)stats.conflicts++;throw error}
 };
 browser1.w.eval("db.garments[0].name='anagrafica aggiornata';save()");
 await settle(browser1.w);
 browser2.w.eval(`cloudObservedRevision=${running.revision};db.lots[0].rows[0].completed=true;save()`);
 await settle(browser2.w);
 assert.equal(stats.conflicts,0);
 assert.equal(running.db.garments[0].name,'anagrafica aggiornata');
 assert.equal(running.db.lots[0].rows[0].completed,true);
 assert(browser2.w.eval('db.lots[0]!==cloudBase.lots[0] && db.lots[0].rows[0]!==cloudBase.lots[0].rows[0]'));
 await running.request('save',{revision:running.revision,changes:{lots:[
  {...clone(running.db.lots[0]),rows:running.db.lots[0].rows.map((row,index)=>index===1?{...row,completed:true}:row)}
 ]}});
 browser2.w.eval("db.lots[0].notes='nota indipendente';save()");
 await settle(browser2.w);
 assert.equal(stats.conflicts,1);assert.equal(running.db.lots[0].notes,'nota indipendente');
 if(!browser2.w.eval('cloudStopped'))stats.recovered++;
 await running.request('save',{revision:running.revision,changes:{garments:[{...running.db.garments[0],name:'primo valore'}]}});
 browser2.w.eval("db.garments[0].name='secondo valore';save()");await settle(browser2.w);
 assert.equal(stats.conflicts,2);assert.equal(running.db.garments[0].name,'primo valore');
 if(browser2.w.eval('cloudStopped'))stats.stopped++;
 assert.deepEqual(stats,{conflicts:2,recovered:1,stopped:1});
 browser1.close();browser2.close();
 console.log('Same-account saves',JSON.stringify({prevented:1,...stats}));
 for(const x of [a,b,d,e,f,g])x.close();
 console.log('PASS concurrent rows/events/history, protected DOM/focus/modal, failed queue retention, reload recovery, user isolation, acknowledgement loss, explicit conflict choice, compact product hydration and unchanged counters');
})().catch(e=>{console.error(e);process.exit(1)});

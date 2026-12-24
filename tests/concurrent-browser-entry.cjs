const assert = require('node:assert/strict');
const fs = require('node:fs');
const { chromium } = require(process.env.PLAYWRIGHT_PATH || 'playwright');

const source = name => fs.readFileSync(name, 'utf8');
const workflow = source('lot-workflow.js');
const queue = workflow.slice(workflow.indexOf('function scanReviewPrefix'), workflow.indexOf('function renderScanFeedback'));
const cloud = source('cloud.js');
const reconnect = cloud.slice(cloud.indexOf("window.addEventListener('online'"), cloud.indexOf("window.addEventListener('beforeunload'"));
const batch = source('entry-barcode-batch.js');
const scope = 'mycro-entry-barcode-batch-v1:shared%40test.invalid:212';
const received = new Map();
const delay = ms => new Promise(resolve => setTimeout(resolve, ms));

async function station(browserContext, session) {
 const page = await browserContext.newPage();
 const failures = [];
 page.on('pageerror', error => failures.push(error.message));
 await page.route('https://nex.test/', route => route.fulfill({ contentType: 'text/html',
  body: '<div id="app"><button id="entryNewProduct">Nuovo prodotto</button><div id="scanFeedback"></div></div><dialog id="modal"></dialog>' }));
 await page.exposeFunction('serverRecord', async code => {
  received.set(code, (received.get(code)||0)+1);
  if (code.startsWith('LOST-')) return { lost: true };
  await delay(35);
  return { ok: true };
 });
 await page.goto('https://nex.test/');
 await page.evaluate(sessionId => {
  Object.assign(window, {
   cloudUser: { email: 'shared@test.invalid', session: sessionId },
   current: { id: 212, client: 'Cliente test', rows: [] }, stage:'Entrata',
   scanQueue: [], scanResults: [], scanErrors: [], lotPicks: new Set(),
   activeScanJob: null, scanningBatch: false, lotActionBusy: false, cloudStopped: false, cloudQueue: [],
   washBusy: false, washState: {}, washChoice: 'PROG|MACCHINA',
   $: selector => document.querySelector(selector), esc: String, lotno: lot => String(lot.id),
   lotWritable: () => true, userCan: permission => permission==='lots_work',
   lotBusy: () => scanningBatch||scanQueue.length>0, resolveBarcode: value => value,
   selectedProcessing: () => ({ id:'PROC' }), catalogRows: () => [{ id:'TYPE', name:'Pantalone', active:true }],
   show(html) { const modal=$('#modal');modal.innerHTML=html;if(!modal.open)modal.showModal(); },
   renderScanFeedback() {}, redrawLotKeepingScan() {}, restoreEntryScanFocus() {},
   cloudPersistPending() {}, notify() {}, exitAlreadyRecorded: () => false,
   async checkedProcess(code) {
    const result = await window.serverRecord(code);
    if(result.lost)throw new TypeError('Connessione persa dopo il salvataggio');
    return null;
   },
  });
 }, session);
 await page.addScriptTag({ content: [queue,reconnect,batch].join(String.fromCharCode(10)) });
 const submit = async codes => {
  if(!await page.locator('#entryBatchInput').count())await page.locator('#entryBarcodeBatch').click();
  for(const code of codes){
   await page.locator('#entryBatchInput').fill(code);
   await page.locator('#entryBatchInput').press('Enter');
  }
  await page.locator('#entryBatchType').selectOption('TYPE');
  await page.locator('#entryBatchOwner').selectOption('client');
  await page.locator('#entryBatchSave').click();
 };
 const summary = async () => {
  await page.waitForFunction(() => document.querySelector('#entryBatchClose')!==null);
  const data = await page.evaluate(key => {
   const selected=sessionStorage.getItem(key);
   return { selected, items:JSON.parse(localStorage.getItem(key+':'+selected)).items };
  }, scope);
  assert.deepEqual(failures,[]);
  return data;
 };
 return {page,submit,summary};
}

(async()=>{
 const options={executablePath:process.env.CHROMIUM_PATH||'/usr/bin/chromium',args:['--no-sandbox','--disable-dev-shm-usage']};
 const first=await chromium.launch(options),second=await chromium.launch(options);
 try{
  const profile=await first.newContext(),other=await second.newContext(),remote=await second.newContext();
  const a=await station(profile,'same-browser-session'),b=await station(profile,'same-browser-session');
  const c=await station(other,'other-browser-session'),d=await station(remote,'separate-profile-session');
  await Promise.all([a.submit(['A-1','A-2','A-3']),b.submit(['B-1','B-2']),c.submit(['C-1'])]);
  const [resultsA,resultsB,resultsC]=await Promise.all([a.summary(),b.summary(),c.summary()]);
  assert.notEqual(resultsA.selected,resultsB.selected);
  for(const [result,prefix,total] of [[resultsA,'A',3],[resultsB,'B',2],[resultsC,'C',1]]){
   assert.equal(result.items.length,total);assert(result.items.every(item=>item.code.startsWith(prefix+'-')&&item.state==='confirmed'));
  }
  assert.equal(await b.page.evaluate(key=>Object.keys(localStorage).filter(k=>k.startsWith(key+':')).length,scope),2);
  await a.page.locator('#entryBatchNew').click();
  await a.submit(['LOST-TAB']);
  const uncertain=await a.summary();
  assert.equal(uncertain.items[0].state,'review');
  assert.equal(await a.page.evaluate(()=>scanReviewRecords(212).length),1);
  assert.equal(await b.page.evaluate(()=>scanReviewRecords(212).length),0);
  await remote.setOffline(true);
  await d.submit(['OFFLINE-1','OFFLINE-2','LOST-ACK']);
  await d.page.waitForFunction(() => scanQueue.length===3&&!scanningBatch);
  assert.equal(received.has('OFFLINE-1'),false);
  assert.equal(await a.page.evaluate(()=>cloudUser.session),'same-browser-session');
  assert.equal(await c.page.evaluate(()=>cloudUser.session),'other-browser-session');
  await remote.setOffline(false);
  await d.page.waitForFunction(() => scanQueue.length===0&&!scanningBatch);
  const result=await d.summary();
  assert.deepEqual(result.items.map(item=>item.state),['confirmed','confirmed','review']);
  assert.equal(await d.page.evaluate(()=>scanReviewRecords(212)[0].job.code),'LOST-ACK');
  assert.equal([...received.values()].length,10);
  assert([...received.values()].every(count=>count===1));
  console.log(JSON.stringify({sharedProfileTabs:2,browserProcesses:2,profiles:3,submittedOnce:10,resumedAfterOffline:3,uncertainForReview:2}));
 }finally{await first.close();await second.close();}
})().catch(error=>{console.error(error);process.exitCode=1;});

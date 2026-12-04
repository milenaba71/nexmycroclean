const fs=require('fs'),vm=require('vm'),assert=require('node:assert/strict');
const src=fs.readFileSync('product-paging.js','utf8');
function setup(){let reads=0,refreshes=0;const c={page:'Prodotti',current:null,cloudRevision:1,cloudBusy:false,cloudStopped:false,cloudQueue:[],cloudFlush:async()=>{},cloudRequest:async()=>({revision:2}),cloudAccept:r=>{refreshes++;c.cloudRevision=r.revision},productsRead:async()=>{reads++;if(c.cloudRevision===1)throw Error('I dati sono cambiati. Premi Aggiorna dati prima di continuare.');return {rows:[{id:'A'}]}}};vm.createContext(c);vm.runInContext(src.slice(src.indexOf('async function productsReadScreen'),src.indexOf('function productsHydrate')),c);return {c,counts:()=>({reads,refreshes})};}
(async()=>{
 let {c,counts}=setup();assert.equal((await c.productsReadScreen({filters:{client:'MICRON  VIMERCATE'}})).rows[0].id,'A');assert.deepEqual(counts(),{reads:2,refreshes:1});
 ({c,counts}=setup());c.productsRead=async()=>{throw Error('I dati sono cambiati.')};await assert.rejects(()=>c.productsReadScreen({}),/I dati sono cambiati/);assert.equal(counts().refreshes,2);
 ({c,counts}=setup());c.cloudRequest=async()=>{c.cloudQueue.push({dirty:true});return {revision:2}};await assert.rejects(()=>c.productsReadScreen({}),/Salvataggio/);assert.equal(counts().refreshes,0);
 ({c,counts}=setup());c.cloudRequest=async()=>{c.page='Lotti';return {revision:2}};await assert.rejects(()=>c.productsReadScreen({}),/Schermata/);assert.equal(counts().refreshes,0);
 ({c,counts}=setup());c.productsRead=async()=>{throw Error('FORBIDDEN')};await assert.rejects(()=>c.productsReadScreen({}),/FORBIDDEN/);assert.equal(counts().refreshes,0);
 console.log('PASS automatic display refresh, bounded retries, no overwrite of pending edits, navigation and permissions');
})().catch(e=>{console.error(e);process.exit(1)});

const fs=require('fs'),assert=require('node:assert/strict');
const {JSDOM}=require(process.env.JSDOM_PATH||'jsdom');
const tick=()=>new Promise(resolve=>setTimeout(resolve,0));
async function setup(enabled){
 const dom=new JSDOM('<div id="app"></div>',{runScripts:'outside-only'}),w=dom.window,calls=[];
 w.HTMLDialogElement.prototype.showModal=function(){this.open=true};w.HTMLDialogElement.prototype.close=function(){this.open=false;this.onclose?.()};
 w.cloudUser={role:'admin',permissions:{assistant_edit:enabled}};w.userCan=()=>w.cloudUser?.isSuperAdmin===true||w.cloudUser?.permissions?.assistant_edit===true;w.cloudDecorate=()=>{};
 w.appSupabase={functions:{invoke:async(_,args)=>({data:args.body.statusOnly?{remaining:10,configured:true}:{answer:'Proposta pronta.',sources:[],edit:{action:'edit',entity:'lot',target:'56',field:'colli',value:3},remaining:9}})},rpc:async(name,args)=>{if(name==='laundry_assistant_knowledge')return {data:{total:0,canTrain:false}};calls.push(args);return {data:args.p_action==='preview'?{entity:'lot',target:'56',field:'colli',value:3,before:1,label:'Lotto 56 <script>bad()</script>',version:'hash'}:{saved:true}}}};
 w.eval(fs.readFileSync('assistant-memory.js','utf8'));w.eval(fs.readFileSync('office-assistant.js','utf8').replace("import('./assistant-memory.js?v=20261130-live-chat')",'Promise.resolve()'));w.document.querySelector('button[aria-label]').click();
 await tick();if(enabled){w.document.querySelector('dialog textarea').value='Metti 3 colli nel lotto 56';[...w.document.querySelectorAll('button')].find(b=>b.textContent==='Invia').click();}await tick();await tick();return {w,calls};
}
(async()=>{
 let {w,calls}=await setup(false);assert.equal(calls.length,0);assert.equal(w.document.querySelector('#mycrocleanAssistantButton').hidden,true);assert.equal(w.document.querySelector('dialog').open,false);w.close();
 ({w,calls}=await setup(true));assert.deepEqual(calls.map(x=>x.p_action),['preview']);assert.equal(w.document.querySelectorAll('script').length,0);
 const btn=[...w.document.querySelectorAll('button')].find(b=>b.textContent==='Conferma modifica');btn.click();btn.click();await tick();assert.equal(calls.filter(x=>x.p_action==='commit').length,1);assert.equal(calls[1].p.confirmed,true);assert.match(w.document.querySelector('dialog').textContent,/Modifica salvata/);w.close();
 ({w,calls}=await setup(true));[...w.document.querySelectorAll('button')].find(b=>b.textContent==='Annulla').click();assert.equal(calls.length,1);assert.match(w.document.querySelector('dialog').textContent,/Nessun dato salvato/);w.close();
 ({w,calls}=await setup(true));
 const robot=w.document.querySelector('#mycrocleanAssistantButton'),dialog=w.document.querySelector('dialog');
 for(const role of ['admin','operator','basic','viewer']){
  w.cloudUser={role,permissions:{assistant_edit:true}};w.document.body.classList.add('floor-mode');w.cloudDecorate();assert.equal(robot.hidden,false);robot.click();assert.equal(dialog.open,true);
  w.cloudUser.permissions.assistant_edit=false;w.cloudDecorate();assert.equal(robot.hidden,true);assert.equal(dialog.open,false);robot.click();assert.equal(dialog.open,false);
 }
 w.cloudUser={role:'admin',isSuperAdmin:true,permissions:{}};w.cloudDecorate();assert.equal(robot.hidden,false);robot.click();
 w.cloudUser=null;w.document.querySelector('#app').replaceChildren(w.document.createElement('p'));await tick();assert.equal(robot.hidden,true);assert.equal(dialog.open,false);w.close();
 console.log('PASS: disabled users, preview-only, explicit confirmation, double click, cancel, escaped AI labels');
})().catch(e=>{console.error(e);process.exit(1)});

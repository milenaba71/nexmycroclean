const fs=require('fs'),assert=require('node:assert/strict'),{JSDOM}=require('jsdom');
(async()=>{
 const dom=new JSDOM('<div id="target"></div>',{runScripts:'outside-only'}),w=dom.window,target=w.document.querySelector('#target');
 let resolve,calls=0,scrolls=0;
 w.HTMLElement.prototype.scrollIntoView=function(){scrolls++;assert(this.classList.contains('support-user'))};
 w.appSupabase={rpc:async()=>({data:{canTrain:false,total:0}}),functions:{invoke:()=>{calls++;return new Promise(r=>resolve=r)}}};
 w.eval(fs.readFileSync('assistant-memory.js','utf8'));
 await w.openCompanyAssistant(target,{active:()=>true,showQuota(){},support:true});
 const input=target.querySelector('textarea'),send=[...target.querySelectorAll('button')].find(b=>b.textContent==='Invia'),thread=target.querySelector('.support-thread');
 input.value='Dove sono i capi?';send.click();send.click();
 assert.equal(calls,1);assert.equal(thread.querySelector('.support-user p').textContent,input.value);assert.equal(thread.lastChild.getAttribute('role'),'status');assert.equal(scrolls,1);
 input.value='Una nuova bozza';resolve({data:{answer:'Risposta lunga. '.repeat(400),sources:[]}});await new Promise(r=>setTimeout(r,0));
 assert.deepEqual([...thread.querySelectorAll('section')].map(e=>e.className),['support-message support-user','support-message support-assistant']);assert.equal(thread.querySelector('[role=status]'),null);assert.equal(scrolls,1,'answer must not scroll away from question');assert.equal(input.value,'Una nuova bozza');assert.equal(thread.nextElementSibling.className,'support-composer');
 send.click();resolve({error:{}});await new Promise(r=>setTimeout(r,0));assert.equal(input.value,'Una nuova bozza');assert(thread.lastChild.textContent.includes('non disponibile'));assert.equal(send.disabled,false);
 const css=fs.readFileSync('sewing-guide.css','utf8');assert(!/\.support-thread\{[^}]*max-height/.test(css));
 w.close();console.log('PASS: immediate question, reply directly below, long replies without nested scroll, draft retained on failure, duplicate request prevented');
})().catch(e=>{console.error(e);process.exit(1)});

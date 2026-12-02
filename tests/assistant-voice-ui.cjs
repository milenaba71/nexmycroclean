const {JSDOM}=require('jsdom'),fs=require('node:fs'),assert=require('node:assert/strict');
const tick=()=>new Promise(r=>setImmediate(r));
(async()=>{
 const dom=new JSDOM('<body><dialog open><main></main></dialog></body>',{url:'https://example.invalid',runScripts:'outside-only'}),w=dom.window;
 let calls=[],players=[],revoked=[],blocked=false,pending=null;
 class Player{constructor(){players.push(this);}play(){return blocked?Promise.reject(Object.assign(new Error('blocked'),{name:'NotAllowedError'})):Promise.resolve();}pause(){this.paused=true;}load(){}removeAttribute(){} }
 w.Audio=Player;w.URL.createObjectURL=()=>`blob:test-${Math.random()}`;w.URL.revokeObjectURL=u=>revoked.push(u);
 w.MYCRO_CONFIG={url:'https://example.invalid',key:'test-public-key'};
 const result=()=>({ok:true,blob:async()=>new w.Blob(['test-wav'],{type:'audio/wav'})});
 w.fetch=async(url,options)=>{calls.push({name:url.split('/').pop(),options:{...options,body:JSON.parse(options.body)}});if(pending)return pending;return result();};
 w.appSupabase={auth:{getSession:async()=>({data:{session:{access_token:'test-user'}}})},functions:{},rpc:async()=>({data:{canTrain:false,total:0}})};
 w.eval(fs.readFileSync('assistant-voice.js','utf8'));
 const host=w.document.querySelector('main'),dialog=w.document.querySelector('dialog');
 const speaker=w.createAssistantVoice();host.append(speaker.element);const answer=w.document.createElement('section');host.append(answer);speaker.add(answer,'Completa la piegatura.');
 let button=answer.querySelector('button');assert.equal(calls.length,0,'opening or rendering does not synthesize');button.click();await tick();assert.equal(calls.length,1);assert.equal(button.textContent,'⏹ Ferma');assert.equal(calls[0].name,'mycroclean-voice');
 button.click();assert(players[0].paused);assert(calls[0].options.signal.aborted);assert.equal(revoked.length,1);assert.equal(button.textContent,'🔊 Ascolta');
 blocked=true;button.click();await tick();assert.equal(calls.length,1,'cached replay avoids provider charge');assert(answer.textContent.includes('browser richiede un tocco'));blocked=false;button.click();await tick();assert.equal(button.textContent,'⏹ Ferma');players.at(-1).onended();await tick();assert.equal(button.textContent,'🔊 Ascolta');
 speaker.element.querySelector('input').checked=true;const automatic=w.document.createElement('section');host.append(automatic);speaker.add(automatic,'Nuova risposta.',{fresh:true});await tick();assert.equal(calls.length,2);dialog.removeAttribute('open');await tick();assert(players.at(-1).paused);assert.equal(automatic.querySelector('button').textContent,'🔊 Ascolta');dialog.setAttribute('open','');
 // Closing while generation is pending never plays a late answer.
 let resolve;pending=new Promise(r=>resolve=r);const late=w.document.createElement('section');host.append(late);speaker.add(late,'Attesa.');late.querySelector('button').click();await tick();const count=players.length;late.remove();await tick();resolve(result());await tick();assert.equal(players.length,count);assert(players.at(-1).paused);pending=null;
 // Long answers are read completely, sequentially and in bounded chunks.
 const long=w.document.createElement('section');host.append(long);const longText=('Controlla il lotto e verifica i capi. ').repeat(80).trim(),start=calls.length;speaker.add(long,longText);long.querySelector('button').click();await tick();for(let i=0;i<10&&long.querySelector('button').textContent==='⏹ Ferma';i++){players.at(-1).onended();await tick();}const parts=calls.slice(start).map(c=>c.options.body.text);assert(parts.length>1);assert(parts.every(p=>p.length<=1600));assert.equal(parts.join(' ').replace(/\s+/g,' '),longText);
 // Actual shared office/department chat integration: listen cannot resend the question or write data.
 speaker.stop();host.replaceChildren();let writes=0,questions=0;
 w.appSupabase.functions.invoke=async(name,options)=>{if(name==='mycroclean-assistant'){questions++;return {data:{answer:'Il lotto è pronto.',sources:[],remaining:null}};}calls.push({name,options});return {data:new w.Blob(['wav'],{type:'application/octet-stream'})};};
 w.appSupabase.rpc=async(name)=>{if(name!=='laundry_assistant_knowledge')writes++;return {data:{canTrain:false,total:0}};};
 w.eval(fs.readFileSync('assistant-memory.js','utf8'));
 await w.openCompanyAssistant(host,{active:()=>dialog.hasAttribute('open'),showQuota:()=>{},support:true});
 host.querySelector('textarea').value='Che cosa devo fare?';[...host.querySelectorAll('button')].find(b=>b.textContent==='Invia').click();await tick();assert.equal(questions,1);assert.equal(host.querySelectorAll('[data-assistant-speech]').length,1);host.querySelector('[data-assistant-speech] button').click();await tick();assert.equal(questions,1);assert.equal(writes,0);dialog.removeAttribute('open');await tick();assert(players.at(-1).paused);
 dom.window.close();console.log('PASS voice UI: opt-in, replay cache, autoplay recovery, close/pending cancellation, complete chunking, real assistant integration without writes');
})().catch(e=>{console.error(e);process.exit(1)});

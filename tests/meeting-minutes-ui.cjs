const assert=require('node:assert/strict');
const {chromium}=require(process.env.PLAYWRIGHT_PATH);

(async()=>{
 const browser=await chromium.launch({executablePath:process.env.CHROMIUM_PATH,args:['--no-sandbox','--disable-dev-shm-usage']});
 const page=await browser.newPage({viewport:{width:390,height:844},acceptDownloads:true});
 const errors=[];
 page.on('pageerror',error=>errors.push(error.message));
 try {
  await page.route('https://meeting.test.invalid/',route=>route.fulfill({contentType:'text/html',body:
   '<div id="lotChatRoot"><div class="chat-main-toolbar"><button>Scrivi</button></div></div>'}));
  await page.goto('https://meeting.test.invalid/');
  await page.evaluate(()=>{
   const id='00000000-0000-0000-0000-000000000022';
   window.cloudUser={email:'host@test.invalid'};
   window.standaloneLogin=()=>{};
   window.LotChat={rpc:async()=>[{email:'other@test.invalid',name:'Collega'}]};
   window.notice='';
   window.notify=text=>{notice=text;};
   window.actions=[];
   window.job={id,title:'Riunione di prova',state:'recording',can_manage:true,audio_path:id+'/audio.webm'};
   window.appSupabase={
    rpc:async(name,request)=>{
     const action=request.p_action;
     if(name==='laundry_video_call'){
      if(action==='invites')return {data:[]};
      if(action==='poll')return {data:{self:'host',people:[],signals:[]}};
      return {data:{ok:true}};
     }
     actions.push(action);
     if(action==='start')return {data:{id}};
     if(action==='stop'){job.state='uploading';return {data:{path:job.audio_path,state:job.state}};}
     if(action==='submit'){if(job.state==='uploading')job.state='queued';return {data:{state:job.state,id}};}
     if(action==='list')return {data:[job]};
     throw Error(action);
    },
    storage:{from:()=>({
     upload:async(path,blob)=>{window.savedBlob=blob;return {data:{path}};},
     download:async()=>({data:new Blob(['%PDF-1.7'],{type:'application/pdf'})}),
    })},
    functions:{invoke:async name=>{
     if(name==='mycroclean-video-turn')return {data:{iceServers:[]}};
     actions.push('IA');job.state='ready';return {data:{accepted:true}};
    }},
   };
   const context=new AudioContext(), oscillator=context.createOscillator(), output=context.createMediaStreamDestination();
   oscillator.connect(output);
   oscillator.start();
   const canvas=document.createElement('canvas');
   canvas.width=320;canvas.height=240;
   canvas.getContext('2d').fillRect(0,0,320,240);
   navigator.mediaDevices.getUserMedia=async()=>{
    await context.resume();
    return new MediaStream([...output.stream.getAudioTracks(),...canvas.captureStream().getVideoTracks()]);
   };
   navigator.mediaDevices.getDisplayMedia=async settings=>{
    window.displaySettings=settings;
    return canvas.captureStream();
   };
  });
  await page.addStyleTag({path:'video-calls.css'});
  await page.addScriptTag({path:'meeting-minutes.js'});
  await page.addScriptTag({path:'video-calls.js'});
  await page.getByRole('button',{name:'Videochiamata',exact:true}).click();
  await page.getByRole('checkbox',{name:'Collega'}).check();
  await page.getByRole('button',{name:/Chiama \(/}).click();
  await page.getByRole('button',{name:'Condividi schermo'}).click();
  await page.getByText('Schermo condiviso in diretta.').waitFor();
  assert.equal(await page.evaluate(()=>displaySettings.audio),false);
  assert.deepEqual(await page.evaluate(()=>actions),[]);
  await page.getByRole('button',{name:'Interrompi condivisione'}).click();
  await page.getByRole('button',{name:'Registra riunione'}).click();
  await page.getByText(/Registrazione audio in corso/).waitFor();
  // Let the real MediaRecorder emit a timeslice of the synthetic test audio.
  await new Promise(resolve=>setTimeout(resolve,1300));
  await page.getByRole('button',{name:'Termina chiamata'}).click();
  try { await page.waitForFunction(()=>actions.includes('IA')&&savedBlob?.size>0,undefined,{timeout:8000}); }
  catch { throw Error(JSON.stringify(await page.evaluate(()=>({actions,notice,bytes:window.savedBlob?.size})))); }
  assert.match(await page.evaluate(()=>savedBlob.type),/^audio\//);
  await page.getByRole('button',{name:'Verbali e riunioni'}).click();
  await page.getByText('Verbale pronto').waitFor();
  const pdf=page.waitForEvent('download');
  await page.getByRole('button',{name:'Scarica PDF'}).click();
  assert.match((await pdf).suggestedFilename(),/\.pdf$/);
  await page.getByRole('button',{name:'Torna alla chat'}).click();
  assert.deepEqual(errors,[]);
  console.log('PASS screen sharing does not generate audio; meeting records and saves audio; PDF download in archive');
 } finally {await browser.close();}
})().catch(error=>{console.error(error);process.exit(1)});

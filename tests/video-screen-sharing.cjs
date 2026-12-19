const assert=require('node:assert/strict');
const fs=require('node:fs');
const vm=require('node:vm');

(async()=>{
 const source=fs.readFileSync('video-calls.js','utf8');
 const button={setAttribute(){}},status={textContent:''},replaced=[];
 const track=()=>({enabled:true,readyState:'live',stop(){this.readyState='ended'},addEventListener(){}});
 const camera=track(),screen=track(),unexpectedAudio=track();
 const stream={getVideoTracks:()=>[screen],getAudioTracks:()=>[unexpectedAudio],getTracks:()=>[screen,unexpectedAudio]};
 const ui={navigator:{mediaDevices:{}},get:name=>name==='screen'?button:status,setMediaButtons(){},active:()=>true};
 const call={ready:true,peers:new Map([['guest',{
  videoSender:{replaceTrack:async next=>{replaced.push(next)}},
 }]]),stream:{getVideoTracks:()=>[camera]},local:{video:{},caption:{}}};
 vm.createContext(ui);
 vm.runInContext(source.slice(source.indexOf('  function updateScreenButton('),source.indexOf('  function callError(')),ui);
 ui.updateScreenButton(call);
 assert(button.disabled);assert.match(status.textContent,/puoi vedere lo schermo/);
 ui.navigator.mediaDevices.getDisplayMedia=async options=>{
  assert.equal(options.audio,false);
  return stream;
 };
 await ui.toggleScreen(call);
 assert.equal(unexpectedAudio.readyState,'ended');
 assert.deepEqual(replaced,[screen]);
 assert.match(status.textContent,/Schermo condiviso in diretta/);
 assert.equal(camera.enabled,false);
 await ui.toggleScreen(call);
 assert.equal(screen.readyState,'ended');
 assert.deepEqual(replaced,[screen,camera]);
 assert.equal(camera.enabled,true);
 assert.match(status.textContent,/Condivisione terminata/);
 console.log('PASS sharing transmits only video, restores camera and explains unsupported devices');
})().catch(error=>{console.error(error);process.exit(1)});

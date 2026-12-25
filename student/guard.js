import { FaceDetector, FilesetResolver } from './vision.mjs';

import { faceWarning } from './guard-policy.js';
const messages={FACE_CHECK_MISSING:'Face not detected - show your face',MULTIPLE_FACES_OK_CLASSROOM:'Multiple faces present in classroom',SCREEN_RECORDING_DETECTED:'Screen recording detected',
 FACE_CHECK_UNAVAILABLE:'Face check unavailable - ask your proctor',TAB_SWITCH:'You switched tabs',
 ALT_F4:'You cannot quit exam with Alt+F4 - use Finish or ask proctor',QUIT_ATTEMPT:'Closing abandons this exam',
 APP_SWITCH:'Return to the exam window',BLOCKED_SHORTCUT:'That shortcut is disabled during the exam'};
export function examGuard({active,sessionActive,video,report,abort,resumed,log=()=>{}}) {
 let detector,initializing,stopped=false,timer,busy=false,healthyAt=performance.now(),multipleAt,
  episode,warningReason='',paused=false,state={},lastWarning=0,recordingTimer,recordingEvent,
  releasePoll,checkingRelease=false,serverPaused=false,staffResumed=false,unavailableLogged=false;
 const banner=document.createElement('aside');banner.id='guard-banner';banner.hidden=true;banner.setAttribute('role','alert');document.body.append(banner);
 const overlay=document.createElement('section');overlay.id='guard-pause';overlay.hidden=true;
 overlay.innerHTML='<h1>Exam paused</h1><p></p><button>Re-check face and resume</button><small></small>';
 overlay.setAttribute('role','dialog');overlay.setAttribute('aria-modal','true');document.body.append(overlay);
 let sound;
 function beep(){try{sound??=new AudioContext();sound.resume();const tone=sound.createOscillator(),volume=sound.createGain();volume.gain.value=.08;tone.connect(volume).connect(sound.destination);tone.frequency.value=660;tone.start();tone.stop(sound.currentTime+.18);}catch{}}
 function display(reason){warningReason=reason;banner.textContent=messages[reason]??reason;banner.hidden=!reason;document.body.classList.toggle('face-warning',!!reason);}
 // While paused, ask the server every 4 s whether staff let the student continue
 // (jamals_guard_staff_resume). Close the pause only if the server had confirmed
 // the pause first, so a local-only pause after a network error is not skipped.
 async function checkRelease(){
  if(!paused||stopped){clearInterval(releasePoll);releasePoll=undefined;return;}
  if(checkingRelease)return;checkingRelease=true;
  try{
   const now=await report('status');
   if(now?.paused){serverPaused=true;state=now;return;}
   if(serverPaused&&now&&!now.paused){
    clearInterval(releasePoll);releasePoll=undefined;serverPaused=false;staffResumed=true;unavailableLogged=false;
    state=now;paused=false;overlay.hidden=true;display('');healthyAt=performance.now();episode=undefined;
    log('GUARD_STAFF_RESUMED',{});
    await resumed(now);
   }
  }catch{}finally{checkingRelease=false;}
 }
 function hold(reason){paused=true;releasePoll??=setInterval(checkRelease,4000);display(reason);overlay.hidden=false;overlay.querySelector('p').textContent=messages[reason]??reason;overlay.querySelector('small').textContent=state.proctor_required?'Proctor review required.':'Wait at least 5 seconds, return to the exam and show one face.';}
 async function event(reason,pause=false,id=crypto.randomUUID()){
  if(!active())return;
  display(reason);beep();if(pause)hold(reason);
  try{state=await report('warning',reason,id);if(pause&&!state.paused)state=await report('pause',reason,id);if(state.paused)hold(state.reason);return state;}
  catch{hold(reason);overlay.querySelector('small').textContent='Connection interrupted. Ask your proctor.';}
 }
 async function init(){
  initializing??=(async()=>{
   const files=await FilesetResolver.forVisionTasks('./vision-wasm');
   detector=await FaceDetector.createFromOptions(files,{baseOptions:{modelAssetPath:'./models/face_detector.tflite',delegate:'CPU'},runningMode:'VIDEO',minDetectionConfidence:.65});
  })();
  try{await initializing;}catch(error){initializing=undefined;throw error;}
 }
 async function count(){await init();const frame=video();if(!frame||frame.readyState<2)throw Error('Camera not ready');return detector.detectForVideo(frame,performance.now()).detections.length;}
 async function scan(){
  if(busy||stopped||!active())return;busy=true;
  try{
   const faces=await count(),now=performance.now();
   if(stopped||!active())return;
   if(faces>=1){healthyAt=now;staffResumed=false;multipleAt=undefined;episode=undefined;await report('face_ok');if(!paused)display('');if(faces>1)console.info('MULTIPLE_FACES_OK_CLASSROOM',{count:faces});return;}
   await report('face_bad');
   multipleAt=undefined;
   const check=faceWarning(faces,now-healthyAt);
   if(check.warn&&episode?.reason!==check.reason){episode={reason:check.reason,id:crypto.randomUUID()};await event(check.reason,false,episode.id);}
   if(check.pause&&!paused){hold(check.reason);state=await report('pause',check.reason,episode?.id??crypto.randomUUID());hold(check.reason);}
  }catch{
   if(!paused&&!stopped&&active()){
    // After staff let the student continue, a broken face check must not pause
    // the exam again: show the banner and log it once; the proctor watches live video.
    if(staffResumed){display('FACE_CHECK_UNAVAILABLE');if(!unavailableLogged){unavailableLogged=true;log('FACE_CHECK_UNAVAILABLE',{after:'staff_resume'});}}
    else await event('FACE_CHECK_UNAVAILABLE',true);
   }
  }finally{busy=false;}
 }
 overlay.querySelector('button').onclick=async()=>{
  const button=overlay.querySelector('button');button.disabled=true;
  try{
   if(document.hidden||!document.hasFocus()||await count()<1)throw Error('Return to the exam and show one face.');
   await report('face_ok');state=await report('resume');
   if(state.paused)throw Error('Ask your proctor to review and release the pause.');
   clearInterval(releasePoll);releasePoll=undefined;serverPaused=false;
   paused=false;overlay.hidden=true;display('');healthyAt=performance.now();await resumed(state);
  }catch{overlay.querySelector('small').textContent='Not ready: wait 5 seconds, show one face, or ask your proctor to release the pause.';}
  finally{button.disabled=false;}
 };
 function switchAway(){if(!active()||paused)return;event('TAB_SWITCH',true);}
 window.addEventListener('blur',switchAway);
 document.addEventListener('visibilitychange',()=>{if(document.hidden)switchAway();});
 for(const name of ['contextmenu','copy','cut','paste'])document.addEventListener(name,e=>{
  if(!active())return;e.preventDefault();if(Date.now()-lastWarning>2000){lastWarning=Date.now();log(name==='contextmenu'?'RIGHT_CLICK_BLOCKED':'COPY_PASTE_BLOCKED',{type:name});event('BLOCKED_SHORTCUT');}
 });
 document.addEventListener('keydown',e=>{
  if(!active())return;
  if(e.key==='F12'||e.key==='PrintScreen'||((e.ctrlKey||e.metaKey)&&['c','v','x','p','u','s'].includes(e.key.toLowerCase()))||(e.ctrlKey&&e.shiftKey&&['I','J','C'].includes(e.key))){
   e.preventDefault();e.stopImmediatePropagation();if(Date.now()-lastWarning>2000){lastWarning=Date.now();if((e.ctrlKey||e.metaKey)&&['c','v','x'].includes(e.key.toLowerCase()))log('COPY_PASTE_BLOCKED',{type:'key',key:e.key.toLowerCase()});event('BLOCKED_SHORTCUT');}
  }
 },true);
 const unload=()=>{if(sessionActive())abort('window_close',true).catch(()=>{});};
 window.addEventListener('beforeunload',unload);window.addEventListener('pagehide',unload);
 function recording(isActive){
  clearTimeout(recordingTimer);
  if(!isActive){recordingEvent=undefined;return;}
  if(!recordingEvent){recordingEvent=crypto.randomUUID();event('SCREEN_RECORDING_DETECTED',false,recordingEvent);}
  recordingTimer=setTimeout(()=>{if(!paused&&active()){hold('SCREEN_RECORDING_DETECTED');report('pause','SCREEN_RECORDING_DETECTED',recordingEvent).then(result=>{state=result;hold('SCREEN_RECORDING_DETECTED');}).catch(()=>{});}},10000);
 }
 return {get paused(){return paused;},init,async check(){return await count()>=1;},event,recording,
  start(){stopped=false;healthyAt=performance.now();clearInterval(timer);timer=setInterval(scan,5000);scan();},
  stop(){stopped=true;clearInterval(timer);clearInterval(releasePoll);releasePoll=undefined;serverPaused=false;paused=false;overlay.hidden=true;display('');detector?.close();}};
}

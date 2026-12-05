export function nativeShell({event,abort,recording=()=>{}}) {
 const tauri=window.__TAURI__;
 const wpf=window.chrome?.webview;
 const pending=new Map();
 wpf?.addEventListener('message',e=>{if(e.data.reply){const item=pending.get(e.data.reply);if(item){pending.delete(e.data.reply);e.data.error?item.reject(Error(e.data.error)):item.resolve(e.data.value);}}});
 const invoke=async(command,args={})=>{
  if(tauri)return tauri.core.invoke(command,args);
  if(wpf)return new Promise((resolve,reject)=>{const id=crypto.randomUUID();pending.set(id,{resolve,reject});wpf.postMessage({command,id,...args});});
 };
 let closing=false,recoveryToken,lastEvent=0,lastReason;
 async function receive(message){
  if(message.kind==='recording'){
   recording(message.active===true);
   return;
  }
  if(message.kind==='recover'){
   const token=message.token;recoveryToken=token;
   if(token){const result=await abort('process_interrupted',false,token);await invoke('guard_clear');recoveryToken=undefined;return result;}
   return;
  }
  if(message.kind==='quit'){
   if(closing)return;closing=true;
   try{
    await event('QUIT_ATTEMPT');
    if(!confirm('Leave the exam? This will abandon your attempt and record FAIL.'))return;
    if(!confirm('Confirm again: abandon this exam and close the application?'))return;
    await abort('confirmed_quit',false,recoveryToken);await invoke('guard_clear');await invoke('guard_exit');
   }finally{closing=false;}
  }else if(message.kind==='warning'){if(lastReason===message.reason&&Date.now()-lastEvent<1500)return;lastEvent=Date.now();lastReason=message.reason;await event(message.reason);}
 }
 tauri?.event.listen('exam-guard',e=>receive(e.payload).catch(()=>{}));
 wpf?.addEventListener('message',e=>receive(e.data).catch(()=>{}));
 return {
  available:!!(tauri||wpf),
  async recover(){const token=await invoke('guard_recover');if(typeof token==='string'&&token)return await receive({kind:'recover',token});},
  async prepare(token){await invoke('guard_prepare',{token});},
  async lock(){await invoke('guard_lock');},
  async clear(){await invoke('guard_clear');}
 };
}

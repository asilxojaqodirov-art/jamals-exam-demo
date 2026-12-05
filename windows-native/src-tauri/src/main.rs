#![cfg_attr(not(debug_assertions), windows_subsystem = "windows")]
use std::sync::{atomic::{AtomicBool, Ordering}, OnceLock};
use tauri::{Emitter, Manager};
static ACTIVE: AtomicBool=AtomicBool::new(false);
static HOOK_READY: AtomicBool=AtomicBool::new(false);
static EXIT: AtomicBool=AtomicBool::new(false);
static WINDOW: OnceLock<tauri::WebviewWindow>=OnceLock::new();
fn journal(app:&tauri::AppHandle)->Result<std::path::PathBuf,String>{
 let dir=app.path().app_local_data_dir().map_err(|e|e.to_string())?;
 std::fs::create_dir_all(&dir).map_err(|e|e.to_string())?;Ok(dir.join("active-attempt.json"))
}
#[tauri::command]
fn guard_prepare(app:tauri::AppHandle,token:String)->Result<(),String>{
 if token.len()>512||token.is_empty(){return Err("Invalid session".into());}
 let path=journal(&app)?;
 if path.exists()&&std::fs::read_to_string(&path).unwrap_or_default()!=token{return Err("An unfinished session must be recovered first".into());}
 std::fs::write(path,token).map_err(|e|e.to_string())
}
#[tauri::command]
fn guard_recover(app:tauri::AppHandle)->Result<Option<String>,String>{
 let path=journal(&app)?;if !path.exists(){return Ok(None);}std::fs::read_to_string(path).map(Some).map_err(|e|e.to_string())
}
#[tauri::command]
fn guard_lock(window:tauri::WebviewWindow)->Result<(),String>{
 #[cfg(target_os="windows")]if !HOOK_READY.load(Ordering::SeqCst){return Err("Windows keyboard guard unavailable".into());}
 window.set_fullscreen(true).map_err(|e|e.to_string())?;
 window.set_always_on_top(true).map_err(|e|e.to_string())?;
 window.set_minimizable(false).map_err(|e|e.to_string())?;
 ACTIVE.store(true,Ordering::SeqCst);Ok(())
}
#[tauri::command]
fn guard_clear(app:tauri::AppHandle,window:tauri::WebviewWindow)->Result<(),String>{
 let path=journal(&app)?;if path.exists(){std::fs::remove_file(path).map_err(|e|e.to_string())?;}
 ACTIVE.store(false,Ordering::SeqCst);
 let _=window.set_always_on_top(false);let _=window.set_fullscreen(false);let _=window.set_minimizable(true);Ok(())
}
#[tauri::command]
fn guard_exit(app:tauri::AppHandle)->Result<(),String>{if journal(&app)?.exists(){return Err("Record the exit first".into());}EXIT.store(true,Ordering::SeqCst);app.exit(0);Ok(())}
fn warning(reason:&str){if let Some(w)=WINDOW.get(){let _=w.emit("exam-guard",serde_json::json!({"kind":"warning","reason":reason}));}}
#[cfg(target_os="windows")]
mod keyboard{
 use super::*;
 #[repr(C)]struct Key{vk:u32,scan:u32,flags:u32,time:u32,extra:usize}
 #[repr(C)]struct Point{x:i32,y:i32}
 #[repr(C)]struct Msg{hwnd:isize,message:u32,wparam:usize,lparam:isize,time:u32,point:Point,private:u32}
 #[link(name="user32")]extern "system"{
  fn SetWindowsHookExW(id:i32,callback:Option<unsafe extern "system" fn(i32,usize,isize)->isize>,module:isize,thread:u32)->isize;
  fn CallNextHookEx(hook:isize,code:i32,wparam:usize,lparam:isize)->isize;
  fn GetMessageW(msg:*mut Msg,window:isize,min:u32,max:u32)->i32;
  fn GetAsyncKeyState(key:i32)->i16;
 }
 unsafe extern "system" fn hook(code:i32,w:usize,l:isize)->isize{
  if code>=0&&ACTIVE.load(Ordering::SeqCst)&&(w==0x100||w==0x104){
   let key=&*(l as *const Key);let alt=(GetAsyncKeyState(0x12) as u16&0x8000)!=0;
   let ctrl=(GetAsyncKeyState(0x11) as u16&0x8000)!=0;
   let blocked=match key.vk{0x73 if alt=>Some("ALT_F4"),0x09 if alt=>Some("APP_SWITCH"),
    0x1b if ctrl||alt=>Some("APP_SWITCH"),0x5b|0x5c=>Some("APP_SWITCH"),0x7b|0x2c=>Some("BLOCKED_SHORTCUT"),_=>None};
   if let Some(reason)=blocked{warning(reason);return 1;}
  }
  CallNextHookEx(0,code,w,l)
 }
 #[link(name="kernel32")]extern "system"{fn GetModuleHandleW(name:*const u16)->isize;}
 pub fn start(){std::thread::spawn(||unsafe{
  let handle=SetWindowsHookExW(13,Some(hook),GetModuleHandleW(std::ptr::null()),0);
  if handle==0{warning("LOCKDOWN_UNAVAILABLE");return;}
  HOOK_READY.store(true,Ordering::SeqCst);
  let mut msg:Msg=std::mem::zeroed();while GetMessageW(&mut msg,0,0,0)>0{}
 });}
}
#[cfg(target_os="windows")]
fn single_instance()->bool{
 #[link(name="kernel32")]extern "system"{fn CreateMutexW(attributes:*const std::ffi::c_void,owner:i32,name:*const u16)->isize;fn GetLastError()->u32;}
 let name:Vec<u16>="Local\\JamalsExamStaging".encode_utf16().chain(Some(0)).collect();
 unsafe{let handle=CreateMutexW(std::ptr::null(),1,name.as_ptr());handle!=0&&GetLastError()!=183}
}
fn main(){
 #[cfg(target_os="windows")]if !single_instance(){return;}

 tauri::Builder::default()
 .invoke_handler(tauri::generate_handler![guard_prepare,guard_lock,guard_recover,guard_clear,guard_exit])
 .setup(|app|{let window=app.get_webview_window("main").unwrap();let _=WINDOW.set(window);
  #[cfg(target_os="windows")]keyboard::start();Ok(())})
 .on_window_event(|window,event|match event{
  tauri::WindowEvent::CloseRequested{api,..}=>{
   if !EXIT.load(Ordering::SeqCst)&&journal(&window.app_handle()).map(|p|p.exists()).unwrap_or(true){
    api.prevent_close();let _=window.emit("exam-guard",serde_json::json!({"kind":"quit"}));
   }
  },
  tauri::WindowEvent::Focused(false) if ACTIVE.load(Ordering::SeqCst)=>{
   warning("APP_SWITCH");let w=window.clone();std::thread::spawn(move||{
    std::thread::sleep(std::time::Duration::from_millis(200));
    if ACTIVE.load(Ordering::SeqCst){let _=w.unminimize();let _=w.set_focus();}
   });
  },_=>{}
 }).run(tauri::generate_context!()).expect("Unable to launch JAMALS EXAM PORTAL");
}

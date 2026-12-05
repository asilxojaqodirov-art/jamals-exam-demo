using System.IO;
using System.Windows;
using System.Runtime.InteropServices;
using System.Text.Json;
using System.Diagnostics;
using Microsoft.Web.WebView2.Core;
using Microsoft.Web.WebView2.Wpf;

internal static class Program
{
 private const string Host="exam.jamals.local";
 private static bool locked,allowClose;
 private static Window window=null!;
 private static CoreWebView2 core=null!;
 private static string journal=Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.LocalApplicationData),"JamalsExam","active-attempt.json");
 private static readonly HashSet<string> recorders=new(StringComparer.OrdinalIgnoreCase){"obs64","obs32","gamebar","gamebarftserver","snippingtool","screenclippinghost","sharex","bandicam","bdcam","camtasia","camtasiaprocess","fraps","xsplit.core","xsplit"};
 private static bool recorderWasRunning;
 private delegate IntPtr Hook(int code,IntPtr message,IntPtr data);
 private static readonly Hook callback=Keyboard;
 private static IntPtr hook;
 [DllImport("user32.dll")]private static extern IntPtr SetWindowsHookEx(int id,Hook callback,IntPtr module,uint thread);
 [DllImport("user32.dll")]private static extern IntPtr CallNextHookEx(IntPtr hook,int code,IntPtr message,IntPtr data);
 [DllImport("user32.dll")]private static extern bool UnhookWindowsHookEx(IntPtr hook);
 [DllImport("user32.dll")]private static extern short GetAsyncKeyState(int key);
 [DllImport("kernel32.dll",CharSet=CharSet.Unicode)]private static extern IntPtr GetModuleHandle(string? name);
 private static void Send(object message)=>window.Dispatcher.BeginInvoke(()=>core?.PostWebMessageAsJson(JsonSerializer.Serialize(message)));
 private static IntPtr Keyboard(int code,IntPtr message,IntPtr data){
  if(code>=0&&locked&&(message.ToInt64()==0x100||message.ToInt64()==0x104)){
   int key=Marshal.ReadInt32(data);bool alt=(GetAsyncKeyState(0x12)&0x8000)!=0,ctrl=(GetAsyncKeyState(0x11)&0x8000)!=0;
   string? reason=key==0x73&&alt?"ALT_F4":(key==9&&alt)||(key==0x1b&&(alt||ctrl))||key==0x5b||key==0x5c?"APP_SWITCH":key==0x7b||key==0x2c?"BLOCKED_SHORTCUT":null;
   if(reason!=null){Send(new{kind="warning",reason});return new IntPtr(1);}
  }return CallNextHookEx(hook,code,message,data);
 }
 [STAThread]private static void Main(){
  using var single=new System.Threading.Mutex(true,@"Local\JamalsExamStaging",out bool first);
  if(!first){MessageBox.Show("The exam app is already open.");return;}
  var app=new Application();var view=new WebView2();
  window=new Window{Title="JAMALS EXAM PORTAL",Width=1100,Height=800,Content=view};
  window.Closing+=(_,e)=>{if(!allowClose&&File.Exists(journal)){e.Cancel=true;Send(new{kind="quit"});}};
  window.Deactivated+=(_,_)=>{if(locked){Send(new{kind="warning",reason="APP_SWITCH"});window.Dispatcher.BeginInvoke(()=>{if(locked){window.WindowState=WindowState.Maximized;window.Activate();}});}};
  window.StateChanged+=(_,_)=>{if(locked&&window.WindowState!=WindowState.Maximized)window.WindowState=WindowState.Maximized;};
  window.Loaded+=async(_,_)=>{
   try{
    Directory.CreateDirectory(Path.GetDirectoryName(journal)!);
    var environment=await CoreWebView2Environment.CreateAsync(userDataFolder:Path.Combine(Path.GetDirectoryName(journal)!,"WebView2"));
    await view.EnsureCoreWebView2Async(environment);core=view.CoreWebView2;
    core.SetVirtualHostNameToFolderMapping(Host,Path.Combine(AppContext.BaseDirectory,"student"),CoreWebView2HostResourceAccessKind.DenyCors);
    core.Settings.AreDevToolsEnabled=false;core.Settings.AreHostObjectsAllowed=false;
    core.Settings.AreDefaultContextMenusEnabled=false;core.Settings.AreBrowserAcceleratorKeysEnabled=false;
    core.NavigationStarting+=(_,e)=>e.Cancel=!Uri.TryCreate(e.Uri,UriKind.Absolute,out var uri)||uri.Scheme!="https"||uri.Host!=Host;
    core.NewWindowRequested+=(_,e)=>e.Handled=true;
    core.WebMessageReceived+=(_,e)=>{
     if(!e.Source.StartsWith("https://"+Host+"/",StringComparison.Ordinal))return;
     string? id=null;
     try{
      using var doc=JsonDocument.Parse(e.WebMessageAsJson);var data=doc.RootElement;
      id=data.GetProperty("id").GetString();string? command=data.GetProperty("command").GetString();object? value=null;
      switch(command){
       case "guard_prepare":var token=data.GetProperty("token").GetString();if(string.IsNullOrEmpty(token)||token.Length>512)throw new Exception();if(File.Exists(journal)&&File.ReadAllText(journal)!=token)throw new Exception();File.WriteAllText(journal,token);break;
       case "guard_recover":value=File.Exists(journal)?File.ReadAllText(journal):null;break;
       case "guard_lock":if(hook==IntPtr.Zero)throw new Exception();window.Topmost=true;window.WindowStyle=WindowStyle.None;window.ResizeMode=ResizeMode.NoResize;window.WindowState=WindowState.Maximized;locked=true;break;
       case "guard_clear":File.Delete(journal);locked=false;window.Topmost=false;window.WindowStyle=WindowStyle.SingleBorderWindow;window.ResizeMode=ResizeMode.CanResize;break;
       case "guard_exit":if(File.Exists(journal))throw new Exception();allowClose=true;window.Close();break;
       default:throw new Exception();
      }Send(new{reply=id,value});
     }catch{Send(new{reply=id,error="Native exam operation failed"});}
    };
    hook=SetWindowsHookEx(13,callback,GetModuleHandle(null),0);
    var recorderTimer=new System.Windows.Threading.DispatcherTimer{Interval=TimeSpan.FromSeconds(2)};
    recorderTimer.Tick+=(_,_)=>{
     bool found=locked&&Process.GetProcesses().Any(p=>{try{return recorders.Contains(Path.GetFileNameWithoutExtension(p.MainModule?.FileName??p.ProcessName));}catch{return recorders.Contains(p.ProcessName);}});
     if(found!=recorderWasRunning){recorderWasRunning=found;Send(new{kind="recording",active=found});}
    };
    recorderTimer.Start();
    view.Source=new Uri($"https://{Host}/index.html");
   }catch{MessageBox.Show(window,"Unable to start the exam. Ask your proctor.",window.Title);allowClose=true;window.Close();}
  };
  window.Closed+=(_,_)=>{locked=false;if(hook!=IntPtr.Zero)UnhookWindowsHookEx(hook);view.Dispose();};
  app.Run(window);
 }
}

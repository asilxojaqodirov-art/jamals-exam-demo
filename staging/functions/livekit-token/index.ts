const natives = new Set(['http://tauri.localhost','https://tauri.localhost','tauri://localhost','https://exam.jamals.local']);
const student = /^https:\/\/jamals-exam-student-staging(?:-[a-z0-9]+)?(?:-as1ls-projects)?\.vercel\.app$/;
const staff = /^https:\/\/jamals-admin-staging(?:-[a-z0-9]+)?(?:-as1ls-projects)?\.vercel\.app$/;
const uuid = /^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/i;
const encoder = new TextEncoder();
const encode = (bytes: Uint8Array) => btoa(String.fromCharCode(...bytes)).replaceAll('+','-').replaceAll('/','_').replace(/=+$/,'');
const segment = (data: unknown) => encode(encoder.encode(JSON.stringify(data)));

Deno.serve(async request => {
  const site = request.headers.get('Origin');
  const studentSite = site && (natives.has(site) || student.test(site));
  const staffSite = site && staff.test(site);
  if (site && !studentSite && !staffSite) return Response.json({ok:false},{status:403});
  const headers = {
    ...(site ? { 'Access-Control-Allow-Origin':site } : {}),
    'Access-Control-Allow-Headers':'authorization, apikey, content-type',
    'Access-Control-Allow-Methods':'POST, OPTIONS',
    'Cache-Control':'no-store',
    'Vary':'Origin',
  };
  const reply = (body: unknown, status = 200) => Response.json(body,{status,headers});
  if (request.method === 'OPTIONS') return new Response(null,{headers});
  if (request.method !== 'POST') return reply({ok:false},405);
  try {
    const { token, attemptId } = await request.json();
    const observer = typeof attemptId === 'string' && uuid.test(attemptId);
    const authorization = request.headers.get('Authorization');
    if (observer ? (studentSite || !authorization?.startsWith('Bearer ')) :
      (staffSite || typeof token !== 'string' || !/^[a-f0-9]{64}$/.test(token))) {
      return reply({ok:false},400);
    }
    const origin = Deno.env.get('SUPABASE_URL');
    const anon = Deno.env.get('SUPABASE_ANON_KEY');
    const apiKey = Deno.env.get('LIVEKIT_API_KEY');
    const secret = Deno.env.get('LIVEKIT_API_SECRET');
    const server = Deno.env.get('LIVEKIT_URL');
    if (origin !== 'https://uapviogjpcxhotqfayvj.supabase.co' || !anon || !apiKey || !secret || !server) return reply({ok:false},503);
    const endpoint = observer ? 'jamals_observer_identity' : 'jamals_media_identity';
    const identity = await fetch(origin+'/rest/v1/rpc/'+endpoint,{
      method:'POST',headers:{apikey:anon,Authorization:observer ? authorization! : 'Bearer '+anon,'Content-Type':'application/json'},
      body:JSON.stringify(observer ? {p_attempt:attemptId} : {p_token:token}),
    });
    if (!identity.ok) return reply({ok:false},401);
    const who = await identity.json();
    if (!who?.attempt_id || !uuid.test(who.attempt_id) || (observer && !who.observer_id)) return reply({ok:false},401);
    const url = new URL(server);
    if (!['https:','wss:'].includes(url.protocol) || !url.hostname.endsWith('.livekit.cloud')) return reply({ok:false},503);
    const now = Math.floor(Date.now()/1000);
    const unsigned = segment({alg:'HS256',typ:'JWT'})+'.'+segment({
      iss:apiKey,sub:observer ? 'staff-'+who.observer_id+'-'+crypto.randomUUID() : who.attempt_id,
      nbf:now-5,exp:now+300,
      video:{roomJoin:true,room:'exam-'+who.attempt_id,canPublish:!observer,canSubscribe:observer,canPublishData:false,
        ...(!observer ? {canPublishSources:['camera','microphone','screen_share']} : {})},
    });
    const key = await crypto.subtle.importKey('raw',encoder.encode(secret),{name:'HMAC',hash:'SHA-256'},false,['sign']);
    const signature = await crypto.subtle.sign('HMAC',key,encoder.encode(unsigned));
    return reply({token:unsigned+'.'+encode(new Uint8Array(signature)),url:server});
  } catch {
    return reply({ok:false},503);
  }
});

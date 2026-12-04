const nativeOrigins = new Set(['http://tauri.localhost','https://tauri.localhost','tauri://localhost','https://exam.jamals.local']);
const studentPreview = /^https:\/\/jamals-exam-student-staging(?:-[a-z0-9]+)?-as1ls-projects\.vercel\.app$/;
const encoder = new TextEncoder();
const encode = (bytes: Uint8Array) => btoa(String.fromCharCode(...bytes)).replaceAll('+','-').replaceAll('/','_').replace(/=+$/,'');
const segment = (data: unknown) => encode(encoder.encode(JSON.stringify(data)));
Deno.serve(async request => {
  const site = request.headers.get('Origin');
  if (site && !nativeOrigins.has(site) && !studentPreview.test(site)) return Response.json({ok:false},{status:403});
  const headers = {
    ...(site ? { 'Access-Control-Allow-Origin': site } : {}),
    'Access-Control-Allow-Headers': 'authorization, apikey, content-type',
    'Access-Control-Allow-Methods': 'POST, OPTIONS',
    'Vary':'Origin',
  };
  const reply = (body: unknown, status = 200) => Response.json(body, { status, headers });
  if (request.method === 'OPTIONS') return new Response(null, { headers });
  if (request.method !== 'POST') return reply({ok:false},405);
  try {
    const {token} = await request.json();
    if (typeof token !== 'string' || !/^[a-f0-9]{64}$/.test(token)) return reply({ok:false},400);
    const origin = Deno.env.get('SUPABASE_URL');
    const anon = Deno.env.get('SUPABASE_ANON_KEY');
    const apiKey = Deno.env.get('LIVEKIT_API_KEY');
    const secret = Deno.env.get('LIVEKIT_API_SECRET');
    const server = Deno.env.get('LIVEKIT_URL');
    if (origin !== 'https://uapviogjpcxhotqfayvj.supabase.co' || !anon || !apiKey || !secret || !server) return reply({ok:false},503);
    const identity = await fetch(origin+'/rest/v1/rpc/jamals_media_identity',{
      method:'POST',headers:{apikey:anon,Authorization:'Bearer '+anon,'Content-Type':'application/json'},
      body:JSON.stringify({p_token:token}),
    });
    if (!identity.ok) return reply({ok:false},401);
    const {attempt_id} = await identity.json();
    const health = new URL(server);
    if (!['https:','wss:'].includes(health.protocol)) return reply({ok:false},503);
    health.protocol = 'https:';
    const probe = await fetch(health,{signal:AbortSignal.timeout(6000),redirect:'error'});
    if (!probe.ok) return reply({ok:false},503);
    const now = Math.floor(Date.now()/1000);
    const unsigned = segment({alg:'HS256',typ:'JWT'})+'.'+segment({
      iss:apiKey,sub:attempt_id,nbf:now,exp:now+300,
      video:{roomJoin:true,room:'exam-'+attempt_id,canPublish:false,canSubscribe:false,canPublishData:false},
    });
    const key = await crypto.subtle.importKey('raw',encoder.encode(secret),{name:'HMAC',hash:'SHA-256'},false,['sign']);
    const signature = await crypto.subtle.sign('HMAC',key,encoder.encode(unsigned));
    return reply({token:unsigned+'.'+encode(new Uint8Array(signature)),url:server});
  } catch {
    return reply({ok:false},503);
  }
});

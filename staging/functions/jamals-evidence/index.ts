const nativeOrigins = new Set(['http://tauri.localhost','https://tauri.localhost','tauri://localhost','https://exam.jamals.local']);
const studentPreview = /^https:\/\/jamals-exam-student-staging(?:-[a-z0-9]+)*(?:-as1ls-projects)?\.vercel\.app$/;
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
  if (request.method !== 'POST') return reply({ ok:false },405);
  try {
    const raw = await request.text();
    if (raw.length > 201000) return reply({ok:false},413);
    const {token,kind,image} = JSON.parse(raw);
    if (typeof token !== 'string' || !/^[a-f0-9]{64}$/.test(token)) return reply({ok:false},400);
    const origin = Deno.env.get('SUPABASE_URL');
    const key = Deno.env.get('SUPABASE_ANON_KEY');
    if (origin !== 'https://uapviogjpcxhotqfayvj.supabase.co' || !key) return reply({ok:false},503);
    const response = await fetch(origin+'/rest/v1/rpc/jamals_foundation_evidence',{
      method:'POST',
      headers:{apikey:key,Authorization:'Bearer '+key,'Content-Type':'application/json'},
      body:JSON.stringify({p_token:token,p_kind:kind,p_image:image}),
    });
    return response.ok ? reply({ok:true}) : reply({ok:false},400);
  } catch {
    return reply({ok:false},400);
  }
});

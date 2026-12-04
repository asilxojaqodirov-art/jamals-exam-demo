const origin = 'https://uapviogjpcxhotqfayvj.supabase.co';
// This public gateway credential is required by the existing JWT-protected evidence endpoint.
const publicKey = 'eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJpc3MiOiJzdXBhYmFzZSIsInJlZiI6InVhcHZpb2dqcGN4aG90cWZheXZqIiwicm9sZSI6ImFub24iLCJpYXQiOjE3OTU5NzIyMDgsImV4cCI6MjExMTU0ODIwOH0._7BOCZZzA3hcCm-qLMs9vmU5QkPiSSbeIircHlRKjCI';

export async function request(path, { method = 'GET', body, bearer = publicKey, keepalive } = {}) {
  const response = await fetch(origin + path, {
    method, keepalive, signal: keepalive ? undefined : AbortSignal.timeout(15000),
    headers: { apikey: publicKey, Authorization: 'Bearer ' + bearer, 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
  });
  if (!response.ok) throw new Error('Request failed');
  const raw = await response.text();
  return raw ? JSON.parse(raw) : null;
}

export const rpc = (name, body = {}, options = {}) =>
  request('/rest/v1/rpc/jamals_' + name, { method: 'POST', body, ...options });

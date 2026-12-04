const origin = 'https://uapviogjpcxhotqfayvj.supabase.co';
// This public gateway credential is required by the existing JWT-protected evidence endpoint.
const publicKey = 'eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJpc3MiOiJzdXBhYmFzZSIsInJlZiI6InVhcHZpb2dqcGN4aG90cWZheXZqIiwicm9sZSI6ImFub24iLCJpYXQiOjE3OTU5NzIyMDgsImV4cCI6MjExMTU0ODIwOH0._7BOCZZzA3hcCm-qLMs9vmU5QkPiSSbeIircHlRKjCI';

export async function request(path, { method = 'GET', body, bearer = publicKey, keepalive, signal } = {}) {
  const response = await fetch(origin + path, {
    method, keepalive, signal,
    headers: { apikey: publicKey, Authorization: 'Bearer ' + bearer, 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
  });
  if (!response.ok) {
    const body = await response.json().catch(()=>null);
    const error = new Error('Request failed');
    const clearMessages = {
      'Started exams cannot be rescheduled or deleted':'This exam has started. Its schedule is locked to preserve attempt history.',
      'Codes already issued; schedule is locked':'Codes have already been issued for this group. Its schedule is locked.',
      'Choose today or a future date and time':'Choose today or a future date, and a time.',
      'Set dates in Schedules':'Set this group’s exam date in Schedules.',
      'Bank needs 30 questions in each section':'Add at least 30 questions per section before scheduling.',
      'Exam is running':'Archive this exam after its live attempts finish.',
      'INVALID_NAMES':'Use distinct student names with at most 100 characters each.',
      'EXAM_UNAVAILABLE':'Choose an active exam scheduled for today.',
      'Select between 1 and 100 present students from this group':'Select 1 to 100 students from this group.',
      'Enter 1 to 200 student names, up to 100 characters each':'Enter 1 to 200 names, each at most 100 characters.',
    };
    if (Object.hasOwn(clearMessages,body?.message)) error.staffMessage = clearMessages[body.message];
    throw error;
  }
  const raw = await response.text();
  return raw ? JSON.parse(raw) : null;
}

export const rpc = (name, body = {}, options = {}) =>
  request('/rest/v1/rpc/jamals_' + name, { method: 'POST', body, ...options });

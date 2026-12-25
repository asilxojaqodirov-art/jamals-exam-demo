// Live monitoring settings shared by the student publisher and the staff wall.
// Plain data and pure functions only, so they can be unit-tested in Node.

// Student camera: capture once at 640x360 and send two simulcast layers.
// Grid tiles receive the low layer; a focused tile receives the high layer.
export const CAMERA = Object.freeze({
  capture: { width: 640, height: 360, frameRate: 15 },
  high: { maxBitrate: 450_000, maxFramerate: 15 },
  low: { width: 320, height: 180, maxBitrate: 120_000, maxFramerate: 12 },
  // VP8: the most reliable simulcast codec in every browser, and cheap to
  // software-decode on the proctor PC for many small tiles.
  codec: 'vp8',
});

// Screen share is sent at a low frame rate (text stays sharp, motion does
// not matter) and is only downloaded by staff for the focused student.
export const SCREEN = Object.freeze({
  capture: { width: 1280, height: 720, frameRate: 5 },
  encoding: { maxBitrate: 600_000, maxFramerate: 5 },
});

// Microphone stays published (noise review and future live translation need
// the voice path), as low-bitrate speech with DTX. Staff only download it
// for the focused student, and only play it after clicking Listen.
export const MIC = Object.freeze({ maxBitrate: 24_000, dtx: true });

// How many students get a live LiveKit connection on the staff wall.
// Every other student stays on the status + snapshot tile.
export const LIVE_PAGE_SIZES = Object.freeze([12, 25, 50]);
export const DEFAULT_LIVE_PAGE = 12;

// Attendance selfie interval on the student: 60 s. Each selfie replaces the
// previous one (one row per attempt), so storage does not grow; 50 students
// make about 3,000 small uploads per hour. 10 s was judged too heavy for the
// Supabase free allowance.
export const SNAPSHOT_INTERVAL_MS = 60_000;
// Staff see "Attendance selfie overdue" after one missed interval + 30 s.
export const SNAPSHOT_OVERDUE_SECONDS = SNAPSHOT_INTERVAL_MS / 1000 + 30;

export function livePageSize(value) {
  const size = Number(value);
  return LIVE_PAGE_SIZES.includes(size) ? size : DEFAULT_LIVE_PAGE;
}

// Pick which students get live video. Only ONLINE students qualify.
// Order: focused, then flagged (guard warning, pause or review), then on-screen.
// Off-screen students that are not flagged never get a live connection.
export function selectLive(candidates, size) {
  const rank = item => item.focused ? 0 : item.flagged ? 1 : 2;
  return candidates
    .filter(item => item.online && (item.focused || item.flagged || item.visible))
    .sort((a, b) => rank(a) - rank(b) || a.order - b.order)
    .slice(0, livePageSize(size))
    .map(item => item.id);
}

// What a staff tile downloads. Grid: low camera only, plus the screen share
// if the proctor switched that tile to a layout that shows the screen.
// Focused: high camera, screen share, and microphone (audio stays silent
// until Listen is clicked). The volume bar needs no audio download: it uses
// the speaking level LiveKit already sends for every participant.
export function tilePlan(focused, layout = 'camera') {
  return focused
    ? { camera: 'high', screen: true, audio: true }
    : { camera: 'low', screen: layout === 'screen' || layout === 'split', audio: false };
}

// Volume bar width (0-100) from a LiveKit audio level (0-1).
export function levelPercent(level) {
  const value = Number(level);
  return Number.isFinite(value) ? Math.max(0, Math.min(100, Math.round(Math.sqrt(value) * 100))) : 0;
}

// A tile is flagged when the proctor should look at it first: an active
// guard warning, pause or proctor review. selfie_flag is NOT used: the server
// writes the same value on every selfie upload, so it would flag everyone.
export function flagged(attempt) {
  return Boolean(attempt.guard_reason || attempt.guard_paused_at || attempt.guard_proctor_required);
}

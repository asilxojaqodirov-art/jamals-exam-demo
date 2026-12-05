export const deviceBits = { Camera: 1, Mic: 2, Screen: 4 };
export const deviceMessage = 'Enable all required devices or ask your Admin about an approved device exception.';

export function missingDevices(streams) {
  return Object.entries(deviceBits).reduce((mask, [device, bit]) => {
    const stream = streams[device];
    const track = device === 'Screen' ? stream?.getVideoTracks()[0] : stream?.getTracks()[0];
    const active = track?.readyState === 'live' && (device === 'Mic' ||
      (track.enabled === true && (device === 'Screen' || !track.muted)));
    return active ? mask : mask | bit;
  }, 0);
}

export function canStart(missing) {
  return missing === 0;
}

export async function acquireDevice(device, media = navigator.mediaDevices) {
  if (device === 'Screen') {
    const native = ['http://tauri.localhost','https://tauri.localhost','tauri://localhost','https://exam.jamals.local'].includes(globalThis.location?.origin);
    const surface = native ? 'window' : 'browser';
    const stream = await media.getDisplayMedia({
      video: { displaySurface: surface }, audio: false,
      preferCurrentTab: true, selfBrowserSurface: 'include',
    });
    if (stream.getVideoTracks()[0]?.getSettings().displaySurface !== surface) {
      stream.getTracks().forEach(track => track.stop());
      throw new Error('Choose the exam tab or application window');
    }
    return stream;
  }
  return media.getUserMedia(device === 'Mic' ? { audio:true } : { video:true, audio:false });
}

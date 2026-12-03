export const deviceBits = { Camera: 1, Mic: 2, Screen: 4 };
export const deviceMessage = 'Camera, Mic, and Screen are required to start. Allow all 3 and try again.';

export function missingDevices(streams) {
  return Object.entries(deviceBits).reduce((mask, [device, bit]) => {
    const track = streams[device]?.getTracks()[0];
    return track?.readyState === 'live' && !track.muted && track.enabled ? mask : mask | bit;
  }, 0);
}

export function canStart(missing, approved = 0) {
  return (missing & ~approved) === 0;
}

export async function acquireDevice(device, media = navigator.mediaDevices) {
  if (device === 'Screen') {
    const stream = await media.getDisplayMedia({
      video: { displaySurface: 'browser' }, audio: false,
      preferCurrentTab: true, selfBrowserSurface: 'include',
    });
    if (stream.getVideoTracks()[0]?.getSettings().displaySurface !== 'browser') {
      stream.getTracks().forEach(track => track.stop());
      throw new Error('Choose the exam browser tab');
    }
    return stream;
  }
  return media.getUserMedia({ video: device === 'Camera', audio: device === 'Mic' });
}

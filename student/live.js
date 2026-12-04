import { Room, RoomEvent, Track } from './livekit.mjs';

export function publisher(credentials, streams, active) {
  let room, reconnect, disposed = false, chain = Promise.resolve();
  const queue = callback => {
    chain = chain.then(callback).catch(() => {});
  };
  const sources = [
    ['Camera',Track.Source.Camera,600_000,30],
    ['Mic',Track.Source.Microphone,32_000],
    ['Screen',Track.Source.ScreenShare,350_000,5],
  ];
  async function sync() {
    if (!room || !active() || disposed) return;
    for (const [device,source,maxBitrate,maxFramerate] of sources) {
      const track = streams[device]?.getTracks()[0];
      const participant = room.localParticipant;
      const previous = participant.getTrackPublication(source)?.track;
      if (previous?.mediaStreamTrack === track) continue;
      if (previous) await participant.unpublishTrack(previous,false);
      if (!active() || disposed || track?.readyState !== 'live') continue;
      if (device !== 'Mic') {
        await track.applyConstraints({width:{max:1280},height:{max:720},frameRate:{max:maxFramerate}}).catch(() => {});
      }
      await participant.publishTrack(track,{source,simulcast:false,
        ...(device==='Mic' ? {audioPreset:{maxBitrate}} :
          device==='Screen' ? {screenShareEncoding:{maxBitrate,maxFramerate}} : {videoEncoding:{maxBitrate,maxFramerate}})});
    }
  }
  async function connect() {
    if (!active() || disposed || room) return;
    const channel = new Room({dynacast:true,stopLocalTrackOnUnpublish:false});
    try {
      const {url,token} = await credentials();
      if (!active() || disposed) return;
      room = channel;
      channel.on(RoomEvent.Disconnected,()=>{
        if (room !== channel) return;
        room = undefined;
        retry();
      });
      await channel.connect(url,token,{autoSubscribe:false});
      if (!active() || disposed) return channel.disconnect(false);
      await sync();
    } catch {
      if (room === channel) room = undefined;
      await channel.disconnect(false);
      retry();
    }
  }
  function retry() {
    clearTimeout(reconnect);
    if (active() && !disposed) reconnect=setTimeout(()=>queue(connect),5000);
  }
  queue(connect);
  return {
    update:()=>queue(sync),
    stop:()=>{
      disposed = true;
      clearTimeout(reconnect);
      const channel=room;
      room=undefined;
      channel?.disconnect(false).catch(()=>{});
    },
  };
}

import { Room, RoomEvent, Track } from './livekit.mjs';

export function wall(credentials, widgets) {
  const waiting = new Set();
  const connections = new Map();
  let stopped = false;
  const limit = 6;
  const intersection = new IntersectionObserver(entries=>{
    for (const entry of entries) {
      const id = entry.target.dataset.attempt;
      if (entry.isIntersecting) waiting.add(id);
      else waiting.delete(id);
    }
    reconcile();
  },{threshold:0.15});
  function reconcile() {
    const selected = [...waiting].filter(id=>widgets.get(id)?.online).slice(0,limit);
    for (const [id,connection] of connections) {
      if (!selected.includes(id)) {
        connections.delete(id);
        connection.stop();
      }
    }
    if (stopped) return;
    for (const id of selected) {
      if (!connections.has(id)) connections.set(id,listen(id));
    }
  }
  function listen(id) {
    const widget = widgets.get(id);
    let room, ended = false, retry;
    function fallback(label) {
      widget.live.textContent = label;
      widget.live.dataset.video='fallback';
      widget.camera.hidden = true;
      widget.screen.hidden = true;
    }
    const sources = new Map();
    function detach(source) {
      const track = sources.get(source);
      const video = source===Track.Source.Camera ? widget.camera : widget.screen;
      track?.detach(video);
      sources.delete(source);
      video.hidden=true;
    }
    async function connect() {
      if (ended) return;
      const channel = new Room({adaptiveStream:true});
      room = channel;
      channel.on(RoomEvent.TrackPublished,publication=>{
        if (publication.kind === Track.Kind.Video) publication.setSubscribed(true);
      }).on(RoomEvent.TrackSubscribed,(track,publication)=>{
        if (ended || track.kind!==Track.Kind.Video) return;
        const source=publication.source;
        if (![Track.Source.Camera,Track.Source.ScreenShare].includes(source)) return;
        detach(source);
        const video=source===Track.Source.Camera ? widget.camera : widget.screen;
        video.hidden=false;
        track.attach(video);
        sources.set(source,track);
        widget.live.textContent='Live video';
        widget.live.dataset.video='live';
      }).on(RoomEvent.TrackUnsubscribed,(_track,publication)=>{
        detach(publication.source);
        if (!sources.size) fallback('Snapshot fallback');
      }).on(RoomEvent.Reconnecting,()=>fallback('Reconnecting… · Snapshot fallback'))
        .on(RoomEvent.Reconnected,()=>{
          for (const source of sources.keys())
            (source===Track.Source.Camera ? widget.camera : widget.screen).hidden=false;
          widget.live.textContent=sources.size?'Live video':'Snapshot fallback';
          widget.live.dataset.video=sources.size?'live':'fallback';
        }).on(RoomEvent.Disconnected,()=>{
          if (!ended && room===channel) schedule();
        });
      try {
        const {url,token}=await credentials(id);
        if (ended || room!==channel) return;
        await channel.connect(url,token,{autoSubscribe:false});
        if (ended) return channel.disconnect();
        for (const peer of channel.remoteParticipants.values()) {
          for (const publication of peer.videoTrackPublications.values()) publication.setSubscribed(true);
        }
      } catch {
        await channel.disconnect();
        if (!ended && room===channel) schedule();
      }
    }
    function schedule() {
      for (const source of sources.keys()) detach(source);
      fallback('Reconnecting… · Snapshot fallback');
      clearTimeout(retry);
      retry=setTimeout(connect,5000);
    }
    fallback('Connecting… · Snapshot fallback');
    connect();
    return {stop(){
      ended=true;
      clearTimeout(retry);
      for (const source of sources.keys()) detach(source);
      fallback('Snapshot fallback');
      room?.disconnect().catch(()=>{});
    }};
  }
  return {
    observe:node=>intersection.observe(node),
    remove(node){intersection.unobserve(node);waiting.delete(node.dataset.attempt);reconcile();},
    update:reconcile,
    stop(){stopped=true;waiting.clear();intersection.disconnect();reconcile();},
  };
}

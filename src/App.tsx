import { useEffect, useMemo, useRef, useState } from "react";
import type { PointerEvent } from "react";
import {
  Aperture, ArrowLeft, AudioLines, Clapperboard, Crop, Film, FolderOpen,
  Maximize2, MoreHorizontal, Pause, Play, Plus, Scissors, Settings2,
  SkipBack, SkipForward, Sparkles, Volume2, ZoomIn, Image as ImageIcon
} from "lucide-react";

type TimelineClip = {
  id: string;
  url: string;
  name: string;
  type: "video" | "image";
  sourceStart: number;
  sourceEnd: number;
};
const IMAGE_DURATION = 5;
const clipDuration = (clip: TimelineClip) => clip.sourceEnd - clip.sourceStart;
function insertClipAtTime(existing: TimelineClip[], incoming: TimelineClip, requestedTime: number) {
  if (!existing.length) return [incoming];
  const total = existing.reduce((sum, clip) => sum + clipDuration(clip), 0);
  const at = Math.max(0, Math.min(requestedTime, total));
  const next: TimelineClip[] = [];
  let cursor = 0;
  let inserted = false;
  for (const clip of existing) {
    const length = clipDuration(clip);
    const end = cursor + length;
    if (!inserted && at <= cursor + 0.0001) {
      next.push(incoming, clip);
      inserted = true;
    } else if (!inserted && at < end - 0.0001) {
      const offset = Math.max(0, Math.min(length, at - cursor));
      if (offset > 0.0001) next.push({ ...clip, id: crypto.randomUUID(), sourceEnd: clip.sourceStart + offset });
      next.push(incoming);
      const rightStart = clip.sourceStart + offset;
      if (clip.sourceEnd - rightStart > 0.0001) next.push({ ...clip, id: crypto.randomUUID(), sourceStart: rightStart });
      inserted = true;
    } else {
      next.push(clip);
      if (!inserted && Math.abs(at - end) <= 0.0001) {
        next.push(incoming);
        inserted = true;
      }
    }
    cursor = end;
  }
  if (!inserted) next.push(incoming);
  return next;
}
function formatTime(seconds: number) {
  if (!Number.isFinite(seconds)) return "00:00";
  const mins = Math.floor(seconds / 60).toString().padStart(2, "0");
  const secs = Math.floor(seconds % 60).toString().padStart(2, "0");
  return `${mins}:${secs}`;
}
function readVideoDuration(url: string) {
  return new Promise<number>((resolve, reject) => {
    const probe = document.createElement("video");
    probe.preload = "metadata";
    probe.onloadedmetadata = () => resolve(Number.isFinite(probe.duration) ? probe.duration : 0);
    probe.onerror = () => reject(new Error("Unable to read video metadata"));
    probe.src = url;
  });
}

export default function App() {
  const [studioOpen, setStudioOpen] = useState(false);
  const [clips, setClips] = useState<TimelineClip[]>([]);
  const [currentTime, setCurrentTime] = useState(0);
  const [playing, setPlaying] = useState(false);
  const [muted, setMuted] = useState(false);
  const [transitionFrame, setTransitionFrame] = useState<string | null>(null);
  const [viewportWidth, setViewportWidth] = useState(560);
  const [zoom, setZoom] = useState(52);
  const videoRef = useRef<HTMLVideoElement>(null);
  const fileRef = useRef<HTMLInputElement>(null);
  const timelineViewportRef = useRef<HTMLDivElement>(null);
  const objectUrlsRef = useRef(new Set<string>());
  const draggingRef = useRef(false);
  const scrubPointerIdRef = useRef<number | null>(null);
  const scrubStartXRef = useRef(0);
  const scrubStartYRef = useRef(0);
  const scrubStartScrollLeftRef = useRef(0);
  const scrubLastScrollRef = useRef(0);
  const scrubMovedRef = useRef(false);
  const seekFrameRef = useRef<number | null>(null);
  const pendingSeekRef = useRef<number | null>(null);
  const playheadTimeRef = useRef(0);
  const playbackFrameRef = useRef<number | null>(null);
  const lastUiTimeRef = useRef(0);
  const desiredScrubTimeRef = useRef<number | null>(null);

  const positionedClips = useMemo(() => {
    let cursor = 0;
    return clips.map((clip) => {
      const item = { ...clip, start: cursor, end: cursor + clipDuration(clip) };
      cursor = item.end;
      return item;
    });
  }, [clips]);
  const duration = positionedClips.length ? positionedClips[positionedClips.length - 1].end : 0;
  useEffect(() => { playheadTimeRef.current = currentTime; }, [currentTime]);
  const activeClip = positionedClips.find((clip, index) =>
    currentTime >= clip.start && (currentTime < clip.end || (index === positionedClips.length - 1 && currentTime <= clip.end))
  ) ?? null;
  const activeClipIndex = activeClip ? positionedClips.findIndex((clip) => clip.id === activeClip.id) : -1;
  const nextClip = activeClipIndex >= 0 ? positionedClips[activeClipIndex + 1] ?? null : null;
  const transitionClipRef = useRef<string | null>(null);
  const nextClipVideoRef = useRef<HTMLVideoElement>(null);
  const nextClipReadyRef = useRef<string | null>(null);
  const centerOffset = viewportWidth / 2;
  const timelineContentWidth = Math.max(1, duration * zoom);
  const timelineInnerWidth = timelineContentWidth + viewportWidth;
  const tickInterval = duration > 1800 ? 300 : duration > 600 ? 60 : duration > 120 ? 15 : 5;
  const ticks = useMemo(() => {
    if (!duration) return [0, 5, 10, 15, 20];
    const marks = Array.from({ length: Math.floor(duration / tickInterval) + 1 }, (_, index) => index * tickInterval);
    if (marks[marks.length - 1] < duration) marks.push(duration);
    return marks;
  }, [duration, tickInterval]);

  useEffect(() => () => {
    objectUrlsRef.current.forEach((url) => URL.revokeObjectURL(url));
    objectUrlsRef.current.clear();
  }, []);

  useEffect(() => {
    const viewport = timelineViewportRef.current;
    if (!studioOpen || !viewport) return;
    const measure = () => setViewportWidth(viewport.clientWidth || 560);
    measure();
    const observer = new ResizeObserver(measure);
    observer.observe(viewport);
    return () => observer.disconnect();
  }, [studioOpen]);

  const syncTimelineToTime = (time: number) => {
    const viewport = timelineViewportRef.current;
    if (viewport) viewport.scrollLeft = Math.max(0, Math.min(duration, time)) * zoom;
  };
  useEffect(() => {
    if (!draggingRef.current && !playing) syncTimelineToTime(currentTime);
  }, [currentTime, duration, viewportWidth, zoom, playing]);

  // The timeline follows the media clock directly on each display frame.
  // React state is only refreshed for the time labels, not used as the animation clock.
  useEffect(() => {
    if (!playing) {
      if (playbackFrameRef.current !== null) cancelAnimationFrame(playbackFrameRef.current);
      playbackFrameRef.current = null;
      return;
    }
    const tick = (now: number) => {
      const video = videoRef.current;
      const time = activeClip?.type === "video" && video
        ? activeClip.start + video.currentTime - activeClip.sourceStart
        : playheadTimeRef.current;
      let switchedClip = false;
      // Switch just before the outgoing clip reaches its final frame. The next
      // source is preloaded below, avoiding a timeupdate-driven black interval.
      if (activeClip?.type === "video" && video && time >= activeClip.end - 0.10 && transitionClipRef.current !== activeClip.id) {
        const nextVideoReady = nextClip?.type !== "video" || nextClipReadyRef.current === nextClip.id;
        if (nextClip && !nextVideoReady) {
          // Hold the outgoing final frame until the next video has decoded its first frame.
          video.pause();
        } else {
          // Preserve the decoded first frame of the incoming clip as a visual bridge.
          if (nextClip?.type === "video" && nextClipVideoRef.current) {
            try {
              const incoming = nextClipVideoRef.current;
              const canvas = document.createElement("canvas");
              canvas.width = incoming.videoWidth || 1280;
              canvas.height = incoming.videoHeight || 720;
              const context = canvas.getContext("2d");
              if (context && incoming.readyState >= 2) {
                context.drawImage(incoming, 0, 0, canvas.width, canvas.height);
                setTransitionFrame(canvas.toDataURL("image/jpeg", 0.94));
              }
            } catch { /* keep the outgoing frame if snapshot capture is unavailable */ }
          }
          transitionClipRef.current = activeClip.id;
          switchedClip = true;
          if (nextClip) {
          playheadTimeRef.current = nextClip.start;
          setCurrentTime(nextClip.start);
          } else {
            playheadTimeRef.current = duration;
            setCurrentTime(duration);
            setPlaying(false);
            video.pause();
          }
        }
      }
      const viewport = timelineViewportRef.current;
      if (viewport && !draggingRef.current && Number.isFinite(time)) {
        viewport.scrollLeft = Math.max(0, Math.min(duration, time)) * zoom;
      }
      if (!switchedClip && now - lastUiTimeRef.current >= 80 && Number.isFinite(time)) {
        lastUiTimeRef.current = now;
        playheadTimeRef.current = time;
        setCurrentTime(time);
      }
      playbackFrameRef.current = requestAnimationFrame(tick);
    };
    playbackFrameRef.current = requestAnimationFrame(tick);
    return () => {
      if (playbackFrameRef.current !== null) cancelAnimationFrame(playbackFrameRef.current);
      playbackFrameRef.current = null;
    };
  }, [playing, activeClip?.id, activeClip?.type, activeClip?.start, activeClip?.end, activeClip?.sourceStart, nextClip?.id, nextClip?.start, duration, zoom]);

  // Keep the preview source aligned with the clip under the playhead.
  useEffect(() => {
    transitionClipRef.current = null;
    if (!nextClip || nextClip.type !== "video") nextClipReadyRef.current = null;
    else if (nextClipReadyRef.current !== nextClip.id) nextClipReadyRef.current = null;
    const video = videoRef.current;
    if (!activeClip || activeClip.type !== "video" || !video || draggingRef.current) return;
    const target = activeClip.sourceStart + Math.max(0, currentTime - activeClip.start);
    if (video.readyState >= 1 && Math.abs(video.currentTime - target) > 0.18) {
      try { video.currentTime = Math.min(target, Math.max(activeClip.sourceStart, activeClip.sourceEnd - 0.03)); } catch { /* metadata is still loading */ }
    }
    if (playing) void video.play().catch(() => setPlaying(false));
  }, [activeClip?.id, currentTime, playing]);

  useEffect(() => {
    if (!playing || !activeClip || activeClip.type !== "image") return;
    let frame = 0;
    let previous = performance.now();
    const animate = (now: number) => {
      const delta = Math.min((now - previous) / 1000, 0.08);
      previous = now;
      setCurrentTime((time) => {
        const next = time + delta;
        if (next >= activeClip.end) {
          const nextClip = positionedClips.find((clip) => clip.start >= activeClip.end);
          if (!nextClip) { setPlaying(false); return duration; }
          return nextClip.start;
        }
        return next;
      });
      frame = requestAnimationFrame(animate);
    };
    frame = requestAnimationFrame(animate);
    return () => cancelAnimationFrame(frame);
  }, [playing, activeClip?.id, activeClip?.type, duration, positionedClips]);

  const insertImportedClips = (incoming: TimelineClip[]) => {
    if (!incoming.length) return;
    const insertionTime = playheadTimeRef.current;
    setClips((previous) => {
      let result = previous;
      let offset = 0;
      for (const clip of incoming) {
        result = insertClipAtTime(result, clip, insertionTime + offset);
        offset += clipDuration(clip);
      }
      return result;
    });
    setCurrentTime(insertionTime);
    setPlaying(false);
    setStudioOpen(true);
  };

  const importMedia = async (files?: FileList | null) => {
    if (!files?.length) return;
    setPlaying(false);
    const incoming: TimelineClip[] = [];
    for (const file of Array.from(files)) {
      if (!file.type.startsWith("video/") && !file.type.startsWith("image/")) continue;
      const url = URL.createObjectURL(file);
      objectUrlsRef.current.add(url);
      if (file.type.startsWith("image/")) {
        incoming.push({ id: crypto.randomUUID(), url, name: file.name, type: "image", sourceStart: 0, sourceEnd: IMAGE_DURATION });
      } else {
        try {
          const length = await readVideoDuration(url);
          if (length > 0) incoming.push({ id: crypto.randomUUID(), url, name: file.name, type: "video", sourceStart: 0, sourceEnd: length });
          else {
            URL.revokeObjectURL(url);
            objectUrlsRef.current.delete(url);
          }
        } catch {
          URL.revokeObjectURL(url);
          objectUrlsRef.current.delete(url);
        }
      }
    }
    insertImportedClips(incoming);
    if (fileRef.current) fileRef.current.value = "";
  };

  const seek = (value: number) => {
    const next = Math.max(0, Math.min(duration, value));
    setPlaying(false);
    setCurrentTime(next);
    syncTimelineToTime(next);
  };
  const applyLatestScrubSeek = () => {
    const requested = desiredScrubTimeRef.current;
    const video = videoRef.current;
    if (requested === null || !activeClip || activeClip.type !== "video" || !video || video.dataset.clipId !== activeClip.id || video.readyState < 2 || video.seeking) return;
    const target = Math.min(activeClip.sourceEnd - 0.03, Math.max(activeClip.sourceStart, activeClip.sourceStart + requested - activeClip.start));
    if (Math.abs(video.currentTime - target) > 0.045) {
      try { video.currentTime = target; } catch { /* wait for the decoder */ }
    } else {
      desiredScrubTimeRef.current = null;
    }
  };

  const startScrub = (event: PointerEvent<HTMLDivElement>) => {
    if (!clips.length || !duration || scrubPointerIdRef.current !== null) return;
    scrubPointerIdRef.current = event.pointerId;
    scrubStartXRef.current = event.clientX;
    scrubStartYRef.current = event.clientY;
    scrubStartScrollLeftRef.current = timelineViewportRef.current?.scrollLeft ?? currentTime * zoom;
    scrubLastScrollRef.current = scrubStartScrollLeftRef.current;
    scrubMovedRef.current = false;
    draggingRef.current = false;
  };
  const moveScrub = (event: PointerEvent<HTMLDivElement>) => {
    if (scrubPointerIdRef.current !== event.pointerId) return;
    const dx = event.clientX - scrubStartXRef.current;
    const dy = event.clientY - scrubStartYRef.current;
    if (!scrubMovedRef.current) {
      if (Math.abs(dx) < 12 || Math.abs(dx) < Math.abs(dy) * 1.35) return;
      scrubMovedRef.current = true;
      draggingRef.current = true;
      event.currentTarget.setPointerCapture(event.pointerId);
      videoRef.current?.pause();
      setPlaying(false);
    }
    event.preventDefault();
    const scroll = Math.max(0, Math.min(duration * zoom, scrubStartScrollLeftRef.current - dx));
    scrubLastScrollRef.current = scroll;
    if (timelineViewportRef.current) timelineViewportRef.current.scrollLeft = scroll;
    pendingSeekRef.current = scroll / zoom;
    if (seekFrameRef.current !== null) return;
    seekFrameRef.current = requestAnimationFrame(() => {
      seekFrameRef.current = null;
      if (pendingSeekRef.current !== null) {
        const time = pendingSeekRef.current;
        pendingSeekRef.current = null;
        playheadTimeRef.current = time;
        // Drive the preview on the same animation frame as the finger,
        // rather than waiting for a React effect after the timeline scroll.
        const clip = positionedClips.find((item, index) =>
          time >= item.start && (time < item.end || (index === positionedClips.length - 1 && time <= item.end))
        );
        desiredScrubTimeRef.current = time;
        if (clip?.type === "video") applyLatestScrubSeek();
        setCurrentTime(time);
      }
    });
  };
  const endScrub = (event: PointerEvent<HTMLDivElement>, cancelled = false) => {
    if (scrubPointerIdRef.current !== event.pointerId) return;
    if (draggingRef.current && scrubMovedRef.current) {
      event.preventDefault();
      if (!cancelled) {
        const dx = event.clientX - scrubStartXRef.current;
        const dy = event.clientY - scrubStartYRef.current;
        if (Math.abs(dx) >= 12 && Math.abs(dx) >= Math.abs(dy) * 1.35) {
          scrubLastScrollRef.current = Math.max(0, Math.min(duration * zoom, scrubStartScrollLeftRef.current - dx));
        }
      }
      const finalTime = scrubLastScrollRef.current / zoom;
      if (seekFrameRef.current !== null) cancelAnimationFrame(seekFrameRef.current);
      seekFrameRef.current = null;
      pendingSeekRef.current = null;
      playheadTimeRef.current = finalTime;
      desiredScrubTimeRef.current = finalTime;
      setCurrentTime(finalTime);
      if (timelineViewportRef.current) timelineViewportRef.current.scrollLeft = scrubLastScrollRef.current;
      requestAnimationFrame(() => { draggingRef.current = false; applyLatestScrubSeek(); });
    }
    draggingRef.current = false;
    scrubPointerIdRef.current = null;
    scrubMovedRef.current = false;
    if (event.currentTarget.hasPointerCapture(event.pointerId)) event.currentTarget.releasePointerCapture(event.pointerId);
  };

  const handleVideoTimeUpdate = () => {
    if (!activeClip || activeClip.type !== "video" || draggingRef.current) return;
    const video = videoRef.current;
    if (!video) return;
    const sourceTime = video.currentTime;
    const global = activeClip.start + (sourceTime - activeClip.sourceStart);
    if (sourceTime < activeClip.sourceEnd - 0.10 && !playing && Math.abs(global - playheadTimeRef.current) > 0.35) {
      playheadTimeRef.current = Math.max(activeClip.start, Math.min(activeClip.end, global));
      setCurrentTime(playheadTimeRef.current);
    }
  };
  const togglePlayback = async () => {
    if (!activeClip) return;
    if (playing) {
      videoRef.current?.pause();
      setPlaying(false);
      return;
    }
    if (currentTime >= duration) setCurrentTime(0);
    setPlaying(true);
    if (activeClip.type === "video") {
      try { await videoRef.current?.play(); } catch { setPlaying(false); }
    }
  };
  const goHome = () => {
    videoRef.current?.pause();
    setPlaying(false);
    setStudioOpen(false);
  };

  if (!studioOpen) {
    return (
      <main className="app-shell">
        <header className="topbar">
          <a className="brand" href="/" aria-label="AUREVIX home"><span className="brand-mark"><Aperture size={20} strokeWidth={1.8} /></span><span>AUREVIX</span></a>
          <div className="top-actions"><span className="icon-button"><Settings2 size={18} /></span><span className="avatar">A</span></div>
        </header>
        <section className="welcome"><div className="eyebrow"><span className="status-dot" /> YOUR CREATIVE SPACE</div><h1>Make something<br /><span>extraordinary.</span></h1><p>One universe for every idea.</p></section>
        <section className="studio-section" aria-labelledby="studio-heading">
          <div className="section-heading"><div><h2 id="studio-heading">Your studios</h2><p>Choose where to begin</p></div><span className="section-count">06 SPACES</span></div>
          <div className="studio-grid">
            <button className="studio-card featured-studio" onClick={() => setStudioOpen(true)}><div className="studio-icon"><Clapperboard size={20} /></div><div className="studio-copy"><h3>Video Studio</h3><p>Edit and shape your stories</p></div><span className="studio-tag">OPEN STUDIO ↗</span></button>
            {[
              { name: "Image Studio", detail: "Create and refine visuals", icon: Film },
              { name: "AI Studio", detail: "Explore intelligent tools", icon: Sparkles },
              { name: "Audio Studio", detail: "Voice, sound and music", icon: AudioLines },
              { name: "Motion Studio", detail: "Effects and animation", icon: Crop },
              { name: "Media Library", detail: "Keep your creative assets", icon: Aperture },
            ].map(({ name, detail, icon: Icon }) => <article className="studio-card" key={name}><div className="studio-icon"><Icon size={20} strokeWidth={1.7} /></div><div className="studio-copy"><h3>{name}</h3><p>{detail}</p></div><span className="studio-tag">COMING SOON</span></article>)}
          </div>
        </section>
        <nav className="bottom-nav" aria-label="Main navigation"><a className="nav-item active" href="/"><Aperture size={18} /><span>Home</span></a><button className="nav-item" onClick={() => setStudioOpen(true)}><Clapperboard size={18} /><span>Studios</span></button><span className="nav-item"><FolderOpen size={18} /><span>Library</span></span><span className="nav-item"><Settings2 size={18} /><span>Settings</span></span></nav>
      </main>
    );
  }

  return (
    <main className="editor-shell">
      <header className="editor-topbar">
        <button className="back-button" onClick={goHome} aria-label="Back to home"><ArrowLeft size={19} /></button>
        <a className="brand editor-brand" href="#" onClick={(e) => e.preventDefault()}><span className="brand-mark"><Aperture size={18} /></span><span>AUREVIX</span></a>
        <div className="editor-project-name"><span className="project-dot" /> Untitled project</div>
        <button className="export-button" disabled>Export <span>↗</span></button>
        <button className="more-button" aria-label="More options"><MoreHorizontal size={20} /></button>
      </header>
      <section className="editor-workspace">
        <aside className="tool-rail">
          <button className="rail-tool active"><Film size={19} /><span>Media</span></button>
          <button className="rail-tool" disabled><AudioLines size={19} /><span>Audio</span></button>
          <button className="rail-tool" disabled><Sparkles size={19} /><span>Effects</span></button>
          <button className="rail-tool" disabled><Crop size={19} /><span>Adjust</span></button>
        </aside>
        <div className="editor-main">
          <div className="media-panel">
            <div className="panel-heading"><div><span className="panel-kicker">YOUR PROJECT</span><h2>Media</h2></div><button className="small-icon-button" onClick={() => fileRef.current?.click()} aria-label="Import media"><Plus size={18} /></button></div>
            <button className="import-tile" onClick={() => fileRef.current?.click()}><span className="import-icon"><FolderOpen size={22} /></span><strong>Import media</strong><small>Choose videos or images</small></button>
            {clips.map((clip) => <div className="media-file" key={clip.id}>{clip.type === "image" ? <ImageIcon size={16} /> : <Film size={16} />}<span title={clip.name}>{clip.name}</span></div>)}
          </div>
          <div className="preview-panel">
            <div className="preview-heading"><span>PREVIEW</span><button className="small-icon-button" aria-label="Preview options"><Maximize2 size={16} /></button></div>
            <div className="preview-stage">
              {activeClip ? activeClip.type === "image"
                ? <img className="preview-image" src={activeClip.url} alt={activeClip.name} />
                : <video key={activeClip.id} ref={videoRef} data-clip-id={activeClip.id} src={activeClip.url} playsInline preload="auto" muted={muted} onLoadedMetadata={(event) => {
                    const target = activeClip.sourceStart + Math.max(0, currentTime - activeClip.start);
                    event.currentTarget.currentTime = Math.min(target, Math.max(activeClip.sourceStart, activeClip.sourceEnd - 0.03));
                    if (playing) void event.currentTarget.play().catch(() => setPlaying(false));
                  }} onLoadedData={(event) => {
                    const target = activeClip.sourceStart + Math.max(0, currentTime - activeClip.start);
                    if (Math.abs(event.currentTarget.currentTime - target) < 0.06) setTransitionFrame(null);
                  }} onTimeUpdate={handleVideoTimeUpdate} onSeeked={(event) => {
                    if (desiredScrubTimeRef.current !== null) applyLatestScrubSeek();
                    const target = activeClip.sourceStart + Math.max(0, currentTime - activeClip.start);
                    if (Math.abs(event.currentTarget.currentTime - target) < 0.08) setTransitionFrame(null);
                  }} onPlay={() => setPlaying(true)} />
                : <div className="empty-preview"><div className="empty-preview-icon"><Film size={28} /></div><strong>Your story starts here</strong><p>Import videos and images to build your timeline</p><button className="primary-import" onClick={() => fileRef.current?.click()}><Plus size={16} /> Import media</button></div>}
              {transitionFrame && <img className="transition-frame-overlay" src={transitionFrame} alt="" aria-hidden="true" />}
              {nextClip?.type === "video" && <video key={nextClip.id} ref={nextClipVideoRef} className="next-clip-preload" data-clip-id={nextClip.id} src={nextClip.url} preload="auto" muted playsInline aria-hidden="true" onLoadedMetadata={(event) => {
                const preloadVideo = event.currentTarget;
                try { preloadVideo.currentTime = nextClip.sourceStart; } catch { /* wait for media metadata */ }
              }} onLoadedData={(event) => {
                const preloadVideo = event.currentTarget;
                if (preloadVideo.dataset.clipId === nextClip.id && preloadVideo.readyState >= 2 &&
                    !preloadVideo.seeking && Math.abs(preloadVideo.currentTime - nextClip.sourceStart) < 0.08) {
                  nextClipReadyRef.current = nextClip.id;
                }
              }} onSeeked={(event) => {
                const preloadVideo = event.currentTarget;
                if (preloadVideo.dataset.clipId === nextClip.id && preloadVideo.readyState >= 2 &&
                    Math.abs(preloadVideo.currentTime - nextClip.sourceStart) < 0.08) {
                  nextClipReadyRef.current = nextClip.id;
                }
              }} />}
            </div>
            <div className="playback-controls">
              <span className="time-readout">{formatTime(currentTime)} <i>/</i> {formatTime(duration)}</span>
              <div className="transport">
                <button aria-label="Go to start" onClick={() => seek(0)} disabled={!clips.length}><SkipBack size={17} /></button>
                <button className="play-button" aria-label={playing ? "Pause" : "Play"} onClick={togglePlayback} disabled={!clips.length}>{playing ? <Pause size={18} fill="currentColor" /> : <Play size={18} fill="currentColor" />}</button>
                <button aria-label="Go to end" onClick={() => seek(duration)} disabled={!clips.length}><SkipForward size={17} /></button>
              </div>
              <button className="volume-button" aria-label="Toggle mute" onClick={() => setMuted((value) => !value)}><Volume2 size={17} /><span className="volume-label">{muted ? "Muted" : "Sound"}</span></button>
            </div>
          </div>
        </div>
      </section>
      <section className="timeline-panel">
        <div className="timeline-toolbar">
          <div className="timeline-title"><span>TIMELINE</span><small>{clips.length ? `${clips.length} clips` : "No clips yet"}</small></div>
          <div className="timeline-actions">
            <button className="timeline-add-button" onClick={() => fileRef.current?.click()} aria-label="Add media"><Plus size={16} /><span>Add</span></button>
            <button disabled><Scissors size={16} /> Split</button>
            <button onClick={() => setZoom((value) => Math.min(140, value + 10))} disabled={!clips.length} aria-label="Zoom in"><ZoomIn size={16} /></button>
          </div>
        </div>
        <div className="timeline-content">
          <div className="track-labels"><div><Film size={14} /><span>Video 1</span></div><div><AudioLines size={14} /><span>Audio 1</span></div></div>
          <div className="timeline-scroll-frame">
            <div className="timeline-viewport" ref={timelineViewportRef} onPointerDown={startScrub} onPointerMove={moveScrub} onPointerUp={endScrub} onPointerCancel={(event) => endScrub(event, true)}>
              <div className="timeline-inner" style={{ width: `${timelineInnerWidth}px`, paddingLeft: `${centerOffset}px` }}>
                <div className="timeline-ruler" style={{ width: `${timelineContentWidth}px` }}>
                  {ticks.map((tick) => <div className="ruler-tick" key={tick} style={{ left: `${tick * zoom}px` }}><span>{formatTime(tick)}</span><i /></div>)}
                </div>
                <div className="timeline-track video-track" style={{ width: `${timelineContentWidth}px` }}>
                  {positionedClips.length ? positionedClips.map((clip) => <div className={`video-clip timeline-media-clip ${clip.type === "image" ? "image-timeline-clip" : ""}`} key={clip.id} style={{ left: `${clip.start * zoom}px`, width: `${Math.max(clipDuration(clip) * zoom, 8)}px` }} title={clip.name}>
                    {clip.type === "image" ? <img src={clip.url} alt="" /> : <Film size={12} />}
                    <span>{clip.name}</span><small>{formatTime(clipDuration(clip))}</small>
                  </div>) : <div className="empty-track">Add media to begin editing</div>}
                </div>
                <div className="timeline-track audio-track" style={{ width: `${timelineContentWidth}px` }}>
                  {positionedClips.map((clip) => <div className="audio-clip timeline-audio-clip" key={clip.id} style={{ left: `${clip.start * zoom}px`, width: `${Math.max(clipDuration(clip) * zoom, 8)}px` }}><AudioLines size={11} /><span>{clip.type === "video" ? "Clip audio" : "No audio"}</span></div>)}
                </div>
              </div>
            </div>
            <div className="timeline-playhead"><div className="playhead-handle" /><div className="playhead-line" /></div>
          </div>
        </div>
        <div className="timeline-footer"><span>{clips.length ? "Drag the timeline beneath the playhead, then Add to insert at that position" : "Import media to begin editing"}</span><span>{formatTime(currentTime)} / {formatTime(duration)}</span></div>
      </section>
      <input ref={fileRef} className="hidden-file-input" type="file" accept="video/*,image/*" multiple onChange={(event) => void importMedia(event.target.files)} />
    </main>
  );
}

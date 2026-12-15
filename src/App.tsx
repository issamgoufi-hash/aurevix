import { useEffect, useMemo, useRef, useState } from "react";
import type { PointerEvent } from "react";
import {
  Aperture, ArrowLeft, AudioLines, Clapperboard, Crop, Film, FolderOpen,
  Maximize2, MoreHorizontal, Pause, Play, Plus, Scissors, Settings2,
  SkipBack, SkipForward, Sparkles, Volume2, ZoomIn
} from "lucide-react";

function formatTime(seconds: number) {
  if (!Number.isFinite(seconds)) return "00:00";
  const mins = Math.floor(seconds / 60).toString().padStart(2, "0");
  const secs = Math.floor(seconds % 60).toString().padStart(2, "0");
  return `${mins}:${secs}`;
}

export default function App() {
  const [studioOpen, setStudioOpen] = useState(false);
  const [videoUrl, setVideoUrl] = useState("");
  const [fileName, setFileName] = useState("");
  const [duration, setDuration] = useState(0);
  const [currentTime, setCurrentTime] = useState(0);
  const [playing, setPlaying] = useState(false);
  const [muted, setMuted] = useState(false);
  const [viewportWidth, setViewportWidth] = useState(560);
  const videoRef = useRef<HTMLVideoElement>(null);
  const fileRef = useRef<HTMLInputElement>(null);
  const timelineViewportRef = useRef<HTMLDivElement>(null);
  const draggingRef = useRef(false);
  const scrubPointerIdRef = useRef<number | null>(null);
  const scrubStartXRef = useRef(0);
  const scrubStartYRef = useRef(0);
  const scrubStartScrollLeftRef = useRef(0);
  const scrubLastScrollRef = useRef(0);
  const scrubMovedRef = useRef(false);
  const seekFrameRef = useRef<number | null>(null);
  const pendingSeekRef = useRef<number | null>(null);
  const pendingVideoSeekRef = useRef<number | null>(null);
  const lastVideoSeekRef = useRef(0);
  const lastUiUpdateRef = useRef(0);
  const pixelsPerSecond = 52;
  const centerOffset = viewportWidth / 2;
  const timelineContentWidth = Math.max(1, duration * pixelsPerSecond);
  const timelineInnerWidth = timelineContentWidth + viewportWidth;

  useEffect(() => () => { if (videoUrl) URL.revokeObjectURL(videoUrl); }, [videoUrl]);

  useEffect(() => {
    const viewport = timelineViewportRef.current;
    if (!studioOpen || !viewport) return;
    const measure = () => setViewportWidth(viewport.clientWidth || 560);
    measure();
    const observer = new ResizeObserver(measure);
    observer.observe(viewport);
    return () => observer.disconnect();
  }, [studioOpen]);

  const tickInterval = duration > 1800 ? 300 : duration > 600 ? 60 : duration > 120 ? 15 : 5;
  const ticks = useMemo(() => {
    if (!duration) return [0, 5, 10, 15, 20];
    const marks = Array.from({ length: Math.floor(duration / tickInterval) + 1 }, (_, index) => index * tickInterval);
    if (marks[marks.length - 1] < duration) marks.push(duration);
    return marks;
  }, [duration, tickInterval]);

  const syncTimelineToTime = (time: number) => {
    const viewport = timelineViewportRef.current;
    if (!viewport) return;
    viewport.scrollLeft = Math.max(0, Math.min(duration, time)) * pixelsPerSecond;
  };

  useEffect(() => {
    // While the finger is dragging, the gesture owns scrollLeft.
    // Do not let React's currentTime sync pull the strip back underneath it.
    if (!draggingRef.current) syncTimelineToTime(currentTime);
  }, [currentTime, duration, viewportWidth]);

  useEffect(() => {
    if (!playing) return;
    let frame = 0;
    const animate = (now: number) => {
      const video = videoRef.current;
      if (!video || video.paused || video.ended) return;
      const time = video.currentTime;
      syncTimelineToTime(time);
      if (now - lastUiUpdateRef.current > 70) {
        setCurrentTime(time);
        lastUiUpdateRef.current = now;
      }
      frame = requestAnimationFrame(animate);
    };
    frame = requestAnimationFrame(animate);
    return () => cancelAnimationFrame(frame);
  }, [playing, duration, viewportWidth]);

  const importVideo = (file?: File) => {
    if (!file || !file.type.startsWith("video/")) return;
    videoRef.current?.pause();
    const nextUrl = URL.createObjectURL(file);
    setVideoUrl(nextUrl);
    setFileName(file.name);
    setCurrentTime(0);
    setDuration(0);
    setPlaying(false);
    setStudioOpen(true);
    if (fileRef.current) fileRef.current.value = "";
  };

  const seek = (value: number) => {
    const video = videoRef.current;
    if (!video || !Number.isFinite(value)) return;
    const next = Math.max(0, Math.min(duration || 0, value));
    video.currentTime = next;
    setCurrentTime(next);
    syncTimelineToTime(next);
  };

  const timeFromPointer = (clientX: number) => {
    const viewport = timelineViewportRef.current;
    if (!viewport || !duration) return 0;
    const rect = viewport.getBoundingClientRect();
    const xFromCenter = clientX - rect.left - rect.width / 2;
    return Math.max(0, Math.min(duration, (viewport.scrollLeft + xFromCenter) / pixelsPerSecond));
  };

  const flushPendingVideoSeek = (force = false) => {
    const video = videoRef.current;
    const next = pendingVideoSeekRef.current;
    if (!video || next === null || video.seeking) return;
    const now = performance.now();
    if (!force && now - lastVideoSeekRef.current < 40) return;
    pendingVideoSeekRef.current = null;
    if (Math.abs(video.currentTime - next) > 0.025) {
      video.currentTime = next;
      lastVideoSeekRef.current = now;
    }
  };

  const queueSeek = (value: number) => {
    pendingSeekRef.current = value;
    pendingVideoSeekRef.current = value;
    const viewport = timelineViewportRef.current;
    if (viewport) viewport.scrollLeft = value * pixelsPerSecond;
    if (seekFrameRef.current !== null) return;
    seekFrameRef.current = requestAnimationFrame(() => {
      seekFrameRef.current = null;
      const next = pendingSeekRef.current;
      pendingSeekRef.current = null;
      if (next === null) return;
      setCurrentTime(next);
      flushPendingVideoSeek();
    });
  };

  const startScrub = (event: PointerEvent<HTMLDivElement>) => {
    if (!videoUrl || !duration || scrubPointerIdRef.current !== null) return;

    // Record the touch only. A press/tap must never move the timeline or pause playback.
    scrubPointerIdRef.current = event.pointerId;
    const viewport = timelineViewportRef.current;
    scrubStartXRef.current = event.clientX;
    scrubStartYRef.current = event.clientY;
    scrubStartScrollLeftRef.current = viewport?.scrollLeft ?? currentTime * pixelsPerSecond;
    scrubLastScrollRef.current = scrubStartScrollLeftRef.current;
    scrubMovedRef.current = false;
    draggingRef.current = false;
  };

  const moveScrub = (event: PointerEvent<HTMLDivElement>) => {
    if (scrubPointerIdRef.current !== event.pointerId) return;
    const deltaX = event.clientX - scrubStartXRef.current;
    const deltaY = event.clientY - scrubStartYRef.current;

    // Do not treat tiny finger drift or a vertical gesture as a timeline drag.
    if (!scrubMovedRef.current) {
      if (Math.abs(deltaX) < 12 || Math.abs(deltaX) < Math.abs(deltaY) * 1.35) return;
      scrubMovedRef.current = true;
      draggingRef.current = true;
      event.currentTarget.setPointerCapture(event.pointerId);
      if (videoRef.current && !videoRef.current.paused) videoRef.current.pause();
      setPlaying(false);
    }

    event.preventDefault();
    const nextScroll = Math.max(
      0,
      Math.min(duration * pixelsPerSecond, scrubStartScrollLeftRef.current - deltaX)
    );
    scrubLastScrollRef.current = nextScroll;
    queueSeek(nextScroll / pixelsPerSecond);
  };

  const endScrub = (event: PointerEvent<HTMLDivElement>, cancelled = false) => {
    if (scrubPointerIdRef.current !== event.pointerId) return;

    // pointerup only commits an actual horizontal drag; a tap leaves everything untouched.
    if (draggingRef.current && scrubMovedRef.current) {
      event.preventDefault();
      if (!cancelled) {
        const deltaX = event.clientX - scrubStartXRef.current;
        const deltaY = event.clientY - scrubStartYRef.current;
        if (Math.abs(deltaX) >= 12 && Math.abs(deltaX) >= Math.abs(deltaY) * 1.35) {
          scrubLastScrollRef.current = Math.max(
            0,
            Math.min(duration * pixelsPerSecond, scrubStartScrollLeftRef.current - deltaX)
          );
        }
      }

      const finalTime = scrubLastScrollRef.current / pixelsPerSecond;
      if (seekFrameRef.current !== null) cancelAnimationFrame(seekFrameRef.current);
      seekFrameRef.current = null;
      pendingSeekRef.current = null;
      pendingVideoSeekRef.current = finalTime;
      if (timelineViewportRef.current) timelineViewportRef.current.scrollLeft = scrubLastScrollRef.current;
      setCurrentTime(finalTime);
      flushPendingVideoSeek(true);
    }

    draggingRef.current = false;
    scrubPointerIdRef.current = null;
    scrubMovedRef.current = false;
    if (event.currentTarget.hasPointerCapture(event.pointerId)) {
      event.currentTarget.releasePointerCapture(event.pointerId);
    }
  };

  const togglePlayback = async () => {
    const video = videoRef.current;
    if (!video || !videoUrl) return;
    if (video.paused) {
      try { await video.play(); setPlaying(true); } catch { setPlaying(false); }
    } else {
      video.pause();
      setPlaying(false);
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
        <section className="welcome">
          <div className="eyebrow"><span className="status-dot" /> YOUR CREATIVE SPACE</div>
          <h1>Make something<br /><span>extraordinary.</span></h1>
          <p>One universe for every idea.</p>
        </section>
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
        <nav className="bottom-nav" aria-label="Main navigation">
          <a className="nav-item active" href="/"><Aperture size={18} /><span>Home</span></a>
          <button className="nav-item" onClick={() => setStudioOpen(true)}><Clapperboard size={18} /><span>Studios</span></button>
          <span className="nav-item"><FolderOpen size={18} /><span>Library</span></span><span className="nav-item"><Settings2 size={18} /><span>Settings</span></span>
        </nav>
      </main>
    );
  }

  return (
    <main className="editor-shell">
      <header className="editor-topbar">
        <button className="back-button" onClick={goHome} aria-label="Back to home"><ArrowLeft size={19} /></button>
        <a className="brand editor-brand" href="#" onClick={(e) => e.preventDefault()}><span className="brand-mark"><Aperture size={18} /></span><span>AUREVIX</span></a>
        <div className="editor-project-name"><span className="project-dot" /> Untitled project</div>
        <button className="export-button" disabled={!videoUrl}>Export <span>↗</span></button>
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
            <button className="import-tile" onClick={() => fileRef.current?.click()}><span className="import-icon"><FolderOpen size={22} /></span><strong>Import media</strong><small>Choose a video from your device</small></button>
            {fileName && <div className="media-file"><Film size={16} /><span title={fileName}>{fileName}</span></div>}
          </div>
          <div className="preview-panel">
            <div className="preview-heading"><span>PREVIEW</span><button className="small-icon-button" aria-label="Preview options"><Maximize2 size={16} /></button></div>
            <div className="preview-stage">
              {videoUrl ? <video ref={videoRef} src={videoUrl} playsInline preload="auto" muted={muted} onLoadedMetadata={(e) => { const d = e.currentTarget.duration || 0; setDuration(d); setCurrentTime(0); syncTimelineToTime(0); }} onTimeUpdate={(e) => { if (!playing && !draggingRef.current) setCurrentTime(e.currentTarget.currentTime); }} onSeeking={(e) => { if (!draggingRef.current) setCurrentTime(e.currentTarget.currentTime); }} onSeeked={() => { flushPendingVideoSeek(true); }} onPlay={() => setPlaying(true)} onPause={() => setPlaying(false)} onEnded={() => { setPlaying(false); setCurrentTime(duration); syncTimelineToTime(duration); }} /> :
                <div className="empty-preview"><div className="empty-preview-icon"><Film size={28} /></div><strong>Your story starts here</strong><p>Import a video to see it in the preview</p><button className="primary-import" onClick={() => fileRef.current?.click()}><Plus size={16} /> Import video</button></div>}
            </div>
            <div className="playback-controls">
              <span className="time-readout">{formatTime(currentTime)} <i>/</i> {formatTime(duration)}</span>
              <div className="transport">
                <button aria-label="Go to start" onClick={() => seek(0)} disabled={!videoUrl}><SkipBack size={17} /></button>
                <button className="play-button" aria-label={playing ? "Pause" : "Play"} onClick={togglePlayback} disabled={!videoUrl}>{playing ? <Pause size={18} fill="currentColor" /> : <Play size={18} fill="currentColor" />}</button>
                <button aria-label="Go to end" onClick={() => seek(duration)} disabled={!videoUrl}><SkipForward size={17} /></button>
              </div>
              <button className="volume-button" aria-label="Toggle mute" onClick={() => setMuted((value) => !value)}><Volume2 size={17} /><span className="volume-label">{muted ? "Muted" : "Sound"}</span></button>
            </div>
          </div>
        </div>
      </section>

      <section className="timeline-panel">
        <div className="timeline-toolbar">
          <div className="timeline-title"><span>TIMELINE</span><small>{videoUrl ? "1 video clip" : "No clips yet"}</small></div>
          <div className="timeline-actions"><button disabled={!videoUrl}><Scissors size={16} /> Split</button><button disabled={!videoUrl}><ZoomIn size={16} /></button></div>
        </div>
        <div className="timeline-content">
          <div className="track-labels"><div><Film size={14} /><span>Video 1</span></div><div><AudioLines size={14} /><span>Audio 1</span></div></div>
          <div className="timeline-scroll-frame">
            <div className="timeline-viewport" ref={timelineViewportRef}
              onPointerDown={startScrub} onPointerMove={moveScrub} onPointerUp={endScrub} onPointerCancel={(event) => endScrub(event, true)}>
              <div className="timeline-inner" style={{ width: `${timelineInnerWidth}px`, paddingLeft: `${centerOffset}px` }}>
                <div className="timeline-ruler" style={{ width: `${timelineContentWidth}px` }}>
                  {ticks.map((tick) => <div className="ruler-tick" key={tick} style={{ left: `${tick * pixelsPerSecond}px` }}><span>{formatTime(tick)}</span><i /></div>)}
                </div>
                <div className="timeline-track video-track" style={{ width: `${timelineContentWidth}px` }}>
                  {videoUrl ? <div className="video-clip"><Film size={13} /><span>{fileName}</span><small>{formatTime(duration)}</small></div> : <div className="empty-track">Import a video to begin editing</div>}
                </div>
                <div className="timeline-track audio-track" style={{ width: `${timelineContentWidth}px` }}>
                  {videoUrl ? <div className="audio-clip"><AudioLines size={13} /><span>Original clip audio</span></div> : <div className="audio-placeholder" />}
                </div>
              </div>
            </div>
            <div className="timeline-playhead"><div className="playhead-handle" /><div className="playhead-line" /></div>
          </div>
        </div>
        <div className="timeline-footer"><span>{videoUrl ? "Drag the timeline beneath the fixed playhead" : "Import a video to begin editing"}</span><span>{formatTime(currentTime)} / {formatTime(duration)}</span></div>
      </section>
      <input ref={fileRef} className="hidden-file-input" type="file" accept="video/*" onChange={(e) => importVideo(e.target.files?.[0])} />
    </main>
  );
}

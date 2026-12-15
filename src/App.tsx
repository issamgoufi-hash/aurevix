import { useEffect, useRef, useState } from "react";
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
  const [volume, setVolume] = useState(1);
  const videoRef = useRef<HTMLVideoElement>(null);
  const fileRef = useRef<HTMLInputElement>(null);

  useEffect(() => () => { if (videoUrl) URL.revokeObjectURL(videoUrl); }, [videoUrl]);

  const importVideo = (file?: File) => {
    if (!file) return;
    if (!file.type.startsWith("video/")) return;
    const nextUrl = URL.createObjectURL(file);
    setVideoUrl(nextUrl);
    setFileName(file.name);
    setCurrentTime(0);
    setDuration(0);
    setPlaying(false);
    setStudioOpen(true);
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

  const seek = (value: number) => {
    const video = videoRef.current;
    if (!video) return;
    video.currentTime = value;
    setCurrentTime(value);
  };

  if (!studioOpen) {
    return (
      <main className="app-shell">
        <header className="topbar">
          <a className="brand" href="/" aria-label="AUREVIX home">
            <span className="brand-mark"><Aperture size={20} strokeWidth={1.8} /></span>
            <span>AUREVIX</span>
          </a>
          <div className="top-actions" aria-label="Quick tools">
            <span className="icon-button"><Settings2 size={18} /></span>
            <span className="avatar">A</span>
          </div>
        </header>
        <section className="welcome">
          <div className="eyebrow"><span className="status-dot" /> YOUR CREATIVE SPACE</div>
          <h1>Make something<br /><span>extraordinary.</span></h1>
          <p>One universe for every idea.</p>
        </section>
        <section className="studio-section" aria-labelledby="studio-heading">
          <div className="section-heading">
            <div><h2 id="studio-heading">Your studios</h2><p>Choose where to begin</p></div>
            <span className="section-count">06 SPACES</span>
          </div>
          <div className="studio-grid">
            <button className="studio-card featured-studio" onClick={() => setStudioOpen(true)}>
              <div className="studio-icon"><Clapperboard size={20} /></div>
              <div className="studio-copy"><h3>Video Studio</h3><p>Edit and shape your stories</p></div>
              <span className="studio-tag">OPEN STUDIO ↗</span>
            </button>
            {[
              { name: "Image Studio", detail: "Create and refine visuals", icon: Film },
              { name: "AI Studio", detail: "Explore intelligent tools", icon: Sparkles },
              { name: "Audio Studio", detail: "Voice, sound and music", icon: AudioLines },
              { name: "Motion Studio", detail: "Effects and animation", icon: Crop },
              { name: "Media Library", detail: "Keep your creative assets", icon: Aperture },
            ].map(({ name, detail, icon: Icon }) => (
              <article className="studio-card" key={name}>
                <div className="studio-icon"><Icon size={20} strokeWidth={1.7} /></div>
                <div className="studio-copy"><h3>{name}</h3><p>{detail}</p></div>
                <span className="studio-tag">COMING SOON</span>
              </article>
            ))}
          </div>
        </section>
        <nav className="bottom-nav" aria-label="Main navigation">
          <a className="nav-item active" href="/"><Aperture size={18} /><span>Home</span></a>
          <button className="nav-item" onClick={() => setStudioOpen(true)}><Clapperboard size={18} /><span>Studios</span></button>
          <span className="nav-item"><FolderOpen size={18} /><span>Library</span></span>
          <span className="nav-item"><Settings2 size={18} /><span>Settings</span></span>
        </nav>
      </main>
    );
  }

  return (
    <main className="editor-shell">
      <header className="editor-topbar">
        <button className="back-button" onClick={() => { setStudioOpen(false); setPlaying(false); videoRef.current?.pause(); }} aria-label="Back to home"><ArrowLeft size={19} /></button>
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
            <button className="import-tile" onClick={() => fileRef.current?.click()}>
              <span className="import-icon"><FolderOpen size={22} /></span>
              <strong>Import media</strong><small>Choose a video from your device</small>
            </button>
            {fileName && <div className="media-file"><Film size={16} /><span title={fileName}>{fileName}</span></div>}
          </div>

          <div className="preview-panel">
            <div className="preview-heading"><span>PREVIEW</span><button className="small-icon-button" aria-label="Preview options"><Maximize2 size={16} /></button></div>
            <div className="preview-stage">
              {videoUrl ? (
                <video ref={videoRef} src={videoUrl} playsInline onLoadedMetadata={(e) => setDuration(e.currentTarget.duration || 0)} onTimeUpdate={(e) => setCurrentTime(e.currentTarget.currentTime)} onPlay={() => setPlaying(true)} onPause={() => setPlaying(false)} onEnded={() => setPlaying(false)} />
              ) : (
                <div className="empty-preview"><div className="empty-preview-icon"><Film size={28} /></div><strong>Your story starts here</strong><p>Import a video to see it in the preview</p><button className="primary-import" onClick={() => fileRef.current?.click()}><Plus size={16} /> Import video</button></div>
              )}
            </div>
            <div className="playback-controls">
              <span className="time-readout">{formatTime(currentTime)} <i>/</i> {formatTime(duration)}</span>
              <div className="transport">
                <button aria-label="Go to start" onClick={() => seek(0)} disabled={!videoUrl}><SkipBack size={17} /></button>
                <button className="play-button" aria-label={playing ? "Pause" : "Play"} onClick={togglePlayback} disabled={!videoUrl}>{playing ? <Pause size={18} fill="currentColor" /> : <Play size={18} fill="currentColor" />}</button>
                <button aria-label="Go to end" onClick={() => seek(duration)} disabled={!videoUrl}><SkipForward size={17} /></button>
              </div>
              <button className="volume-button" aria-label="Toggle volume" onClick={() => { const next = volume ? 0 : 1; setVolume(next); if (videoRef.current) videoRef.current.muted = !next; }}><Volume2 size={17} /></button>
            </div>
          </div>
        </div>
      </section>

      <section className="timeline-panel">
        <div className="timeline-toolbar">
          <div className="timeline-title"><span> TIMELINE </span><small>{videoUrl ? "1 clip" : "No clips yet"}</small></div>
          <div className="timeline-actions"><button disabled={!videoUrl}><Scissors size={16} /> Split</button><button disabled={!videoUrl}><ZoomIn size={16} /></button></div>
        </div>
        <div className="timeline-content">
          <div className="track-labels"><div><Film size={14} /><span>Video 1</span></div><div><AudioLines size={14} /><span>Audio 1</span></div></div>
          <div className="tracks-area">
            <div className="ruler"><span>00:00</span><span>00:05</span><span>00:10</span><span>00:15</span><span>00:20</span></div>
            {videoUrl ? (
              <div className="clip-track">
                <div className="video-clip" style={{ width: `${Math.max(18, Math.min(100, duration / Math.max(duration, 20) * 100))}%` }}><Film size={13} /><span>{fileName}</span></div>
                <input aria-label="Scrub video timeline" type="range" min="0" max={duration || 1} step="0.01" value={Math.min(currentTime, duration || 0)} onChange={(e) => seek(Number(e.target.value))} className="timeline-scrubber" />
              </div>
            ) : <div className="empty-track"><span>Import a video to begin editing</span></div>}
            <div className="audio-track"><span> </span></div>
          </div>
        </div>
        <div className="timeline-footer"><span>Drag the playhead to navigate your clip</span><span>{formatTime(currentTime)} / {formatTime(duration)}</span></div>
      </section>
      <input ref={fileRef} className="hidden-file-input" type="file" accept="video/*" onChange={(e) => importVideo(e.target.files?.[0])} />
    </main>
  );
}

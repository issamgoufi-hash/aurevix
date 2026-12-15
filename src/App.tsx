import { Aperture, AudioLines, Clapperboard, Image, Layers3, Search, Settings2, Sparkles, Video } from "lucide-react";

const studios = [
  { name: "Video Studio", detail: "Edit and shape your stories", icon: Clapperboard, status: "COMING NEXT" },
  { name: "Image Studio", detail: "Create and refine visuals", icon: Image, status: "PLANNED" },
  { name: "AI Studio", detail: "Explore intelligent tools", icon: Sparkles, status: "PLANNED" },
  { name: "Audio Studio", detail: "Voice, sound and music", icon: AudioLines, status: "PLANNED" },
  { name: "Motion Studio", detail: "Effects and animation", icon: Layers3, status: "PLANNED" },
  { name: "Media Library", detail: "Keep your creative assets", icon: Aperture, status: "PLANNED" },
];

export default function App() {
  return (
    <main className="app-shell">
      <header className="topbar">
        <a className="brand" href="/" aria-label="AUREVIX home">
          <span className="brand-mark"><Aperture size={20} strokeWidth={1.8} /></span>
          <span>AUREVIX</span>
        </a>
        <div className="top-actions" aria-label="Quick tools">
          <span className="icon-button"><Search size={18} /></span>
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
          {studios.map(({ name, detail, icon: Icon, status }) => (
            <article className="studio-card" key={name}>
              <div className="studio-icon"><Icon size={20} strokeWidth={1.7} /></div>
              <div className="studio-copy"><h3>{name}</h3><p>{detail}</p></div>
              <span className="studio-tag">{status}</span>
            </article>
          ))}
        </div>
      </section>

      <nav className="bottom-nav" aria-label="Main navigation">
        <a className="nav-item active" href="/"><Aperture size={18} /><span>Home</span></a>
        <a className="nav-item" href="#studios"><Video size={18} /><span>Studios</span></a>
        <a className="nav-item" href="#library"><Layers3 size={18} /><span>Library</span></a>
        <span className="nav-item"><Settings2 size={18} /><span>Settings</span></span>
      </nav>
    </main>
  );
}

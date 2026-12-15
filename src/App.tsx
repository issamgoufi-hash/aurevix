import { useEffect, useMemo, useRef, useState } from "react";
import type { PointerEvent } from "react";
import { ALL_FORMATS, BlobSource, BufferTarget, Conversion, Input, Mp4OutputFormat, Output } from "mediabunny";
import {
  Aperture, ArrowLeft, AudioLines, Music2, Clapperboard, Crop, Film, FolderOpen,
  Maximize2, MoreHorizontal, Pause, Play, Plus, Scissors, Settings2, Copy,
  SkipBack, SkipForward, Sparkles, Volume2, ZoomIn, Image as ImageIcon,
  WandSparkles, Mic2, Languages, Activity, Gauge, AudioWaveform, ShieldCheck, SlidersHorizontal
} from "lucide-react";

type AudioClip = {
  id: string; url: string; name: string; duration: number; start: number; sourceStart: number; sourceDuration: number; waveform: number[]; sourceWaveform: number[];
  volume: number; muted: boolean; fadeIn: number; fadeOut: number;
  speed?: number; effect?: "none" | "echo" | "telephone" | "bass"; enhance?: boolean; noiseReduction?: boolean;
};
type TimelineClip = {
  id: string;
  url: string;
  name: string;
  type: "video" | "image";
  file?: File;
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
function readAudioDuration(url: string) {
  return new Promise<number>((resolve, reject) => {
    const audio = new Audio(); audio.preload = "metadata";
    audio.onloadedmetadata = () => resolve(Number.isFinite(audio.duration) ? audio.duration : 0);
    audio.onerror = () => reject(new Error("Unable to read audio metadata")); audio.src = url;
  });
}
async function createAudioWaveform(url: string, bars = 72): Promise<number[]> {
  const response = await fetch(url);
  const buffer = await response.arrayBuffer();
  const context = new AudioContext();
  try {
    const decoded = await context.decodeAudioData(buffer.slice(0));
    const channel = decoded.getChannelData(0);
    const samplesPerBar = Math.max(1, Math.floor(channel.length / bars));
    return Array.from({ length: bars }, (_, index) => {
      const from = index * samplesPerBar;
      const to = Math.min(channel.length, from + samplesPerBar);
      let peak = 0;
      for (let i = from; i < to; i++) peak = Math.max(peak, Math.abs(channel[i]));
      return Math.max(0.08, Math.min(1, peak));
    });
  } finally {
    await context.close().catch(() => {});
  }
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

  const [audioClips, setAudioClips] = useState<AudioClip[]>([]);
  const [beatResults, setBeatResults] = useState<number[]>([]);
  const [audioPanelOpen, setAudioPanelOpen] = useState(false);
  const [selectedAudioId, setSelectedAudioId] = useState<string | null>(null);
  const [audioToolOpen, setAudioToolOpen] = useState<"trim" | "volume" | "fade" | "effects" | "create" | "translator" | "enhance" | "isolate" | "beats" | "speed" | "noise" | null>(null);
  const [extractSourceOpen, setExtractSourceOpen] = useState(false);
  const [extractingAudio, setExtractingAudio] = useState(false);
  const [extractStatus, setExtractStatus] = useState("");
  const [voiceRecording, setVoiceRecording] = useState(false);
  const [clips, setClips] = useState<TimelineClip[]>([]);
  const [currentTime, setCurrentTime] = useState(0);
  const [playing, setPlaying] = useState(false);
  const [muted, setMuted] = useState(false);
  const [imperativePlayback, setImperativePlayback] = useState(false);
  const [viewportWidth, setViewportWidth] = useState(560);
  const [zoom, setZoom] = useState(52);
  const videoRef = useRef<HTMLVideoElement>(null);
  const previewFrameRef = useRef<HTMLDivElement>(null);
  const previewStageRef = useRef<HTMLDivElement>(null);
  const [scrubHoldFrame, setScrubHoldFrame] = useState<string | null>(null);
  const scrubHoldFrameRef = useRef<string | null>(null);
  const playbackTokenRef = useRef(0);
  const transitionIndexRef = useRef(-1);

  const audioFileRef = useRef<HTMLInputElement>(null);
  const extractFileRef = useRef<HTMLInputElement>(null);
  const voiceRecorderRef = useRef<MediaRecorder | null>(null);
  const voiceStreamRef = useRef<MediaStream | null>(null);
  const voiceChunksRef = useRef<Blob[]>([]);
  const audioElementsRef = useRef(new Map<string, HTMLAudioElement>());
  // Audio tracks may play only after the user explicitly presses the preview Play button.
  const audioPlaybackAllowedRef = useRef(false);
  const audioPlaybackSessionRef = useRef(0);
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
  const desiredScrubTimeRef = useRef<number | null>(null);
  const lastScrubUiUpdateRef = useRef(0);
  const scrubClipIdRef = useRef<string | null>(null);
  const audioDragRef = useRef<{ id: string; pointerId: number; startX: number; initialStart: number; initialEnd: number; initialSourceStart: number; initialDuration: number; initialWaveform: number[]; mode: "pending-move" | "move" | "trim-start" | "trim-end"; moved: boolean; longPressTimer: number | null } | null>(null);
  const suppressAudioClickRef = useRef(false);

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
  const centerOffset = viewportWidth / 2;
  // Keep the visible timeline wide enough for audio, even before video clips exist.
  const timelineDisplayDuration = Math.max(
    20,
    duration,
    ...audioClips.map((audio) => audio.start + audio.duration)
  );
  const timelineContentWidth = Math.max(1, timelineDisplayDuration * zoom);
  const timelineInnerWidth = timelineContentWidth + viewportWidth;
  const tickInterval = timelineDisplayDuration > 1800 ? 300 : timelineDisplayDuration > 600 ? 60 : timelineDisplayDuration > 120 ? 15 : 5;
  const ticks = useMemo(() => {
    const marks = Array.from({ length: Math.floor(timelineDisplayDuration / tickInterval) + 1 }, (_, index) => index * tickInterval);
    if (marks[marks.length - 1] < timelineDisplayDuration) marks.push(timelineDisplayDuration);
    return marks;
  }, [timelineDisplayDuration, tickInterval]);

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
    // A play/pause state change must never pull a manually scrolled timeline
    // back to the playhead. Only an actual playhead/scale change may sync it.
    if (!draggingRef.current && !playing) syncTimelineToTime(currentTime);
  }, [currentTime, duration, viewportWidth, zoom]);

  // Playback uses a prepared media element and only swaps it into the preview
  // after the incoming clip can play and its requested frame has been sought.
  // Keep the prepared-frame handoff path shared across every clip transition.
  useEffect(() => {
    if (!playing || !imperativePlayback) return;
    const token = ++playbackTokenRef.current;
    let cancelled = false;
    let currentIndex = -1;
    let lastFrameTime = 0;
    let lastUiUpdate = 0;
    const container = previewFrameRef.current;

    const isCurrent = () => !cancelled && playbackTokenRef.current === token;
    const waitFor = (element: HTMLMediaElement, eventName: string, errorName = "error") =>
      new Promise<void>((resolve, reject) => {
        const done = () => { cleanup(); resolve(); };
        const fail = () => { cleanup(); reject(new Error("Preview media failed to load")); };
        const cleanup = () => {
          element.removeEventListener(eventName, done);
          element.removeEventListener(errorName, fail);
        };
        element.addEventListener(eventName, done, { once: true });
        element.addEventListener(errorName, fail, { once: true });
      });

    const preparedItems = new Map<number, Promise<HTMLVideoElement | HTMLImageElement>>();
    const prepareItem = (index: number): Promise<HTMLVideoElement | HTMLImageElement> => {
      const existing = preparedItems.get(index);
      if (existing) return existing;
      const task = (async () => {
        const clip = positionedClips[index];
        if (!clip) throw new Error("Preview clip not found");
        if (clip.type === "video") {
          const video = document.createElement("video");
          video.className = "preview-playback-media";
          video.playsInline = true;
          video.preload = "auto";
          video.controls = false;
          video.muted = muted;
          video.src = clip.url;
          if (video.readyState < 3) {
            const canPlay = waitFor(video, "canplay");
            video.load();
            await canPlay;
          }
          if (clip.sourceStart > 0.04) {
            const seeked = waitFor(video, "seeked");
            video.currentTime = clip.sourceStart;
            await seeked;
          }
          await new Promise<void>((resolve) =>
            requestAnimationFrame(() => requestAnimationFrame(() => resolve()))
          );
          if (video.readyState < 2) throw new Error("Preview frame is not ready");
          return video;
        }
        const image = document.createElement("img");
        image.className = "preview-playback-media";
        image.alt = clip.name;
        image.src = clip.url;
        if (typeof image.decode === "function") await image.decode();
        else if (!image.complete) await new Promise<void>((resolve, reject) => {
          image.onload = () => resolve();
          image.onerror = () => reject(new Error("Preview image failed to load"));
        });
        return image;
      })();
      preparedItems.set(index, task);
      void task.catch(() => preparedItems.delete(index));
      return task;
    };

    const switchPlaybackItem = async (index: number, localTime: number) => {
      if (!container || !isCurrent() || transitionIndexRef.current === index) return false;
      transitionIndexRef.current = index;
      // Freeze the outgoing clip on its last visible decoded frame before it can
      // reach its media end and expose a black frame during the handoff.
      const outgoingVideo = videoRef.current;
      if (outgoingVideo && !outgoingVideo.paused) outgoingVideo.pause();
      const clip = positionedClips[index];
      if (!clip) return false;
      let incoming: HTMLVideoElement | HTMLImageElement;
      try {
        incoming = await prepareItem(index);
        preparedItems.delete(index);
        if (incoming instanceof HTMLVideoElement) {
          const target = Math.min(
            clip.sourceStart + Math.max(0, localTime),
            Math.max(clip.sourceStart, clip.sourceEnd - 0.04)
          );
          if (Math.abs(incoming.currentTime - target) > 0.04) {
            const seeked = waitFor(incoming, "seeked");
            incoming.currentTime = target;
            await seeked;
          }
          if (!isCurrent() || transitionIndexRef.current !== index || incoming.readyState < 2) return false;
        }
      } catch {
        if (isCurrent()) {
          transitionIndexRef.current = -1;
          setPlaying(false);
          setImperativePlayback(false);
        }
        return false;
      }

      if (!isCurrent() || transitionIndexRef.current !== index) return false;

      // Keep the outgoing media in the DOM while the incoming media is attached,
      // started and confirmed to have produced a real video frame.
      const outgoing = container.lastElementChild as HTMLElement | null;
      const incomingElement = incoming as HTMLElement;
      // Keep media as a direct child so the preview's original flex centering
      // remains identical during playback and clip handoffs.
      incomingElement.style.position = "absolute";
      incomingElement.style.inset = "0";
      incomingElement.style.opacity = "0";
      incomingElement.style.transition = "opacity 90ms linear";
      incomingElement.style.zIndex = "2";
      if (outgoing) {
        outgoing.style.position = "absolute";
        outgoing.style.inset = "0";
        outgoing.style.opacity = "1";
        outgoing.style.transition = "opacity 90ms linear";
        outgoing.style.zIndex = "1";
      }
      container.appendChild(incomingElement);

      if (incoming instanceof HTMLVideoElement) {
        try {
          await incoming.play();
          await new Promise<void>((resolve) => {
            const videoWithFrameCallback = incoming as HTMLVideoElement & {
              requestVideoFrameCallback?: (callback: () => void) => number;
            };
            if (videoWithFrameCallback.requestVideoFrameCallback) {
              videoWithFrameCallback.requestVideoFrameCallback(() => resolve());
            } else {
              const onPlaying = () => {
                requestAnimationFrame(() => requestAnimationFrame(() => resolve()));
              };
              if (!incoming.paused) onPlaying();
              else incoming.addEventListener("playing", onPlaying, { once: true });
            }
          });
        } catch {
          incoming.pause();
          incomingElement.remove();
          if (isCurrent()) {
            setPlaying(false);
            setImperativePlayback(false);
          }
          return false;
        }
      }

      if (!isCurrent() || transitionIndexRef.current !== index) {
        if (incoming instanceof HTMLVideoElement) incoming.pause();
        incomingElement.remove();
        return false;
      }

      // Reveal the new frame first; only then stop and remove the previous clip.
      incomingElement.style.opacity = "1";
      if (outgoing) {
        outgoing.style.opacity = "0";
        window.setTimeout(() => {
          if (outgoing.isConnected && outgoing.parentElement === container) {
            if (outgoing instanceof HTMLVideoElement) outgoing.pause();
            outgoing.remove();
          }
        }, 100);
      }
      videoRef.current = incoming instanceof HTMLVideoElement ? incoming : null;
      currentIndex = index;
      transitionIndexRef.current = -1;
      const globalTime = incoming instanceof HTMLVideoElement
        ? clip.start + Math.max(0, incoming.currentTime - clip.sourceStart)
        : Math.max(clip.start, playheadTimeRef.current);
      playheadTimeRef.current = globalTime;
      setCurrentTime(globalTime);

      // Decode the following clip while this one is still playing, not at the cut.
      if (index + 1 < positionedClips.length) void prepareItem(index + 1).catch(() => {});
      lastFrameTime = performance.now();
      return isCurrent();
    };

    const finish = () => {
      if (!isCurrent()) return;
      videoRef.current?.pause();
      playheadTimeRef.current = duration;
      setCurrentTime(duration);
      setPlaying(false);
      setImperativePlayback(false);
    };

    const tick = (now: number) => {
      if (!isCurrent()) return;
      const clip = positionedClips[currentIndex];
      if (!clip) { finish(); return; }
      let time: number;
      if (transitionIndexRef.current !== -1) {
        // Keep the timeline clock moving while the next media frame is being
        // attached and decoded; never suspend the animation loop at a cut.
        const delta = lastFrameTime ? Math.min((now - lastFrameTime) / 1000, 0.08) : 0;
        time = playheadTimeRef.current + delta;
      } else if (clip.type === "video" && videoRef.current) {
        time = clip.start + videoRef.current.currentTime - clip.sourceStart;
      } else {
        const delta = lastFrameTime ? Math.min((now - lastFrameTime) / 1000, 0.08) : 0;
        time = playheadTimeRef.current + delta;
      }

      if (time >= clip.end - 0.025 && transitionIndexRef.current === -1) {
        const nextIndex = currentIndex + 1;
        if (nextIndex >= positionedClips.length) { finish(); return; }
        // Start the media handoff asynchronously, but keep this RAF loop alive.
        // The incoming video is already playing behind the outgoing frame.
        void switchPlaybackItem(nextIndex, 0);
      }

      playheadTimeRef.current = time;
      const viewport = timelineViewportRef.current;
      if (viewport && !draggingRef.current) {
        viewport.scrollLeft = Math.max(0, Math.min(duration, time)) * zoom;
      }
      if (now - lastUiUpdate >= 80) {
        lastUiUpdate = now;
        setCurrentTime(time);
      }
      lastFrameTime = now;
      playbackFrameRef.current = requestAnimationFrame(tick);
    };

    const start = async () => {
      if (!container || !positionedClips.length) return;
      const startTime = Math.max(0, Math.min(duration, playheadTimeRef.current));
      let index = positionedClips.findIndex((clip, i) =>
        startTime >= clip.start && (startTime < clip.end || (i === positionedClips.length - 1 && startTime <= clip.end))
      );
      if (index < 0) index = 0;
      const clip = positionedClips[index];
      const ready = await switchPlaybackItem(index, Math.max(0, startTime - clip.start));
      if (ready && isCurrent()) playbackFrameRef.current = requestAnimationFrame(tick);
    };
    void start();

    return () => {
      cancelled = true;
      playbackTokenRef.current++;
      transitionIndexRef.current = -1;
      if (playbackFrameRef.current !== null) cancelAnimationFrame(playbackFrameRef.current);
      playbackFrameRef.current = null;
      videoRef.current?.pause();
    };
  }, [playing, imperativePlayback, positionedClips, duration, zoom]);

  useEffect(() => {
    if (imperativePlayback && videoRef.current) videoRef.current.muted = muted;
  }, [muted, imperativePlayback]);

  // Audio-only projects still need a moving playhead while the audio track plays.
  useEffect(() => {
    if (!playing || positionedClips.length > 0) return;
    let frame = 0;
    let last = performance.now();
    const tick = (now: number) => {
      const delta = Math.min((now - last) / 1000, 0.08);
      last = now;
      const next = playheadTimeRef.current + delta;
      const audioEnd = Math.max(0, ...audioClips.map((clip) => clip.start + clip.duration));
      if (next >= audioEnd) {
        playheadTimeRef.current = audioEnd;
        setCurrentTime(audioEnd);
        setPlaying(false);
        audioPlaybackAllowedRef.current = false;
        return;
      }
      playheadTimeRef.current = next;
      setCurrentTime(next);
      const viewport = timelineViewportRef.current;
      if (viewport && !draggingRef.current) viewport.scrollLeft = next * zoom;
      frame = requestAnimationFrame(tick);
    };
    frame = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(frame);
  }, [playing, positionedClips.length, audioClips, zoom]);

  // Keep independent audio clips synchronized with the editor playhead.
  useEffect(() => {
    const elements = new Map<string, HTMLAudioElement>();
    for (const clip of audioClips) { const audio = new Audio(clip.url); audio.preload = "auto"; elements.set(clip.id, audio); audioElementsRef.current.set(clip.id, audio); }
    let frame = 0;
    const sync = () => {
      const time = playheadTimeRef.current;
      for (const clip of audioClips) {
        const audio = elements.get(clip.id); if (!audio) continue;
        const local = time - clip.start;
        if (playing && audioPlaybackAllowedRef.current && local >= 0 && local < clip.duration) {
          const target = clip.sourceStart + local;
          const fadeInLevel = clip.fadeIn > 0 ? Math.min(1, local / clip.fadeIn) : 1;
          const fadeOutLevel = clip.fadeOut > 0 ? Math.min(1, (clip.duration - local) / clip.fadeOut) : 1;
          audio.volume = clip.muted ? 0 : Math.max(0, Math.min(1, clip.volume * fadeInLevel * fadeOutLevel));
          if (audio.paused || Math.abs(audio.currentTime - target) > 0.28) { try { audio.currentTime = target; } catch { /* wait for metadata */ } }
          if (audio.paused) {
            const session = audioPlaybackSessionRef.current;
            void audio.play().then(() => {
              // A pending play() can resolve after import/scrubbing has stopped playback.
              // Re-check permission after the promise resolves to prevent delayed auto-play.
              if (audioPlaybackSessionRef.current !== session || !audioPlaybackAllowedRef.current || !playing) {
                audio.pause();
              }
            }).catch(() => {});
          }
        } else if (!audio.paused) audio.pause();
      }
      if (playing) frame = requestAnimationFrame(sync);
    };
    if (playing) frame = requestAnimationFrame(sync);
    else for (const clip of audioClips) { const audio = elements.get(clip.id); if (audio) { audio.pause(); const local = Math.max(0, Math.min(clip.duration, playheadTimeRef.current - clip.start)); try { audio.currentTime = clip.sourceStart + local; } catch { /* wait for metadata */ } } }
    return () => { if (frame) cancelAnimationFrame(frame); for (const [id, audio] of elements) { audio.pause(); audio.src = ""; audioElementsRef.current.delete(id); } };
  }, [audioClips, playing]);
  useEffect(() => {
    if (playing) return;
    for (const clip of audioClips) { const audio = audioElementsRef.current.get(clip.id); if (audio) { const local = Math.max(0, Math.min(clip.duration, currentTime - clip.start)); try { audio.currentTime = clip.sourceStart + local; } catch { /* wait for metadata */ } } }
  }, [currentTime, audioClips, playing]);

  // Scrubbing stays on the regular preview element; playback owns its prepared frame layer.
  useEffect(() => {
    if (imperativePlayback) return;
    const video = videoRef.current;
    if (!activeClip || activeClip.type !== "video" || !video || draggingRef.current) return;
    const target = activeClip.sourceStart + Math.max(0, currentTime - activeClip.start);
    if (video.readyState >= 1 && Math.abs(video.currentTime - target) > 0.18) {
      try { video.currentTime = Math.min(target, Math.max(activeClip.sourceStart, activeClip.sourceEnd - 0.03)); } catch { /* metadata is still loading */ }
    }
  }, [activeClip?.id, currentTime, imperativePlayback]);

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
    stopPlayback();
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
          if (length > 0) incoming.push({ id: crypto.randomUUID(), url, name: file.name, type: "video", file, sourceStart: 0, sourceEnd: length });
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

  const updateAudioClip = (id: string, patch: Partial<Pick<AudioClip, "volume" | "muted" | "fadeIn" | "fadeOut" | "start" | "sourceStart" | "duration" | "waveform" | "speed" | "effect" | "enhance" | "noiseReduction">>) => {
    setAudioClips((items) => items.map((item) => item.id === id ? { ...item, ...patch } : item));
  };
  const startAudioDrag = (event: PointerEvent<HTMLDivElement>, id: string, requestedMode: "move" | "trim-start" | "trim-end" = "move") => {
    // Body gestures must bubble to the timeline: a quick horizontal swipe scrolls
    // every track and scrubs the preview. Only the trim handles own their gesture.
    const target = event.target as HTMLElement;
    const clipElement = event.currentTarget;
    // Trim handles pass their intent explicitly; body touches can only select,
    // scrub the timeline, or start a long-press move.
    const mode = requestedMode === "trim-start" || requestedMode === "trim-end"
      ? requestedMode
      : target.closest(".audio-trim-start")
        ? "trim-start"
        : target.closest(".audio-trim-end")
          ? "trim-end"
          : "move";
    const isTrim = mode === "trim-start" || mode === "trim-end";
    if (isTrim) {
      event.stopPropagation();
      event.preventDefault();
    }
    const clip = audioClips.find((item) => item.id === id);
    if (!clip) return;
    stopPlayback();
    suppressAudioClickRef.current = false;
    // Capture every audio gesture on the stable clip container, never on the
    // moving trim handle. The handle changes position/size during trimming;
    // capturing it can retarget/loss the gesture as React updates the clip.
    const captureTarget = clipElement.closest<HTMLDivElement>(".timeline-audio-clip") ?? clipElement;
    const drag: NonNullable<typeof audioDragRef.current> = {
      id, pointerId: event.pointerId, startX: event.clientX, initialStart: clip.start,
      initialEnd: clip.start + clip.duration, initialSourceStart: clip.sourceStart, initialDuration: clip.duration,
      initialWaveform: clip.waveform, mode: isTrim ? mode : "pending-move",
      moved: false, longPressTimer: null,
    };
    audioDragRef.current = drag;
    captureTarget.setPointerCapture(event.pointerId);
    // A body press becomes a move only after the long-press delay.
    if (!isTrim) {
      drag.longPressTimer = window.setTimeout(() => {
        if (audioDragRef.current === drag) drag.mode = "move";
      }, 360);
    }
  };
  const moveAudioDrag = (event: PointerEvent<HTMLDivElement>, id: string) => {
    const drag = audioDragRef.current;
    if (!drag || drag.id !== id || drag.pointerId !== event.pointerId) return;
    const deltaX = event.clientX - drag.startX;
    if (drag.mode === "pending-move") {
      // A short tap only selects the clip. A quick swipe is not a move.
      if (Math.abs(deltaX) > 8) {
        suppressAudioClickRef.current = true;
        if (drag.longPressTimer !== null) window.clearTimeout(drag.longPressTimer);
        drag.longPressTimer = null;
        drag.moved = true;
      }
      // Let the parent timeline receive this pointer move so it can scrub.
      return;
    }
    // Once a long-press move or trim is active, this gesture belongs to the clip.
    event.stopPropagation();
    if (!drag.moved && Math.abs(deltaX) < 2) return;
    drag.moved = true;
    suppressAudioClickRef.current = true;
    event.preventDefault();
    const delta = deltaX / zoom;
    const clip = audioClips.find((item) => item.id === id);
    if (!clip) return;
    if (drag.mode === "move") {
      updateAudioClip(id, { start: Math.max(0, drag.initialStart + delta) });
      return;
    }
    // Preserve the full source so both trim handles can be pulled back out non-destructively.
    const minimumLength = 0.25;
    const sourceDuration = clip.sourceDuration || (clip.sourceStart + clip.duration);
    const sourceWaveform = clip.sourceWaveform.length ? clip.sourceWaveform : drag.initialWaveform;
    const barsPerSecond = sourceWaveform.length / Math.max(sourceDuration, 0.001);
    if (drag.mode === "trim-start") {
      // Anchor the right edge: only the left trim edge changes position.
      const minimumStart = Math.max(0, drag.initialStart - drag.initialSourceStart);
      const maximumStart = drag.initialEnd - minimumLength;
      const nextStart = Math.max(minimumStart, Math.min(maximumStart, drag.initialStart + delta));
      const trimDelta = nextStart - drag.initialStart;
      const nextSourceStart = drag.initialSourceStart + trimDelta;
      const nextDuration = drag.initialEnd - nextStart;
      const from = Math.max(0, Math.floor(nextSourceStart * barsPerSecond));
      const to = Math.min(sourceWaveform.length, Math.ceil((nextSourceStart + nextDuration) * barsPerSecond));
      updateAudioClip(id, {
        start: nextStart,
        sourceStart: nextSourceStart,
        duration: nextDuration,
        waveform: sourceWaveform.slice(from, Math.max(from + 1, to)),
      });
    } else {
      // Anchor the left edge: only the right trim edge changes position.
      const maxDuration = Math.max(minimumLength, sourceDuration - drag.initialSourceStart);
      const nextDuration = Math.max(minimumLength, Math.min(maxDuration, drag.initialEnd - drag.initialStart + delta));
      const from = Math.max(0, Math.floor(drag.initialSourceStart * barsPerSecond));
      const to = Math.min(sourceWaveform.length, Math.ceil((drag.initialSourceStart + nextDuration) * barsPerSecond));
      updateAudioClip(id, { start: drag.initialStart, duration: nextDuration, waveform: sourceWaveform.slice(from, Math.max(from + 1, to)) });
    }
  };
  const endAudioDrag = (event: PointerEvent<HTMLDivElement>, id: string) => {
    const drag = audioDragRef.current;
    if (!drag || drag.id !== id || drag.pointerId !== event.pointerId) return;
    // Always bubble pointerup so the parent timeline can clear its scrub pointer.
    // Stopping this event left scrubPointerIdRef locked after the first audio swipe.
    if (drag.longPressTimer !== null) window.clearTimeout(drag.longPressTimer);
    audioDragRef.current = null;
    const captureTarget = event.currentTarget.hasPointerCapture(event.pointerId)
      ? event.currentTarget
      : event.currentTarget.closest<HTMLDivElement>(".timeline-audio-clip");
    if (captureTarget?.hasPointerCapture(event.pointerId)) captureTarget.releasePointerCapture(event.pointerId);
  };
  const removeAudioClip = (id: string) => {
    const removed = audioClips.find((item) => item.id === id);
    setAudioClips((items) => items.filter((item) => item.id !== id));
    if (selectedAudioId === id) { setSelectedAudioId(null); setAudioToolOpen(null); }
    if (removed && !audioClips.some((item) => item.id !== id && item.url === removed.url)) {
      URL.revokeObjectURL(removed.url);
      objectUrlsRef.current.delete(removed.url);
    }
  };
  const duplicateSelectedAudio = () => {
    const selected = audioClips.find((item) => item.id === selectedAudioId);
    if (!selected) return;
    const duplicate: AudioClip = { ...selected, id: crypto.randomUUID(), start: selected.start + selected.duration };
    setAudioClips((items) => [...items, duplicate]);
    setSelectedAudioId(duplicate.id);
    setAudioToolOpen("trim");
  };
  const splitSelectedAudio = () => {
    const selected = audioClips.find((item) => item.id === selectedAudioId);
    if (!selected) return;
    const splitAt = currentTime - selected.start;
    if (splitAt < 0.12 || splitAt > selected.duration - 0.12) {
      window.alert("ضع مؤشر التشغيل داخل مقطع الصوت لتقسيمه.");
      return;
    }
    const leftWaveCount = Math.max(1, Math.round(selected.waveform.length * splitAt / selected.duration));
    const rightId = crypto.randomUUID();
    const right: AudioClip = {
      ...selected, id: rightId, start: currentTime,
      sourceStart: selected.sourceStart + splitAt,
      duration: selected.duration - splitAt,
      waveform: selected.waveform.slice(leftWaveCount), fadeIn: 0
    };
    setAudioClips((items) => items.flatMap((item) => item.id === selected.id ? [
      { ...item, duration: splitAt, waveform: item.waveform.slice(0, leftWaveCount), fadeOut: 0 }, right
    ] : [item]));
    setSelectedAudioId(rightId);
    setAudioToolOpen("trim");
  };

  const addAudioAsset = async (file: File, extracted = false, durationFallback = 0, startAt = playheadTimeRef.current) => {
    if (!file.type.startsWith("audio/")) return;
    // Importing audio only places it on the timeline; it must never trigger playback.
    audioPlaybackAllowedRef.current = false;
    stopPlayback();
    const url = URL.createObjectURL(file); objectUrlsRef.current.add(url);
    try {
      let length = 0;
      try { length = await readAudioDuration(url); } catch { /* use the source video's known duration */ }
      if (!Number.isFinite(length) || length <= 0) length = durationFallback;
      if (!Number.isFinite(length) || length <= 0) throw new Error("Invalid media duration");
      const item: AudioClip = { id: crypto.randomUUID(), url, name: extracted ? `${file.name.replace(/-audio\\.webm$/i, "")} — Extracted audio` : file.name, duration: length, start: Math.max(0, startAt), sourceStart: 0, sourceDuration: length, waveform: [], sourceWaveform: [], volume: 1, muted: false, fadeIn: 0, fadeOut: 0 };
      setAudioClips((previous) => [...previous, item]);
      // Add the extracted track immediately; waveform decoding must never delay extraction.
      window.setTimeout(() => {
        void createAudioWaveform(url).then((waveform) => {
          setAudioClips((previous) => previous.map((clip) => clip.id === item.id ? { ...clip, waveform, sourceWaveform: waveform } : clip));
        }).catch(() => {});
      }, 250);
      // Keep the Audio 1 workspace open so the newly extracted clip is visible.
      setAudioPanelOpen(true);
      setExtractSourceOpen(false);
      setPlaying(false);
    } catch {
      URL.revokeObjectURL(url); objectUrlsRef.current.delete(url);
      window.alert("تعذر تجهيز الصوت المستخرج. جرّب فيديو بصيغة MP4 يحتوي على مسار صوتي.");
    }
    if (audioFileRef.current) audioFileRef.current.value = "";
    if (extractFileRef.current) extractFileRef.current.value = "";
  };
  const startVoiceRecording = async () => {
    try {
      if (!navigator.mediaDevices?.getUserMedia || typeof MediaRecorder === "undefined") {
        window.alert("تسجيل الصوت غير مدعوم في هذا المتصفح.");
        return;
      }
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      voiceStreamRef.current = stream;
      const recorder = new MediaRecorder(stream);
      voiceChunksRef.current = [];
      recorder.ondataavailable = (event) => {
        if (event.data.size > 0) voiceChunksRef.current.push(event.data);
      };
      recorder.onstop = () => {
        const blob = new Blob(voiceChunksRef.current, { type: recorder.mimeType || "audio/webm" });
        stream.getTracks().forEach((track) => track.stop());
        voiceStreamRef.current = null;
        voiceRecorderRef.current = null;
        setVoiceRecording(false);
        if (blob.size > 0) {
          const extension = blob.type.includes("mp4") ? "m4a" : "webm";
          const file = new File([blob], `Voiceover-${Date.now()}.${extension}`, { type: blob.type });
          void addAudioAsset(file);
        }
      };
      voiceRecorderRef.current = recorder;
      recorder.start();
      setVoiceRecording(true);
    } catch {
      window.alert("لم نتمكن من تشغيل الميكروفون. اسمح للموقع باستخدام الميكروفون ثم حاول مجدداً.");
    }
  };
  const stopVoiceRecording = () => {
    if (voiceRecorderRef.current?.state === "recording") voiceRecorderRef.current.stop();
  };

  const extractAudioFromVideo = async (source: Blob, name: string, sourceStart = 0, sourceEnd?: number, timelineStart = playheadTimeRef.current) => {
    let input: Input | null = null;
    setExtractingAudio(true);
    setExtractStatus("جاري قراءة مسار الصوت…");
    try {
      // Demux the original audio track instead of playing the video in real time.
      // AAC audio is copied directly into an audio-only MP4 whenever possible.
      input = new Input({
        formats: ALL_FORMATS,
        source: new BlobSource(source),
      });
      const audioTrack = await input.getPrimaryAudioTrack();
      if (!audioTrack) throw new Error("لم يتم العثور على مسار صوت داخل هذا الفيديو.");

      const audioDuration = await audioTrack.computeDuration();
      const startAt = Math.max(0, sourceStart);
      const endAt = Math.min(sourceEnd ?? audioDuration, audioDuration);
      if (!Number.isFinite(endAt - startAt) || endAt <= startAt) {
        throw new Error("مدة الصوت في هذا الفيديو غير صالحة.");
      }

      const output = new Output({
        format: new Mp4OutputFormat({ fastStart: false }),
        target: new BufferTarget(),
      });
      const trimNeeded = startAt > 0.001 || endAt < audioDuration - 0.05;
      const conversion = await Conversion.init({
        input,
        output,
        tracks: "primary",
        video: { discard: true },
        ...(trimNeeded ? { trim: { start: startAt, end: endAt } } : {}),
      });

      if (!conversion.isValid || !conversion.utilizedTracks.some((track) => track.type === "audio")) {
        const reason = conversion.discardedTracks.find((item) => item.track.type === "audio")?.reason;
        if (reason === "undecodable_source_codec") {
          throw new Error("صيغة الصوت داخل الفيديو غير مدعومة على هذا المتصفح.");
        }
        throw new Error("تعذر تجهيز مسار الصوت لهذا الفيديو. جرّب ملف MP4 بصوت AAC.");
      }

      conversion.onProgress = (progress) => {
        setExtractStatus(`جاري فصل الصوت… ${Math.round(progress * 100)}%`);
      };
      await conversion.execute();
      const audioData = output.target.buffer;
      if (!audioData || audioData.byteLength === 0) {
        throw new Error("لم ينتج ملف صوتي. تأكد أن الفيديو يحتوي على صوت.");
      }

      const audioFile = new File(
        [audioData as BlobPart],
        `${name.replace(/\\.[^.]+$/, "")}-audio.m4a`,
        { type: "audio/mp4" },
      );
      await addAudioAsset(audioFile, true, endAt - startAt, timelineStart);
      setExtractStatus("تم فصل الصوت وإضافته إلى Audio 1.");
    } catch (error) {
      window.alert(error instanceof Error ? error.message : "تعذر استخراج الصوت من هذا الفيديو.");
      setExtractStatus("تعذر استخراج الصوت.");
    } finally {
      input?.dispose();
      setExtractingAudio(false);
      window.setTimeout(() => setExtractStatus(""), 3500);
    }
  };
  const extractAudioFromProjectClip = (clip: TimelineClip) => {
    if (clip.type !== "video") return;
    setExtractSourceOpen(false);
    const timelineClip = positionedClips.find((item) => item.id === clip.id);
    const source = clip.file
      ? Promise.resolve(clip.file)
      : fetch(clip.url).then((response) => {
          if (!response.ok) throw new Error("تعذر قراءة ملف الفيديو من المشروع.");
          return response.blob();
        });
    void source.then((file) => extractAudioFromVideo(file, clip.name, clip.sourceStart, clip.sourceEnd, timelineClip?.start ?? playheadTimeRef.current))
      .catch((error) => window.alert(error instanceof Error ? error.message : "تعذر فتح ملف الفيديو."));
  };
  const extractAudioFromFile = (file: File) => {
    setExtractSourceOpen(false);
    void extractAudioFromVideo(file, file.name);
  };

  const stopPlayback = () => {
    // Revoke playback permission synchronously, before React state/effects update.
    audioPlaybackAllowedRef.current = false;
    audioPlaybackSessionRef.current++;
    for (const audio of audioElementsRef.current.values()) { audio.pause(); }
    playbackTokenRef.current++;
    transitionIndexRef.current = -1;
    videoRef.current?.pause();
    setPlaying(false);
    setImperativePlayback(false);
  };
  const seek = (value: number) => {
    const next = Math.max(0, Math.min(duration, value));
    stopPlayback();
    playheadTimeRef.current = next;
    setCurrentTime(next);
    syncTimelineToTime(next);
  };
  const holdCurrentScrubFrame = () => {
    if (scrubHoldFrameRef.current) return;
    const stage = previewStageRef.current;
    if (!stage) return;
    const media = stage.querySelector("video, img") as HTMLVideoElement | HTMLImageElement | null;
    if (!media) return;
    const width = media instanceof HTMLVideoElement ? media.videoWidth : media.naturalWidth;
    const height = media instanceof HTMLVideoElement ? media.videoHeight : media.naturalHeight;
    if (!width || !height || (media instanceof HTMLVideoElement && media.readyState < 2)) return;
    try {
      const canvas = document.createElement("canvas");
      canvas.width = width;
      canvas.height = height;
      const context = canvas.getContext("2d");
      if (!context) return;
      context.drawImage(media, 0, 0, width, height);
      const frame = canvas.toDataURL("image/jpeg", 0.88);
      scrubHoldFrameRef.current = frame;
      setScrubHoldFrame(frame);
    } catch {
      // Keep the current native preview visible if the browser cannot snapshot it.
    }
  };

  const clearScrubHoldFrame = () => {
    scrubHoldFrameRef.current = null;
    setScrubHoldFrame(null);
  };

  const handleScrubSeeked = (video: HTMLVideoElement) => {
    const requested = desiredScrubTimeRef.current;
    if (requested !== null) {
      const requestedClip = positionedClips.find((item, index) =>
        requested >= item.start && (requested < item.end || (index === positionedClips.length - 1 && requested <= item.end))
      );
      if (requestedClip?.type === "video" && requestedClip.id === video.dataset.clipId) {
        const target = Math.min(requestedClip.sourceEnd - 0.03, Math.max(requestedClip.sourceStart, requestedClip.sourceStart + requested - requestedClip.start));
        if (Math.abs(video.currentTime - target) <= 0.09) clearScrubHoldFrame();
        else {
          applyLatestScrubSeek();
          return;
        }
      }
    } else {
      clearScrubHoldFrame();
    }
  };

  const applyLatestScrubSeek = () => {
    const requested = desiredScrubTimeRef.current;
    const video = videoRef.current;
    if (requested === null || !video || video.readyState < 2 || video.seeking) return;
    const requestedClip = positionedClips.find((item, index) =>
      requested >= item.start && (requested < item.end || (index === positionedClips.length - 1 && requested <= item.end))
    );
    if (!requestedClip || requestedClip.type !== "video" || video.dataset.clipId !== requestedClip.id) return;
    const target = Math.min(requestedClip.sourceEnd - 0.03, Math.max(requestedClip.sourceStart, requestedClip.sourceStart + requested - requestedClip.start));
    if (Math.abs(video.currentTime - target) > 0.045) {
      try { video.currentTime = target; } catch { /* wait for the decoder */ }
    } else {
      desiredScrubTimeRef.current = null;
    }
  };

  const startScrub = (event: PointerEvent<HTMLDivElement>) => {
    if (!clips.length || !duration || scrubPointerIdRef.current !== null) return;
    // Stop video and every synchronized audio track as soon as the timeline is touched.
    stopPlayback();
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
    // Once a long press activates clip repositioning, the timeline must stay still.
    // Pending/short body gestures remain available to scroll and scrub all tracks.
    const audioGesture = audioDragRef.current;
    if (audioGesture?.pointerId === event.pointerId &&
      (audioGesture.mode === "move" || audioGesture.mode === "trim-start" || audioGesture.mode === "trim-end")) return;
    const dx = event.clientX - scrubStartXRef.current;
    const dy = event.clientY - scrubStartYRef.current;
    if (!scrubMovedRef.current) {
      if (Math.abs(dx) < 12 || Math.abs(dx) < Math.abs(dy) * 1.35) return;
      scrubMovedRef.current = true;
      draggingRef.current = true;
      event.currentTarget.setPointerCapture(event.pointerId);
      stopPlayback();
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

        // Keep frame seeking responsive on every animation frame, but avoid
        // forcing a full React render at 60fps while the finger is moving.
        // A clip boundary is rendered immediately so its media source switches
        // without waiting for the UI throttle.
        const now = performance.now();
        if ((clip?.id ?? null) !== scrubClipIdRef.current) {
          // Preserve the last decoded frame while React mounts/seeks the next clip.
          holdCurrentScrubFrame();
          scrubClipIdRef.current = clip?.id ?? null;
          lastScrubUiUpdateRef.current = now;
          setCurrentTime(time);
        } else if (now - lastScrubUiUpdateRef.current >= 50) {
          lastScrubUiUpdateRef.current = now;
          setCurrentTime(time);
        }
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
      scrubClipIdRef.current = null;
      lastScrubUiUpdateRef.current = performance.now();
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
  const togglePlayback = () => {
    if (!clips.length && !audioClips.length) return;
    if (playing) {
      stopPlayback();
      return;
    }
    const startTime = currentTime >= duration ? 0 : currentTime;
    // Only this explicit user action authorizes timeline audio playback.
    audioPlaybackAllowedRef.current = true;
    playheadTimeRef.current = startTime;
    setCurrentTime(startTime);
    setImperativePlayback(clips.length > 0);
    setPlaying(true);
  };
  const goHome = () => {
    stopPlayback();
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
    <main className="editor-shell" onClick={(event) => { const target = event.target as HTMLElement; if (target.closest(".audio-edit-dock, .audio-panel-card, .audio-panel-overlay, button, input, video, .timeline-audio-clip")) return; if (audioToolOpen !== null) setAudioToolOpen(null); if (audioPanelOpen) { setAudioPanelOpen(false); setExtractSourceOpen(false); } }}>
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
          <button className={`rail-tool music-tool ${audioPanelOpen ? "active" : ""}`} title="Music" aria-label="Open music tools" onClick={() => { setAudioPanelOpen((open) => !open); setExtractSourceOpen(false); }}><Music2 size={21} /><span>Music</span></button>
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
            <div ref={previewStageRef} className="preview-stage">
              {imperativePlayback
                ? <div ref={previewFrameRef} className="playback-preview-frame" />
                : activeClip ? activeClip.type === "image"
                  ? <img className="preview-image" src={activeClip.url} alt={activeClip.name} onLoad={clearScrubHoldFrame} />
                  : <video key={activeClip.id} ref={videoRef} data-clip-id={activeClip.id} src={activeClip.url} playsInline preload="auto" muted={muted} onLoadedMetadata={(event) => {
                      const target = activeClip.sourceStart + Math.max(0, currentTime - activeClip.start);
                      event.currentTarget.currentTime = Math.min(target, Math.max(activeClip.sourceStart, activeClip.sourceEnd - 0.03));
                    }} onTimeUpdate={handleVideoTimeUpdate} onSeeking={() => {
                      if (draggingRef.current) holdCurrentScrubFrame();
                    }} onLoadedData={(event) => {
                      const requested = desiredScrubTimeRef.current;
                      const clip = activeClip;
                      if (clip && requested !== null) {
                        const target = clip.sourceStart + Math.max(0, requested - clip.start);
                        if (Math.abs(event.currentTarget.currentTime - target) <= 0.09) clearScrubHoldFrame();
                      }
                    }} onSeeked={(event) => {
                      if (desiredScrubTimeRef.current !== null) applyLatestScrubSeek();
                      handleScrubSeeked(event.currentTarget);
                    }} />
                  : <div className="empty-preview"><div className="empty-preview-icon"><Film size={28} /></div><strong>Your story starts here</strong><p>Import videos and images to build your timeline</p><button className="primary-import" onClick={() => fileRef.current?.click()}><Plus size={16} /> Import media</button></div>}
              {!imperativePlayback && scrubHoldFrame && <img className="scrub-hold-frame" src={scrubHoldFrame} alt="" />}
            </div>
            <div className="playback-controls">
              <span className="time-readout">{formatTime(currentTime)} <i>/</i> {formatTime(duration)}</span>
              <div className="transport">
                <button aria-label="Go to start" onClick={() => seek(0)} disabled={!clips.length}><SkipBack size={17} /></button>
                <button className="play-button" aria-label={playing ? "Pause" : "Play"} onClick={togglePlayback} disabled={!clips.length && !audioClips.length}>{playing ? <Pause size={18} fill="currentColor" /> : <Play size={18} fill="currentColor" />}</button>
                <button aria-label="Go to end" onClick={() => seek(duration)} disabled={!clips.length}><SkipForward size={17} /></button>
              </div>
              <button className="volume-button" aria-label="Toggle mute" onClick={() => setMuted((value) => !value)}><Volume2 size={17} /><span className="volume-label">{muted ? "Muted" : "Sound"}</span></button>
            </div>
          </div>
        </div>
      </section>
      {audioPanelOpen && <div className="audio-panel-overlay" role="dialog" aria-modal="true" aria-label="Audio workspace" onClick={() => { setAudioPanelOpen(false); setExtractSourceOpen(false); }}>
        <div className="audio-panel-card" onClick={(event) => event.stopPropagation()}>
          <div className="panel-heading"><div><span className="panel-kicker">SOUND WORKSPACE</span><h2>Music & Sound</h2></div><button className="small-icon-button" onClick={() => setAudioPanelOpen(false)} aria-label="Close audio panel">×</button></div>
          <button className="audio-import-action" onClick={() => audioFileRef.current?.click()}><span className="audio-action-icon"><Music2 size={20} /></span><span><strong>إضافة موسيقى أو صوت</strong><small>استيراد MP3 أو WAV أو M4A</small></span><Plus size={17} /></button>
          <button className="audio-import-action" onClick={() => setExtractSourceOpen((open) => !open)}><span className="audio-action-icon"><Scissors size={19} /></span><span><strong>استخراج الصوت من فيديو</strong><small>اختيار فيديو من المشروع أو الجهاز</small></span><Plus size={17} /></button>
          <button className={`audio-import-action voiceover-action ${voiceRecording ? "recording" : ""}`} onClick={voiceRecording ? stopVoiceRecording : startVoiceRecording}><span className="audio-action-icon"><AudioLines size={19} /></span><span><strong>{voiceRecording ? "إيقاف التسجيل وإضافته" : "تسجيل تعليق صوتي"}</strong><small>{voiceRecording ? "التسجيل جارٍ… اضغط للإيقاف" : "سجّل صوتك مباشرة وأضفه إلى المسار"}</small></span><span className="record-indicator">{voiceRecording ? "●" : "REC"}</span></button>
          {extractingAudio && <p className="audio-library-empty" role="status">{extractStatus || "جاري استخراج الصوت…"}</p>}
          {extractSourceOpen && <div className="extract-source-list"><strong>اختر فيديو من المشروع</strong>{clips.filter((clip) => clip.type === "video").map((clip) => <button key={clip.id} onClick={() => extractAudioFromProjectClip(clip)}><Film size={14} /><span>{clip.name}</span></button>)}<button className="extract-upload" onClick={() => extractFileRef.current?.click()}><FolderOpen size={14} /> اختيار فيديو من الجهاز</button></div>}
          <div className="audio-library-heading"><span>PROJECT AUDIO</span><small>{audioClips.length} tracks</small></div>
          {audioClips.length ? audioClips.map((audio) => <div className="audio-library-item" key={audio.id}><AudioLines size={16} /><span title={audio.name}>{audio.name}</span><small>{formatTime(audio.duration)}</small><button aria-label="Remove audio" onClick={() => removeAudioClip(audio.id)}>×</button></div>) : <p className="audio-library-empty">ملفات الصوت التي تضيفها ستظهر هنا.</p>}

        </div>
      </div>}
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
            <div className="timeline-viewport" ref={timelineViewportRef} onPointerDown={(event) => { if (!(event.target as HTMLElement).closest(".timeline-audio-clip, .audio-edit-dock")) { setSelectedAudioId(null); setAudioToolOpen(null); } startScrub(event); }} onPointerMove={moveScrub} onPointerUp={endScrub} onPointerCancel={(event) => endScrub(event, true)}>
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
                <div className="timeline-track audio-track" onPointerDown={(event) => { if (event.target === event.currentTarget) { setSelectedAudioId(null); setAudioToolOpen(null); } }} style={{ width: `${timelineContentWidth}px` }}>
                  {audioClips.map((audio) => <div className={`audio-clip timeline-audio-clip imported-audio-clip ${selectedAudioId === audio.id ? "selected-audio-clip" : ""}`} key={audio.id} onPointerDown={(event) => startAudioDrag(event, audio.id, "move")} onPointerMove={(event) => moveAudioDrag(event, audio.id)} onPointerUp={(event) => endAudioDrag(event, audio.id)} onPointerCancel={(event) => endAudioDrag(event, audio.id)} onLostPointerCapture={() => { if (audioDragRef.current?.id === audio.id) { if (audioDragRef.current.longPressTimer !== null) window.clearTimeout(audioDragRef.current.longPressTimer); audioDragRef.current = null; } }} onClick={(event) => { event.stopPropagation(); if (suppressAudioClickRef.current) { suppressAudioClickRef.current = false; return; } stopPlayback(); setSelectedAudioId(audio.id); setAudioToolOpen(null); }} style={{ left: `${audio.start * zoom}px`, width: `${Math.max(audio.duration * zoom, 8)}px` }} title={audio.name}>
                    <span className="audio-waveform" aria-hidden="true">{audio.waveform.map((level, index) => <i key={index} style={{ height: `${Math.max(12, level * 100)}%` }} />)}</span>
                    <span className="audio-clip-name">{audio.name}</span>
                    {selectedAudioId === audio.id && <>
                      <div className="audio-trim-handle audio-trim-start" role="slider" aria-label="Trim audio start" onPointerDown={(event) => startAudioDrag(event, audio.id, "trim-start")} onPointerMove={(event) => { event.stopPropagation(); moveAudioDrag(event, audio.id); }} onPointerUp={(event) => { event.stopPropagation(); endAudioDrag(event, audio.id); }} onPointerCancel={(event) => { event.stopPropagation(); endAudioDrag(event, audio.id); }} onLostPointerCapture={() => { if (audioDragRef.current?.id === audio.id) { if (audioDragRef.current.longPressTimer !== null) window.clearTimeout(audioDragRef.current.longPressTimer); audioDragRef.current = null; } }}><span /></div>
                      <div className="audio-trim-handle audio-trim-end" role="slider" aria-label="Trim audio end" onPointerDown={(event) => startAudioDrag(event, audio.id, "trim-end")} onPointerMove={(event) => { event.stopPropagation(); moveAudioDrag(event, audio.id); }} onPointerUp={(event) => { event.stopPropagation(); endAudioDrag(event, audio.id); }} onPointerCancel={(event) => { event.stopPropagation(); endAudioDrag(event, audio.id); }} onLostPointerCapture={() => { if (audioDragRef.current?.id === audio.id) { if (audioDragRef.current.longPressTimer !== null) window.clearTimeout(audioDragRef.current.longPressTimer); audioDragRef.current = null; } }}><span /></div>
                    </>}
                  </div>)}
                </div>
              </div>
            </div>
            <div className="timeline-playhead"><div className="playhead-handle" /><div className="playhead-line" /></div>
          </div>
        </div>
        {audioClips.find((audio) => audio.id === selectedAudioId) && (() => { const selected = audioClips.find((audio) => audio.id === selectedAudioId)!; return <div className="audio-edit-dock" onPointerDown={(event) => event.stopPropagation()}>
          {audioToolOpen === null ? <div className="audio-edit-tools" role="toolbar" aria-label="أدوات مقطع الصوت">
            <button onClick={splitSelectedAudio}><Scissors size={19}/><span>تقسيم</span></button>
            <button onClick={() => setAudioToolOpen("trim")}><Crop size={19}/><span>قص الأطراف</span></button>
            <button onClick={() => setAudioToolOpen("fade")}><AudioWaveform size={19}/><span>التدرج</span></button>
            <button onClick={() => setAudioToolOpen("volume")}><Volume2 size={19}/><span>مستوى الصوت</span></button>
            <button onClick={() => setAudioToolOpen("effects")}><WandSparkles size={19}/><span>مؤثرات الصوت</span></button>
            <button onClick={() => setAudioToolOpen("create")}><Mic2 size={19}/><span>إنشاء الصوت</span></button>
            <button className="audio-delete-button" onClick={() => removeAudioClip(selected.id)}><span className="audio-delete-symbol">×</span><span>حذف</span></button>
            <button onClick={() => setAudioToolOpen("translator")}><Languages size={19}/><span>مترجم الصوت</span></button>
            <button onClick={() => setAudioToolOpen("enhance")}><ShieldCheck size={19}/><span>تحسين الصوت</span></button>
            <button onClick={() => setAudioToolOpen("isolate")}><SlidersHorizontal size={19}/><span>عزل الصوت</span></button>
            <button onClick={() => setAudioToolOpen("beats")}><Activity size={19}/><span>الإيقاع</span></button>
            <button onClick={() => setAudioToolOpen("speed")}><Gauge size={19}/><span>السرعة</span></button>
            <button onClick={() => setAudioToolOpen("noise")}><AudioLines size={19}/><span>تقليل الضوضاء</span></button>
            <button onClick={duplicateSelectedAudio}><Copy size={19}/><span>تكرار</span></button>
            <button className="audio-tool-close" aria-label="إغلاق أدوات الصوت" onClick={() => { setSelectedAudioId(null); setAudioToolOpen(null); }}>×</button>
          </div> : <div className="audio-tool-panel-row" role="group" aria-label="إعدادات أداة الصوت">
            <div className="audio-tool-panel-heading">
              <strong>{({trim:"قص الصوت",volume:"مستوى الصوت",fade:"التدرج",effects:"مؤثرات الصوت",create:"إنشاء الصوت",translator:"مترجم الصوت",enhance:"تحسين الصوت",isolate:"عزل الصوت",beats:"الإيقاع",speed:"السرعة",noise:"تقليل الضوضاء"} as Record<string,string>)[audioToolOpen]}</strong>
              <button className="audio-tool-close" aria-label="العودة إلى أدوات الصوت" onClick={() => setAudioToolOpen(null)}>×</button>
            </div>
            {audioToolOpen === "trim" && <div className="audio-tool-adjust audio-trim-hint"><span>اسحب المقبض الأيسر لقص البداية، والأيمن لقص النهاية. اسحب الحافة للخارج لاستعادة الجزء المقصوص.</span><b>المدة: {formatTime(selected.duration)} · البداية: {formatTime(selected.sourceStart)}</b></div>}
            {audioToolOpen === "volume" && <div className="audio-tool-adjust"><label><span>مستوى الصوت <b>{Math.round(selected.volume * 100)}%</b></span><input aria-label="مستوى الصوت" type="range" min="0" max="1" step="0.01" value={selected.volume} onChange={(event) => updateAudioClip(selected.id, { volume: Number(event.target.value) })}/></label></div>}
            {audioToolOpen === "fade" && <div className="audio-tool-adjust audio-fade-adjust">
              <label><span>تلاشي البداية <b>{selected.fadeIn.toFixed(1)}ث</b></span><input aria-label="تلاشي البداية" type="range" min="0" max={Math.min(10, selected.duration / 2)} step="0.1" value={selected.fadeIn} onChange={(event) => updateAudioClip(selected.id, { fadeIn: Number(event.target.value) })}/></label>
              <label><span>تلاشي النهاية <b>{selected.fadeOut.toFixed(1)}ث</b></span><input aria-label="تلاشي النهاية" type="range" min="0" max={Math.min(10, selected.duration / 2)} step="0.1" value={selected.fadeOut} onChange={(event) => updateAudioClip(selected.id, { fadeOut: Number(event.target.value) })}/></label>
            </div>}
            {audioToolOpen === "create" && <div className="audio-tool-inline-actions">
              <button onClick={() => audioFileRef.current?.click()}><Music2 size={16}/> إضافة ملف صوتي</button>
              <button onClick={() => extractFileRef.current?.click()}><Scissors size={16}/> استخراج من فيديو</button>
              <button className={voiceRecording ? "recording" : ""} onClick={voiceRecording ? stopVoiceRecording : startVoiceRecording}><Mic2 size={16}/>{voiceRecording ? "إيقاف التسجيل" : "تسجيل تعليق صوتي"}</button>
            </div>}
            {audioToolOpen === "speed" && <div className="audio-tool-adjust"><label><span>سرعة الصوت <b>{(selected.speed ?? 1).toFixed(2)}×</b></span><input aria-label="سرعة الصوت" type="range" min="0.5" max="2" step="0.05" value={selected.speed ?? 1} onChange={(event) => updateAudioClip(selected.id, { speed: Number(event.target.value) })}/></label><small>تتغير سرعة تشغيل هذا المقطع مباشرة من نصف السرعة إلى الضعف.</small></div>}
            {audioToolOpen === "effects" && <div className="audio-tool-adjust"><label><span>المؤثر الصوتي</span><select value={selected.effect ?? "none"} onChange={(event) => updateAudioClip(selected.id, { effect: event.target.value as AudioClip["effect"] })}><option value="none">الصوت الأصلي</option><option value="echo">صدى Echo</option><option value="telephone">هاتف / راديو</option><option value="bass">صوت عميق</option></select></label><small>تُطبّق المعالجة على معاينة الصوت أثناء التشغيل.</small></div>}
            {audioToolOpen === "enhance" && <div className="audio-tool-adjust"><label><span>تحسين وضوح الصوت</span><input type="checkbox" checked={Boolean(selected.enhance)} onChange={(event) => updateAudioClip(selected.id, { enhance: event.target.checked })}/></label><small>ضغط ديناميكي لتقليل تفاوت مستوى الصوت وإبراز الكلام.</small></div>}
            {audioToolOpen === "noise" && <div className="audio-tool-adjust"><label><span>تقليل الضوضاء الأساسية</span><input type="checkbox" checked={Boolean(selected.noiseReduction)} onChange={(event) => updateAudioClip(selected.id, { noiseReduction: event.target.checked })}/></label><small>مرشحات ترددات لتخفيف الضجيج المنخفض والعالي؛ ليست إزالة ذكية كاملة للضوضاء.</small></div>}
            {audioToolOpen === "beats" && <div className="audio-tool-adjust audio-feature-note"><button onClick={() => { const wave = selected.sourceWaveform.length ? selected.sourceWaveform : selected.waveform; const step = (selected.sourceDuration || selected.duration) / Math.max(1, wave.length); const average = wave.reduce((sum, value) => sum + value, 0) / Math.max(1, wave.length); const threshold = Math.max(0.28, average * 1.65); const found: number[] = []; for (let i = 1; i < wave.length - 1; i++) if (wave[i] >= threshold && wave[i] >= wave[i - 1] && wave[i] > wave[i + 1] && (!found.length || i * step - found[found.length - 1] >= 0.28)) found.push(i * step); setBeatResults(found); }}>تحليل النبضات الصوتية</button><small>{beatResults.length ? `تم رصد ${beatResults.length} قمة صوتية تقريبية: ${beatResults.slice(0, 12).map(formatTime).join(" · ")}` : "اضغط للتحليل واستخراج علامات القمم من الموجة الصوتية."}</small></div>}
            {audioToolOpen === "translator" && <div className="audio-tool-adjust audio-feature-note">ترجمة الكلام تتطلب تحويل الكلام إلى نص ثم محرك ترجمة. لم نربط خدمة ترجمة خارجية بعد، لذلك لن ندّعي أن الترجمة تعمل.</div>}
            {audioToolOpen === "isolate" && <div className="audio-tool-adjust audio-feature-note">عزل الصوت البشري عن الموسيقى يحتاج نموذج فصل مصادر صوتية. مرشحات التردد وحدها لا تفصل المسارات بشكل صحيح، ولن نعرضها كعزل حقيقي.</div>}
          </div>}
        </div>; })()}
        <div className="timeline-footer"><span>{clips.length ? "Drag the timeline beneath the playhead, then Add to insert at that position" : "Import media to begin editing"}</span><span>{formatTime(currentTime)} / {formatTime(duration)}</span></div>
      </section>

      <input ref={audioFileRef} className="hidden-file-input" type="file" accept="audio/*,.mp3,.wav,.m4a,.aac,.ogg" onChange={(event) => { const file = event.target.files?.[0]; if (file) void addAudioAsset(file); }} />
      <input ref={extractFileRef} className="hidden-file-input" type="file" accept="video/*" onChange={(event) => { const file = event.target.files?.[0]; if (file) extractAudioFromFile(file); event.currentTarget.value = ""; }} />      <input ref={fileRef} className="hidden-file-input" type="file" accept="video/*,image/*" multiple onChange={(event) => void importMedia(event.target.files)} />
    </main>
  );
}

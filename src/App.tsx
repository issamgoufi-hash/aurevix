import { useEffect, useRef, useState } from "react";
import { Film, Upload, WandSparkles, Download, Play, Pause, CheckCircle2 } from "lucide-react";

type Look = "cinematic" | "bright" | "dramatic" | "natural" | "vintage" | "luxury" | "film" | "cool" | "sunset";
const looks: { id: Look; name: string; description: string; filter: string }[] = [
  { id: "cinematic", name: "سينمائي", description: "تدرج سينمائي وظلال عميقة وإضاءات دافئة", filter: "contrast(1.22) saturate(1.08) brightness(1.015) sepia(.10)" },
  { id: "bright", name: "مشرق", description: "سطوع وألوان أكثر حيوية", filter: "brightness(1.12) contrast(1.06) saturate(1.22)" },
  { id: "dramatic", name: "درامي", description: "ظلال أعمق وتباين قوي", filter: "contrast(1.3) saturate(.88) brightness(.96)" },
  { id: "natural", name: "طبيعي", description: "تحسين خفيف مع الحفاظ على الألوان", filter: "contrast(1.06) saturate(1.05) brightness(1.03)" },
  { id: "vintage", name: "سنوات قديمة", description: "دفء كلاسيكي وبهتان فيلم قديم", filter: "sepia(.42) contrast(1.12) saturate(.78) brightness(1.04)" },
  { id: "luxury", name: "ذهبي فاخر", description: "إضاءة ذهبية دافئة ولمعان راقٍ", filter: "sepia(.18) saturate(1.28) contrast(1.16) brightness(1.10)" },
  { id: "film", name: "فيلم كلاسيكي", description: "ألوان هادئة وتباين شبيه بالأفلام", filter: "contrast(1.18) saturate(.72) brightness(1.02)" },
  { id: "cool", name: "أزرق بارد", description: "إضاءة باردة ومظهر عصري", filter: "hue-rotate(12deg) saturate(1.12) contrast(1.12) brightness(1.03)" },
  { id: "sunset", name: "غروب دافئ", description: "وهج برتقالي ناعم وألوان غروب", filter: "sepia(.22) saturate(1.35) contrast(1.08) brightness(1.06)" },
];
const styles = {
  page: { minHeight: "100vh", background: "#090a0f", color: "#f7f7fb", fontFamily: "Arial, sans-serif", padding: "22px 16px 48px" } as const,
  shell: { maxWidth: 900, margin: "0 auto" } as const,
  panel: { background: "#141620", border: "1px solid #292d3a", borderRadius: 18, padding: 18 } as const,
  button: { border: 0, borderRadius: 12, padding: "13px 18px", background: "#f4f4f5", color: "#101116", fontWeight: 800, cursor: "pointer" } as const,
  muted: { color: "#a6a9b8", fontSize: 13, lineHeight: 1.7 } as const,
};
export default function App() {
  const [file, setFile] = useState<File | null>(null);
  const [url, setUrl] = useState("");
  const [look, setLook] = useState<Look>("cinematic");
  const [title, setTitle] = useState("");
  const defaults = { exposure: 0, brightness: 0, contrast: 0, highlights: 0, shadows: 0, whites: 0, blacks: 0, saturation: 0, vibrance: 0, temperature: 0, sharpness: 0, vignette: 0 };
  const [adjust, setAdjust] = useState(defaults);
  const [autoApplied, setAutoApplied] = useState(false);
  const [busy, setBusy] = useState(false);
  const [progress, setProgress] = useState(0);
  const [remaining, setRemaining] = useState("جارٍ حساب الوقت…");
  const exportStartedAt = useRef(0);
  const [status, setStatus] = useState("");
  const [exportUrl, setExportUrl] = useState("");
  const [playing, setPlaying] = useState(false);
  const videoRef = useRef<HTMLVideoElement>(null);
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const rafRef = useRef<number | null>(null);
  const currentLook = looks.find((item) => item.id === look) ?? looks[0];
  const adjustmentFilter = `brightness(${Math.max(.25, 1 + (adjust.exposure + adjust.brightness) / 100)}) contrast(${Math.max(.25, 1 + adjust.contrast / 100)}) saturate(${Math.max(0, 1 + (adjust.saturation + adjust.vibrance * .55) / 100)}) sepia(${Math.max(0, adjust.temperature / 220)})`;
  const combinedFilter = `${currentLook.filter} ${adjustmentFilter}`;
  const setAdjustment = (key: keyof typeof defaults, value: number) => setAdjust((old) => ({ ...old, [key]: value }));
  const resetAdjustments = () => { setAdjust(defaults); setLook("natural"); setAutoApplied(false); };
  const autoEnhance = () => { const video=videoRef.current; if(!video || !video.videoWidth){setStatus("حمّل الفيديو وانتظر ظهور المعاينة أولاً.");return;} const sample=document.createElement("canvas");sample.width=48;sample.height=48;const c=sample.getContext("2d",{willReadFrequently:true});if(!c)return;try{c.drawImage(video,0,0,48,48);const p=c.getImageData(0,0,48,48).data;let total=0,hi=0,lo=0;for(let i=0;i<p.length;i+=4){const y=.2126*p[i]+.7152*p[i+1]+.0722*p[i+2];total+=y;if(y>220)hi++;if(y<45)lo++;}const mean=total/(p.length/4);setAdjust({...defaults,exposure:Math.max(-18,Math.min(18,Math.round((118-mean)*.22))),contrast:mean<90?16:9,highlights:-Math.min(35,Math.round(hi/(p.length/4)*100)),shadows:Math.min(35,Math.round(lo/(p.length/4)*42)),saturation:8,vibrance:12,temperature:mean<95?-5:3,vignette:8});setLook("natural");setAutoApplied(true);setStatus("تم تحليل إطار من الفيديو وتطبيق تحسين تلقائي مبدئي.");}catch{setStatus("تعذر تحليل الإطار؛ يمكنك التعديل يدوياً.");}};

  useEffect(() => () => {
    if (url) URL.revokeObjectURL(url);
    if (exportUrl) URL.revokeObjectURL(exportUrl);
    if (rafRef.current !== null) cancelAnimationFrame(rafRef.current);
  }, [url, exportUrl]);

  const chooseFile = (selected?: File) => {
    if (!selected) return;
    if (!selected.type.startsWith("video/")) { setStatus("اختر ملف فيديو صالحًا."); return; }
    setFile(selected);
    setUrl(URL.createObjectURL(selected));
    setExportUrl("");
    setStatus("تم تحميل الفيديو. اختر المظهر ثم أنشئ النسخة المحسّنة.");
  };

  const togglePreview = async () => {
    const video = videoRef.current;
    if (!video) return;
    if (video.paused) { await video.play(); setPlaying(true); }
    else { video.pause(); setPlaying(false); }
  };

  const exportVideo = async () => {
    const previewVideo = videoRef.current;
    const canvas = canvasRef.current;
    if (!previewVideo || !canvas || !file || !url) return;
    const CanvasRecorder = window.MediaRecorder;
    if (!CanvasRecorder || !canvas.captureStream) {
      setStatus("متصفحك لا يدعم تصدير الفيديو بهذه الطريقة. جرّب Chrome محدّثًا.");
      return;
    }
    setBusy(true);
    setProgress(0);
    setRemaining("جارٍ حساب الوقت…");
    exportStartedAt.current = Date.now();
    setStatus("جارٍ تجهيز الفيديو…");
    setExportUrl("");
    let countdownTimer: number | undefined;
    let renderVideo: HTMLVideoElement | null = null;
    let renderStream: MediaStream | null = null;
    try {
      const width = 1080;
      const height = 1920;
      canvas.width = width;
      canvas.height = height;
      const ctx = canvas.getContext("2d", { alpha: false });
      if (!ctx) throw new Error("تعذر بدء معالجة الفيديو.");
      ctx.imageSmoothingEnabled = true;
      ctx.imageSmoothingQuality = "high";
      renderVideo = document.createElement("video");
      renderVideo.src = url;
      renderVideo.preload = "auto";
      renderVideo.playsInline = true;
      renderVideo.muted = false;
      renderVideo.setAttribute("webkit-playsinline", "true");
      Object.assign(renderVideo.style, { position: "fixed", width: "320px", height: "180px", maxWidth: "40vw", maxHeight: "24svh", objectFit: "contain", opacity: "0.02", left: "0", top: "0", zIndex: "0", pointerEvents: "none" });
      document.body.appendChild(renderVideo);
      await new Promise<void>((resolve, reject) => {
        if (renderVideo!.readyState >= 2 && renderVideo!.videoWidth > 0) { resolve(); return; }
        const onReady = () => { cleanup(); resolve(); };
        const onError = () => { cleanup(); reject(new Error("تعذر تجهيز نسخة الفيديو للمعالجة.")); };
        const cleanup = () => { renderVideo?.removeEventListener("loadeddata", onReady); renderVideo?.removeEventListener("error", onError); };
        renderVideo!.addEventListener("loadeddata", onReady, { once: true });
        renderVideo!.addEventListener("error", onError, { once: true });
        renderVideo!.load();
      });
      const canvasStream = canvas.captureStream(30);
      const mediaVideo = renderVideo as HTMLVideoElement & { captureStream?: () => MediaStream; mozCaptureStream?: () => MediaStream };
      renderStream = mediaVideo.captureStream?.() ?? mediaVideo.mozCaptureStream?.() ?? null;
      renderStream?.getAudioTracks().forEach((track) => canvasStream.addTrack(track));
      const mime = CanvasRecorder.isTypeSupported("video/webm;codecs=vp9,opus")
        ? "video/webm;codecs=vp9,opus"
        : CanvasRecorder.isTypeSupported("video/webm;codecs=vp8,opus") ? "video/webm;codecs=vp8,opus" : "video/webm";
      const recorder = new CanvasRecorder(canvasStream, { mimeType: mime, videoBitsPerSecond: 12000000 });
      const chunks: BlobPart[] = [];
      recorder.ondataavailable = (event) => { if (event.data.size) chunks.push(event.data); };
      const completed = new Promise<Blob>((resolve, reject) => {
        recorder.onerror = () => reject(new Error("حدث خطأ أثناء تصدير الفيديو."));
        recorder.onstop = () => resolve(new Blob(chunks, { type: mime }));
      });
      const draw = () => {
        if (!renderVideo || renderVideo.paused || renderVideo.ended) return;
        const sourceW = renderVideo.videoWidth || 1;
        const sourceH = renderVideo.videoHeight || 1;
        const scale = Math.max(width / sourceW, height / sourceH);
        const cropW = width / scale;
        const cropH = height / scale;
        const sx = (sourceW - cropW) / 2;
        const sy = (sourceH - cropH) / 2;
        ctx.filter = combinedFilter;
        ctx.drawImage(renderVideo, sx, sy, cropW, cropH, 0, 0, width, height);
        ctx.filter = "none";
        if (["cinematic", "vintage", "luxury", "film", "sunset"].includes(look)) {
          ctx.save();
          ctx.globalCompositeOperation = "soft-light";
          const tone = ctx.createLinearGradient(0, 0, 0, height);
          if (look === "vintage") {
            tone.addColorStop(0, "rgba(255,205,145,.24)");
            tone.addColorStop(.55, "rgba(180,130,75,.08)");
            tone.addColorStop(1, "rgba(75,48,28,.22)");
          } else if (look === "luxury") {
            tone.addColorStop(0, "rgba(255,205,115,.34)");
            tone.addColorStop(.5, "rgba(255,180,75,.10)");
            tone.addColorStop(1, "rgba(95,55,20,.12)");
          } else if (look === "sunset") {
            tone.addColorStop(0, "rgba(255,145,75,.30)");
            tone.addColorStop(.55, "rgba(235,105,55,.10)");
            tone.addColorStop(1, "rgba(55,35,65,.16)");
          } else if (look === "film") {
            tone.addColorStop(0, "rgba(220,205,175,.12)");
            tone.addColorStop(.5, "rgba(80,90,95,.05)");
            tone.addColorStop(1, "rgba(20,35,45,.18)");
          } else {
            tone.addColorStop(0, "rgba(255,190,125,.13)");
            tone.addColorStop(.48, "rgba(0,0,0,0)");
            tone.addColorStop(1, "rgba(15,35,55,.20)");
          }
          ctx.fillStyle = tone;
          ctx.fillRect(0, 0, width, height);
          if (look === "cinematic" || look === "vintage" || look === "film") {
            ctx.globalCompositeOperation = "multiply";
            const vignette = ctx.createRadialGradient(width / 2, height / 2, height * .20, width / 2, height / 2, height * .72);
            vignette.addColorStop(0, "rgba(0,0,0,0)");
            vignette.addColorStop(.72, "rgba(0,0,0,.10)");
            vignette.addColorStop(1, look === "vintage" ? "rgba(45,25,10,.34)" : "rgba(0,0,0,.38)");
            ctx.fillStyle = vignette;
            ctx.fillRect(0, 0, width, height);
          }
          ctx.restore();
        }
        if (title.trim()) {
          ctx.fillStyle = "rgba(0,0,0,.38)";
          ctx.fillRect(0, height - 280, width, 180);
          ctx.fillStyle = "#fff";
          ctx.textAlign = "center";
          ctx.font = "bold 58px Arial";
          ctx.fillText(title.trim().slice(0, 48), width / 2, height - 170, 940);
        }
        const duration = Number.isFinite(renderVideo!.duration) && renderVideo!.duration > 0 ? renderVideo!.duration : 0;
        if (duration) {
          const percent = Math.min(99, Math.floor((renderVideo!.currentTime / duration) * 100));
          setProgress(percent);
          const secondsLeft = Math.max(0, Math.ceil(duration - renderVideo!.currentTime));
          const mins = Math.floor(secondsLeft / 60);
          const secs = secondsLeft % 60;
          setRemaining(mins > 0 ? mins + " د " + secs + " ث" : secs + " ثانية");
        }
        rafRef.current = window.setTimeout(draw, 16) as unknown as number;
      };
      renderVideo!.pause();
      await new Promise<void>((resolve, reject) => {
        if (renderVideo!.readyState >= 2) resolve();
        else {
          const onReady = () => { cleanup(); resolve(); };
          const onError = () => { cleanup(); reject(new Error("تعذر تحميل الفيديو للتصدير.")); };
          const cleanup = () => {
            renderVideo!.removeEventListener("loadeddata", onReady);
            renderVideo!.removeEventListener("error", onError);
          };
          renderVideo!.addEventListener("loadeddata", onReady, { once: true });
          renderVideo!.addEventListener("error", onError, { once: true });
        }
      });
      if (renderVideo!.currentTime !== 0) {
        await new Promise<void>((resolve) => {
          const onSeeked = () => { renderVideo!.removeEventListener("seeked", onSeeked); resolve(); };
          renderVideo!.addEventListener("seeked", onSeeked, { once: true });
          renderVideo!.currentTime = 0;
          if (renderVideo!.currentTime === 0 && renderVideo!.readyState >= 2) {
            renderVideo!.removeEventListener("seeked", onSeeked);
            resolve();
          }
        });
      }
      setStatus("جارٍ تطبيق التأثيرات وتسجيل الفيديو…");
      const totalDuration = Number.isFinite(renderVideo!.duration) ? Math.ceil(renderVideo!.duration) : 0;
      if (totalDuration > 0) {
        const mins = Math.floor(totalDuration / 60);
        const secs = totalDuration % 60;
        setRemaining(mins > 0 ? mins + " د " + secs + " ث" : secs + " ثانية");
      } else {
        setRemaining("جارٍ حساب الوقت…");
      }
      const countdownDuration = Number.isFinite(renderVideo!.duration) && renderVideo!.duration > 0 ? renderVideo!.duration : 0;
      if (!countdownDuration) throw new Error("تعذر قراءة مدة الفيديو. أعد تحميل الفيديو ثم حاول مجددًا.");
      const updatePlaybackProgress = () => {
        const currentTime = Math.max(0, Math.min(countdownDuration, renderVideo!.currentTime || 0));
        const left = Math.max(0, Math.ceil(countdownDuration - currentTime));
        const percent = Math.min(99, Math.floor((currentTime / countdownDuration) * 100));
        const mins = Math.floor(left / 60);
        const secs = left % 60;
        setProgress(percent);
        setRemaining(mins > 0 ? mins + " د " + secs + " ث" : secs + " ثانية");
      };
      renderVideo!.ontimeupdate = updatePlaybackProgress;
      renderVideo!.onseeked = updatePlaybackProgress;
      recorder.start(250);
      const playbackEnded = new Promise<void>((resolve) => {
        renderVideo!.onended = () => resolve();
        renderVideo!.onerror = () => resolve();
      });
      try {
        await renderVideo!.play();
      } catch {
        throw new Error("لم يبدأ تشغيل الفيديو داخل المتصفح. أعد تشغيل المعاينة مرة واحدة ثم اضغط إنشاء الفيديو.");
      }
      if (renderVideo!.paused) {
        await new Promise<void>((resolve, reject) => {
          const onPlaying = () => { cleanup(); resolve(); };
          const onError = () => { cleanup(); reject(new Error("تعذر بدء تشغيل الفيديو.")); };
          const cleanup = () => {
            renderVideo!.removeEventListener("playing", onPlaying);
            renderVideo!.removeEventListener("error", onError);
          };
          renderVideo!.addEventListener("playing", onPlaying, { once: true });
          renderVideo!.addEventListener("error", onError, { once: true });
          window.setTimeout(() => { cleanup(); reject(new Error("الفيديو لم يبدأ؛ تحقق من إمكانية تشغيله في المعاينة.")); }, 5000);
        });
      }
      updatePlaybackProgress();
      countdownTimer = window.setInterval(updatePlaybackProgress, 200);
      draw();
      await playbackEnded;
      if (countdownTimer !== undefined) window.clearInterval(countdownTimer);
      if (rafRef.current !== null) window.clearTimeout(rafRef.current);
      recorder.stop();
      renderVideo!.pause();
      setPlaying(false);
      const blob = await completed;
      const result = URL.createObjectURL(blob);
      setExportUrl(result);
      setProgress(100);
      setRemaining("0 ثانية");
      setStatus("اكتملت المعالجة والتصدير. يمكنك مشاهدة النتيجة أو تنزيلها.");
    } catch (error) {
      setProgress(0);
      setRemaining("—");
      setStatus(error instanceof Error ? error.message : "تعذر تصدير الفيديو.");
    } finally {
      if (countdownTimer !== undefined) window.clearInterval(countdownTimer);
      if (rafRef.current !== null) window.clearTimeout(rafRef.current);
      setBusy(false);
      if (renderVideo) { renderVideo.pause(); renderVideo.removeAttribute("src"); renderVideo.load(); renderVideo.remove(); }
      renderStream?.getTracks().forEach((track) => track.stop());
      setPlaying(false);
    }
  };

  return <main style={styles.page} dir="rtl">
    <div style={styles.shell}>
    <style>{`
      @media (max-width: 600px) {
        html, body, #root { min-height: 100%; height: auto; overflow-x: hidden; overflow-y: auto; }
        main[dir="rtl"] { min-height: 100svh !important; height: auto !important; padding: 8px 10px 112px !important; overflow: visible !important; }
        main[dir="rtl"] > div { height: auto; min-height: 100%; display: flex; flex-direction: column; gap: 5px; padding-bottom: 92px; }
        main[dir="rtl"] header { flex: 0 0 42px; margin: 0 0 2px !important; }
        main[dir="rtl"] header > div:first-child > div:first-child { width: 34px !important; height: 34px !important; }
        main[dir="rtl"] header > div:first-child > div:last-child > div:first-child { font-size: 17px !important; }
        main[dir="rtl"] > div > section:first-of-type { flex: 0 0 auto; margin: 0 !important; }
        main[dir="rtl"] > div > section:first-of-type > div { font-size: 21px !important; line-height: 1.2 !important; margin-bottom: 3px !important; }
        main[dir="rtl"] > div > section:first-of-type p { font-size: 10px !important; line-height: 1.35 !important; margin: 0; }
        main[dir="rtl"] > div > section:nth-of-type(2),
        main[dir="rtl"] > div > section:nth-of-type(3) { padding: 9px !important; margin: 0 !important; border-radius: 13px !important; }
        main[dir="rtl"] > div > section:nth-of-type(2) > div:first-child,
        main[dir="rtl"] > div > section:nth-of-type(3) > div:first-child { margin-bottom: 7px !important; font-size: 12px !important; }
        main[dir="rtl"] > div > section:nth-of-type(2) label { min-height: 44px !important; font-size: 11px !important; }
        main[dir="rtl"] video { height: 30svh !important; max-height: 30svh !important; min-height: 180px !important; width: 100% !important; object-fit: contain !important; }
        main[dir="rtl"] > div > section:nth-of-type(2) > div[style*="margin-top: 15px"] { margin-top: 7px !important; }
        main[dir="rtl"] > div > section:nth-of-type(2) button { padding: 6px 9px !important; font-size: 10px !important; }
        main[dir="rtl"] > div > section:nth-of-type(3) > div:nth-child(2) { display: flex !important; flex-wrap: nowrap !important; gap: 5px !important; overflow-x: auto !important; overflow-y: hidden !important; padding: 2px 0 7px !important; scrollbar-width: thin; }
        main[dir="rtl"] > div > section:nth-of-type(3) > div:nth-child(2) button { flex: 0 0 72px !important; min-width: 72px !important; min-height: 34px !important; padding: 6px 3px !important; text-align: center !important; }
        main[dir="rtl"] > div > section:nth-of-type(3) > div:nth-child(2) button > div:first-child { justify-content: center !important; font-size: 10px !important; }
        main[dir="rtl"] > div > section:nth-of-type(3) > div:nth-child(2) button > div:last-child { display: none; }
        main[dir="rtl"] > div > section:nth-of-type(3) label { margin-top: 8px !important; font-size: 10px !important; }
        main[dir="rtl"] > div > section:last-of-type { display: block !important; visibility: visible !important; position: relative !important; margin: 12px 0 90px !important; padding: 14px !important; }
        main[dir="rtl"] > div > section:last-of-type video { display: block !important; height: 38svh !important; max-height: 38svh !important; min-height: 220px !important; object-fit: contain !important; }
        main[dir="rtl"] > div > section:last-of-type a { display: flex !important; visibility: visible !important; }
        main[dir="rtl"] > div > section:nth-of-type(3) input { padding: 9px !important; margin-top: 5px !important; font-size: 12px !important; }
        main[dir="rtl"] > div > button { position: fixed !important; left: 12px !important; right: 12px !important; bottom: 10px !important; width: calc(100% - 24px) !important; height: 46px !important; min-height: 46px !important; padding: 8px !important; font-size: 13px !important; z-index: 1000 !important; box-shadow: 0 4px 22px rgba(0,0,0,.7); }
        main[dir="rtl"] [role="status"] { flex: 0 0 auto; margin: 8px 0 12px !important; padding: 12px !important; font-size: 12px !important; display: block !important; visibility: visible !important; position: relative !important; z-index: 5 !important; min-height: 48px !important; background: #1b2030 !important; border: 1px solid #59627a !important; }
        main[dir="rtl"] [role="status"] strong { font-size: 22px !important; }
        main[dir="rtl"] > div > button { order: 4; }
        main[dir="rtl"] [role="status"] { order: 3; }
        main[dir="rtl"] footer { display: none !important; }
        main[dir="rtl"] canvas { display: block !important; position: fixed !important; width: 2px !important; height: 2px !important; left: 0 !important; top: 0 !important; opacity: 0.01 !important; pointer-events: none !important; z-index: -1 !important; }
      }
      @media (max-width: 600px) {
        main[dir="rtl"] { padding-bottom: calc(76px + env(safe-area-inset-bottom)) !important; }
        main[dir="rtl"] > div { padding-bottom: calc(112px + env(safe-area-inset-bottom)) !important; }
        main[dir="rtl"] > div > button {
          bottom: calc(8px + env(safe-area-inset-bottom)) !important;
          left: 10px !important; right: 10px !important;
          width: calc(100% - 20px) !important;
          height: 42px !important; min-height: 42px !important;
          max-height: 42px !important; padding: 5px 10px !important;
          font-size: 12px !important; border-radius: 10px !important;
        }
        main[dir="rtl"] section button { min-height: 34px; font-size: 11px; }
        main[dir="rtl"] section[style*="linear-gradient"] button { min-height: 38px !important; height: 38px !important; }
        main[dir="rtl"] input[type="range"] { height: 24px; margin: 0; }
        main[dir="rtl"] section { scroll-margin-bottom: 100px; }
      }
      @media (max-width: 600px) {
        /* Mobile editor: prioritize the preview and stack compact look buttons. */
        main[dir="rtl"] > div > section:nth-of-type(2) { padding: 10px !important; }
        main[dir="rtl"] > div > section:nth-of-type(2) video {
          height: 52svh !important; min-height: 300px !important;
          max-height: 560px !important; object-fit: contain !important;
          background: #030407 !important;
        }
        main[dir="rtl"] > div > section:nth-of-type(2) label {
          min-height: 42px !important; padding: 8px !important;
        }
        main[dir="rtl"] > div > section:nth-of-type(3) > div[style*="grid-template-columns"] {
          display: grid !important; grid-template-columns: minmax(0, 1fr) !important;
          gap: 5px !important;
        }
        main[dir="rtl"] > div > section:nth-of-type(3) > div[style*="grid-template-columns"] button {
          min-height: 34px !important; height: 34px !important;
          padding: 5px 10px !important; display: flex !important;
          align-items: center !important; justify-content: space-between !important;
          font-size: 11px !important;
        }
        main[dir="rtl"] > div > section:nth-of-type(3) > div[style*="grid-template-columns"] button > div:first-child {
          margin: 0 !important; width: 100% !important; font-size: 11px !important;
        }
        main[dir="rtl"] > div > section:nth-of-type(3) > div[style*="grid-template-columns"] button > div:last-child {
          display: none !important;
        }
        main[dir="rtl"] > div > section:nth-of-type(3) button { min-height: 34px !important; }
      }

      @media (max-width: 600px) {
        main[dir="rtl"] .preview-panel { padding: 8px !important; margin-bottom: 10px !important; }
        main[dir="rtl"] .preview-panel video { display:block !important; width:100% !important; height:58svh !important; min-height:340px !important; max-height:620px !important; object-fit:contain !important; background:#020307 !important; }
        main[dir="rtl"] .adjust-panel { padding:10px !important; }
        main[dir="rtl"] .adjust-panel .look-list { display:flex !important; flex-direction:column !important; flex-wrap:nowrap !important; gap:5px !important; max-height:230px !important; overflow-y:auto !important; overflow-x:hidden !important; padding:4px !important; -webkit-overflow-scrolling:touch !important; overscroll-behavior:contain !important; scrollbar-width:thin !important; }
        main[dir="rtl"] .adjust-panel .look-button { display:flex !important; flex:0 0 36px !important; width:100% !important; min-width:0 !important; min-height:36px !important; height:36px !important; box-sizing:border-box !important; padding:5px 10px !important; border-radius:8px !important; text-align:right !important; align-items:center !important; }
        main[dir="rtl"] .adjust-panel .look-button > div:first-child { display:flex !important; width:100% !important; margin:0 !important; font-size:11px !important; align-items:center !important; }
        main[dir="rtl"] .adjust-panel .look-button > div:last-child { display:none !important; }
        main[dir="rtl"] .adjust-panel button { min-height:34px !important; }
      }
      @media (max-height: 700px) and (max-width: 600px) {
        main[dir="rtl"] > div > section:first-of-type { display: none; }
        main[dir="rtl"] > div > section:nth-of-type(2) video { height: 25svh !important; max-height: 25svh !important; min-height: 150px !important; }
        main[dir="rtl"] > div > section:last-of-type video { height: 32svh !important; max-height: 32svh !important; min-height: 190px !important; }
        main[dir="rtl"] > div { gap: 5px; }
        main[dir="rtl"] { padding-bottom: 88px !important; }
      }
      @media (max-width: 600px) {
        main[dir="rtl"] .preview-panel { position:relative !important; z-index:2 !important; }
        main[dir="rtl"] .preview-panel video {
          display:block !important; width:100% !important; aspect-ratio:9 / 16 !important;
          height:auto !important; min-height:0 !important; max-height:68svh !important;
          object-fit:contain !important; margin-inline:auto !important; background:#020307 !important;
        }
        main[dir="rtl"] .adjust-panel {
          max-height:36svh !important; min-height:150px !important;
          overflow-y:auto !important; overflow-x:hidden !important;
          overscroll-behavior:contain !important; -webkit-overflow-scrolling:touch !important;
          scrollbar-width:thin !important; touch-action:pan-y !important; position:relative !important;
        }
        main[dir="rtl"] .adjust-panel .look-list {
          display:flex !important; flex-direction:column !important; flex-wrap:nowrap !important;
          gap:5px !important; max-height:none !important; overflow:visible !important; padding:2px !important;
        }
        main[dir="rtl"] .adjust-panel .look-button {
          flex:0 0 34px !important; height:34px !important; min-height:34px !important;
          width:100% !important; padding:4px 9px !important; font-size:11px !important;
        }
      }

      @media (max-width: 600px) {
        /* Larger portrait preview; keep playback controls below the frame. */
        main[dir="rtl"] .preview-panel { padding:8px !important; }
        main[dir="rtl"] .preview-panel video {
          display:block !important;
          width:min(100%, calc(74svh * 9 / 16)) !important;
          height:74svh !important;
          min-height:0 !important;
          max-height:74svh !important;
          aspect-ratio:9 / 16 !important;
          object-fit:contain !important;
          margin:0 auto !important;
          background:#020307 !important;
        }
        main[dir="rtl"] .preview-panel > div[style*="margin-top: 15px"] {
          display:flex !important; flex-direction:column !important; align-items:stretch !important;
        }
        main[dir="rtl"] .preview-panel > div[style*="margin-top: 15px"] > div {
          position:relative !important; inset:auto !important; margin-top:8px !important;
        }
        main[dir="rtl"] .preview-panel button {
          min-height:30px !important; height:30px !important;
          padding:4px 9px !important; font-size:10px !important;
        }
        main[dir="rtl"] > div > button {
          left:18px !important; right:18px !important;
          width:calc(100% - 36px) !important;
          height:36px !important; min-height:36px !important; max-height:36px !important;
          bottom:calc(6px + env(safe-area-inset-bottom)) !important;
          padding:4px 8px !important; font-size:11px !important;
          border-radius:9px !important;
        }
        main[dir="rtl"] .adjust-panel button {
          min-height:30px !important; height:30px !important;
          padding:4px 8px !important; font-size:10px !important;
        }
      }

      @media (max-width: 600px) {
        /* CapCut-like large preview stage without native overlay controls. */
        main[dir="rtl"] .preview-panel { padding:6px !important; }
        main[dir="rtl"] .preview-panel video {
          display:block !important;
          width:min(100%, calc((100vw - 32px) * 9 / 16)) !important;
          height:min(78svh, calc((100vw - 32px) * 16 / 9)) !important;
          min-height:0 !important;
          max-height:78svh !important;
          aspect-ratio:9 / 16 !important;
          object-fit:contain !important;
          margin:0 auto !important;
          border-radius:10px !important;
          background:#020307 !important;
        }
        main[dir="rtl"] .preview-panel > div[style*="margin-top: 15px"] {
          display:flex !important; flex-direction:column !important; align-items:stretch !important;
        }
        main[dir="rtl"] .preview-panel > div[style*="margin-top: 15px"] > div {
          position:relative !important; inset:auto !important; margin-top:7px !important;
        }
        main[dir="rtl"] .preview-panel button {
          min-height:32px !important; height:32px !important;
          padding:4px 10px !important; font-size:11px !important;
        }
      }
    `}</style>
      <header style={{ display: "flex", alignItems: "center", justifyContent: "space-between", gap: 12, marginBottom: 28 }}>
        <div style={{ display: "flex", alignItems: "center", gap: 10 }}>
          <div style={{ width: 42, height: 42, display: "grid", placeItems: "center", background: "#f4f4f5", color: "#101116", borderRadius: 13 }}><Film size={23}/></div>
          <div><div style={{ fontSize: 21, fontWeight: 900, letterSpacing: 1 }}>AUREVIX</div><div style={{ ...styles.muted, fontSize: 11 }}>مونتاج الفيديو بضغطة واحدة</div></div>
        </div>
        <span style={{ border: "1px solid #333747", borderRadius: 30, padding: "7px 11px", color: "#bfc3d2", fontSize: 11 }}>نسخة تجريبية</span>
      </header>

      <section style={{ marginBottom: 22 }}>
        <div style={{ fontSize: 30, fontWeight: 900, lineHeight: 1.35, marginBottom: 8 }}>حوّل فيديوك إلى مظهر احترافي.</div>
        <p style={styles.muted}>ارفع الفيديو، اختر اللمسة التي تناسبه، ثم صدّر نسخة عمودية جاهزة للمشاركة.</p>
      </section>

      <section className="preview-panel" style={{ ...styles.panel, marginBottom: 16 }}>
        <div style={{ display: "flex", alignItems: "center", gap: 8, fontWeight: 800, marginBottom: 13 }}><Upload size={18}/> 1. أضف الفيديو</div>
        <label style={{ display: "flex", alignItems: "center", justifyContent: "center", gap: 10, minHeight: 76, border: "1px dashed #555b70", borderRadius: 13, background: "#10121a", cursor: "pointer", color: "#e9eaf1", fontWeight: 700 }}>
          <Upload size={20}/> {file ? file.name : "اضغط لاختيار فيديو من هاتفك"}
          <input type="file" accept="video/*" hidden onChange={(event) => chooseFile(event.target.files?.[0])}/>
        </label>
        {url && <div style={{ marginTop: 15 }}>
          <video ref={videoRef} playsInline src={url} onPlay={() => setPlaying(true)} onPause={() => setPlaying(false)} onEnded={() => setPlaying(false)} style={{ width: "100%", maxHeight: 440, objectFit: "contain", borderRadius: 12, background: "#050506", filter: combinedFilter }}/>
          <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", marginTop: 8 }}>
            <span style={styles.muted}>معاينة مباشرة للمظهر المختار</span>
            <button onClick={togglePreview} style={{ ...styles.button, padding: "8px 12px", display: "flex", alignItems: "center", gap: 6 }}>{playing ? <Pause size={15}/> : <Play size={15}/>} {playing ? "إيقاف" : "تشغيل"}</button>
          </div>
        </div>}
      </section>

      <section className="adjust-panel" style={{ ...styles.panel, marginBottom: 16 }}>
        <div style={{fontWeight:900,fontSize:17,marginBottom:8}}>تحسين تلقائي ذكي</div>
        <button onClick={autoEnhance} disabled={!url || busy} style={{...styles.button,width:"100%",background:"#d8bd82",marginBottom:16}}>✦ {autoApplied?"إعادة التحسين التلقائي":"تحسين تلقائي للفيديو"}</button>
        <div style={{display:"flex",justifyContent:"space-between",alignItems:"center",marginBottom:12}}><b>أدوات ضبط الألوان والإضاءة</b><button onClick={resetAdjustments} style={{...styles.button,padding:"7px 10px",fontSize:11}}>إعادة ضبط</button></div>
        <div style={{display:"grid",gridTemplateColumns:"repeat(2,minmax(0,1fr))",gap:12,marginBottom:18}}>
          {([[ "exposure","التعريض" ],[ "brightness","السطوع" ],[ "contrast","التباين" ],[ "highlights","الإضاءات" ],[ "shadows","الظلال" ],[ "whites","الأبيض" ],[ "blacks","الأسود" ],[ "saturation","التشبع" ],[ "vibrance","الحيوية" ],[ "temperature","حرارة اللون" ],[ "sharpness","الحدة" ],[ "vignette","تظليل الأطراف" ]] as [keyof typeof defaults,string][]).map(([key,label])=><label key={key} style={{fontSize:12,color:"#e8eaf2"}}><span style={{display:"flex",justifyContent:"space-between",marginBottom:5}}><b>{label}</b><span>{adjust[key]}</span></span><input type="range" min={-100} max={100} value={adjust[key]} disabled={!url||busy} onChange={e=>setAdjustment(key,Number(e.target.value))} style={{width:"100%",accentColor:"#d8bd82"}}/></label>)}
        </div>
        <div style={{ display: "flex", alignItems: "center", gap: 8, fontWeight: 800, marginBottom: 13 }}><WandSparkles size={18}/> 2. اختر التحسين التلقائي</div>
        <div className="look-list" style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit,minmax(135px,1fr))", gap: 9 }}>
          {looks.map((item) => <button className="look-button" key={item.id} onClick={() => setLook(item.id)} style={{ textAlign: "right", border: look === item.id ? "1px solid #f4f4f5" : "1px solid #343847", background: look === item.id ? "#292d3a" : "#10121a", color: "#f7f7fb", borderRadius: 12, padding: 13, cursor: "pointer" }}>
            <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", fontWeight: 800, marginBottom: 5 }}>{item.name}{look === item.id && <CheckCircle2 size={16}/>}</div>
            <div style={{ ...styles.muted, fontSize: 11 }}>{item.description}</div>
          </button>)}
        </div>
        <label style={{ display: "block", marginTop: 16, color: "#dfe1ea", fontSize: 13, fontWeight: 700 }}>عنوان يظهر على الفيديو (اختياري)
          <input value={title} onChange={(event) => setTitle(event.target.value)} placeholder="اكتب عنوانًا قصيرًا…" maxLength={48} style={{ display: "block", width: "100%", boxSizing: "border-box", marginTop: 8, padding: 13, borderRadius: 10, border: "1px solid #343847", background: "#0d0f16", color: "white", outline: "none" }}/>
        </label>
      </section>

      {status && <div role="status" style={{ ...styles.panel, marginTop: 8, marginBottom: 8, padding: 12, color: "#dce0ed", fontSize: 13, flexShrink: 0 }}>
        <div>{status}</div>
        {file && <div style={{ marginTop: 10, display: "block", visibility: "visible" }}>
          <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", marginBottom: 8, fontSize: 13 }}>
            <span>{busy ? "التقدم · المتبقي تقريبًا: " + remaining : "اكتمل التصدير"}</span><strong style={{ fontSize: 20, lineHeight: 1, color: "#ffffff", fontVariantNumeric: "tabular-nums" }}>{progress}%</strong>
          </div>
          <div style={{ height: 14, width: "100%", background: "#454b5e", border: "1px solid #78819a", boxSizing: "border-box", borderRadius: 20, overflow: "hidden", display: "block" }} role="progressbar" aria-valuemin={0} aria-valuemax={100} aria-valuenow={progress}>
            <div style={{ height: "100%", width: progress + "%", minWidth: busy ? "4px" : "0", background: "#45e0a8", borderRadius: 20, transition: "width .2s linear" }} />
          </div>
        </div>}
      </div>}
      <button disabled={!file || busy} onClick={() => void exportVideo()} style={{ ...styles.button, width: "100%", display: "flex", alignItems: "center", justifyContent: "center", gap: 9, opacity: !file || busy ? .5 : 1, fontSize: 16, flexShrink: 0 }}>
        <WandSparkles size={19}/> {busy ? "جارٍ إنشاء الفيديو…" : "أنشئ الفيديو المحسّن"}
      </button>
      {exportUrl && <section style={{ ...styles.panel, marginTop: 16 }}>
        <div style={{ fontWeight: 800, marginBottom: 12 }}>النتيجة جاهزة</div>
        <video src={exportUrl} controls playsInline style={{ width: "100%", maxHeight: 440, borderRadius: 12, background: "#050506" }}/>
        <a href={exportUrl} download="aurevix-edited-video.webm" style={{ ...styles.button, display: "flex", justifyContent: "center", alignItems: "center", gap: 8, textDecoration: "none", marginTop: 13 }}><Download size={18}/> تنزيل الفيديو</a>
        <p style={styles.muted}>الجودة: 1080×1920، بمعدل 30 إطارًا/ثانية ومعدل بيانات يصل إلى 12 Mbps حسب دعم الجهاز. يُصدّر بصيغة WebM؛ وقد تتطلب بعض التطبيقات تحويله إلى MP4.</p>
      </section>}
      <canvas ref={canvasRef} style={{ display: "none" }}/>
      <footer style={{ ...styles.muted, textAlign: "center", marginTop: 28, fontSize: 11 }}>AUREVIX · أدوات بسيطة لصناعة فيديوهاتك</footer>
    </div>
  </main>;
}

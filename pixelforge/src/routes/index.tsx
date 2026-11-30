import { createFileRoute } from "@tanstack/react-router";
import { useCallback, useEffect, useMemo, useRef, useState, type PointerEvent as RPE } from "react";
import { canvasToBlob, formatBytes, fromPx, setJpegDpi, toPx, type Unit } from "@/lib/image-tools";

export const Route = createFileRoute("/")({
  head: () => ({
    meta: [
      { title: "PixelForge — Crop, resize & compress photos online" },
      { name: "description", content: "Crop, resize in px, inches, cm or mm, set DPI, compress to a target KB/MB size and adjust contrast and saturation — all in your browser." },
      { property: "og:title", content: "PixelForge — Free photo editor" },
      { property: "og:description", content: "Crop, resize, set DPI, compress to KB/MB and adjust colors, privately in your browser." },
      { property: "og:type", content: "website" },
      { name: "twitter:card", content: "summary_large_image" },
    ],
  }),
  component: Index,
});

type Rect = { x: number; y: number; w: number; h: number };
type Adj = { brightness: number; contrast: number; saturate: number; hue: number; blur: number; grayscale: number; sepia: number; invert: number };
const DEFAULT_ADJ: Adj = { brightness: 100, contrast: 100, saturate: 100, hue: 0, blur: 0, grayscale: 0, sepia: 0, invert: 0 };
const RATIOS: { label: string; r: number | null }[] = [
  { label: "Free", r: null }, { label: "1:1", r: 1 }, { label: "4:3", r: 4 / 3 }, { label: "3:4", r: 3 / 4 },
  { label: "16:9", r: 16 / 9 }, { label: "9:16", r: 9 / 16 }, { label: "Passport 35×45", r: 35 / 45 }, { label: "2×2 in", r: 1 },
];
const PRESETS: { label: string; w: number; h: number; unit: Unit; dpi: number }[] = [
  { label: "Passport 35×45 mm", w: 35, h: 45, unit: "mm", dpi: 300 },
  { label: "US Visa 2×2 in", w: 2, h: 2, unit: "in", dpi: 300 },
  { label: "Instagram 1080²", w: 1080, h: 1080, unit: "px", dpi: 72 },
  { label: "Full HD 1920×1080", w: 1920, h: 1080, unit: "px", dpi: 72 },
  { label: "A4 print", w: 210, h: 297, unit: "mm", dpi: 300 },
  { label: "4×6 in print", w: 4, h: 6, unit: "in", dpi: 300 },
];

function filterString(a: Adj) {
  return `brightness(${a.brightness}%) contrast(${a.contrast}%) saturate(${a.saturate}%) hue-rotate(${a.hue}deg) blur(${a.blur}px) grayscale(${a.grayscale}%) sepia(${a.sepia}%) invert(${a.invert}%)`;
}

function Index() {
  const [img, setImg] = useState<HTMLImageElement | null>(null);
  const [fileName, setFileName] = useState("photo");
  const [origSize, setOrigSize] = useState(0);
  const [rotation, setRotation] = useState(0);
  const [flipH, setFlipH] = useState(false);
  const [flipV, setFlipV] = useState(false);
  const [crop, setCrop] = useState<Rect | null>(null);
  const [ratio, setRatio] = useState<number | null>(null);
  const [adj, setAdj] = useState<Adj>(DEFAULT_ADJ);
  const [outW, setOutW] = useState(0);
  const [outH, setOutH] = useState(0);
  const [unit, setUnit] = useState<Unit>("px");
  const [dpi, setDpi] = useState(300);
  const [lock, setLock] = useState(true);
  const [format, setFormat] = useState("image/jpeg");
  const [quality, setQuality] = useState(92);
  const [useTarget, setUseTarget] = useState(false);
  const [target, setTarget] = useState(200);
  const [targetUnit, setTargetUnit] = useState<"KB" | "MB">("KB");
  const [busy, setBusy] = useState(false);
  const [result, setResult] = useState<{ url: string; size: number; w: number; h: number } | null>(null);
  const [tab, setTab] = useState<"crop" | "resize" | "adjust" | "export">("crop");

  const previewRef = useRef<HTMLCanvasElement>(null);
  const wrapRef = useRef<HTMLDivElement>(null);
  const drag = useRef<{ sx: number; sy: number } | null>(null);

  const base = useMemo(() => {
    if (!img || typeof document === "undefined") return null;
    const swap = rotation % 180 !== 0;
    const c = document.createElement("canvas");
    c.width = swap ? img.naturalHeight : img.naturalWidth;
    c.height = swap ? img.naturalWidth : img.naturalHeight;
    const ctx = c.getContext("2d")!;
    ctx.translate(c.width / 2, c.height / 2);
    ctx.rotate((rotation * Math.PI) / 180);
    ctx.scale(flipH ? -1 : 1, flipV ? -1 : 1);
    ctx.drawImage(img, -img.naturalWidth / 2, -img.naturalHeight / 2);
    return c;
  }, [img, rotation, flipH, flipV]);

  const area: Rect | null = base ? crop ?? { x: 0, y: 0, w: base.width, h: base.height } : null;

  useEffect(() => {
    const p = previewRef.current;
    if (!p || !base) return;
    p.width = base.width; p.height = base.height;
    p.getContext("2d")!.drawImage(base, 0, 0);
  }, [base]);

  // reset output size when the crop area changes
  useEffect(() => {
    if (area) { setOutW(Math.round(area.w)); setOutH(Math.round(area.h)); }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [area?.w, area?.h]);

  const loadFile = (f: File) => {
    const url = URL.createObjectURL(f);
    const i = new Image();
    i.onload = () => {
      setImg(i); setCrop(null); setRotation(0); setFlipH(false); setFlipV(false); setAdj(DEFAULT_ADJ); setResult(null);
      setFileName(f.name.replace(/\.[^.]+$/, "")); setOrigSize(f.size);
    };
    i.src = url;
  };

  const toImg = (e: RPE) => {
    const r = wrapRef.current!.getBoundingClientRect();
    const sx = base!.width / r.width, sy = base!.height / r.height;
    return { x: Math.max(0, Math.min(base!.width, (e.clientX - r.left) * sx)), y: Math.max(0, Math.min(base!.height, (e.clientY - r.top) * sy)) };
  };
  const onDown = (e: RPE) => {
    if (!base || tab !== "crop") return;
    (e.target as HTMLElement).setPointerCapture(e.pointerId);
    const p = toImg(e); drag.current = { sx: p.x, sy: p.y };
    setCrop({ x: p.x, y: p.y, w: 1, h: 1 });
  };
  const onMove = (e: RPE) => {
    if (!drag.current || !base) return;
    const p = toImg(e);
    let w = p.x - drag.current.sx, h = p.y - drag.current.sy;
    if (ratio) { const sign = Math.sign(h) || 1; h = sign * Math.abs(w) / ratio; }
    let x = w < 0 ? drag.current.sx + w : drag.current.sx;
    let y = h < 0 ? drag.current.sy + h : drag.current.sy;
    w = Math.abs(w); h = Math.abs(h);
    x = Math.max(0, x); y = Math.max(0, y);
    w = Math.min(w, base.width - x); h = Math.min(h, base.height - y);
    if (ratio) { const s = Math.min(w, h * ratio); w = s; h = s / ratio; }
    setCrop({ x, y, w: Math.max(1, w), h: Math.max(1, h) });
  };
  const onUp = () => { drag.current = null; if (crop && crop.w < 5) setCrop(null); };

  const applyRatio = (r: number | null) => {
    setRatio(r);
    if (!base || !r) return;
    let w = base.width, h = w / r;
    if (h > base.height) { h = base.height; w = h * r; }
    setCrop({ x: (base.width - w) / 2, y: (base.height - h) / 2, w, h });
  };

  const setWidth = (px: number) => {
    setOutW(px);
    if (lock && area) setOutH(Math.max(1, Math.round((px * area.h) / area.w)));
  };
  const setHeight = (px: number) => {
    setOutH(px);
    if (lock && area) setOutW(Math.max(1, Math.round((px * area.w) / area.h)));
  };
  const disp = (px: number) => { const v = fromPx(px, unit, dpi); return unit === "px" ? Math.round(v) : Number(v.toFixed(2)); };

  const applyPreset = (p: (typeof PRESETS)[number]) => {
    setUnit(p.unit); setDpi(p.dpi); setLock(false);
    const w = Math.round(toPx(p.w, p.unit, p.dpi)), h = Math.round(toPx(p.h, p.unit, p.dpi));
    setOutW(w); setOutH(h);
    applyRatio(w / h); setRatio(w / h);
  };

  const render = useCallback((w: number, h: number) => {
    const c = document.createElement("canvas");
    c.width = Math.max(1, Math.round(w)); c.height = Math.max(1, Math.round(h));
    const ctx = c.getContext("2d")!;
    if (format === "image/jpeg") { ctx.fillStyle = "#ffffff"; ctx.fillRect(0, 0, c.width, c.height); }
    ctx.filter = filterString(adj);
    ctx.imageSmoothingQuality = "high";
    ctx.drawImage(base!, area!.x, area!.y, area!.w, area!.h, 0, 0, c.width, c.height);
    return c;
  }, [base, area, adj, format]);

  const exportImage = async () => {
    if (!base || !area) return;
    setBusy(true);
    try {
      let blob: Blob;
      let w = outW, h = outH;
      if (useTarget) {
        const limit = target * (targetUnit === "MB" ? 1024 * 1024 : 1024);
        const lossy = format !== "image/png";
        let best: { b: Blob; w: number; h: number } | null = null;
        for (let step = 0; step < 14 && !best; step++) {
          const c = render(w, h);
          if (lossy) {
            let lo = 0.05, hi = 1;
            for (let i = 0; i < 8; i++) {
              const q = (lo + hi) / 2;
              const b = await canvasToBlob(c, format, q);
              if (b.size <= limit) { best = { b, w, h }; lo = q; } else hi = q;
            }
            if (!best) { const b = await canvasToBlob(c, format, 0.05); if (b.size <= limit) best = { b, w, h }; }
          } else {
            const b = await canvasToBlob(c, format);
            if (b.size <= limit) best = { b, w, h };
          }
          if (!best) { w *= 0.85; h *= 0.85; }
        }
        if (!best) { const c = render(w, h); best = { b: await canvasToBlob(c, format, 0.05), w, h }; }
        blob = best.b; w = best.w; h = best.h;
      } else {
        blob = await canvasToBlob(render(w, h), format, quality / 100);
      }
      if (format === "image/jpeg") blob = await setJpegDpi(blob, dpi);
      if (result) URL.revokeObjectURL(result.url);
      setResult({ url: URL.createObjectURL(blob), size: blob.size, w: Math.round(w), h: Math.round(h) });
    } finally { setBusy(false); }
  };

  const ext = format === "image/png" ? "png" : format === "image/webp" ? "webp" : "jpg";

  return (
    <div className="min-h-screen bg-background text-foreground">
      <header className="border-b border-border">
        <div className="mx-auto flex max-w-7xl items-center justify-between gap-4 px-4 py-4">
          <div className="flex items-center gap-2">
            <div className="grid h-8 w-8 place-items-center rounded-md bg-primary font-mono text-sm font-bold text-primary-foreground">PF</div>
            <h1 className="font-display text-xl font-bold tracking-tight">PixelForge</h1>
          </div>
          {img && (
            <label className="cursor-pointer rounded-md border border-border px-3 py-1.5 text-sm hover:bg-secondary">
              New photo
              <input type="file" accept="image/*" className="hidden" onChange={(e) => e.target.files?.[0] && loadFile(e.target.files[0])} />
            </label>
          )}
        </div>
      </header>

      {!img ? (
        <main className="mx-auto max-w-3xl px-4 py-16 text-center">
          <p className="font-mono text-xs uppercase tracking-[0.3em] text-primary">Private · runs in your browser</p>
          <h2 className="font-display mt-4 text-4xl font-bold leading-tight sm:text-6xl">Crop. Resize. Compress.<br />Perfect every photo.</h2>
          <p className="mt-4 text-muted-foreground">Resize in pixels, inches, cm or mm, set DPI, shrink to an exact KB/MB size, and tune brightness, contrast and saturation.</p>
          <label
            className="mt-10 flex cursor-pointer flex-col items-center gap-3 rounded-2xl border-2 border-dashed border-border bg-card p-12 transition hover:border-primary"
            onDragOver={(e) => e.preventDefault()}
            onDrop={(e) => { e.preventDefault(); const f = e.dataTransfer.files[0]; if (f) loadFile(f); }}
          >
            <span className="text-5xl">⤓</span>
            <span className="text-lg font-semibold">Drop a photo here or tap to choose</span>
            <span className="text-sm text-muted-foreground">JPG, PNG, WebP, GIF…</span>
            <input type="file" accept="image/*" aria-label="Choose photo" className="hidden" onChange={(e) => e.target.files?.[0] && loadFile(e.target.files[0])} />
          </label>
        </main>
      ) : (
        <main className="mx-auto grid max-w-7xl gap-6 px-4 py-6 lg:grid-cols-[minmax(0,1fr)_380px]">
          <section className="min-w-0">
            <div className="checker flex min-h-[300px] items-center justify-center rounded-xl border border-border p-4">
              <div ref={wrapRef} className="relative inline-block max-w-full touch-none select-none overflow-hidden"
                onPointerDown={onDown} onPointerMove={onMove} onPointerUp={onUp}
                style={{ cursor: tab === "crop" ? "crosshair" : "default" }}>
                <canvas ref={previewRef} className="block max-h-[70vh] max-w-full" style={{ filter: filterString(adj) }} />
                {crop && base && (
                  <div className="pointer-events-none absolute border-2 border-primary"
                    style={{ left: `${(crop.x / base.width) * 100}%`, top: `${(crop.y / base.height) * 100}%`, width: `${(crop.w / base.width) * 100}%`, height: `${(crop.h / base.height) * 100}%`, boxShadow: "0 0 0 9999px oklch(0 0 0 / 0.55)" }} />
                )}
              </div>
            </div>
            <div className="mt-3 flex flex-wrap gap-x-6 gap-y-1 font-mono text-xs text-muted-foreground">
              <span>Original: {img.naturalWidth}×{img.naturalHeight}px · {formatBytes(origSize)}</span>
              {area && <span>Selection: {Math.round(area.w)}×{Math.round(area.h)}px</span>}
              <span>Output: {outW}×{outH}px</span>
            </div>
          </section>

          <aside className="rounded-xl border border-border bg-card">
            <div className="grid grid-cols-4 border-b border-border">
              {(["crop", "resize", "adjust", "export"] as const).map((t) => (
                <button key={t} onClick={() => setTab(t)}
                  className={`py-3 text-sm font-medium capitalize ${tab === t ? "border-b-2 border-primary text-primary" : "text-muted-foreground hover:text-foreground"}`}>{t}</button>
              ))}
            </div>
            <div className="space-y-5 p-5">
              {tab === "crop" && (<>
                <p className="text-sm text-muted-foreground">Drag on the photo to select the area to keep.</p>
                <Group label="Aspect ratio">
                  <div className="flex flex-wrap gap-2">
                    {RATIOS.map((r) => <Chip key={r.label} active={ratio === r.r} onClick={() => applyRatio(r.r)}>{r.label}</Chip>)}
                  </div>
                </Group>
                {crop && (
                  <Group label="Crop area (px)">
                    <div className="grid grid-cols-2 gap-2">
                      {(["x", "y", "w", "h"] as const).map((k) => (
                        <Num key={k} label={k.toUpperCase()} value={Math.round(crop[k])} onChange={(v) => setCrop({ ...crop, [k]: Math.max(k === "w" || k === "h" ? 1 : 0, v) })} />
                      ))}
                    </div>
                  </Group>
                )}
                <Group label="Rotate & flip">
                  <div className="flex flex-wrap gap-2">
                    <Chip onClick={() => { setRotation((rotation + 270) % 360); setCrop(null); }}>⟲ Left</Chip>
                    <Chip onClick={() => { setRotation((rotation + 90) % 360); setCrop(null); }}>⟳ Right</Chip>
                    <Chip active={flipH} onClick={() => { setFlipH(!flipH); setCrop(null); }}>⇋ Flip H</Chip>
                    <Chip active={flipV} onClick={() => { setFlipV(!flipV); setCrop(null); }}>⇵ Flip V</Chip>
                  </div>
                </Group>
                <button className="text-sm text-muted-foreground underline" onClick={() => { setCrop(null); setRatio(null); }}>Clear crop</button>
              </>)}

              {tab === "resize" && (<>
                <Group label="Unit">
                  <div className="flex gap-2">{(["px", "in", "cm", "mm"] as const).map((u) => <Chip key={u} active={unit === u} onClick={() => setUnit(u)}>{u}</Chip>)}</div>
                </Group>
                <div className="grid grid-cols-2 gap-2">
                  <Num label={`Width (${unit})`} step={unit === "px" ? 1 : 0.01} value={disp(outW)} onChange={(v) => setWidth(Math.max(1, Math.round(toPx(v, unit, dpi))))} />
                  <Num label={`Height (${unit})`} step={unit === "px" ? 1 : 0.01} value={disp(outH)} onChange={(v) => setHeight(Math.max(1, Math.round(toPx(v, unit, dpi))))} />
                </div>
                <label className="flex items-center gap-2 text-sm"><input type="checkbox" checked={lock} onChange={(e) => setLock(e.target.checked)} className="accent-primary" /> Keep proportions</label>
                <Group label="Resolution (DPI)">
                  <div className="flex flex-wrap items-center gap-2">
                    {[72, 96, 150, 200, 300, 600].map((d) => <Chip key={d} active={dpi === d} onClick={() => setDpi(d)}>{d}</Chip>)}
                    <input type="number" aria-label="Custom DPI" value={dpi} min={1} onChange={(e) => setDpi(Math.max(1, Number(e.target.value) || 1))} className="w-20 rounded-md border border-input bg-background px-2 py-1 text-sm" />
                  </div>
                  <p className="mt-2 font-mono text-xs text-muted-foreground">Print size: {fromPx(outW, "in", dpi).toFixed(2)}×{fromPx(outH, "in", dpi).toFixed(2)} in · {fromPx(outW, "cm", dpi).toFixed(1)}×{fromPx(outH, "cm", dpi).toFixed(1)} cm</p>
                </Group>
                <Group label="Scale">
                  <div className="flex flex-wrap gap-2">
                    {[25, 50, 75, 100, 150, 200].map((s) => <Chip key={s} onClick={() => { if (area) { setOutW(Math.round(area.w * s / 100)); setOutH(Math.round(area.h * s / 100)); } }}>{s}%</Chip>)}
                  </div>
                </Group>
                <Group label="Presets">
                  <div className="flex flex-wrap gap-2">{PRESETS.map((p) => <Chip key={p.label} onClick={() => applyPreset(p)}>{p.label}</Chip>)}</div>
                </Group>
              </>)}

              {tab === "adjust" && (<>
                <Slider label="Brightness" min={0} max={200} unit="%" value={adj.brightness} onChange={(v) => setAdj({ ...adj, brightness: v })} />
                <Slider label="Contrast" min={0} max={200} unit="%" value={adj.contrast} onChange={(v) => setAdj({ ...adj, contrast: v })} />
                <Slider label="Saturation" min={0} max={300} unit="%" value={adj.saturate} onChange={(v) => setAdj({ ...adj, saturate: v })} />
                <Slider label="Hue" min={-180} max={180} unit="°" value={adj.hue} onChange={(v) => setAdj({ ...adj, hue: v })} />
                <Slider label="Blur" min={0} max={20} unit="px" value={adj.blur} onChange={(v) => setAdj({ ...adj, blur: v })} />
                <Slider label="Grayscale" min={0} max={100} unit="%" value={adj.grayscale} onChange={(v) => setAdj({ ...adj, grayscale: v })} />
                <Slider label="Sepia" min={0} max={100} unit="%" value={adj.sepia} onChange={(v) => setAdj({ ...adj, sepia: v })} />
                <Slider label="Invert" min={0} max={100} unit="%" value={adj.invert} onChange={(v) => setAdj({ ...adj, invert: v })} />
                <Group label="Quick filters">
                  <div className="flex flex-wrap gap-2">
                    <Chip onClick={() => setAdj({ ...DEFAULT_ADJ, grayscale: 100, contrast: 120 })}>B&W</Chip>
                    <Chip onClick={() => setAdj({ ...DEFAULT_ADJ, sepia: 70, contrast: 110 })}>Vintage</Chip>
                    <Chip onClick={() => setAdj({ ...DEFAULT_ADJ, saturate: 160, contrast: 115 })}>Vivid</Chip>
                    <Chip onClick={() => setAdj({ ...DEFAULT_ADJ, brightness: 110, saturate: 80, contrast: 90 })}>Fade</Chip>
                    <Chip onClick={() => setAdj(DEFAULT_ADJ)}>Reset</Chip>
                  </div>
                </Group>
              </>)}

              {tab === "export" && (<>
                <Group label="Format">
                  <div className="flex gap-2">
                    {[["image/jpeg", "JPG"], ["image/png", "PNG"], ["image/webp", "WebP"]].map(([v, l]) => <Chip key={v} active={format === v} onClick={() => setFormat(v!)}>{l}</Chip>)}
                  </div>
                </Group>
                <label className="flex items-center gap-2 text-sm"><input type="checkbox" checked={useTarget} onChange={(e) => setUseTarget(e.target.checked)} className="accent-primary" /> Compress to a target file size</label>
                {useTarget ? (
                  <div className="flex gap-2">
                    <input type="number" aria-label="Target size" min={1} value={target} onChange={(e) => setTarget(Math.max(1, Number(e.target.value) || 1))} className="w-full rounded-md border border-input bg-background px-3 py-2" />
                    <div className="flex gap-1">{(["KB", "MB"] as const).map((u) => <Chip key={u} active={targetUnit === u} onClick={() => setTargetUnit(u)}>{u}</Chip>)}</div>
                  </div>
                ) : format !== "image/png" && (
                  <Slider label="Quality" min={5} max={100} unit="%" value={quality} onChange={setQuality} />
                )}
                {useTarget && format === "image/png" && <p className="text-xs text-muted-foreground">PNG can't change quality, so the size is reduced by shrinking dimensions. Use JPG for best results.</p>}
                <button onClick={exportImage} disabled={busy} className="w-full rounded-lg bg-primary py-3 font-semibold text-primary-foreground hover:opacity-90 disabled:opacity-50">
                  {busy ? "Processing…" : "Process photo"}
                </button>
                {result && (
                  <div className="space-y-3 rounded-lg border border-border p-3">
                    <img src={result.url} alt="Processed result" className="checker max-h-48 w-full rounded object-contain" />
                    <p className="font-mono text-xs text-muted-foreground">{result.w}×{result.h}px · {formatBytes(result.size)} · {dpi} DPI</p>
                    <a href={result.url} download={`${fileName}-edited.${ext}`} className="block w-full rounded-lg border border-primary py-2.5 text-center font-semibold text-primary hover:bg-primary hover:text-primary-foreground">Download</a>
                  </div>
                )}
              </>)}
            </div>
          </aside>
        </main>
      )}
    </div>
  );
}

function Group({ label, children }: { label: string; children: React.ReactNode }) {
  return <div><div className="mb-2 font-mono text-xs uppercase tracking-wider text-muted-foreground">{label}</div>{children}</div>;
}
function Chip({ active, onClick, children }: { active?: boolean; onClick: () => void; children: React.ReactNode }) {
  return <button onClick={onClick} className={`rounded-md border px-3 py-1.5 text-sm transition ${active ? "border-primary bg-primary text-primary-foreground" : "border-border hover:border-primary"}`}>{children}</button>;
}
function Num({ label, value, onChange, step = 1 }: { label: string; value: number; onChange: (v: number) => void; step?: number }) {
  return (
    <label className="block text-xs text-muted-foreground">{label}
      <input type="number" step={step} value={value} onChange={(e) => onChange(Number(e.target.value) || 0)} className="mt-1 w-full rounded-md border border-input bg-background px-3 py-2 text-sm text-foreground" />
    </label>
  );
}
function Slider({ label, value, min, max, unit, onChange }: { label: string; value: number; min: number; max: number; unit: string; onChange: (v: number) => void }) {
  return (
    <label className="block">
      <div className="flex justify-between text-sm"><span>{label}</span><span className="font-mono text-muted-foreground">{value}{unit}</span></div>
      <input type="range" min={min} max={max} value={value} onChange={(e) => onChange(Number(e.target.value))} className="mt-1 w-full accent-primary" />
    </label>
  );
}

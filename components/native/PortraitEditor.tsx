"use client";

import { useCallback, useEffect, useRef, useState, type ChangeEvent, type DragEvent } from "react";

import {
  DEFAULT_PORTRAIT_SETTINGS,
  MAX_PHOTO_BYTES,
  exportDimensions,
  renderPortrait,
  type PortraitFormat,
  type PortraitFrame,
  type PortraitSettings,
  type PortraitStyle,
} from "@/lib/portrait-renderer";
import {detectPet, placement, type Selection, type Stroke} from '@/lib/pet-mask';
import type { UiStrings } from "@/lib/ui-strings";
import { track } from "@/lib/shipsite-events";
import { cancelEditorFlash, editorAnchorFor, isEditorHash, revealEditor } from "@/lib/editor-anchor";
import { LOAD_SAMPLE_EVENT, PHOTO_LOADED_EVENT, dispatchEditorEvent } from "@/lib/editor-events";

type EditorState = "idle" | "working" | "success" | "error";

const PREVIEW_WIDTH = 600;

export default function PortraitEditor({
  strings,
  initialStyle,
  initialFrame,
  initialFormat,
}: {
  strings: UiStrings;
  initialStyle?: PortraitStyle;
  initialFrame?: PortraitFrame;
  initialFormat?: PortraitFormat;
}) {
  const [photo, setPhoto] = useState<HTMLImageElement | null>(null);
  const [fileName, setFileName] = useState("");
  // A style page preselects its own style; a page like the memorial guide may
  // also preselect the frame and export format. Without the props the editor
  // keeps the shared default, so the home page and its samples are unchanged.
  const [settings, setSettings] = useState<PortraitSettings>({
    ...DEFAULT_PORTRAIT_SETTINGS,
    ...(initialStyle ? { style: initialStyle } : {}),
    ...(initialFrame ? { frame: initialFrame } : {}),
    ...(initialFormat ? { format: initialFormat } : {}),
  });
  const [state, setState] = useState<EditorState>("idle");
  const [progress, setProgress] = useState(0);
  const [status, setStatus] = useState("");
  const [error, setError] = useState("");
  const [compare, setCompare] = useState(false);
  const [dragging, setDragging] = useState(false);
  const [exporting, setExporting] = useState(false);
  const inputRef = useRef<HTMLInputElement>(null);
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const sampleBusy = useRef(false);

  const [selection, select] = useState<Selection>({base:null,strokes:[]});
  const [finding, setFinding] = useState(false);
  const [brush, setBrush] = useState<'add'|'erase'|null>(null);
  const [size, setSize] = useState(8);
  const stroke = useRef<Stroke|null>(null);
  const detecting = useRef<AbortController|null>(null);
  const loadId = useRef(0);
  const taskSource = useRef<"upload" | "sample" | "edit">("upload");
  const taskStarted = useRef(false);
  // Conversion step 1 (measure the truth): one explicit task_start per task
  // session, tagged with its source so a real upload/drop and a deliberate
  // sample run stay distinguishable. Never fired on page load or on a passive
  // re-render; the manual-tasks tag on the root tells the SiteEvents watcher
  // this tool reports its own task events.
  const startTask = (source: "upload" | "sample" | "edit") => {
    taskSource.current = source;
    if (taskStarted.current) return;
    taskStarted.current = true;
    track("task_start", { source });
  };
  // Only a failure inside a started task session reports task_error; a file
  // rejected before any task began reports only its inline error.
  const failTask = () => {
    if (taskStarted.current) track("task_error", { source: taskSource.current });
  };
  useEffect(()=>()=>detecting.current?.abort(),[]);
  // Every way a visitor can ask for the editor on this page is answered the
  // same way, through the shared helper the header's "Open editor" uses:
  // arriving at /#editor from another page, an in-page "#editor" or
  // "#portrait-workspace" link, and a back/forward move to either hash.
  // A link clicked before hydration only changes the hash, so the mount check
  // below answers it once the editor is mounted.
  useEffect(() => {
    if (typeof window === "undefined") return;
    // The click handler calls preventDefault, so a click it answers never
    // changes the hash and never reaches the mount or hashchange path below.
    const onClick = (event: MouseEvent) => {
      const anchor = editorAnchorFor(event);
      if (!anchor) return;
      // From another route "/#editor" keeps navigating home; only on the home
      // page itself does a link to the editor scroll to the mounted editor.
      if (window.location.pathname !== "/") return;
      event.preventDefault();
      revealEditor();
    };
    const onHashChange = () => {
      if (isEditorHash(window.location.hash)) revealEditor();
    };
    document.addEventListener("click", onClick);
    window.addEventListener("hashchange", onHashChange);
    if (isEditorHash(window.location.hash)) revealEditor();
    return () => {
      document.removeEventListener("click", onClick);
      window.removeEventListener("hashchange", onHashChange);
      cancelEditorFlash();
    };
  }, []);
  function draw(event: React.PointerEvent<HTMLCanvasElement>) {
    if (!brush || !photo || compare || exporting) return;
    const canvas=event.currentTarget;
    const rect=canvas.getBoundingClientRect();
    const {w,h,x,y}=placement(photo,rect.width,rect.height,settings);
    const point={x:(event.clientX-rect.left-x)/w,y:(event.clientY-rect.top-y)/h};
    const start=event.type==='pointerdown';
    if(start){
      canvas.setPointerCapture(event.pointerId);
      stroke.current={keep:brush==='add',radius:size/200*rect.width/w,points:[]};
    }
    if (!stroke.current || !canvas.hasPointerCapture(event.pointerId)) return;
    const updated={...stroke.current,points:[...stroke.current.points,point]};
    stroke.current=updated;
    select(old=>({...old,strokes:[...(start?old.strokes:old.strokes.slice(0,-1)),updated]}));
  }
  const dimensions = exportDimensions(settings.format);
  const caption = `${dimensions.width} × ${dimensions.height} px · PNG`;

  const openPhoto = useCallback((file: File, source: "upload" | "sample") => {
    if(exporting) return;
    const id=++loadId.current;
    detecting.current?.abort(); setFinding(false); setPhoto(null); setFileName(''); setStatus('');setBrush(null);
    select({base:null,strokes:[]});
    if (!/^image\/(jpeg|png|webp)$/i.test(file.type)) {
      failTask();
      setError(strings.fileTypeError);
      setState("error");
      return;
    }
    if (file.size > MAX_PHOTO_BYTES) {
      failTask();
      setError(strings.fileTooLarge);
      setState("error");
      return;
    }
    startTask(source);
    setError("");
    setState("working");
    setProgress(15);
    setStatus(strings.working);
    const url = URL.createObjectURL(file);
    const image = new Image();
    image.onload = () => {
      URL.revokeObjectURL(url);
      if(loadId.current!==id) return;
      setPhoto(image);
      const controller=new AbortController(); detecting.current=controller;
      setFinding(true);
      detectPet(image,controller.signal).then(base=>{
        if(!controller.signal.aborted) select(prev=>({...prev,base}));
      }).catch(()=>{}).finally(()=>{ if(!controller.signal.aborted) setFinding(false); });
      setFileName(file.name);
      setCompare(false);
      setSettings((current) => ({ ...current, name: current.name }));
      setStatus(strings.loadedStatus);
      // The visitor has started a portrait; the page may now show the paid offer.
      dispatchEditorEvent(PHOTO_LOADED_EVENT);
    };
    image.onerror = () => {
      URL.revokeObjectURL(url);
      if(loadId.current!==id) return;
      failTask();
      setError(strings.imageDecode);
      setState("error");
    };
    image.src = url;
  }, [strings,exporting]);

  useEffect(() => {
    if (!photo || !canvasRef.current) return;
    let cancelled = false;
    if(exporting) return;
    const frame = requestAnimationFrame(() => {
      if (cancelled || !canvasRef.current) return;
      try {
        const height = settings.format === "portrait" ? Math.round(PREVIEW_WIDTH * 1.25) : PREVIEW_WIDTH;
        renderPortrait(canvasRef.current, photo, settings, PREVIEW_WIDTH, height, {
          original: compare,
          drawName: true, selection, overlay: !!brush,
        });
        setProgress(100);
        setState("success");
        setStatus(strings.readyStatus);
      } catch {
        setError(strings.canvasError);
        setState("error");
      }
    });
    return () => {
      cancelled = true;
      cancelAnimationFrame(frame);
    };
  }, [photo, settings, compare, strings, selection, brush]);

  const onFile = (event: ChangeEvent<HTMLInputElement>) => {
    const file = event.target.files?.[0];
    if (file) openPhoto(file, "upload");
  };

  const onDrop = (event: DragEvent<HTMLDivElement>) => {
    event.preventDefault();
    setDragging(false);
    const file = event.dataTransfer.files?.[0];
    if (file) openPhoto(file, "upload");
  };

  const loadSample = async () => {
    if (sampleBusy.current) return;
    sampleBusy.current = true;
    try {
      const response = await fetch("/images/sample-dog.jpg");
      if (!response.ok) throw new Error("sample_missing");
      const blob = await response.blob();
      openPhoto(new File([blob], "sample-dog.jpg", { type: "image/jpeg" }), "sample");
    } catch {
      taskSource.current = "sample";
      failTask();
      setError(strings.sampleError);
      setState("error");
    } finally {
      sampleBusy.current = false;
    }
  };

  // A "Try a sample" button elsewhere on the page asks for the same sample
  // through a window event; it runs the very same loading path, errors and
  // status strings as the editor's own button above.
  const loadSampleRef = useRef(loadSample);
  loadSampleRef.current = loadSample;
  useEffect(() => {
    const onLoadSample = () => { void loadSampleRef.current(); };
    window.addEventListener(LOAD_SAMPLE_EVENT, onLoadSample);
    return () => window.removeEventListener(LOAD_SAMPLE_EVENT, onLoadSample);
  }, []);

  const set = <K extends keyof PortraitSettings>(key: K, value: PortraitSettings[K]) =>
    setSettings((current) => ({ ...current, [key]: value }));

  const exportPng = () => {
    if (!photo) {
      inputRef.current?.focus();
      inputRef.current?.scrollIntoView({ block: "center", behavior: "smooth" });
      return;
    }
    if (exporting) return;
    setError(''); setExporting(true);
    setState("working");
    setProgress(10);
    setStatus(strings.exporting);
    requestAnimationFrame(() => {
      requestAnimationFrame(() => {
        try {
          const output = document.createElement("canvas");
          renderPortrait(output, photo, settings, dimensions.width, dimensions.height, { drawName: true, selection });
          setProgress(85);
          output.toBlob((blob) => {
            if (!blob) {
              failTask();
              setExporting(false);
              setError(strings.exportError);
              setState("error");
              return;
            }
            const url = URL.createObjectURL(blob);
            const anchor = document.createElement("a");
            const slug = settings.name.trim().toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "");
            anchor.href = url;
            anchor.download = `${slug || "pet"}-portrait-${dimensions.width}x${dimensions.height}.png`;
            document.body.appendChild(anchor);
            anchor.click();
            track("export", { format: "png", source: taskSource.current });
            anchor.remove();
            setTimeout(() => URL.revokeObjectURL(url), 4000);
            setExporting(false);
            setProgress(100);
            setState("success");
            setStatus(strings.exportedStatus);
            track("task_complete", { source: taskSource.current });
          }, "image/png");
        } catch {
          failTask();
          setExporting(false);
          setError(strings.exportError);
          setState("error");
        }
      });
    });
  };

  const setFocusFromClick = (event: React.MouseEvent<HTMLCanvasElement>) => {
    if(brush || compare) return;
    const rect = event.currentTarget.getBoundingClientRect();
    setSettings((current) => ({
      ...current,
      focusX: Math.round(((event.clientX - rect.left) / rect.width) * 100),
      focusY: Math.round(((event.clientY - rect.top) / rect.height) * 100),
    }));
  };

  const resetAdjustments = () =>
    setSettings((current) => ({
      ...DEFAULT_PORTRAIT_SETTINGS,
      style: current.style,
      format: current.format,
      name: current.name,
      frame: current.frame,
    }));

  const slider = (
    key: "zoom" | "panX" | "panY" | "focusX" | "focusY" | "radius" | "sharp" | "blur" | "tone",
    label: string,
    min: number,
    max: number,
    unit = "%",
  ) => (
    <label className="pet-range" key={key}>
      <span className="ss-label">
        {label}
        <output>{settings[key]}{unit}</output>
      </span>
      <input
        type="range"
        min={min}
        max={max}
        step={1}
        value={settings[key]}
        data-adjust={key}
        onChange={(event) => set(key, Number(event.target.value))}
      />
    </label>
  );

  const settingsChanged = (Object.keys(DEFAULT_PORTRAIT_SETTINGS) as (keyof PortraitSettings)[])
    .some(key => settings[key] !== DEFAULT_PORTRAIT_SETTINGS[key]);
  const working = state === "working";

  return (
    <div
      className="pet-editor"
      id="portrait-workspace"
      tabIndex={-1}
      role="group"
      aria-labelledby="editor-title"
      data-capability="portrait-editor"
    data-operation="tool-spec"
      data-preserve-edit={photo || state !== "idle" || settingsChanged ? "true" : undefined}
      data-state={state}
      data-error={error ? (error===strings.fileTypeError?'invalid_type':error===strings.exportError?'export_failed':'image_error') : undefined}
      data-tool="portrait-editor"
      data-preview-live
      data-shipsite-manual-tasks="true"
    >
      <div className="pet-workbench">
        <div className="pet-input-col">
          <div
            className={`pet-dropzone${dragging ? " ss-is-dragging" : ""}`}
            onDragOver={(event) => {
              event.preventDefault();
              setDragging(true);
            }}
            onDragLeave={() => setDragging(false)}
            onDrop={onDrop}
          >
            <label className="pet-file-label">
              <svg className="pet-upload-icon" viewBox="0 0 24 24" aria-hidden="true">
                <path d="M12 16V4m0 0 4 4m-4-4L8 8" />
                <path d="M4 15v3a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2v-3" />
              </svg>
              <span className="pet-file-copy">
                <strong>{fileName || strings.choosePhoto}</strong>
                <span>{strings.photoHint} · {strings.dropHint}</span>
              </span>
              <span className="pet-choose">{strings.chooseFile}</span>
              <input
                ref={inputRef}
                onClick={(event) => { event.currentTarget.value = ""; }}
                type="file"
                accept="image/jpeg,image/png,image/webp"
                className="pet-file-input"
                data-photo-input
                data-tool-input="photo"
                aria-label={strings.photoLabel}
                onChange={onFile}
              />
            </label>
          </div>{" "}
          {error ? (
            <p className="pet-error" role="alert" data-tool-output>
              {error}
            </p>
          ) : null}
          {" "}<button id="sample" type="button" className="pet-sample pet-text-button" data-use-sample onClick={loadSample}>
            {strings.useSample}
          </button>

          <div className="pet-settings">
            <label className="ss-field">
              <span className="ss-label">{strings.styleLabel}</span>
              <select
                value={settings.style}
                data-tool-input="style"
                data-style-select
                onChange={(event) => set("style", event.target.value as PortraitStyle)}
              >
                <option value="painted">{strings.styles.painted}</option>
                <option value="ink">{strings.styles.ink}</option>
                <option value="pastel">{strings.styles.pastel}</option>
              </select>
            </label>
            <label className="ss-field">
              <span className="ss-label">{strings.formatLabel}</span>
              <select
                value={settings.format}
                data-tool-input="format"
                data-format-select
                onChange={(event) => set("format", event.target.value as PortraitFormat)}
              >
                <option value="square">{strings.formats.square}</option>
                <option value="portrait">{strings.formats.portrait}</option>
              </select>
            </label>
          </div>

          <details className="pet-more" onToggle={e=>{if(!e.currentTarget.open)setBrush(null)}}>
            <summary>{strings.moreOptions}</summary>
            <div className="pet-more-body">
              <div className="pet-settings">
                <label className="ss-field">
                  <span className="ss-label">{strings.nameLabel}</span>
                  <input
                    type="text"
                    maxLength={40}
                    placeholder={strings.namePlaceholder}
                    value={settings.name}
                    data-tool-input="petname"
                    data-pet-name
                    onChange={(event) => set("name", event.target.value)}
                  />
                </label>
                <label className="ss-field">
                  <span className="ss-label">{strings.frameLabel}</span>
                  <select
                    value={settings.frame}
                    data-tool-input="frame"
                    data-frame-select
                    onChange={(event) => set("frame", event.target.value as PortraitFrame)}
                  >
                    <option value="none">{strings.frames.none}</option>
                    <option value="classic">{strings.frames.classic}</option>
                  </select>
                </label>
              </div>
              {photo && <div className="pet-refine">
                <strong>{strings.refine}</strong>
                <p role="status" data-selection={finding?'finding':selection.base?'automatic':'manual'}>{finding?strings.detecting:selection.base?strings.auto:strings.manual}</p>
                <div className="brush-row">{(['add','erase'] as const).map(mode=><button key={mode} type="button" aria-pressed={brush===mode} onClick={()=>{detecting.current?.abort();setFinding(false);setCompare(false);setBrush(mode)}}>{mode==='add'?strings.add:strings.remove}</button>)}
                <button type="button" disabled={!selection.strokes.length} onClick={()=>select(old=>({...old,strokes:old.strokes.slice(0,-1)}))}>{strings.undo}</button></div>
                {brush && <><label className="pet-range"><span className="ss-label">{strings.brush}<output>{size}%</output></span><input type="range" min={1} max={35} value={size} onChange={e=>setSize(+e.target.value)}/></label><p>{strings.brushHint}</p><button type="button" className="pet-reset" onClick={()=>setBrush(null)}>{strings.done}</button></>}
              </div>}
              <p className="pet-group-label">{strings.cropGroup}</p>
              <div className="pet-range-grid">
                {slider("zoom", strings.zoom, 100, 180)}
                {slider("panX", strings.panX, 0, 100)}
                {slider("panY", strings.panY, 0, 100)}
              </div>
              <p className="pet-group-label">{strings.focusGroup}</p>
              <div className="pet-range-grid">
                {slider("focusX", strings.focusX, 0, 100)}
                {slider("focusY", strings.focusY, 0, 100)}
                {slider("radius", strings.radius, 0, 100)}
                {slider("sharp", strings.sharp, 0, 100)}
                {slider("blur", strings.blur, 0, 60)}
                {slider("tone", strings.tone, 40, 140)}
              </div>
              <button type="button" className="pet-reset" data-reset onClick={resetAdjustments}>
                {strings.resetSettings}
              </button>
            </div>
          </details>

          <button
            type="button"
            className="ss-primary pet-export"
            data-jtbd-action="export"
            data-export
            data-download
            data-shipsite-export="png"
            aria-disabled={!photo || exporting}
            aria-busy={exporting}
            onClick={exportPng}
          >
            {exporting ? strings.exporting : photo ? strings.downloadPng : strings.exportNeedPhoto}
          </button>
          <p className="pet-privacy">{strings.privacyNote}</p>
          <p className="pet-status" role="status" aria-live="polite" data-status>
            {working ? status : photo && status!==strings.exportedStatus ? finding ? strings.detecting : selection.base ? strings.auto : strings.manual : status}
          </p>
          {!working && photo && status === strings.exportedStatus ? (
            <p className="pet-feedback">
              {strings.exportFeedback} <a href="/contact/">{strings.exportFeedbackLink}</a>
            </p>
          ) : null}
        </div>

        <div className="pet-stage-col">
          {working ? (
            <div className="pet-working">
              <div
                className="pet-progress"
                role="progressbar"
                aria-valuemin={0}
                aria-valuemax={100}
                aria-valuenow={progress}
                aria-label={strings.working}
              >
                <span style={{ width: `${Math.max(8, progress)}%` }} />
              </div>
            </div>
          ) : null}
          {photo ? (
            <figure className="pet-result" data-tool-output={error?undefined:true} data-preview>
              <div className="pet-mat">
                <canvas
                  ref={canvasRef}
                  className="pet-preview"
                  role="img"
                  aria-label={strings.previewAria}
                  style={{touchAction:brush?'none':'auto',cursor:brush?'crosshair':'pointer'}}
                  onPointerDown={draw} onPointerMove={draw} onLostPointerCapture={()=>stroke.current=null}
                  onClick={setFocusFromClick}
                />
                {settings.name.trim() && !compare ? (
                  <span className="sr-only" data-name-plate>
                    {settings.name.trim()}
                  </span>
                ) : null}
                <span className="pet-preview-label">{compare ? strings.before : strings.after}</span>
              </div>
              <figcaption className="pet-caption" data-output-caption>
                {caption}
                {Math.min(photo.naturalWidth/dimensions.width,photo.naturalHeight/dimensions.height)*100<settings.zoom && <small style={{display:'block'}}>{strings.small}</small>}
              </figcaption>
              <div className="pet-result-actions">
                <button
                  type="button"
                  className="pet-compare"
                  data-compare
                  aria-pressed={compare}
                  onClick={() => {setBrush(null);setCompare(value=>!value)}}
                >
                  {strings.compare}
                </button>
              </div>
            </figure>
          ) : (
            null
          )}
        </div>
      </div>
    </div>
  );
}

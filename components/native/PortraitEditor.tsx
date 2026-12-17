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
import type { UiStrings } from "@/lib/ui-strings";

type EditorState = "idle" | "working" | "success" | "error";

const PREVIEW_WIDTH = 600;

export default function PortraitEditor({ strings }: { strings: UiStrings }) {
  const [photo, setPhoto] = useState<HTMLImageElement | null>(null);
  const [fileName, setFileName] = useState("");
  const [settings, setSettings] = useState<PortraitSettings>({ ...DEFAULT_PORTRAIT_SETTINGS });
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

  const dimensions = exportDimensions(settings.format);
  const caption = `${dimensions.width} × ${dimensions.height} px · PNG`;

  const openPhoto = useCallback((file: File) => {
    if (!/^image\/(jpeg|png|webp)$/i.test(file.type)) {
      setError(strings.fileTypeError);
      setState("error");
      return;
    }
    if (file.size > MAX_PHOTO_BYTES) {
      setError(strings.fileTooLarge);
      setState("error");
      return;
    }
    setError("");
    setState("working");
    setProgress(15);
    setStatus(strings.working);
    const url = URL.createObjectURL(file);
    const image = new Image();
    image.onload = () => {
      URL.revokeObjectURL(url);
      setPhoto(image);
      setFileName(file.name);
      setCompare(false);
      setSettings((current) => ({ ...current, name: current.name }));
      setStatus(strings.loadedStatus);
    };
    image.onerror = () => {
      URL.revokeObjectURL(url);
      setError(strings.imageDecode);
      setState("error");
    };
    image.src = url;
  }, [strings]);

  useEffect(() => {
    if (!photo || !canvasRef.current) return;
    let cancelled = false;
    setState("working");
    setProgress(45);
    const frame = requestAnimationFrame(() => {
      if (cancelled || !canvasRef.current) return;
      try {
        const height = settings.format === "portrait" ? Math.round(PREVIEW_WIDTH * 1.25) : PREVIEW_WIDTH;
        renderPortrait(canvasRef.current, photo, settings, PREVIEW_WIDTH, height, {
          original: compare,
          drawName: false,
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
  }, [photo, settings, compare, strings]);

  const onFile = (event: ChangeEvent<HTMLInputElement>) => {
    const file = event.target.files?.[0];
    if (file) openPhoto(file);
    event.target.value = "";
  };

  const onDrop = (event: DragEvent<HTMLDivElement>) => {
    event.preventDefault();
    setDragging(false);
    const file = event.dataTransfer.files?.[0];
    if (file) openPhoto(file);
  };

  const loadSample = async () => {
    if (sampleBusy.current) return;
    sampleBusy.current = true;
    try {
      const response = await fetch("/images/sample-dog.jpg");
      if (!response.ok) throw new Error("sample_missing");
      const blob = await response.blob();
      openPhoto(new File([blob], "sample-dog.jpg", { type: "image/jpeg" }));
    } catch {
      setError(strings.sampleError);
      setState("error");
    } finally {
      sampleBusy.current = false;
    }
  };

  const set = <K extends keyof PortraitSettings>(key: K, value: PortraitSettings[K]) =>
    setSettings((current) => ({ ...current, [key]: value }));

  const exportPng = () => {
    if (!photo) {
      inputRef.current?.focus();
      inputRef.current?.scrollIntoView({ block: "center", behavior: "smooth" });
      return;
    }
    if (exporting) return;
    setExporting(true);
    setState("working");
    setProgress(10);
    setStatus(strings.exporting);
    requestAnimationFrame(() => {
      requestAnimationFrame(() => {
        try {
          const output = document.createElement("canvas");
          renderPortrait(output, photo, settings, dimensions.width, dimensions.height, { drawName: true });
          setProgress(85);
          output.toBlob((blob) => {
            if (!blob) {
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
            anchor.remove();
            setTimeout(() => URL.revokeObjectURL(url), 4000);
            setExporting(false);
            setProgress(100);
            setState("success");
            setStatus(strings.exportedStatus);
          }, "image/png");
        } catch {
          setExporting(false);
          setError(strings.exportError);
          setState("error");
        }
      });
    });
  };

  const setFocusFromClick = (event: React.MouseEvent<HTMLCanvasElement>) => {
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

  const working = state === "working";

  return (
    <div
      className="pet-editor"
      data-capability="portrait-editor"
    data-operation="tool-spec"
      data-state={state}
      data-tool="portrait-editor"
      data-preview-live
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
                type="file"
                accept="image/jpeg,image/png,image/webp"
                className="pet-file-input"
                data-photo-input
                data-tool-input="photo"
                aria-label={strings.photoLabel}
                onChange={onFile}
              />
            </label>
          </div>
          {error ? (
            <p className="pet-error" role="alert" data-error>
              {error}
            </p>
          ) : null}
          <button id="sample" type="button" className="pet-sample" data-use-sample onClick={loadSample}>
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

          <details className="pet-more">
            <summary>{strings.moreOptions}</summary>
            <div className="pet-more-body">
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
            aria-disabled={!photo || exporting}
            aria-busy={exporting}
            onClick={exportPng}
          >
            {exporting ? strings.exporting : photo ? strings.downloadPng : strings.exportNeedPhoto}
          </button>
          <p className="pet-privacy">{strings.privacyNote}</p>
          <p className="pet-status" role="status" aria-live="polite" data-status>
            {working ? strings.working : status}
          </p>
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
            <figure className="pet-result" data-tool-output data-preview>
              <div className="pet-mat">
                <canvas
                  ref={canvasRef}
                  className="pet-preview"
                  role="img"
                  aria-label={strings.previewAria}
                  onClick={setFocusFromClick}
                />
                {settings.name.trim() && !compare ? (
                  <span className="pet-nameplate" data-name-plate>
                    {settings.name.trim()}
                  </span>
                ) : null}
                <span className="pet-preview-label">{compare ? strings.before : strings.after}</span>
              </div>
              <figcaption className="pet-caption" data-output-caption>
                {caption}
              </figcaption>
              <div className="pet-result-actions">
                <button
                  type="button"
                  className="pet-compare"
                  data-compare
                  aria-pressed={compare}
                  onClick={() => setCompare((value) => !value)}
                >
                  {strings.compare}
                </button>
              </div>
            </figure>
          ) : (
            <p className="pet-idle-note" data-tool-output>
              {strings.idleNote}
            </p>
          )}
        </div>
      </div>
    </div>
  );
}

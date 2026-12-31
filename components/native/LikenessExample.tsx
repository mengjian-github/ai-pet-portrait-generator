"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { revealEditor } from "@/lib/editor-anchor";
import { LOAD_SAMPLE_EVENT, dispatchEditorEvent } from "@/lib/editor-events";

type LikenessExampleProps = {
  src: string;
  alt: string;
  width: number;
  height: number;
  /** Accessible name of the trigger that opens the larger view. */
  enlargeLabel: string;
  /** Label of the close button inside the larger view. */
  closeLabel: string;
  /** Label of the button that loads the built-in sample into the editor. */
  sampleLabel: string;
};

/**
 * The before-and-after example beside the "same dog, same crop" copy.
 *
 * The picture itself is the control: a button that opens the same image
 * larger in a dialog (Esc, the close button and a click outside all close
 * it, focus goes into the dialog and comes back to the picture on close).
 * Under it sits a second button that asks the editor to load its built-in
 * sample through a window event and then takes the visitor to the editor.
 */
export default function LikenessExample({
  src,
  alt,
  width,
  height,
  enlargeLabel,
  closeLabel,
  sampleLabel,
}: LikenessExampleProps) {
  const [open, setOpen] = useState(false);
  const triggerRef = useRef<HTMLButtonElement>(null);
  const closeRef = useRef<HTMLButtonElement>(null);
  const backdropRef = useRef<HTMLDivElement>(null);

  const close = useCallback(() => setOpen(false), []);

  useEffect(() => {
    if (!open) return;
    const previousOverflow = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    closeRef.current?.focus({ preventScroll: true });

    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") {
        event.preventDefault();
        setOpen(false);
        return;
      }
      if (event.key === "Tab") {
        // The dialog holds one control, so focus cannot leave it.
        event.preventDefault();
        closeRef.current?.focus({ preventScroll: true });
      }
    };
    document.addEventListener("keydown", onKeyDown);
    return () => {
      document.removeEventListener("keydown", onKeyDown);
      document.body.style.overflow = previousOverflow;
      triggerRef.current?.focus({ preventScroll: true });
    };
  }, [open]);

  // A click outside the picture or the close button closes the dialog; the
  // same thing is reachable from the keyboard with Esc and the close button.
  useEffect(() => {
    if (!open) return;
    const node = backdropRef.current;
    if (!node) return;
    const onClick = (event: Event) => {
      const target = event.target;
      if (target instanceof Element && target.closest("img, button")) return;
      setOpen(false);
    };
    node.addEventListener("click", onClick);
    return () => node.removeEventListener("click", onClick);
  }, [open]);

  const onTrySample = () => {
    dispatchEditorEvent(LOAD_SAMPLE_EVENT);
    revealEditor();
  };

  return (
    <div className="pet-likeness">
      <button
        type="button"
        ref={triggerRef}
        className="pet-likeness-trigger"
        aria-label={enlargeLabel}
        aria-haspopup="dialog"
        aria-expanded={open}
        onClick={() => setOpen(true)}
      >
        <img loading="lazy" src={src} width={width} height={height} alt={alt} />
      </button>
      <button type="button" className="pet-secondary pet-likeness-sample" onClick={onTrySample}>
        {sampleLabel}
      </button>

      {open && typeof document !== "undefined"
        ? createPortal(
            <div className="pet-lightbox" role="presentation" ref={backdropRef}>
              <div
                className="pet-lightbox-panel"
                role="dialog"
                aria-modal="true"
                aria-label={enlargeLabel}
              >
                <button type="button" ref={closeRef} className="pet-lightbox-close" onClick={close}>
                  {closeLabel}
                </button>
                <img
                  src={src}
                  width={width}
                  height={height}
                  alt={alt}
                  style={{ aspectRatio: `${width} / ${height}` }}
                />
              </div>
            </div>,
            document.body,
          )
        : null}
    </div>
  );
}

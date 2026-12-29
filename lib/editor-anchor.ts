/**
 * One shared answer to "take me to the editor" for every in-page link that
 * points at it: the header's "Open editor", the home page's own
 * "#editor" / "#portrait-workspace" links, an arrival at /#editor from
 * another page and a back/forward move to that hash.
 *
 * The editor's own element id is "portrait-workspace"; copy and the hero
 * section still use the older "#editor" name, so both hashes are accepted.
 */

/** The editor's own element id. */
export const EDITOR_ID = "portrait-workspace";
/** Hashes that name the editor (the older copy name and the element's own). */
export const EDITOR_HASHES = ["#editor", `#${EDITOR_ID}`] as const;
/** How long the ring stays on the editor after a jump. */
export const EDITOR_FLASH_MS = 1400;

let flashTimer: number | undefined;

/** A visitor who asks for reduced motion gets the jump without the animation. */
export function editorScrollBehavior(): ScrollBehavior {
  if (typeof window === "undefined" || typeof window.matchMedia !== "function") return "smooth";
  return window.matchMedia("(prefers-reduced-motion: reduce)").matches ? "auto" : "smooth";
}

/** True when a URL's hash names the editor. */
export function isEditorHash(hash: string): boolean {
  return (EDITOR_HASHES as readonly string[]).includes(hash);
}

/**
 * Scroll the editor into view, move keyboard focus to it and flash it, so a
 * click on a link to the editor is always answered. Returns false when the
 * editor is not on the page, so the caller can let the link navigate.
 */
export function revealEditor(): boolean {
  if (typeof document === "undefined") return false;
  const el = document.getElementById(EDITOR_ID);
  if (!el) return false;
  el.scrollIntoView({ behavior: editorScrollBehavior(), block: "start" });
  el.focus({ preventScroll: true });
  el.classList.add("pet-editor-flash");
  if (flashTimer !== undefined) window.clearTimeout(flashTimer);
  flashTimer = window.setTimeout(() => {
    el.classList.remove("pet-editor-flash");
    flashTimer = undefined;
  }, EDITOR_FLASH_MS);
  return true;
}

/** Drop a pending flash (the editor or the header left the page). */
export function cancelEditorFlash(): void {
  if (typeof window === "undefined" || flashTimer === undefined) return;
  window.clearTimeout(flashTimer);
  flashTimer = undefined;
}

/**
 * The in-page link a click landed on, when it points at the editor on the
 * page the visitor is already on. Links to "/#editor" from another route, and
 * links to another origin, are left alone so they keep navigating.
 */
export function editorAnchorFor(event: MouseEvent): HTMLAnchorElement | null {
  if (event.defaultPrevented || event.button !== 0) return null;
  if (event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return null;
  const target = event.target;
  if (!(target instanceof Element)) return null;
  const anchor = target.closest("a[href]");
  if (!(anchor instanceof HTMLAnchorElement)) return null;
  if (anchor.target && anchor.target !== "_self") return null;
  if (anchor.hasAttribute("download")) return null;
  let url: URL;
  try {
    url = new URL(anchor.href, window.location.href);
  } catch {
    return null;
  }
  if (url.origin !== window.location.origin) return null;
  if (url.pathname !== window.location.pathname || url.search !== window.location.search) return null;
  return isEditorHash(url.hash) ? anchor : null;
}

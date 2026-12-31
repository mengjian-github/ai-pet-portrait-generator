/**
 * Window events that let the rest of the home page talk to the editor
 * without reaching into its state.
 *
 * "pet:load-sample"  — asked by a "Try a sample" button outside the editor;
 *                      the editor runs the same loading path as its own button.
 * "pet:photo-loaded" — announced by the editor once a photo (the visitor's or
 *                      the sample) has been read; the page may then show the
 *                      paid offer to a visitor who has started a portrait.
 */
export const LOAD_SAMPLE_EVENT = "pet:load-sample";
export const PHOTO_LOADED_EVENT = "pet:photo-loaded";

export function dispatchEditorEvent(name: string): void {
  if (typeof window === "undefined") return;
  window.dispatchEvent(new CustomEvent(name));
}

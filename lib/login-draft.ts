import type { PortraitSettings } from './portrait-renderer';
import type { Selection } from './pet-mask';

const slot = 'portrait-return';
type Draft = { photo: Blob | null; settings: PortraitSettings; mask: Blob | null; strokes: Selection['strokes']; until: number };

// The tab keeps only a random handle. Blobs never enter URLs or cookies.
async function transaction(key: string, draft?: Draft): Promise<Draft | undefined> {
  const db = await new Promise<IDBDatabase>((resolve, reject) => {
    const open = indexedDB.open('portrait-return', 1);
    open.onupgradeneeded = () => open.result.createObjectStore('drafts');
    open.onerror = open.onblocked = () => reject(new Error());
    open.onsuccess = () => resolve(open.result);
  });
  try {
    return await new Promise<Draft | undefined>((resolve, reject) => {
      const tx = db.transaction('drafts', 'readwrite');
      const store = tx.objectStore('drafts');
      let result: Draft | undefined;
      const cursor = store.openCursor();
      cursor.onsuccess = () => {
        const row = cursor.result;
        if (!row) return;
        if (row.key === key || row.value.until < Date.now()) {
          if (row.key === key && !draft && row.value.until >= Date.now()) result = row.value;
          if (!draft || row.key !== key) row.delete();
        }
        row.continue();
      };
      if (draft) store.put(draft, key);
      tx.onabort = () => reject(new Error());
      tx.oncomplete = () => resolve(result);
    });
  } finally { db.close(); }
}

export async function saveLoginDraft(photo: HTMLImageElement | null, settings: PortraitSettings, selection: Selection) {
  const key = crypto.randomUUID();
  const mask = selection.base ? await new Promise<Blob>((resolve,reject) => selection.base!.toBlob(b => b ? resolve(b) : reject(new Error()))) : null;
  const original = photo ? await fetch(photo.src).then(r => { if (!r.ok) throw new Error(); return r.blob(); }) : null;
  sessionStorage.setItem(slot, key);
  try { await transaction(key, { photo: original, settings, strokes: selection.strokes, mask, until: Date.now()+15*60*1000 }); }
  catch (e) { sessionStorage.removeItem(slot); throw e; }
}

export async function takeLoginDraft() {
  let key;
  try { key = sessionStorage.getItem(slot); } catch { return; }
  if (!key) return;
  sessionStorage.removeItem(slot);
  const draft = await transaction(key);
  if (!draft) return;
  async function decode(blob: Blob) {
    const image = new Image();
    image.src = URL.createObjectURL(blob);
    await image.decode();
    return image;
  }
  let base: HTMLCanvasElement | null = null;
  if (draft.mask) {
    const mask = await decode(draft.mask);
    base = document.createElement('canvas');
    base.width = mask.naturalWidth;
    base.height = mask.naturalHeight;
    base.getContext('2d')!.drawImage(mask,0,0);
    URL.revokeObjectURL(mask.src);
  }
  return { photo: draft.photo && await decode(draft.photo), settings: draft.settings, selection: { base, strokes: draft.strokes } };
}

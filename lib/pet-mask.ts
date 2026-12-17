import type { PortraitSettings } from './portrait-renderer';

export type Point = { x: number; y: number };
export type Stroke = {points: Point[]; radius: number; keep: boolean};
export type Selection = {base: HTMLCanvasElement | null; strokes: Stroke[]};

// Coordinates in the full, EXIF-oriented source, not the current viewport.
export function placement(photo: HTMLImageElement, width:number,height:number,s:PortraitSettings) {
  const scale = Math.max(width / photo.naturalWidth, height / photo.naturalHeight) * s.zoom / 100;
  const w = photo.naturalWidth*scale, h = photo.naturalHeight*scale;
  return {w,h,x:(width-w)*s.panX/100,y:(height-h)*s.panY/100};
}

export function maskPixels(photo: HTMLImageElement, width:number, height:number,s:PortraitSettings,selection: Selection) {
  const {w,h,x,y} = placement(photo,width,height,s);
  const canvas = document.createElement('canvas');
  canvas.width = width; canvas.height = height;
  const ctx = canvas.getContext('2d')!;
  if (selection.base) ctx.drawImage(selection.base,x,y,w,h);
  ctx.lineCap = ctx.lineJoin = 'round';
  for (const {points,keep,radius} of selection.strokes) {
    ctx.globalCompositeOperation = keep ? 'source-over' : 'destination-out';
    ctx.lineWidth = 2 * radius*w;
    ctx.beginPath();
    for (const p of points) ctx.lineTo(x+p.x*w,y+p.y*h);
    if(points.length === 1) ctx.lineTo(x+points[0].x*w+0.01,y+points[0].y*h);
    ctx.stroke();
  }
  const bytes = ctx.getImageData(0,0,width,height).data;
  canvas.width = canvas.height = 1;
  return bytes;
}

export async function detectPet(image: HTMLImageElement, signal: AbortSignal): Promise<HTMLCanvasElement> {
  const canvas = document.createElement('canvas');
  const factor = Math.min(1, 768/Math.max(image.naturalHeight,image.naturalWidth));
  canvas.width = Math.max(1, Math.round(image.naturalWidth * factor));
  canvas.height = Math.max(1, Math.round(image.naturalHeight * factor));
  canvas.getContext('2d')!.drawImage(image,0,0,canvas.width,canvas.height);
  const bitmap = await createImageBitmap(canvas);
  if (signal.aborted) { bitmap.close(); throw new Error('cancelled'); }
  const worker = new Worker('/pet-selection.js');
  try {
    return await new Promise<HTMLCanvasElement>((resolve,reject) => {
      const timer = setTimeout(() => reject(new Error('timeout')),30000);
      const stop = () => {clearTimeout(timer); reject(new Error('cancelled'));};
      signal.addEventListener('abort',stop,{once:true});
      worker.onerror = () => {clearTimeout(timer); reject(new Error('worker'));};
      worker.onmessage = ({data:{alpha,width,height,error}}) => {
        clearTimeout(timer); signal.removeEventListener('abort',stop);
        if (error || !alpha?.some(Boolean)) { reject(new Error(error || 'no_pet')); return; }
        canvas.width=width; canvas.height=height;
        const ctx=canvas.getContext('2d')!;
        const pixels = ctx.createImageData(width,height);
        for(let i=0;i<alpha.length;i++) pixels.data[i*4+3]=alpha[i];
        ctx.putImageData(pixels,0,0); resolve(canvas);
      };
      worker.postMessage(bitmap,[bitmap]);
    });
  } finally {worker.terminate();}
}

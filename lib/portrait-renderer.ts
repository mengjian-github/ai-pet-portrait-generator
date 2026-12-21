import { maskPixels, type Selection } from './pet-mask';
export type PortraitStyle = "painted" | "ink" | "pastel";
export type PortraitFormat = "square" | "portrait";
export type PortraitFrame = "none" | "gallery-mat" | "warm-walnut";
export type PortraitFocus = "auto-pet" | "full-photo";

export type PortraitSettings = {
  style: PortraitStyle;
  format: PortraitFormat;
  name: string;
  frame: PortraitFrame;
  focus: PortraitFocus;
  zoom: number;
  panX: number;
  panY: number;
  focusX: number;
  focusY: number;
  radius: number;
  sharp: number;
  blur: number;
  tone: number;
};

export const DEFAULT_PORTRAIT_SETTINGS: PortraitSettings = {
  style: "painted",
  format: "square",
  name: "",
  frame: "none",
  focus: "auto-pet",
  zoom: 100,
  panX: 50,
  panY: 50,
  focusX: 50,
  focusY: 45,
  radius: 48,
  sharp: 25,
  blur: 22,
  tone: 100,
};

export const MAX_PHOTO_BYTES = 24 * 1024 * 1024;

export function exportDimensions(format: PortraitFormat): { width: number; height: number } {
  return format === "portrait" ? { width: 2400, height: 3000 } : { width: 2400, height: 2400 };
}

const clamp = (value: number, min = 0, max = 255) => Math.min(max, Math.max(min, value));

function paintCrop(
  context: CanvasRenderingContext2D,
  photo: HTMLImageElement,
  width: number,
  height: number,
  settings: PortraitSettings,
) {
  const zoom = Math.max(100, Math.min(180, settings.zoom)) / 100;
  const base = Math.max(width / photo.naturalWidth, height / photo.naturalHeight);
  const drawWidth = photo.naturalWidth * base * zoom;
  const drawHeight = photo.naturalHeight * base * zoom;
  const x = (width - drawWidth) * (settings.panX / 100);
  const y = (height - drawHeight) * (settings.panY / 100);
  context.fillStyle = "#f6f9f7";
  context.fillRect(0, 0, width, height);
  context.drawImage(photo, x, y, drawWidth, drawHeight);
}

function pixelPass(
  source: Uint8ClampedArray,
  width: number,
  height: number,
  settings: PortraitSettings,
): Uint8ClampedArray {
  const output = new Uint8ClampedArray(source.length);
  const focusX = (settings.focusX / 100) * width;
  const focusY = (settings.focusY / 100) * height;
  const radius = Math.max(width, height) * (0.16 + (settings.radius / 100) * 0.58);
  const sharp = settings.sharp / 100;
  const step = settings.style === "ink" ? 2 : 1;

  for (let y = 0; y < height; y += step) {
    for (let x = 0; x < width; x += step) {
      const index = (y * width + x) * 4;
      const right = (y * width + Math.min(width - 1, x + 1)) * 4;
      const down = (Math.min(height - 1, y + 1) * width + x) * 4;
      const red = source[index];
      const green = source[index + 1];
      const blue = source[index + 2];
      const luminance = red * 0.299 + green * 0.587 + blue * 0.114;
      const edge =
        Math.abs(luminance - (source[right] * 0.299 + source[right + 1] * 0.587 + source[right + 2] * 0.114)) +
        Math.abs(luminance - (source[down] * 0.299 + source[down + 1] * 0.587 + source[down + 2] * 0.114));
      const distance = Math.hypot(x - focusX, y - focusY) / radius;
      const preserve = settings.focus === "full-photo" ? 1 : Math.max(0, Math.min(1, 1.2 - distance));
      let nextRed = red;
      let nextGreen = green;
      let nextBlue = blue;

      if (settings.style === "painted") {
        const levels = 8;
        const posterize = (channel: number) => Math.round(channel / (255 / (levels - 1))) * (255 / (levels - 1));
        const strength = 0.58 * (1 - preserve * 0.72);
        nextRed = red * (1 - strength) + posterize(red) * strength;
        nextGreen = green * (1 - strength) + posterize(green) * strength;
        nextBlue = blue * (1 - strength) + posterize(blue) * strength;
        const warmth = 5 * (1 - preserve * 0.6);
        nextRed += warmth;
        nextBlue -= warmth * 0.55;
      } else if (settings.style === "ink") {
        const inkLine = Math.max(0, 1 - edge / 62);
        const paper = 247;
        const tone = luminance * 0.82 + 34;
        const strength = 0.78 * (1 - preserve * 0.78);
        const washedRed = red * 0.34 + tone * 0.66;
        const washedGreen = green * 0.34 + tone * 0.66;
        const washedBlue = blue * 0.34 + tone * 0.66;
        nextRed = (red * (1 - strength) + washedRed * strength) * inkLine + paper * (1 - inkLine) * strength;
        nextGreen = (green * (1 - strength) + washedGreen * strength) * inkLine + paper * (1 - inkLine) * strength;
        nextBlue = (blue * (1 - strength) + washedBlue * strength) * inkLine + paper * (1 - inkLine) * strength;
      } else {
        const levels = 12;
        const posterize = (channel: number) => Math.round(channel / (255 / (levels - 1))) * (255 / (levels - 1));
        const strength = 0.46 * (1 - preserve * 0.7);
        nextRed = red * (1 - strength) + (posterize(red) * 0.72 + 255 * 0.28) * strength;
        nextGreen = green * (1 - strength) + (posterize(green) * 0.72 + 248 * 0.28) * strength;
        nextBlue = blue * (1 - strength) + (posterize(blue) * 0.72 + 236 * 0.28) * strength;
      }

      if (sharp > 0 && edge > 9) {
        const boost = 1 + sharp * 0.32 * (0.45 + preserve * 0.55);
        nextRed = luminance + (nextRed - luminance) * boost;
        nextGreen = luminance + (nextGreen - luminance) * boost;
        nextBlue = luminance + (nextBlue - luminance) * boost;
      }

      for (let blockY = 0; blockY < step && y + blockY < height; blockY += 1) {
        for (let blockX = 0; blockX < step && x + blockX < width; blockX += 1) {
          const target = ((y + blockY) * width + x + blockX) * 4;
          output[target] = clamp(nextRed);
          output[target + 1] = clamp(nextGreen);
          output[target + 2] = clamp(nextBlue);
          output[target + 3] = source[target + 3];
        }
      }
    }
  }
  return output;
}

/**
 * The portrait itself: the visitor's crop, a finish that keeps the face sharp
 * while the background softens, and an optional classic frame. `original`
 * renders the untouched photo in the same crop (the Compare state);
 * `drawName` bakes the name plate into exported pixels (the live preview
 * shows the plate as DOM instead).
 */
export function renderPortrait(
  output: HTMLCanvasElement,
  photo: HTMLImageElement,
  settings: PortraitSettings,
  width: number,
  height: number,
  options: { original?: boolean; drawName?: boolean; selection?: Selection; overlay?: boolean } = {},
): void {
  const { original = false, drawName = true } = options;
  output.width = width;
  output.height = height;
  const context = output.getContext("2d", { willReadFrequently: true });
  if (!context) throw new Error("canvas_unavailable");
  context.imageSmoothingEnabled = true;
  context.imageSmoothingQuality = "high";
  paintCrop(context, photo, width, height, settings);
  if (original) return;

  const selected = options.selection && (options.selection.base || options.selection.strokes.length)
    ? maskPixels(photo,width,height,settings,options.selection) : null;
  const pixels = context.getImageData(0, 0, width, height);
  pixels.data.set(pixelPass(pixels.data, width, height, settings));
  context.putImageData(pixels, 0, 0);

  if (settings.focus === "auto-pet" && (settings.blur > 0 || settings.tone !== 100)) {
    const background = document.createElement("canvas");
    background.width = width;
    background.height = height;
    const backgroundContext = background.getContext("2d");
    if (backgroundContext) {
      backgroundContext.filter = `blur(${Math.max(0, settings.blur * (width / 1800))}px)`;
      backgroundContext.drawImage(output, 0, 0);
      backgroundContext.filter = "none";
      backgroundContext.globalCompositeOperation = "source-atop";
      const tone = settings.tone / 100;
      backgroundContext.fillStyle = tone >= 1
        ? `rgba(245,239,226,${Math.min(0.32, (tone - 1) * 0.4)})`
        : `rgba(8,43,33,${Math.min(0.34, (1 - tone) * 0.42)})`;
      backgroundContext.fillRect(0, 0, width, height);
      const mask = document.createElement("canvas");
      mask.width = width;
      mask.height = height;
      const maskContext = mask.getContext("2d");
      if (maskContext) {
        if (selected) {
          const image = maskContext.createImageData(width,height);
          image.data.set(selected);
          maskContext.putImageData(image,0,0);
        } else {
        const focusX = (settings.focusX / 100) * width;
        const focusY = (settings.focusY / 100) * height;
        const radius = Math.max(width, height) * (0.16 + (settings.radius / 100) * 0.58);
        const gradient = maskContext.createRadialGradient(focusX, focusY, radius * 0.34, focusX, focusY, radius);
        gradient.addColorStop(0, "rgba(0,0,0,1)");
        gradient.addColorStop(0.64, "rgba(0,0,0,.9)");
        gradient.addColorStop(1, "rgba(0,0,0,0)");
        maskContext.fillStyle = gradient;
        maskContext.fillRect(0, 0, width, height);
        }
        backgroundContext.globalCompositeOperation = "destination-out";
        if(selected && 'filter' in backgroundContext) backgroundContext.filter = `blur(${width/240}px)`;
        backgroundContext.drawImage(mask, 0, 0);
        context.drawImage(background, 0, 0);
      }
    }
  }

  if (options.overlay && selected) {
    const tint = context.getImageData(0,0,width,height);
    for(let i=0;i<selected.length;i+=4){
      const a=selected[i+3]/570;
      tint.data[i]*=1-a;
      tint.data[i+1]=tint.data[i+1]*(1-a)+215*a;
      tint.data[i+2]=tint.data[i+2]*(1-a)+174*a;
    }
    context.putImageData(tint,0,0);
  }
  const unit = Math.min(width, height);
  const frameInset = frameWidth(settings.frame, unit);
  if (settings.frame !== "none") {
    context.save();
    if (settings.frame === "gallery-mat") {
      context.strokeStyle = "#f7f6f1";
      context.lineWidth = frameInset * 2;
      context.strokeRect(0, 0, width, height);
      context.strokeStyle = "#cfcbbf";
      context.lineWidth = Math.max(2, unit * 0.0022);
      context.strokeRect(frameInset, frameInset, width - frameInset * 2, height - frameInset * 2);
    } else {
      const liner = unit * 0.01;
      context.strokeStyle = "#5b3a24";
      context.lineWidth = frameInset * 2;
      context.strokeRect(0, 0, width, height);
      context.strokeStyle = "#7a5234";
      context.lineWidth = Math.max(2, unit * 0.004);
      context.strokeRect(frameInset * 0.34, frameInset * 0.34, width - frameInset * 0.68, height - frameInset * 0.68);
      context.strokeStyle = "#3e2616";
      context.lineWidth = Math.max(3, unit * 0.006);
      context.strokeRect(0, 0, width, height);
      context.fillStyle = "#f1ece0";
      context.fillRect(frameInset - liner, frameInset - liner, width - (frameInset - liner) * 2, height - (frameInset - liner) * 2);
    }
    context.restore();
  }

  const name = settings.name.trim().slice(0, 40);
  if (name && drawName) {
    const fontSize = Math.max(16, Math.round(width * 0.036));
    context.save();
    context.font = `700 ${fontSize}px Georgia, "Times New Roman", serif`;
    context.textAlign = "center";
    context.textBaseline = "middle";
    const textWidth = context.measureText(name.toUpperCase()).width;
    const plateWidth = Math.min(width - frameInset * 2 - 24, textWidth + fontSize * 2.2);
    const plateHeight = fontSize * 1.9;
    const plateX = (width - plateWidth) / 2;
    const plateY = height - frameInset - plateHeight - Math.max(14, height * 0.025);
    context.fillStyle = "#f7f6f1";
    context.fillRect(plateX, plateY, plateWidth, plateHeight);
    context.strokeStyle = "#cfcbbf";
    context.lineWidth = Math.max(1.5, width * 0.0012);
    context.strokeRect(plateX, plateY, plateWidth, plateHeight);
    context.fillStyle = "#1a2b22";
    context.fillText(name.toUpperCase(), width / 2, plateY + plateHeight / 2 + fontSize * 0.04, plateWidth - fontSize);
    context.restore();
  }
}

function frameWidth(frame: PortraitFrame, unit: number): number {
  if (frame === "gallery-mat") return unit * 0.07;
  if (frame === "warm-walnut") return unit * 0.06;
  return 0;
}

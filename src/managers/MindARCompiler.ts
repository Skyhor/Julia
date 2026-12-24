/**
 * Local in-browser MindAR target compiler using the vendored official
 * `mind-ar@1.2.5` pure-browser ES module (`/vendor/mindar/mindar-image.prod.js`).
 *
 * Zero cloud APIs or native dependencies required.
 */

export interface MindARCompilerInstance {
  compileImageTargets(
    images: HTMLImageElement[],
    progressCallback: (progress: number) => void,
  ): Promise<unknown[]>;
  exportData(): Uint8Array;
}

export interface MindARModuleExports {
  Compiler: new () => MindARCompilerInstance;
  Controller: new (options: MindARControllerOptions) => MindARControllerInstance;
}

export interface MindARControllerOptions {
  inputWidth: number;
  inputHeight: number;
  maxTrack?: number;
  filterMinCF?: number;
  filterBeta?: number;
  warmupTolerance?: number;
  missTolerance?: number;
  debugMode?: boolean;
  onUpdate?: (data: {
    type: string;
    targetIndex?: number;
    worldMatrix?: number[] | null;
  }) => void;
}

export interface MindARControllerInstance {
  inputWidth: number;
  inputHeight: number;
  addImageTargets(fileURL: string): Promise<{ dimensions: Array<[number, number]> }>;
  addImageTargetsFromBuffer?(buffer: ArrayBuffer): { dimensions: Array<[number, number]> };
  getProjectionMatrix(): number[];
  dummyRun(input: HTMLVideoElement): Promise<void>;
  processVideo(input: HTMLVideoElement): void;
  stopProcessVideo(): void;
  dispose(): void;
}

declare global {
  interface Window {
    MINDAR?: {
      IMAGE?: MindARModuleExports;
    };
  }
}

let cachedModulePromise: Promise<MindARModuleExports> | null = null;

/**
 * Loads the vendored MindAR browser ES module via a native `<script type="module">`
 * tag so Vite serves it straight from `/public` without applying transform imports.
 */
export function loadMindARModule(): Promise<MindARModuleExports> {
  if (typeof window === 'undefined') {
    return Promise.reject(new Error('MindAR can only be loaded in a browser environment.'));
  }

  const existing = window.MINDAR?.IMAGE;
  if (existing?.Controller && existing?.Compiler) {
    return Promise.resolve(existing);
  }

  if (!cachedModulePromise) {
    cachedModulePromise = new Promise<MindARModuleExports>((resolve, reject) => {
      const moduleUrl = `${import.meta.env.BASE_URL}vendor/mindar/mindar-image.prod.js`;

      const handleReady = () => {
        const loaded = window.MINDAR?.IMAGE;
        if (loaded?.Controller && loaded?.Compiler) {
          resolve(loaded);
        } else {
          cachedModulePromise = null;
          reject(new Error('MindAR module loaded, but Controller/Compiler exports were missing.'));
        }
      };

      const handleError = () => {
        cachedModulePromise = null;
        reject(new Error(`Failed to load local MindAR script from ${moduleUrl}.`));
      };

      const existingScript = document.querySelector<HTMLScriptElement>(
        'script[data-mindar-image="true"]',
      );
      if (existingScript) {
        if (existingScript.dataset.loaded === 'true') {
          handleReady();
          return;
        }
        existingScript.addEventListener('load', handleReady, { once: true });
        existingScript.addEventListener('error', handleError, { once: true });
        return;
      }

      const script = document.createElement('script');
      script.type = 'module';
      script.src = moduleUrl;
      script.async = true;
      script.dataset.mindarImage = 'true';

      script.addEventListener(
        'load',
        () => {
          script.dataset.loaded = 'true';
          handleReady();
        },
        { once: true },
      );
      script.addEventListener('error', handleError, { once: true });

      document.head.appendChild(script);
    });
  }

  return cachedModulePromise;
}

export function loadImageElement(src: string): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.crossOrigin = 'anonymous';
    img.onload = () => resolve(img);
    img.onerror = () => reject(new Error(`Unable to decode image: ${src}`));
    img.src = src;
  });
}

export function readVideoMetadata(file: Blob): Promise<{
  width: number;
  height: number;
  duration: number;
  aspectRatio: number;
}> {
  return new Promise((resolve, reject) => {
    const url = URL.createObjectURL(file);
    const video = document.createElement('video');
    video.preload = 'metadata';
    video.muted = true;
    video.playsInline = true;

    const cleanup = () => {
      video.removeAttribute('src');
      video.load();
      URL.revokeObjectURL(url);
    };

    video.onloadedmetadata = () => {
      const width = video.videoWidth;
      const height = video.videoHeight;
      const duration = Number.isFinite(video.duration) ? video.duration : 0;
      cleanup();
      if (!width || !height) {
        reject(new Error('Could not read video dimensions. Ensure the file is a valid MP4.'));
        return;
      }
      resolve({ width, height, duration, aspectRatio: width / height });
    };

    video.onerror = () => {
      cleanup();
      reject(new Error('Unsupported or corrupted MP4 video file.'));
    };

    video.src = url;
  });
}

/**
 * Compiles one or more portrait reference image URLs into a real binary
 * MindAR v2 `.mind` target bundle right inside the browser.
 */
export async function compileMindTargetsFromUrls(
  imageUrls: string[],
  onProgress?: (percent: number) => void,
): Promise<{
  buffer: ArrayBuffer;
  dimensions: Array<{ width: number; height: number }>;
}> {
  if (!imageUrls.length) {
    throw new Error('At least one portrait reference image is required to compile targets.');
  }

  const images = await Promise.all(imageUrls.map((url) => loadImageElement(url)));
  const dimensions = images.map((img) => ({ width: img.naturalWidth, height: img.naturalHeight }));

  const { Compiler } = await loadMindARModule();
  const compiler = new Compiler();

  await compiler.compileImageTargets(images, (progress) => {
    onProgress?.(Math.min(100, Math.max(0, progress)));
  });

  const exported = compiler.exportData();
  const copy = new Uint8Array(exported.byteLength);
  copy.set(exported);

  return {
    buffer: copy.buffer,
    dimensions,
  };
}

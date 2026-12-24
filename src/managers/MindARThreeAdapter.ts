import * as THREE from 'three';
import { DEFAULT_MIND_FILE_URL, type PortraitConfig } from '../config/PortraitConfig';
import type { ARDiagnostics, ARSceneBridge, MindARAdapter } from '../types/ar';
import type { AnimationManager } from './AnimationManager';
import {
  loadMindARModule,
  type MindARControllerInstance,
} from './MindARCompiler';

interface TargetAnchorEntry {
  portrait: PortraitConfig;
  targetIndex: number;
  group: THREE.Group;
  plane: THREE.Mesh<THREE.PlaneGeometry, THREE.MeshBasicMaterial>;
  texture: THREE.VideoTexture;
  postMatrix: THREE.Matrix4;
  markerAspectRatio: number;
  visible: boolean;
  onMetadata: () => void;
}

const INVISIBLE_MATRIX = new THREE.Matrix4().set(
  0, 0, 0, 0,
  0, 0, 0, 0,
  0, 0, 0, 0,
  0, 0, 0, 1,
);

/**
 * CRITICAL MindAR requirement:
 * MindAR's internal `InputLoader.loadInput(video)` draws the camera frame using
 * `ctx.drawImage(video, 0, 0, video.width, video.height)` rather than
 * `video.videoWidth`/`video.videoHeight`. Without explicit `width` and `height`
 * HTML attributes matching the decoded stream dimensions, MindAR receives a
 * 0x0 empty black canvas on every frame and never detects any target.
 */
function syncVideoElementSizeAttributes(video: HTMLVideoElement): { width: number; height: number } {
  const width = video.videoWidth;
  const height = video.videoHeight;
  if (width > 0 && height > 0) {
    video.setAttribute('width', String(width));
    video.setAttribute('height', String(height));
  }
  return { width: video.width, height: video.height };
}

function validateMindBinary(
  buffer: ArrayBuffer,
  sourceUrl: string,
  meta?: { status?: number; contentType?: string },
): { ok: true } | { ok: false; isHtml: boolean; message: string } {
  const statusInfo = meta?.status ? ` (HTTP ${meta.status}` : '';
  const typeInfo = meta?.contentType ? `${statusInfo ? ', ' : ' ('}Content-Type: ${meta.contentType}` : '';
  const metaSuffix = statusInfo || typeInfo ? `${statusInfo}${typeInfo})` : '';

  if (!buffer.byteLength) {
    return {
      ok: false,
      isHtml: false,
      message: `Target file ${sourceUrl} is empty (0 bytes)${metaSuffix}.`,
    };
  }

  const head = new Uint8Array(buffer.slice(0, 96));
  const contentType = (meta?.contentType || '').toLowerCase();

  // Trim leading ASCII whitespace when sniffing for HTML fallbacks (SPA index.html).
  let firstNonWs = 0;
  while (
    firstNonWs < head.length &&
    (head[firstNonWs] === 0x20 ||
      head[firstNonWs] === 0x0a ||
      head[firstNonWs] === 0x0d ||
      head[firstNonWs] === 0x09)
  ) {
    firstNonWs += 1;
  }

  const headAscii = Array.from(head, (byte) =>
    byte >= 0x20 && byte <= 0x7e ? String.fromCharCode(byte) : '.',
  )
    .join('')
    .toLowerCase();

  const looksLikeHtml =
    contentType.includes('text/html') ||
    head[firstNonWs] === 0x3c ||
    headAscii.includes('<!doctype') ||
    headAscii.includes('<html');

  if (looksLikeHtml) {
    return {
      ok: false,
      isHtml: true,
      message: `Target file ${sourceUrl} returned HTML instead of a MindAR binary${metaSuffix}.`,
    };
  }

  // MindAR v2 `.mind` files are msgpack maps: { v: 2, dataList: [...] }.
  const firstByte = head[0];
  const isMsgpackMap =
    (firstByte >= 0x80 && firstByte <= 0x8f) || firstByte === 0xde || firstByte === 0xdf;
  const hasDataListKey = headAscii.includes('datalist');

  if (!isMsgpackMap || !hasDataListKey) {
    return {
      ok: false,
      isHtml: false,
      message: `Target file ${sourceUrl} is not a valid MindAR v2 binary${metaSuffix}.`,
    };
  }

  return { ok: true };
}

/**
 * Applies aspect-preserving `cover` UV mapping to a `THREE.VideoTexture` so
 * the video fills the exact portrait plane boundaries without stretching or
 * bleeding outside the recognized painting.
 */
export function applyVideoCoverMapping(
  texture: THREE.VideoTexture,
  targetAspectRatio: number,
  videoWidth: number,
  videoHeight: number,
  verticalAnchor = 0.5,
): void {
  if (!videoWidth || !videoHeight || targetAspectRatio <= 0) return;

  const videoAspect = videoWidth / videoHeight;
  let repeatX = 1;
  let repeatY = 1;
  let offsetX = 0;
  let offsetY = 0;

  if (targetAspectRatio > videoAspect) {
    repeatY = videoAspect / targetAspectRatio;
    offsetY = (1 - repeatY) * verticalAnchor;
  } else if (videoAspect > targetAspectRatio) {
    repeatX = targetAspectRatio / videoAspect;
    offsetX = (1 - repeatX) * 0.5;
  }

  texture.wrapS = THREE.ClampToEdgeWrapping;
  texture.wrapT = THREE.ClampToEdgeWrapping;
  texture.repeat.set(repeatX, repeatY);
  texture.offset.set(offsetX, offsetY);
  texture.needsUpdate = true;
}

/**
 * Production MindAR + Three.js adapter powered by the vendored official
 * `mind-ar@1.2.5` browser engine and `three@0.188.0`.
 */
export class MindARThreeAdapter implements MindARAdapter {
  readonly id = 'mindar-three-local';

  private readonly animationManager: AnimationManager;
  private getPortraits: () => PortraitConfig[];

  private container: HTMLElement | null = null;
  private videoElement: HTMLVideoElement | null = null;
  private controller: MindARControllerInstance | null = null;
  private renderer: THREE.WebGLRenderer | null = null;
  private scene: THREE.Scene | null = null;
  private camera: THREE.PerspectiveCamera | null = null;
  private anchors = new Map<number, TargetAnchorEntry>();
  private rafId: number | null = null;
  private isRunning = false;
  private onDiagnostics: ((update: Partial<ARDiagnostics>) => void) | null = null;
  private detectionCount = 0;
  private lostCount = 0;
  private tempTargetBlobUrl: string | null = null;

  private readonly _tempMatrix = new THREE.Matrix4();

  constructor(options: {
    animationManager: AnimationManager;
    getPortraits: () => PortraitConfig[];
  }) {
    this.animationManager = options.animationManager;
    this.getPortraits = options.getPortraits;
  }

  async initialize(options: {
    container: HTMLElement;
    videoElement: HTMLVideoElement;
    mindFileUrl: string;
    targets: Array<{
      portraitId: string;
      targetIndex: number;
      aspectRatio: number;
      physicalWidthMeters: number;
    }>;
    filterMinCF: number;
    filterBeta: number;
    warmupTolerance: number;
    missTolerance: number;
    onTargetFound: (targetIndex: number, anchorGroup: THREE.Group) => void;
    onTargetLost: (targetIndex: number) => void;
    onDiagnostics?: (update: Partial<ARDiagnostics>) => void;
    onSceneReady?: (bridge: ARSceneBridge) => void;
  }): Promise<void> {
    this.dispose();

    const { container, videoElement } = options;
    this.onDiagnostics = options.onDiagnostics ?? null;
    this.detectionCount = 0;
    this.lostCount = 0;

    const emitDiag = (update: Partial<ARDiagnostics>) => {
      this.onDiagnostics?.(update);
    };

    emitDiag({
      mindarStatus: 'waiting-video-metadata',
      targetFileStatus: 'idle',
      targetFileUrl: options.mindFileUrl,
      targetFileBytes: null,
      configuredTargets: options.targets.length,
      loadedTargets: 0,
      targetDimensions: [],
      targetDetected: false,
      detectedTargetIndex: null,
      detectionCount: 0,
      lostCount: 0,
      lastError: null,
    });

    if (!videoElement.videoWidth || !videoElement.videoHeight) {
      await new Promise<void>((resolve) => {
        const onReady = () => {
          videoElement.removeEventListener('loadedmetadata', onReady);
          resolve();
        };
        videoElement.addEventListener('loadedmetadata', onReady, { once: true });
      });
    }

    // Ensure HTML width/height attributes match stream dimensions for MindAR InputLoader.
    const attrSize = syncVideoElementSizeAttributes(videoElement);
    emitDiag({ videoAttrSize: attrSize });
    console.info('[EnchantedPortraits:AR] Video attributes synced for MindAR:', {
      videoWidth: videoElement.videoWidth,
      videoHeight: videoElement.videoHeight,
      attrWidth: attrSize.width,
      attrHeight: attrSize.height,
      readyState: videoElement.readyState,
    });

    this.container = container;
    this.videoElement = videoElement;

    const scene = new THREE.Scene();
    const camera = new THREE.PerspectiveCamera(45, 1, 10, 100000);
    const renderer = new THREE.WebGLRenderer({
      antialias: true,
      alpha: true,
      powerPreference: 'high-performance',
    });
    renderer.outputColorSpace = THREE.SRGBColorSpace;
    renderer.setClearColor(0x000000, 0);
    renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));

    const canvas = renderer.domElement;
    canvas.style.position = 'absolute';
    canvas.style.inset = '0';
    canvas.style.width = '100%';
    canvas.style.height = '100%';
    canvas.style.pointerEvents = 'none';
    container.innerHTML = '';
    container.appendChild(canvas);

    this.scene = scene;
    this.camera = camera;
    this.renderer = renderer;

    try {
      emitDiag({ mindarStatus: 'loading-module' });
      const { Controller } = await loadMindARModule();
      console.info('[EnchantedPortraits:AR] MindAR module loaded.');

      emitDiag({ mindarStatus: 'initializing-controller' });
      const controller = new Controller({
        inputWidth: videoElement.videoWidth,
        inputHeight: videoElement.videoHeight,
        maxTrack: 1,
        filterMinCF: options.filterMinCF,
        filterBeta: options.filterBeta,
        warmupTolerance: options.warmupTolerance,
        missTolerance: options.missTolerance,
        onUpdate: (data) => {
          if (data.type !== 'updateMatrix' || typeof data.targetIndex !== 'number') {
            return;
          }
          const entry = this.anchors.get(data.targetIndex);
          if (!entry) return;

          const worldMatrix = data.worldMatrix ?? null;
          if (worldMatrix !== null) {
            this._tempMatrix.fromArray(worldMatrix);
            this._tempMatrix.multiply(entry.postMatrix);
            entry.group.matrix.copy(this._tempMatrix);
            entry.group.visible = true;

            if (!entry.visible) {
              entry.visible = true;
              this.detectionCount += 1;
              console.info('[EnchantedPortraits:AR] Target found:', {
                targetIndex: data.targetIndex,
                portraitId: entry.portrait.id,
                detectionCount: this.detectionCount,
              });
              emitDiag({
                targetDetected: true,
                detectedTargetIndex: data.targetIndex,
                detectionCount: this.detectionCount,
              });
              options.onTargetFound(data.targetIndex, entry.group);
            }
          } else {
            entry.group.matrix.copy(INVISIBLE_MATRIX);
            entry.group.visible = false;

            if (entry.visible) {
              entry.visible = false;
              this.lostCount += 1;
              console.info('[EnchantedPortraits:AR] Target lost:', {
                targetIndex: data.targetIndex,
                portraitId: entry.portrait.id,
                lostCount: this.lostCount,
              });
              emitDiag({
                targetDetected: false,
                detectedTargetIndex: null,
                lostCount: this.lostCount,
              });
              options.onTargetLost(data.targetIndex);
            }
          }
        },
      });

      this.controller = controller;

      // Verify the `.mind` target file resolves cleanly before handing it to MindAR.
      emitDiag({
        mindarStatus: 'fetching-targets',
        targetFileStatus: 'loading',
        targetFileUrl: options.mindFileUrl,
      });

      let targetBuffer: ArrayBuffer | null = null;
      let resolvedTargetSource = options.mindFileUrl;
      let primaryFailureMessage: string | null = null;
      let primaryFailureWasHtml = false;

      try {
        const response = await fetch(options.mindFileUrl, { cache: 'no-cache' });
        const contentType = response.headers.get('content-type') || '';

        if (!response.ok) {
          primaryFailureMessage = `Target file fetch failed (HTTP ${response.status} ${response.statusText}) for ${options.mindFileUrl}`;
        } else {
          const fetchedBuffer = await response.arrayBuffer();
          const validation = validateMindBinary(fetchedBuffer, options.mindFileUrl, {
            status: response.status,
            contentType: contentType || '(empty)',
          });
          if (validation.ok) {
            targetBuffer = fetchedBuffer;
            console.info('[EnchantedPortraits:AR] Target file fetched over HTTP:', {
              url: options.mindFileUrl,
              status: response.status,
              contentType: contentType || '(empty)',
              bytes: fetchedBuffer.byteLength,
            });
          } else {
            primaryFailureMessage = validation.message;
            primaryFailureWasHtml = validation.isHtml;
          }
        }
      } catch (fetchErr) {
        const detail = fetchErr instanceof Error ? fetchErr.message : String(fetchErr);
        primaryFailureMessage = `Network error fetching ${options.mindFileUrl}: ${detail}`;
      }

      // Some hosting proxies (including preview/shared SPA routers) rewrite unknown
      // `.mind` extensions to index.html. For the built-in default target, recover by
      // loading the exact unmodified public/targets/portraits.mind binary from the
      // lazy Vite ES module chunk (served with Content-Type: text/javascript).
      const isDefaultBuiltInTarget = options.mindFileUrl === DEFAULT_MIND_FILE_URL;
      if (!targetBuffer && isDefaultBuiltInTarget) {
        console.warn(
          '[EnchantedPortraits:AR] Direct fetch failed; loading exact bundled binary from public/targets/portraits.mind:',
          { reason: primaryFailureMessage, wasHtml: primaryFailureWasHtml },
        );
        const bundledModule = await import('virtual:portraits-mind');
        const bundledBuffer = bundledModule.loadBundledMindBuffer();
        const bundledValidation = validateMindBinary(
          bundledBuffer,
          `bundled:${bundledModule.MIND_TARGET_SOURCE}`,
        );
        if (!bundledValidation.ok) {
          emitDiag({
            mindarStatus: 'error',
            targetFileStatus: 'error',
            lastError: bundledValidation.message,
          });
          throw new Error(bundledValidation.message);
        }
        targetBuffer = bundledBuffer;
        resolvedTargetSource = `bundled:${bundledModule.MIND_TARGET_SOURCE}`;
        console.info('[EnchantedPortraits:AR] Bundled MindAR v2 binary verified:', {
          source: resolvedTargetSource,
          bytes: targetBuffer.byteLength,
        });
      }

      if (!targetBuffer) {
        const msg =
          primaryFailureMessage ?? `Unable to load target file ${options.mindFileUrl}.`;
        emitDiag({
          mindarStatus: 'error',
          targetFileStatus: 'error',
          lastError: msg,
        });
        throw new Error(msg);
      }

      let dimensions: Array<[number, number]>;
      if (typeof controller.addImageTargetsFromBuffer === 'function') {
        ({ dimensions } = controller.addImageTargetsFromBuffer(targetBuffer));
      } else {
        this.tempTargetBlobUrl = URL.createObjectURL(
          new Blob([targetBuffer], { type: 'application/octet-stream' }),
        );
        ({ dimensions } = await controller.addImageTargets(this.tempTargetBlobUrl));
      }
      const parsedDims = dimensions.map(([width, height]) => ({ width, height }));

      console.info('[EnchantedPortraits:AR] MindAR targets loaded:', {
        source: resolvedTargetSource,
        bytes: targetBuffer.byteLength,
        targetCount: dimensions.length,
        dimensions: parsedDims,
      });

      emitDiag({
        targetFileStatus: 'loaded',
        targetFileUrl: resolvedTargetSource,
        targetFileBytes: targetBuffer.byteLength,
        loadedTargets: dimensions.length,
        targetDimensions: parsedDims,
      });

      if (dimensions.length === 0) {
        const msg = 'MindAR .mind bundle loaded 0 targets. Recompile the portrait target.';
        emitDiag({ mindarStatus: 'error', targetFileStatus: 'error', lastError: msg });
        throw new Error(msg);
      }

      const activePortraits = this.getPortraits();

      for (const target of options.targets) {
        const portrait = activePortraits.find((item) => item.id === target.portraitId);
        const dims = dimensions[target.targetIndex];
        if (!portrait || !dims) {
          console.warn('[EnchantedPortraits:AR] Missing target mapping:', {
            portraitId: target.portraitId,
            targetIndex: target.targetIndex,
            availableTargets: dimensions.length,
          });
          continue;
        }

        const [markerWidth, markerHeight] = dims;
        const markerAspectRatio = markerWidth / markerHeight;
        const planeHeight = markerHeight / markerWidth;

        const position = new THREE.Vector3(markerWidth / 2, markerHeight / 2, 0);
        const quaternion = new THREE.Quaternion();
        const scale = new THREE.Vector3(markerWidth, markerWidth, markerWidth);
        const postMatrix = new THREE.Matrix4().compose(position, quaternion, scale);

        const group = new THREE.Group();
        group.matrixAutoUpdate = false;
        group.visible = false;
        group.matrix.copy(INVISIBLE_MATRIX);

        const texture = this.animationManager.getOrCreateVideoTexture(portrait);
        const videoEl = this.animationManager.getVideoElement(portrait.id);

        const syncCoverUv = () => {
          if (videoEl && videoEl.videoWidth > 0 && videoEl.videoHeight > 0) {
            applyVideoCoverMapping(
              texture,
              markerAspectRatio,
              videoEl.videoWidth,
              videoEl.videoHeight,
            );
          }
        };

        if (videoEl) {
          videoEl.addEventListener('loadedmetadata', syncCoverUv);
          videoEl.addEventListener('playing', syncCoverUv);
          syncCoverUv();
        }

        const geometry = new THREE.PlaneGeometry(1, planeHeight);
        const material = new THREE.MeshBasicMaterial({
          map: texture,
          toneMapped: false,
        });

        const plane = new THREE.Mesh(geometry, material);
        group.add(plane);
        scene.add(group);

        this.anchors.set(target.targetIndex, {
          portrait,
          targetIndex: target.targetIndex,
          group,
          plane,
          texture,
          postMatrix,
          markerAspectRatio,
          visible: false,
          onMetadata: syncCoverUv,
        });
      }

      if (this.anchors.size === 0) {
        const msg = 'No configured portraits matched target indices inside the .mind file.';
        emitDiag({ mindarStatus: 'error', lastError: msg });
        throw new Error(msg);
      }

      this.resize(container.clientWidth || window.innerWidth, container.clientHeight || window.innerHeight);

      options.onSceneReady?.({ container, scene, camera, renderer });
    } catch (error) {
      const msg = error instanceof Error ? error.message : String(error);
      console.error('[EnchantedPortraits:AR] MindAR initialization error:', error);
      emitDiag({
        mindarStatus: 'error',
        lastError: msg,
      });
      throw error;
    }
  }

  async start(): Promise<void> {
    if (!this.controller || !this.videoElement || !this.renderer || !this.scene || !this.camera) {
      throw new Error('MindAR tracking adapter is not initialized.');
    }

    syncVideoElementSizeAttributes(this.videoElement);
    this.onDiagnostics?.({ mindarStatus: 'warming-up' });

    await this.controller.dummyRun(this.videoElement);
    this.isRunning = true;
    this.controller.processVideo(this.videoElement);

    this.onDiagnostics?.({
      mindarStatus: 'running',
      lastError: null,
      videoAttrSize: {
        width: this.videoElement.width,
        height: this.videoElement.height,
      },
    });
    console.info('[EnchantedPortraits:AR] MindAR tracking loop started.');

    const renderLoop = () => {
      if (!this.isRunning || !this.renderer || !this.scene || !this.camera) return;
      this.renderer.render(this.scene, this.camera);
      this.rafId = requestAnimationFrame(renderLoop);
    };
    this.rafId = requestAnimationFrame(renderLoop);
  }

  resize(width: number, height: number): void {
    if (!this.controller || !this.camera || !this.renderer || !this.videoElement) return;
    if (width <= 0 || height <= 0) return;

    const attrSize = syncVideoElementSizeAttributes(this.videoElement);
    const videoWidth = this.videoElement.videoWidth;
    const videoHeight = this.videoElement.videoHeight;
    if (!videoWidth || !videoHeight) return;

    this.onDiagnostics?.({ videoAttrSize: attrSize });

    const proj = this.controller.getProjectionMatrix();
    const containerRatio = width / height;
    const inputRatio = this.controller.inputWidth / this.controller.inputHeight;

    let inputAdjust: number;
    if (inputRatio > containerRatio) {
      inputAdjust = videoWidth / this.controller.inputWidth;
    } else {
      inputAdjust = videoHeight / this.controller.inputHeight;
    }

    let videoDisplayHeight: number;
    if (inputRatio > containerRatio) {
      videoDisplayHeight = height * inputAdjust;
    } else {
      videoDisplayHeight =
        (width / this.controller.inputWidth) * this.controller.inputHeight * inputAdjust;
    }

    const fovAdjust = height / videoDisplayHeight;
    const fov = 2 * Math.atan((1 / proj[5]) * fovAdjust) * (180 / Math.PI);
    const near = proj[14] / (proj[10] - 1.0);
    const far = proj[14] / (proj[10] + 1.0);

    this.camera.fov = fov;
    this.camera.near = near;
    this.camera.far = far;
    this.camera.aspect = containerRatio;
    this.camera.updateProjectionMatrix();

    this.renderer.setSize(width, height, false);
    this.renderer.domElement.style.width = `${width}px`;
    this.renderer.domElement.style.height = `${height}px`;
  }

  async stop(): Promise<void> {
    this.isRunning = false;
    if (this.rafId !== null) {
      cancelAnimationFrame(this.rafId);
      this.rafId = null;
    }
    this.controller?.stopProcessVideo();
    this.anchors.forEach((entry) => {
      entry.visible = false;
      entry.group.visible = false;
      entry.group.matrix.copy(INVISIBLE_MATRIX);
    });
    this.onDiagnostics?.({
      mindarStatus: 'idle',
      targetDetected: false,
      detectedTargetIndex: null,
    });
  }

  dispose(): void {
    this.isRunning = false;
    if (this.rafId !== null) {
      cancelAnimationFrame(this.rafId);
      this.rafId = null;
    }

    if (this.controller) {
      try {
        this.controller.stopProcessVideo();
        this.controller.dispose();
      } catch {
        // Ignore teardown issues on already-closed workers.
      }
      this.controller = null;
    }

    if (this.tempTargetBlobUrl) {
      URL.revokeObjectURL(this.tempTargetBlobUrl);
      this.tempTargetBlobUrl = null;
    }

    this.anchors.forEach((entry) => {
      const videoEl = this.animationManager.getVideoElement(entry.portrait.id);
      if (videoEl) {
        videoEl.removeEventListener('loadedmetadata', entry.onMetadata);
        videoEl.removeEventListener('playing', entry.onMetadata);
      }
      entry.plane.geometry.dispose();
      entry.plane.material.dispose();
      this.scene?.remove(entry.group);
    });
    this.anchors.clear();

    if (this.renderer) {
      this.renderer.dispose();
      this.renderer.domElement.remove();
      this.renderer = null;
    }

    this.scene = null;
    this.camera = null;
    this.container = null;
    this.videoElement = null;
    this.onDiagnostics = null;
  }
}

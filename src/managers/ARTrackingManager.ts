import type { PortraitConfig } from '../config/PortraitConfig';
import type {
  ARDiagnostics,
  ARTrackingSnapshot,
  CameraErrorCode,
  CameraErrorInfo,
  CameraFacingMode,
  DeviceCapabilities,
  MindARAdapter,
} from '../types/ar';
import type { AnimationManager } from './AnimationManager';

const INITIAL_DIAGNOSTICS: ARDiagnostics = {
  mindarStatus: 'idle',
  targetFileStatus: 'idle',
  targetFileUrl: null,
  targetFileBytes: null,
  configuredTargets: 0,
  loadedTargets: 0,
  targetDimensions: [],
  videoAttrSize: null,
  targetDetected: false,
  detectedTargetIndex: null,
  detectionCount: 0,
  lostCount: 0,
  lastError: null,
};

export type ARStateListener = (snapshot: ARTrackingSnapshot) => void;

const CAMERA_ERROR_COPY: Record<CameraErrorCode, Omit<CameraErrorInfo, 'code'>> = {
  'insecure-context': {
    title: 'Secure Connection Required',
    message:
      'Mobile browsers restrict camera access to HTTPS connections. Open this page over HTTPS or localhost to enable the camera.',
    recoveryHint: 'Verify the URL begins with https:// and reload.',
  },
  'unsupported-browser': {
    title: 'Camera API Unavailable',
    message:
      'This browser does not expose the WebRTC camera interface required for in-browser portrait tracking.',
    recoveryHint: 'Try the latest version of Safari on iPhone or Chrome on Android.',
  },
  'webgl-unavailable': {
    title: 'Graphics Support Required',
    message:
      'Local image tracking and WebAR rendering require WebGL hardware acceleration, which appears disabled on this device.',
    recoveryHint: 'Enable hardware acceleration or try a modern mobile browser.',
  },
  'permission-denied': {
    title: 'Camera Access Denied',
    message:
      'Permission to use your camera was declined. Enchanted Portraits requires live camera access to scan printed paintings locally.',
    recoveryHint:
      'Allow camera access in your browser site settings, then tap Retry Camera.',
  },
  'not-found': {
    title: 'No Camera Detected',
    message:
      'No usable camera sensor was found on this device. Connect a camera or open Enchanted Portraits on a smartphone.',
    recoveryHint: 'Ensure your device camera is available and not disabled.',
  },
  'not-readable': {
    title: 'Camera Currently Busy',
    message:
      'Another application or browser tab is already using the camera stream.',
    recoveryHint: 'Close other camera apps or tabs, then tap Retry Camera.',
  },
  overconstrained: {
    title: 'Requested Camera Unavailable',
    message:
      'The preferred rear camera constraints could not be satisfied by this device.',
    recoveryHint: 'Tap Retry Camera to fall back to the default available lens.',
  },
  abort: {
    title: 'Camera Start Interrupted',
    message: 'The camera session was interrupted before the video stream became ready.',
    recoveryHint: 'Tap Retry Camera to start a new session.',
  },
  'tracking-init-failed': {
    title: 'Target Tracking Unavailable',
    message:
      'The camera opened, but the local MindAR portrait target file could not be loaded or initialized.',
    recoveryHint:
      'Verify that the compiled .mind target exists or recompile your portraits inside Manage Portraits.',
  },
  unknown: {
    title: 'Unable to Start Camera',
    message: 'An unexpected error prevented the browser from opening the camera stream.',
    recoveryHint: 'Refresh the page or check browser camera permissions.',
  },
};

export function createCameraError(code: CameraErrorCode): CameraErrorInfo {
  return { code, ...CAMERA_ERROR_COPY[code] };
}

export function detectDeviceCapabilities(): DeviceCapabilities {
  if (typeof window === 'undefined' || typeof navigator === 'undefined') {
    return {
      isSecureContext: false,
      hasMediaDevices: false,
      hasGetUserMedia: false,
      hasWebGL: false,
      hasWebGL2: false,
      isIOS: false,
      isAndroid: false,
      isSupportedForAR: false,
    };
  }

  const ua = navigator.userAgent || '';
  const isIOS = /iPad|iPhone|iPod/.test(ua) || (ua.includes('Mac') && 'ontouchend' in document);
  const isAndroid = /Android/i.test(ua);
  const isSecureContext = window.isSecureContext;
  const hasMediaDevices = typeof navigator.mediaDevices !== 'undefined';
  const hasGetUserMedia =
    hasMediaDevices && typeof navigator.mediaDevices.getUserMedia === 'function';

  let hasWebGL = false;
  let hasWebGL2 = false;
  try {
    const probeCanvas = document.createElement('canvas');
    const gl2 = probeCanvas.getContext('webgl2');
    if (gl2) {
      hasWebGL2 = true;
      hasWebGL = true;
      gl2.getExtension('WEBGL_lose_context')?.loseContext();
    } else {
      const gl1 =
        probeCanvas.getContext('webgl') ||
        (probeCanvas.getContext('experimental-webgl') as WebGLRenderingContext | null);
      if (gl1) {
        hasWebGL = true;
        gl1.getExtension('WEBGL_lose_context')?.loseContext();
      }
    }
  } catch {
    hasWebGL = false;
    hasWebGL2 = false;
  }

  return {
    isSecureContext,
    hasMediaDevices,
    hasGetUserMedia,
    hasWebGL,
    hasWebGL2,
    isIOS,
    isAndroid,
    isSupportedForAR: isSecureContext && hasGetUserMedia,
  };
}

function mapMediaError(error: unknown): CameraErrorCode {
  if (!error || typeof error !== 'object') return 'unknown';
  const name = 'name' in error ? String((error as { name: unknown }).name) : '';
  switch (name) {
    case 'NotAllowedError':
    case 'PermissionDeniedError':
    case 'SecurityError':
      return 'permission-denied';
    case 'NotFoundError':
    case 'DevicesNotFoundError':
      return 'not-found';
    case 'NotReadableError':
    case 'TrackStartError':
      return 'not-readable';
    case 'OverconstrainedError':
    case 'ConstraintNotSatisfiedError':
      return 'overconstrained';
    case 'AbortError':
      return 'abort';
    default:
      return 'unknown';
  }
}

/**
 * Modular local AR tracking coordinator supporting multiple portraits
 * simultaneously without manual target selection.
 *
 * Never simulates portrait recognition or emits fabricated tracking results.
 */
export class ARTrackingManager {
  private readonly listeners = new Set<ARStateListener>();
  private stream: MediaStream | null = null;
  private videoElement: HTMLVideoElement | null = null;
  private arContainer: HTMLElement | null = null;
  private mindARAdapter: MindARAdapter | null = null;
  private animationManager: AnimationManager | null = null;
  private animationUnsubscribe: (() => void) | null = null;
  private portraits: PortraitConfig[] = [];
  private lastMindFileUrl: string | undefined;
  private startSequence = 0;

  private snapshot: ARTrackingSnapshot;

  constructor(options?: { animationManager?: AnimationManager; adapter?: MindARAdapter }) {
    this.animationManager = options?.animationManager ?? null;
    this.mindARAdapter = options?.adapter ?? null;

    this.snapshot = {
      trackingState: 'waiting-for-camera',
      cameraState: 'idle',
      engineMode: this.mindARAdapter ? 'adapter-ready' : 'awaiting-mindar',
      activePortraitId: null,
      recognizedPortraitId: null,
      facingMode: 'environment',
      hasMultipleCameras: false,
      videoDimensions: null,
      error: null,
      capabilities: detectDeviceCapabilities(),
      diagnostics: { ...INITIAL_DIAGNOSTICS },
    };

    if (this.animationManager) {
      this.bindAnimationListener(this.animationManager);
    }
  }

  private bindAnimationListener(manager: AnimationManager): void {
    this.animationUnsubscribe?.();
    this.animationUnsubscribe = manager.subscribe((portraitId, status) => {
      if (this.snapshot.recognizedPortraitId !== portraitId) return;
      if (status === 'playing') {
        this.updateSnapshot({ trackingState: 'playing' });
      } else if (status === 'loading' || status === 'ready') {
        this.updateSnapshot({ trackingState: 'recognized' });
      } else if (status === 'error') {
        this.updateSnapshot({ trackingState: 'recognized' });
      }
    });
  }

  getSnapshot(): ARTrackingSnapshot {
    return this.snapshot;
  }

  subscribe(listener: ARStateListener): () => void {
    this.listeners.add(listener);
    listener(this.snapshot);
    return () => {
      this.listeners.delete(listener);
    };
  }

  private updateSnapshot(partial: Partial<ARTrackingSnapshot>): void {
    this.snapshot = { ...this.snapshot, ...partial };
    this.listeners.forEach((listener) => listener(this.snapshot));
  }

  /**
   * Attaches a concrete MindAR tracking engine adapter in Stage 2.
   */
  setAdapter(adapter: MindARAdapter | null): void {
    this.mindARAdapter?.dispose();
    this.mindARAdapter = adapter;
    this.updateSnapshot({
      engineMode: adapter ? 'adapter-ready' : 'awaiting-mindar',
    });
  }

  setAnimationManager(manager: AnimationManager | null): void {
    this.animationUnsubscribe?.();
    this.animationUnsubscribe = null;
    this.animationManager = manager;
    if (manager) {
      this.bindAnimationListener(manager);
    }
  }

  /**
   * Keeps the WebGL / MindAR projection matrix aligned when rotating between
   * portrait and landscape orientations on mobile devices.
   */
  handleViewportResize(width?: number, height?: number): void {
    if (!this.mindARAdapter?.resize) return;
    const targetWidth = width ?? this.arContainer?.clientWidth ?? window.innerWidth;
    const targetHeight = height ?? this.arContainer?.clientHeight ?? window.innerHeight;
    if (targetWidth > 0 && targetHeight > 0) {
      this.mindARAdapter.resize(targetWidth, targetHeight);
    }
  }

  private async refreshCameraCount(): Promise<void> {
    if (!navigator.mediaDevices?.enumerateDevices) return;
    try {
      const devices = await navigator.mediaDevices.enumerateDevices();
      const videoInputs = devices.filter((device) => device.kind === 'videoinput');
      this.updateSnapshot({ hasMultipleCameras: videoInputs.length > 1 });
    } catch {
      // Non-fatal; device enumeration may be restricted on some browsers.
    }
  }

  /**
   * Requests live camera access and attaches the stream directly to the
   * provided full-screen `<video>` element. Does NOT fake tracking events.
   */
  async startCamera(options: {
    videoElement: HTMLVideoElement;
    arContainer?: HTMLElement | null;
    portraits: PortraitConfig[];
    mindFileUrl?: string;
    facingMode?: CameraFacingMode;
  }): Promise<boolean> {
    const sequenceId = ++this.startSequence;
    const requestedFacing = options.facingMode ?? this.snapshot.facingMode;

    this.videoElement = options.videoElement;
    this.arContainer = options.arContainer ?? null;
    this.portraits = options.portraits;
    this.lastMindFileUrl = options.mindFileUrl;

    // Tear down any existing stream cleanly before starting a new one.
    this.stopMediaTracksOnly();

    const capabilities = detectDeviceCapabilities();
    this.updateSnapshot({
      capabilities,
      activePortraitId: null,
      recognizedPortraitId: null,
      facingMode: requestedFacing,
      error: null,
      trackingState: 'waiting-for-camera',
      cameraState: 'checking-capabilities',
    });

    if (!capabilities.isSecureContext) {
      this.updateSnapshot({
        cameraState: 'error',
        error: createCameraError('insecure-context'),
      });
      return false;
    }

    if (!capabilities.hasGetUserMedia) {
      this.updateSnapshot({
        cameraState: 'error',
        error: createCameraError('unsupported-browser'),
      });
      return false;
    }

    this.updateSnapshot({ cameraState: 'requesting-permission' });

    const preferredConstraints: MediaStreamConstraints = {
      audio: false,
      video: {
        facingMode: { ideal: requestedFacing },
        width: { ideal: 1920 },
        height: { ideal: 1080 },
      },
    };

    try {
      let mediaStream: MediaStream;
      try {
        mediaStream = await navigator.mediaDevices.getUserMedia(preferredConstraints);
      } catch (primaryErr) {
        const primaryCode = mapMediaError(primaryErr);
        if (primaryCode === 'overconstrained') {
          mediaStream = await navigator.mediaDevices.getUserMedia({
            audio: false,
            video: { facingMode: { ideal: requestedFacing } },
          });
        } else {
          throw primaryErr;
        }
      }

      if (sequenceId !== this.startSequence) {
        mediaStream.getTracks().forEach((track) => track.stop());
        return false;
      }

      this.stream = mediaStream;
      const video = options.videoElement;
      video.srcObject = mediaStream;
      video.muted = true;
      video.playsInline = true;
      video.setAttribute('playsinline', '');
      video.setAttribute('webkit-playsinline', '');

      await video.play();

      if (sequenceId !== this.startSequence) {
        this.stopMediaTracksOnly();
        return false;
      }

      // MindAR InputLoader requires explicit width/height attributes on <video>.
      if (video.videoWidth > 0 && video.videoHeight > 0) {
        video.setAttribute('width', String(video.videoWidth));
        video.setAttribute('height', String(video.videoHeight));
      }

      const dimensions =
        video.videoWidth > 0 && video.videoHeight > 0
          ? { width: video.videoWidth, height: video.videoHeight }
          : null;

      await this.refreshCameraCount();

      this.updateSnapshot({
        cameraState: 'active',
        trackingState: this.mindARAdapter ? 'waiting-for-camera' : 'searching',
        videoDimensions: dimensions,
        error: null,
        engineMode: this.mindARAdapter ? 'initializing' : 'awaiting-mindar',
        diagnostics: {
          ...INITIAL_DIAGNOSTICS,
          configuredTargets: this.portraits.length,
          targetFileUrl: options.mindFileUrl ?? this.portraits[0]?.tracking.mindFileUrl ?? null,
          videoAttrSize: { width: video.width, height: video.height },
        },
      });

      if (this.mindARAdapter && this.arContainer && this.portraits.length > 0) {
        try {
          await this.startMindARAdapter(
            this.mindARAdapter,
            this.arContainer,
            this.portraits,
            options.mindFileUrl,
          );
          if (sequenceId === this.startSequence) {
            this.updateSnapshot({
              trackingState: 'searching',
              engineMode: 'running',
            });
          }
        } catch (trackingError) {
          if (sequenceId !== this.startSequence) {
            return false;
          }
          const detailMessage =
            trackingError instanceof Error ? trackingError.message : String(trackingError);
          console.error('[EnchantedPortraits:AR] MindAR initialization failed:', trackingError);
          this.updateSnapshot({
            cameraState: 'active',
            trackingState: 'waiting-for-camera',
            error: {
              ...createCameraError('tracking-init-failed'),
              message: detailMessage,
            },
            engineMode: 'error',
            diagnostics: {
              ...this.snapshot.diagnostics,
              mindarStatus: 'error',
              lastError: detailMessage,
            },
          });
          return false;
        }
      }

      return true;
    } catch (error) {
      if (sequenceId !== this.startSequence) {
        return false;
      }

      const code = mapMediaError(error);
      this.updateSnapshot({
        cameraState: code === 'permission-denied' ? 'denied' : 'error',
        trackingState: 'waiting-for-camera',
        error: createCameraError(code),
        diagnostics: {
          ...this.snapshot.diagnostics,
          lastError: error instanceof Error ? error.message : String(error),
        },
      });
      return false;
    }
  }

  private async startMindARAdapter(
    adapter: MindARAdapter,
    container: HTMLElement,
    portraits: PortraitConfig[],
    mindFileUrlOverride?: string,
  ): Promise<void> {
    if (!this.videoElement || portraits.length === 0) return;
    const referencePortrait = portraits[0];
    const mindFileUrl = mindFileUrlOverride ?? referencePortrait.tracking.mindFileUrl;

    await adapter.initialize({
      container,
      videoElement: this.videoElement,
      mindFileUrl,
      targets: portraits.map((portrait) => ({
        portraitId: portrait.id,
        targetIndex: portrait.tracking.targetIndex,
        aspectRatio: portrait.tracking.aspectRatio,
        physicalWidthMeters: portrait.tracking.physicalWidthMeters,
      })),
      filterMinCF: referencePortrait.tracking.filterMinCF,
      filterBeta: referencePortrait.tracking.filterBeta,
      warmupTolerance: referencePortrait.tracking.warmupTolerance,
      missTolerance: referencePortrait.tracking.missTolerance,
      onDiagnostics: (update) => {
        this.updateSnapshot({
          diagnostics: {
            ...this.snapshot.diagnostics,
            ...update,
          },
        });
      },
      onTargetFound: (targetIndex) => {
        const matchedPortrait = portraits.find(
          (portrait) => portrait.tracking.targetIndex === targetIndex,
        );
        if (!matchedPortrait) return;

        this.updateSnapshot({
          trackingState: 'recognized',
          activePortraitId: matchedPortrait.id,
          recognizedPortraitId: matchedPortrait.id,
        });

        void this.animationManager?.handlePortraitRecognized(matchedPortrait);
      },
      onTargetLost: (targetIndex) => {
        const matchedPortrait = portraits.find(
          (portrait) => portrait.tracking.targetIndex === targetIndex,
        );
        if (!matchedPortrait) return;

        this.animationManager?.handlePortraitLost(matchedPortrait.id);

        if (this.snapshot.recognizedPortraitId === matchedPortrait.id) {
          this.updateSnapshot({
            trackingState: 'lost',
            recognizedPortraitId: null,
          });
        }
      },
    });

    await adapter.start();
    this.updateSnapshot({ engineMode: 'running' });
  }

  async switchCamera(): Promise<boolean> {
    if (!this.videoElement || this.portraits.length === 0) return false;
    const nextFacing: CameraFacingMode =
      this.snapshot.facingMode === 'environment' ? 'user' : 'environment';
    return this.startCamera({
      videoElement: this.videoElement,
      arContainer: this.arContainer,
      portraits: this.portraits,
      mindFileUrl: this.lastMindFileUrl,
      facingMode: nextFacing,
    });
  }

  private stopMediaTracksOnly(): void {
    if (this.stream) {
      this.stream.getTracks().forEach((track) => {
        track.stop();
      });
      this.stream = null;
    }
    if (this.videoElement) {
      this.videoElement.pause();
      this.videoElement.srcObject = null;
    }
  }

  async stop(): Promise<void> {
    this.startSequence++;
    if (this.mindARAdapter) {
      try {
        await this.mindARAdapter.stop();
      } catch {
        // Ignore adapter stop errors during teardown.
      }
    }
    this.animationManager?.pauseAll();
    this.stopMediaTracksOnly();
    this.updateSnapshot({
      cameraState: 'stopped',
      trackingState: 'waiting-for-camera',
      activePortraitId: null,
      recognizedPortraitId: null,
      videoDimensions: null,
      engineMode: this.mindARAdapter ? 'adapter-ready' : 'awaiting-mindar',
    });
  }

  dispose(): void {
    void this.stop();
    this.animationUnsubscribe?.();
    this.animationUnsubscribe = null;
    this.mindARAdapter?.dispose();
    this.mindARAdapter = null;
    this.videoElement = null;
    this.arContainer = null;
    this.listeners.clear();
  }
}

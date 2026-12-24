import type * as THREE from 'three';

/**
 * Canonical tracking states surfaced to the user interface.
 * Matches the stages of a portrait AR session.
 */
export type TrackingState =
  | 'waiting-for-camera'
  | 'searching'
  | 'recognized'
  | 'lost'
  | 'playing';

/**
 * Operational camera stream lifecycle states.
 */
export type CameraLifecycleState =
  | 'idle'
  | 'checking-capabilities'
  | 'requesting-permission'
  | 'active'
  | 'denied'
  | 'error'
  | 'stopped';

export type CameraFacingMode = 'environment' | 'user';

export type CameraErrorCode =
  | 'insecure-context'
  | 'unsupported-browser'
  | 'webgl-unavailable'
  | 'permission-denied'
  | 'not-found'
  | 'not-readable'
  | 'overconstrained'
  | 'abort'
  | 'tracking-init-failed'
  | 'unknown';

export interface CameraErrorInfo {
  code: CameraErrorCode;
  title: string;
  message: string;
  recoveryHint: string;
}

export interface DeviceCapabilities {
  isSecureContext: boolean;
  hasMediaDevices: boolean;
  hasGetUserMedia: boolean;
  hasWebGL: boolean;
  hasWebGL2: boolean;
  isIOS: boolean;
  isAndroid: boolean;
  isSupportedForAR: boolean;
}

export type TrackingEngineMode = 'awaiting-mindar' | 'adapter-ready' | 'initializing' | 'running' | 'error';

export type MindARInitStage =
  | 'idle'
  | 'waiting-video-metadata'
  | 'loading-module'
  | 'fetching-targets'
  | 'initializing-controller'
  | 'warming-up'
  | 'running'
  | 'error';

export interface ARDiagnostics {
  mindarStatus: MindARInitStage;
  targetFileStatus: 'idle' | 'loading' | 'loaded' | 'error';
  targetFileUrl: string | null;
  targetFileBytes: number | null;
  configuredTargets: number;
  loadedTargets: number;
  targetDimensions: Array<{ width: number; height: number }>;
  videoAttrSize: { width: number; height: number } | null;
  targetDetected: boolean;
  detectedTargetIndex: number | null;
  detectionCount: number;
  lostCount: number;
  lastError: string | null;
}

export interface ARTrackingSnapshot {
  trackingState: TrackingState;
  cameraState: CameraLifecycleState;
  engineMode: TrackingEngineMode;
  activePortraitId: string | null;
  recognizedPortraitId: string | null;
  facingMode: CameraFacingMode;
  hasMultipleCameras: boolean;
  videoDimensions: { width: number; height: number } | null;
  error: CameraErrorInfo | null;
  capabilities: DeviceCapabilities;
  diagnostics: ARDiagnostics;
}

export interface TrackingStatusDefinition {
  state: TrackingState;
  label: string;
  detail: string;
}

export const TRACKING_STATE_ORDER: TrackingState[] = [
  'waiting-for-camera',
  'searching',
  'recognized',
  'lost',
  'playing',
];

export const TRACKING_STATUS_COPY: Record<TrackingState, TrackingStatusDefinition> = {
  'waiting-for-camera': {
    state: 'waiting-for-camera',
    label: 'Waiting for camera...',
    detail: 'Camera access is required before local portrait scanning can begin.',
  },
  searching: {
    state: 'searching',
    label: 'Searching for portrait...',
    detail: 'Point your camera at a printed portrait.',
  },
  recognized: {
    state: 'recognized',
    label: 'Portrait recognized',
    detail: 'Target locked locally inside the frame.',
  },
  lost: {
    state: 'lost',
    label: 'Searching for portrait...',
    detail: 'Move back toward the portrait to resume playback.',
  },
  playing: {
    state: 'playing',
    label: 'Playing animation',
    detail: 'Playback is anchored inside the portrait frame.',
  },
};

/**
 * Contract for mounting the Three.js WebGL layer used by MindAR.
 */
export interface ARSceneBridge {
  container: HTMLElement;
  scene?: THREE.Scene;
  camera?: THREE.PerspectiveCamera;
  renderer?: THREE.WebGLRenderer;
}

/**
 * Modular adapter boundary for MindAR image tracking integration.
 */
export interface MindARAdapter {
  readonly id: string;
  initialize(options: {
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
  }): Promise<void>;
  start(): Promise<void>;
  stop(): Promise<void>;
  resize?: (width: number, height: number) => void;
  dispose(): void;
}

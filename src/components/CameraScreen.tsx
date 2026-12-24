import React, { useCallback, useEffect, useRef, useState } from 'react';
import { ArrowLeft, ChevronDown, ChevronUp, Loader2 } from 'lucide-react';
import type { PortraitConfig } from '../config/PortraitConfig';
import type { AnimationManager, VideoDiagnostics } from '../managers/AnimationManager';
import type { ARTrackingManager } from '../managers/ARTrackingManager';
import type { ARTrackingSnapshot } from '../types/ar';
import { CameraPermission } from './CameraPermission';
import { TrackingStatus } from './TrackingStatus';

interface CameraScreenProps {
  portraits: PortraitConfig[];
  mindFileUrl: string;
  trackingManager: ARTrackingManager;
  animationManager: AnimationManager;
  onBackHome: () => void;
}

export const CameraScreen: React.FC<CameraScreenProps> = ({
  portraits,
  mindFileUrl,
  trackingManager,
  animationManager,
  onBackHome,
}) => {
  const videoRef = useRef<HTMLVideoElement | null>(null);
  const arLayerRef = useRef<HTMLDivElement | null>(null);
  const [snapshot, setSnapshot] = useState<ARTrackingSnapshot>(() =>
    trackingManager.getSnapshot(),
  );
  const [showDiagnostics, setShowDiagnostics] = useState(true);
  const [videoDiag, setVideoDiag] = useState<VideoDiagnostics | null>(null);

  useEffect(() => {
    return trackingManager.subscribe(setSnapshot);
  }, [trackingManager]);

  useEffect(() => {
    if (!showDiagnostics) return;
    const targetId = snapshot.activePortraitId ?? portraits[0]?.id ?? null;
    const updateVideoDiag = () => {
      setVideoDiag(animationManager.getDiagnostics(targetId));
    };
    updateVideoDiag();
    const timer = window.setInterval(updateVideoDiag, 300);
    return () => {
      window.clearInterval(timer);
    };
  }, [animationManager, portraits, showDiagnostics, snapshot.activePortraitId]);

  useEffect(() => {
    animationManager.syncPortraits(portraits);
  }, [animationManager, portraits]);

  const beginCameraSession = useCallback(async () => {
    const videoEl = videoRef.current;
    if (!videoEl) return;
    await trackingManager.startCamera({
      videoElement: videoEl,
      arContainer: arLayerRef.current,
      portraits,
      mindFileUrl,
    });
  }, [mindFileUrl, portraits, trackingManager]);

  useEffect(() => {
    void beginCameraSession();
    return () => {
      void trackingManager.stop();
    };
    // Intentionally tied to camera screen mount/unmount lifecycle.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  useEffect(() => {
    const syncViewport = () => {
      const container = arLayerRef.current;
      const width = container?.clientWidth || window.innerWidth;
      const height = container?.clientHeight || window.innerHeight;
      trackingManager.handleViewportResize(width, height);
    };

    window.addEventListener('resize', syncViewport);
    window.addEventListener('orientationchange', syncViewport);
    const resizeObserver =
      typeof ResizeObserver !== 'undefined' && arLayerRef.current
        ? new ResizeObserver(syncViewport)
        : null;
    if (resizeObserver && arLayerRef.current) {
      resizeObserver.observe(arLayerRef.current);
    }

    return () => {
      window.removeEventListener('resize', syncViewport);
      window.removeEventListener('orientationchange', syncViewport);
      resizeObserver?.disconnect();
    };
  }, [trackingManager]);

  const isCameraActive = snapshot.cameraState === 'active';
  const isInitializing =
    snapshot.cameraState === 'idle' ||
    snapshot.cameraState === 'checking-capabilities' ||
    snapshot.cameraState === 'requesting-permission';
  const showPermissionOverlay =
    snapshot.cameraState === 'denied' ||
    snapshot.cameraState === 'error' ||
    snapshot.cameraState === 'stopped';

  const handleReturnHome = async () => {
    await trackingManager.stop();
    onBackHome();
  };

  const diag = snapshot.diagnostics;

  return (
    <div className="fixed inset-0 h-[100dvh] w-full overflow-hidden bg-[#0b0a09] text-[#ece3cf] select-none">
      {/* Shared camera + MindAR layer wrapper so front/webcam mirroring stays aligned */}
      <div
        className={`absolute inset-0 h-full w-full ${
          snapshot.facingMode === 'user' ? '-scale-x-100' : ''
        }`}
      >
        {/* Full-screen edge-to-edge live camera feed preserving natural aspect ratio */}
        <video
          ref={videoRef}
          playsInline
          muted
          autoPlay
          aria-label="Live camera feed"
          className={`absolute inset-0 h-full w-full object-cover object-center transition-opacity duration-200 ${
            isCameraActive ? 'opacity-100' : 'opacity-0'
          }`}
        />

        {/* Full-screen MindAR / Three.js WebGL overlay aligned identically to viewport */}
        <div
          ref={arLayerRef}
          data-ar-layer="mindar-three"
          aria-hidden="true"
          className="pointer-events-none absolute inset-0 z-[2] h-full w-full overflow-hidden"
        />
      </div>

      {/* Permanent top-left circular back button respecting mobile safe areas */}
      <button
        type="button"
        onClick={() => void handleReturnHome()}
        aria-label="Return to home screen"
        className="fixed z-30 flex h-11 w-11 items-center justify-center rounded-full border border-[#ece3cf]/24 bg-[#0b0a09]/68 text-[#ece3cf] shadow-[0_6px_20px_rgba(0,0,0,0.42)] transition-colors duration-150 hover:border-[#dfc07f]/65 hover:bg-[#1a1611]/85 hover:text-[#dfc07f] active:scale-[0.96] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#dfc07f]"
        style={{
          top: 'max(env(safe-area-inset-top, 0px), 0.75rem)',
          left: 'max(env(safe-area-inset-left, 0px), 0.75rem)',
        }}
      >
        <ArrowLeft className="h-5 w-5" aria-hidden="true" />
      </button>

      {/* Temporary compact collapsible AR diagnostics panel */}
      <aside
        aria-label="AR diagnostics"
        className="fixed z-30 max-w-[260px] border border-[#ece3cf]/20 bg-[#0b0a09]/82 text-[11px] leading-snug text-[#ece3cf] shadow-[0_6px_20px_rgba(0,0,0,0.45)]"
        style={{
          top: 'max(env(safe-area-inset-top, 0px), 0.75rem)',
          right: 'max(env(safe-area-inset-right, 0px), 0.75rem)',
        }}
      >
        <button
          type="button"
          onClick={() => setShowDiagnostics((prev) => !prev)}
          className="flex min-h-[36px] w-full items-center justify-between gap-3 px-2.5 py-1.5 text-left font-medium text-[#dfc07f]"
        >
          <span>AR Diagnostics</span>
          {showDiagnostics ? (
            <ChevronUp className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
          ) : (
            <ChevronDown className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
          )}
        </button>

        {showDiagnostics && (
          <dl className="space-y-1 border-t border-[#2d271e] px-2.5 py-2 font-mono text-[10px] tabular-nums">
            <div className="flex justify-between gap-2">
              <dt className="text-[#9e9482]">Camera:</dt>
              <dd className="text-right text-[#ece3cf]">
                {snapshot.cameraState}
                {snapshot.videoDimensions
                  ? ` (${snapshot.videoDimensions.width}×${snapshot.videoDimensions.height})`
                  : ''}
              </dd>
            </div>
            <div className="flex justify-between gap-2">
              <dt className="text-[#9e9482]">Video Attr:</dt>
              <dd className="text-right text-[#ece3cf]">
                {diag.videoAttrSize
                  ? `${diag.videoAttrSize.width}×${diag.videoAttrSize.height}`
                  : '—'}
              </dd>
            </div>
            <div className="flex justify-between gap-2">
              <dt className="text-[#9e9482]">MindAR:</dt>
              <dd
                className={`text-right ${
                  diag.mindarStatus === 'error'
                    ? 'text-[#f0a599]'
                    : diag.mindarStatus === 'running'
                      ? 'text-[#dfc07f]'
                      : 'text-[#ece3cf]'
                }`}
              >
                {diag.mindarStatus}
              </dd>
            </div>
            <div className="flex justify-between gap-2">
              <dt className="text-[#9e9482]">Target file:</dt>
              <dd className="text-right text-[#ece3cf]">
                {diag.targetFileStatus}
                {diag.targetFileBytes ? ` (${Math.round(diag.targetFileBytes / 1024)} KB)` : ''}
                {diag.targetFileUrl?.startsWith('bundled:') ? ' · bundled' : ''}
              </dd>
            </div>
            <div className="flex justify-between gap-2">
              <dt className="text-[#9e9482]">Targets:</dt>
              <dd className="text-right text-[#ece3cf]">
                {diag.loadedTargets} / {diag.configuredTargets || portraits.length}
                {diag.targetDimensions[0]
                  ? ` (${diag.targetDimensions[0].width}×${diag.targetDimensions[0].height})`
                  : ''}
              </dd>
            </div>
            <div className="flex justify-between gap-2">
              <dt className="text-[#9e9482]">Detected:</dt>
              <dd className={`text-right ${diag.targetDetected ? 'text-[#dfc07f]' : 'text-[#ece3cf]'}`}>
                {diag.targetDetected
                  ? `yes (#${diag.detectedTargetIndex})`
                  : `no (hits:${diag.detectionCount} lost:${diag.lostCount})`}
              </dd>
            </div>
            {videoDiag && (
              <div className="space-y-1 border-t border-[#2d271e] pt-1">
                <div className="flex justify-between gap-2">
                  <dt className="shrink-0 text-[#9e9482]">Anim:</dt>
                  <dd
                    title={videoDiag.animationLabel ?? undefined}
                    className="max-w-[165px] truncate text-right text-[#dfc07f]"
                  >
                    {videoDiag.animationId || '—'} ({videoDiag.poolCount})
                  </dd>
                </div>
                <div className="flex justify-between gap-2">
                  <dt className="text-[#9e9482]">Load / Play:</dt>
                  <dd className="text-right text-[#ece3cf]">
                    {videoDiag.loaded ? 'yes' : 'no'} / {videoDiag.played ? 'yes' : 'no'}
                    {videoDiag.fromCache ? ' · cached' : ''}
                  </dd>
                </div>
                <div className="flex justify-between gap-2">
                  <dt className="text-[#9e9482]">Cache:</dt>
                  <dd className="text-right text-[#ece3cf]">
                    {videoDiag.cachedCount} / {videoDiag.poolCount}
                    {videoDiag.nextQueuedId ? ` (next: ${videoDiag.nextQueuedId})` : ''}
                  </dd>
                </div>
                <div className="flex justify-between gap-2">
                  <dt className="shrink-0 text-[#9e9482]">Video URL:</dt>
                  <dd
                    title={videoDiag.videoUrl}
                    className="max-w-[155px] truncate text-right text-[#ece3cf]"
                  >
                    {videoDiag.videoUrl || '—'}
                  </dd>
                </div>
                <div className="flex justify-between gap-2">
                  <dt className="text-[#9e9482]">Video state:</dt>
                  <dd className="text-right text-[#ece3cf]">
                    rs:{videoDiag.readyState} · {videoDiag.paused ? 'paused' : 'playing'}
                  </dd>
                </div>
                <div className="flex justify-between gap-2">
                  <dt className="text-[#9e9482]">Video time:</dt>
                  <dd className="text-right text-[#ece3cf]">
                    {videoDiag.currentTime.toFixed(2)}s
                  </dd>
                </div>
                <div className="flex justify-between gap-2">
                  <dt className="text-[#9e9482]">Video size:</dt>
                  <dd className="text-right text-[#ece3cf]">
                    {videoDiag.width > 0 && videoDiag.height > 0
                      ? `${videoDiag.width}×${videoDiag.height}`
                      : '—'}
                  </dd>
                </div>
                {videoDiag.error && (
                  <div className="text-[#f0a599] break-words">
                    Video err: {videoDiag.error}
                  </div>
                )}
              </div>
            )}
            {diag.lastError && (
              <div className="border-t border-[#3b2320] pt-1 text-[#f0a599] break-words">
                {diag.lastError}
              </div>
            )}
          </dl>
        )}
      </aside>

      {/* Initializing state while waiting for camera stream */}
      {isInitializing && (
        <div className="relative z-10 flex h-full w-full flex-col items-center justify-center px-6 text-center">
          <div className="flex h-12 w-12 items-center justify-center rounded-full border border-[#7c6434]/60 bg-[#13110e] text-[#dfc07f]">
            <Loader2 className="h-5 w-5 animate-spin" aria-hidden="true" />
          </div>
          <p className="mt-4 text-sm font-medium text-[#ece3cf]">
            {snapshot.cameraState === 'checking-capabilities'
              ? 'Checking camera support...'
              : 'Starting camera...'}
          </p>
        </div>
      )}

      {/* Permission prompt / camera error fallback */}
      {showPermissionOverlay && (
        <div className="relative z-20 h-full w-full overflow-y-auto bg-[#0b0a09]">
          <CameraPermission
            cameraState={snapshot.cameraState}
            error={snapshot.error}
            capabilities={snapshot.capabilities}
            onRequestCamera={() => void beginCameraSession()}
            onBackHome={() => void handleReturnHome()}
          />
        </div>
      )}

      {/* Minimal, discreet status indicator anchored safely near the bottom */}
      {isCameraActive && (
        <div
          className="pointer-events-none fixed inset-x-0 z-20 flex justify-center px-4"
          style={{
            bottom: 'max(env(safe-area-inset-bottom, 0px), 1.25rem)',
          }}
        >
          <TrackingStatus
            currentState={snapshot.trackingState}
            engineMode={snapshot.engineMode}
            errorMessage={snapshot.engineMode === 'error' ? diag.lastError : null}
          />
        </div>
      )}
    </div>
  );
};

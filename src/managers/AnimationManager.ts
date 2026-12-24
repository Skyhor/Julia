import * as THREE from 'three';
import type { PortraitAnimationConfig, PortraitConfig } from '../config/PortraitConfig';

export type AnimationPlaybackStatus =
  | 'idle'
  | 'loading'
  | 'ready'
  | 'playing'
  | 'paused'
  | 'error';

export interface ManagedAnimationRecord {
  portraitId: string;
  config: PortraitConfig;
  video: HTMLVideoElement;
  texture: THREE.VideoTexture | null;
  status: AnimationPlaybackStatus;
  errorMessage: string | null;
  currentAnimation: PortraitAnimationConfig | null;
  queuedNextAnimation: PortraitAnimationConfig | null;
  lastPlayedAnimationId: string | null;
  currentAnimationLoaded: boolean;
  currentAnimationPlayed: boolean;
  currentAnimationFromCache: boolean;
  pausedByTrackingLoss: boolean;
  isTracked: boolean;
  activePlaybackToken: number;
}

export type AnimationStatusListener = (
  portraitId: string,
  status: AnimationPlaybackStatus,
  errorMessage: string | null,
) => void;

export interface VideoDiagnostics {
  animationId: string | null;
  animationLabel: string | null;
  poolCount: number;
  cachedCount: number;
  loaded: boolean;
  played: boolean;
  fromCache: boolean;
  nextQueuedId: string | null;
  videoUrl: string;
  readyState: number;
  paused: boolean;
  currentTime: number;
  width: number;
  height: number;
  status: AnimationPlaybackStatus;
  error: string | null;
}

interface CachedVideoEntry {
  sourceUrl: string;
  blobUrl: string;
  bytes: number;
  lastUsedAt: number;
}

const MAX_CACHED_VIDEOS = 3;
const MAX_CACHE_BYTES = 24 * 1024 * 1024;

/**
 * Manages HTML5 `<video>` animation playback per portrait and bridges a stable
 * Three.js `VideoTexture` onto the MindAR anchor plane.
 *
 * Key guarantees:
 * - Strictly one portrait animation may play at a time.
 * - Automatic random selection exclusive to each portrait's configured pool.
 * - Never repeats the same clip twice in a row when 2+ clips are configured.
 * - Automatically advances to another random clip on `ended`.
 * - Temporary tracking loss pauses the active clip and resumes it on re-lock
 *   without triggering a new random selection.
 */
export class AnimationManager {
  private readonly records = new Map<string, ManagedAnimationRecord>();
  private readonly listeners = new Set<AnimationStatusListener>();
  private readonly eventCleanup = new Map<string, () => void>();
  private readonly videoCache = new Map<string, CachedVideoEntry>();
  private readonly inFlightPrefetches = new Map<string, Promise<string | null>>();
  private hiddenHost: HTMLDivElement | null = null;
  private activePortraitId: string | null = null;
  private isDisposed = false;

  private getCachedBytes(): number {
    let total = 0;
    this.videoCache.forEach((entry) => {
      total += entry.bytes;
    });
    return total;
  }

  private evictCacheIfNeeded(incomingBytes: number): void {
    while (
      this.videoCache.size > 0 &&
      (this.videoCache.size >= MAX_CACHED_VIDEOS ||
        this.getCachedBytes() + incomingBytes > MAX_CACHE_BYTES)
    ) {
      let oldestKey: string | null = null;
      let oldestTime = Infinity;
      this.videoCache.forEach((entry, key) => {
        if (entry.lastUsedAt < oldestTime) {
          oldestTime = entry.lastUsedAt;
          oldestKey = key;
        }
      });
      if (!oldestKey) break;
      const evicted = this.videoCache.get(oldestKey);
      if (evicted) {
        URL.revokeObjectURL(evicted.blobUrl);
      }
      this.videoCache.delete(oldestKey);
    }
  }

  private isCacheableUrl(url: string): boolean {
    return Boolean(url) && !url.startsWith('blob:') && !url.startsWith('data:');
  }

  private getCachedBlobUrl(sourceUrl: string): string | null {
    const entry = this.videoCache.get(sourceUrl);
    if (!entry) return null;
    entry.lastUsedAt = Date.now();
    return entry.blobUrl;
  }

  private preloadVideoToCache(sourceUrl: string): Promise<string | null> {
    if (this.isDisposed || !this.isCacheableUrl(sourceUrl)) {
      return Promise.resolve(null);
    }

    const existing = this.getCachedBlobUrl(sourceUrl);
    if (existing) {
      return Promise.resolve(existing);
    }

    const activePromise = this.inFlightPrefetches.get(sourceUrl);
    if (activePromise) {
      return activePromise;
    }

    const prefetchPromise = (async (): Promise<string | null> => {
      try {
        const response = await fetch(sourceUrl);
        if (!response.ok) {
          console.warn('[EnchantedPortraits:Video] Prefetch failed:', {
            url: sourceUrl,
            status: response.status,
            statusText: response.statusText,
          });
          return null;
        }

        const blob = await response.blob();
        if (this.isDisposed || blob.size === 0 || blob.size > MAX_CACHE_BYTES) {
          return null;
        }

        this.evictCacheIfNeeded(blob.size);
        const blobUrl = URL.createObjectURL(blob);
        this.videoCache.set(sourceUrl, {
          sourceUrl,
          blobUrl,
          bytes: blob.size,
          lastUsedAt: Date.now(),
        });
        return blobUrl;
      } catch (error) {
        console.warn('[EnchantedPortraits:Video] Prefetch error (will stream directly):', {
          url: sourceUrl,
          error,
        });
        return null;
      } finally {
        this.inFlightPrefetches.delete(sourceUrl);
      }
    })();

    this.inFlightPrefetches.set(sourceUrl, prefetchPromise);
    return prefetchPromise;
  }

  private scheduleNextClipPreload(record: ManagedAnimationRecord): void {
    if (this.isDisposed || record.config.animations.length < 2) {
      record.queuedNextAnimation = null;
      return;
    }

    const existing = record.queuedNextAnimation;
    const existingIsValid =
      existing &&
      record.config.animations.some((anim) => anim.id === existing.id) &&
      existing.id !== record.lastPlayedAnimationId;
    const candidate = existingIsValid
      ? existing
      : this.pickNextAnimation(record.config, record.lastPlayedAnimationId);
    record.queuedNextAnimation = candidate;
    if (candidate) {
      void this.preloadVideoToCache(candidate.videoUrl);
    }
  }

  private ensureHiddenHost(): HTMLDivElement | null {
    if (typeof document === 'undefined') return null;
    if (!this.hiddenHost || !document.body.contains(this.hiddenHost)) {
      const host = document.createElement('div');
      host.setAttribute('aria-hidden', 'true');
      host.dataset.portraitVideoHost = 'true';
      host.style.position = 'fixed';
      host.style.width = '1px';
      host.style.height = '1px';
      host.style.right = '0';
      host.style.bottom = '0';
      host.style.opacity = '0.001';
      host.style.overflow = 'hidden';
      host.style.pointerEvents = 'none';
      document.body.appendChild(host);
      this.hiddenHost = host;
    }
    return this.hiddenHost;
  }

  subscribe(listener: AnimationStatusListener): () => void {
    this.listeners.add(listener);
    return () => {
      this.listeners.delete(listener);
    };
  }

  private emit(
    portraitId: string,
    status: AnimationPlaybackStatus,
    errorMessage: string | null = null,
  ): void {
    const record = this.records.get(portraitId);
    if (record) {
      record.status = status;
      record.errorMessage = errorMessage;
    }
    this.listeners.forEach((listener) => listener(portraitId, status, errorMessage));
  }

  /**
   * Selects a random animation from the portrait's own pool while avoiding the
   * previously played animation whenever at least two animations exist.
   */
  pickNextAnimation(
    config: PortraitConfig,
    excludeAnimationId: string | null,
  ): PortraitAnimationConfig | null {
    const pool = config.animations;
    if (!pool.length) return null;
    if (pool.length === 1) return pool[0];

    const candidates = excludeAnimationId
      ? pool.filter((animation) => animation.id !== excludeAnimationId)
      : pool;
    const selectionPool = candidates.length > 0 ? candidates : pool;
    const randomIndex = Math.floor(Math.random() * selectionPool.length);
    return selectionPool[randomIndex] ?? pool[0];
  }

  /**
   * Synchronizes registered portrait configurations when users add or remove
   * MP4 animation clips without destroying active HTML5 video elements.
   */
  syncPortraits(portraits: PortraitConfig[]): void {
    const validIds = new Set(portraits.map((p) => p.id));
    this.records.forEach((record, portraitId) => {
      if (!validIds.has(portraitId)) {
        this.stopPortrait(portraitId);
        this.eventCleanup.get(portraitId)?.();
        record.video.pause();
        record.video.removeAttribute('src');
        record.video.load();
        record.video.remove();
        record.texture?.dispose();
        this.eventCleanup.delete(portraitId);
        this.records.delete(portraitId);
      }
    });
    portraits.forEach((portrait) => {
      this.registerPortrait(portrait);
    });
  }

  /**
   * Registers a single persistent HTML5 `<video>` element per portrait so
   * swapping clip `src` keeps any bound Three.js `VideoTexture` aligned.
   */
  registerPortrait(config: PortraitConfig): HTMLVideoElement {
    const existing = this.records.get(config.id);
    if (existing) {
      existing.config = config;
      existing.video.loop = config.animations.length === 1;
      existing.video.muted = config.tracking.videoMuted;
      if (
        existing.queuedNextAnimation &&
        !config.animations.some((anim) => anim.id === existing.queuedNextAnimation?.id)
      ) {
        existing.queuedNextAnimation = null;
      }
      return existing.video;
    }

    const video = document.createElement('video');
    video.playsInline = true;
    video.setAttribute('playsinline', '');
    video.setAttribute('webkit-playsinline', '');
    video.muted = config.tracking.videoMuted;
    video.defaultMuted = config.tracking.videoMuted;
    // Only natively loop when a portrait has a single animation clip;
    // multi-clip portraits rotate randomly on the `ended` event.
    video.loop = config.animations.length === 1;
    video.preload = 'none';
    video.crossOrigin = 'anonymous';
    video.dataset.portraitId = config.id;

    // Attaching with near-zero opacity keeps hardware video decoding active on iOS/Android.
    this.ensureHiddenHost()?.appendChild(video);

    if (config.posterImageUrl) {
      video.poster = config.posterImageUrl;
    }

    const handleLoadedData = () => {
      const record = this.records.get(config.id);
      if (record) {
        record.currentAnimationLoaded = true;
        if (record.texture && video.readyState >= video.HAVE_CURRENT_DATA) {
          record.texture.needsUpdate = true;
        }
      }
    };

    const handleCanPlay = () => {
      const record = this.records.get(config.id);
      if (record) {
        record.currentAnimationLoaded = true;
        if (record.status === 'loading') {
          this.emit(config.id, 'ready', null);
        }
      }
    };

    const handlePlaying = () => {
      const record = this.records.get(config.id);
      if (record) {
        record.currentAnimationLoaded = true;
        record.currentAnimationPlayed = true;
        if (record.texture && video.readyState >= video.HAVE_CURRENT_DATA) {
          record.texture.needsUpdate = true;
        }
        if (record.isTracked) {
          this.activePortraitId = config.id;
          record.pausedByTrackingLoss = false;
          this.emit(config.id, 'playing', null);
          this.scheduleNextClipPreload(record);
        }
      }
    };

    const handlePause = () => {
      const record = this.records.get(config.id);
      if (record && record.status === 'playing' && !video.ended) {
        this.emit(config.id, 'paused', null);
      }
    };

    const handleEnded = () => {
      const record = this.records.get(config.id);
      if (!record || this.isDisposed) return;
      // Rotate only if this portrait is still actively tracked.
      if (record.isTracked && this.activePortraitId === config.id && !record.pausedByTrackingLoss) {
        void this.startRandomAnimation(record.config);
      } else {
        record.pausedByTrackingLoss = false;
        record.currentAnimation = null;
        this.emit(config.id, 'ready', null);
      }
    };

    const handleError = () => {
      const record = this.records.get(config.id);
      // Ignore synthetic empty-source resets during disposal.
      if (!record || !video.getAttribute('src')) return;
      const mediaErr = video.error;
      const detail = mediaErr
        ? `code ${mediaErr.code}${mediaErr.message ? `: ${mediaErr.message}` : ''}`
        : 'unknown media error';
      console.error('[EnchantedPortraits:Video] Video element error:', {
        portraitId: config.id,
        url: video.currentSrc || video.getAttribute('src'),
        code: mediaErr?.code ?? null,
        message: mediaErr?.message ?? '',
        readyState: video.readyState,
      });
      this.emit(
        config.id,
        'error',
        `Unable to load animation clip (${detail}).`,
      );
    };

    video.addEventListener('loadeddata', handleLoadedData);
    video.addEventListener('canplay', handleCanPlay);
    video.addEventListener('playing', handlePlaying);
    video.addEventListener('pause', handlePause);
    video.addEventListener('ended', handleEnded);
    video.addEventListener('error', handleError);

    this.eventCleanup.set(config.id, () => {
      video.removeEventListener('loadeddata', handleLoadedData);
      video.removeEventListener('canplay', handleCanPlay);
      video.removeEventListener('playing', handlePlaying);
      video.removeEventListener('pause', handlePause);
      video.removeEventListener('ended', handleEnded);
      video.removeEventListener('error', handleError);
    });

    this.records.set(config.id, {
      portraitId: config.id,
      config,
      video,
      texture: null,
      status: 'idle',
      errorMessage: null,
      currentAnimation: null,
      queuedNextAnimation: null,
      lastPlayedAnimationId: null,
      currentAnimationLoaded: false,
      currentAnimationPlayed: false,
      currentAnimationFromCache: false,
      pausedByTrackingLoss: false,
      isTracked: false,
      activePlaybackToken: 0,
    });

    return video;
  }

  getVideoElement(portraitId: string): HTMLVideoElement | null {
    return this.records.get(portraitId)?.video ?? null;
  }

  getStatus(portraitId: string): AnimationPlaybackStatus {
    return this.records.get(portraitId)?.status ?? 'idle';
  }

  getCurrentAnimation(portraitId: string): PortraitAnimationConfig | null {
    return this.records.get(portraitId)?.currentAnimation ?? null;
  }

  getDiagnostics(portraitId: string | null | undefined): VideoDiagnostics | null {
    if (!portraitId) return null;
    const record = this.records.get(portraitId);
    if (!record) return null;
    const { video } = record;
    const mediaError = video.error
      ? `code ${video.error.code}${video.error.message ? `: ${video.error.message}` : ''}`
      : null;
    const activeAnim = record.currentAnimation ?? record.config.animations[0] ?? null;
    return {
      animationId: activeAnim?.id ?? null,
      animationLabel: activeAnim?.label ?? null,
      poolCount: record.config.animations.length,
      cachedCount: this.videoCache.size,
      loaded: record.currentAnimationLoaded || video.readyState >= video.HAVE_CURRENT_DATA,
      played: record.currentAnimationPlayed,
      fromCache: record.currentAnimationFromCache,
      nextQueuedId: record.queuedNextAnimation?.id ?? null,
      videoUrl:
        activeAnim?.videoUrl ||
        video.currentSrc ||
        video.getAttribute('src') ||
        '',
      readyState: video.readyState,
      paused: video.paused,
      currentTime: video.currentTime,
      width: video.videoWidth,
      height: video.videoHeight,
      status: record.status,
      error: record.errorMessage ?? mediaError,
    };
  }

  /**
   * Returns a persistent Three.js `VideoTexture` mapped in sRGB color space.
   * Reused seamlessly across random animation swaps.
   */
  getOrCreateVideoTexture(config: PortraitConfig): THREE.VideoTexture {
    const video = this.registerPortrait(config);
    const record = this.records.get(config.id)!;

    if (!record.texture) {
      const texture = new THREE.VideoTexture(video);
      texture.colorSpace = THREE.SRGBColorSpace;
      texture.minFilter = THREE.LinearFilter;
      texture.magFilter = THREE.LinearFilter;
      texture.generateMipmaps = false;
      record.texture = texture;
    }

    return record.texture;
  }

  /**
   * Called inside a user gesture when entering the camera screen to keep
   * muted inline playback permitted on iOS Safari and Android Chrome.
   */
  unlockPlaybackPolicy(): void {
    this.records.forEach((record) => {
      if (!record.video.getAttribute('src')) return;
      record.video.muted = true;
      const attempt = record.video.play();
      if (attempt) {
        attempt
          .then(() => {
            if (!record.isTracked) {
              record.video.pause();
            }
          })
          .catch(() => {
            // Safe to ignore when source is unloaded or unavailable.
          });
      }
    });
  }

  /**
   * Handles a real MindAR target-found event.
   * - Stops any other portrait's animation so two never play concurrently.
   * - Resumes the exact same clip if paused by a temporary tracking fluctuation.
   * - Otherwise picks and plays a new random non-repeating animation.
   */
  async handlePortraitRecognized(config: PortraitConfig): Promise<boolean> {
    if (this.isDisposed) return false;
    this.registerPortrait(config);
    const record = this.records.get(config.id)!;

    if (this.activePortraitId && this.activePortraitId !== config.id) {
      this.stopPortrait(this.activePortraitId);
    }

    record.isTracked = true;
    this.activePortraitId = config.id;

    // Resume unfinished animation after a brief tracking loss instead of re-rolling.
    if (
      record.pausedByTrackingLoss &&
      record.currentAnimation &&
      record.video.getAttribute('src') &&
      !record.video.ended
    ) {
      return this.resumeRecord(record);
    }

    return this.startRandomAnimation(config);
  }

  /**
   * Handles a real MindAR target-lost event.
   * Pauses the current animation cleanly without resetting or selecting a new one.
   */
  handlePortraitLost(portraitId: string): void {
    const record = this.records.get(portraitId);
    if (!record) return;

    record.isTracked = false;
    record.activePlaybackToken += 1;

    if (record.currentAnimation && !record.video.ended && record.video.getAttribute('src')) {
      record.pausedByTrackingLoss = true;
      record.video.pause();
      this.emit(portraitId, 'paused', null);
    } else {
      record.pausedByTrackingLoss = false;
    }

    if (this.activePortraitId === portraitId) {
      this.activePortraitId = null;
    }
  }

  private async resumeRecord(record: ManagedAnimationRecord): Promise<boolean> {
    const token = ++record.activePlaybackToken;
    record.pausedByTrackingLoss = false;

    try {
      await record.video.play();
      if (token !== record.activePlaybackToken || !record.isTracked || this.isDisposed) {
        record.video.pause();
        return false;
      }
      if (record.texture && record.video.readyState >= record.video.HAVE_CURRENT_DATA) {
        record.texture.needsUpdate = true;
      }
      this.activePortraitId = record.portraitId;
      this.emit(record.portraitId, 'playing', null);
      return true;
    } catch (error) {
      const detail = error instanceof Error ? `${error.name}: ${error.message}` : String(error);
      console.error('[EnchantedPortraits:Video] resume play() rejected:', {
        portraitId: record.portraitId,
        url: record.video.currentSrc || record.video.getAttribute('src'),
        error,
      });
      if (token === record.activePlaybackToken) {
        this.emit(
          record.portraitId,
          'error',
          `Unable to resume animation (${detail}).`,
        );
      }
      return false;
    }
  }

  private async startRandomAnimation(config: PortraitConfig): Promise<boolean> {
    if (this.isDisposed) return false;
    const record = this.records.get(config.id);
    if (!record) return false;

    const queued = record.queuedNextAnimation;
    const queuedIsValid =
      queued &&
      config.animations.some((anim) => anim.id === queued.id) &&
      (config.animations.length < 2 || queued.id !== record.lastPlayedAnimationId);
    const nextAnimation = queuedIsValid
      ? queued
      : this.pickNextAnimation(config, record.lastPlayedAnimationId);
    record.queuedNextAnimation = null;

    if (!nextAnimation) {
      this.emit(config.id, 'error', `No animations configured for ${config.displayName}.`);
      return false;
    }

    const token = ++record.activePlaybackToken;
    const cachedBlobUrl = this.getCachedBlobUrl(nextAnimation.videoUrl);
    const resolvedSrc = cachedBlobUrl ?? nextAnimation.videoUrl;

    record.currentAnimation = nextAnimation;
    record.lastPlayedAnimationId = nextAnimation.id;
    record.currentAnimationLoaded = false;
    record.currentAnimationPlayed = false;
    record.currentAnimationFromCache = Boolean(cachedBlobUrl);
    record.pausedByTrackingLoss = false;
    record.video.loop = config.animations.length === 1;
    record.video.muted = config.tracking.videoMuted;
    record.video.poster = nextAnimation.posterImageUrl ?? config.posterImageUrl ?? '';

    this.emit(config.id, 'loading', null);
    record.video.preload = 'auto';
    record.video.src = resolvedSrc;
    record.video.dataset.animationId = nextAnimation.id;
    record.video.load();

    try {
      await record.video.play();
      if (token !== record.activePlaybackToken || !record.isTracked || this.isDisposed) {
        record.video.pause();
        return false;
      }
      record.currentAnimationPlayed = true;
      if (record.texture && record.video.readyState >= record.video.HAVE_CURRENT_DATA) {
        record.currentAnimationLoaded = true;
        record.texture.needsUpdate = true;
      }
      this.activePortraitId = config.id;
      this.emit(config.id, 'playing', null);
      this.scheduleNextClipPreload(record);
      return true;
    } catch (error) {
      // If a cached blob failed unexpectedly, evict it so subsequent attempts stream cleanly.
      if (cachedBlobUrl) {
        const entry = this.videoCache.get(nextAnimation.videoUrl);
        if (entry) {
          URL.revokeObjectURL(entry.blobUrl);
          this.videoCache.delete(nextAnimation.videoUrl);
        }
      }
      const detail = error instanceof Error ? `${error.name}: ${error.message}` : String(error);
      console.error('[EnchantedPortraits:Video] play() rejected:', {
        portraitId: config.id,
        animationId: nextAnimation.id,
        url: nextAnimation.videoUrl,
        fromCache: Boolean(cachedBlobUrl),
        error,
      });
      if (token === record.activePlaybackToken) {
        this.emit(
          config.id,
          'error',
          `Unable to play animation "${nextAnimation.id}" (${detail}).`,
        );
      }
      return false;
    }
  }

  private stopPortrait(portraitId: string): void {
    const record = this.records.get(portraitId);
    if (!record) return;
    record.isTracked = false;
    record.pausedByTrackingLoss = false;
    record.activePlaybackToken += 1;
    record.video.pause();
    if (this.activePortraitId === portraitId) {
      this.activePortraitId = null;
    }
  }

  pauseAll(): void {
    this.records.forEach((_, portraitId) => {
      this.handlePortraitLost(portraitId);
    });
  }

  dispose(): void {
    this.isDisposed = true;
    this.records.forEach((record, portraitId) => {
      this.eventCleanup.get(portraitId)?.();
      record.activePlaybackToken += 1;
      record.video.pause();
      record.video.removeAttribute('src');
      record.video.load();
      record.video.remove();
      record.texture?.dispose();
    });
    this.videoCache.forEach((entry) => {
      URL.revokeObjectURL(entry.blobUrl);
    });
    this.videoCache.clear();
    this.inFlightPrefetches.clear();
    this.hiddenHost?.remove();
    this.hiddenHost = null;
    this.eventCleanup.clear();
    this.records.clear();
    this.listeners.clear();
    this.activePortraitId = null;
  }
}

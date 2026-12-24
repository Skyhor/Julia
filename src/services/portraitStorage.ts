import {
  DEFAULT_MIND_FILE_URL,
  PORTRAIT_CONFIGS,
  type PortraitAnimationConfig,
  type PortraitConfig,
} from '../config/PortraitConfig';

const DB_NAME = 'enchanted_portraits_local';
const DB_VERSION = 1;
const STORE_PORTRAITS = 'portraits';
const STORE_VIDEOS = 'videos';
const STORE_COMPILED = 'compiled';
const COMPILED_KEY = 'active-mind-bundle';

export interface StoredAnimationRecord {
  id: string;
  label: string;
  blob: Blob;
  aspectRatio?: number;
  createdAt: number;
}

export interface StoredPortraitRecord {
  id: string;
  displayName: string;
  subjectRole: string;
  era: string;
  description: string;
  imageBlob: Blob;
  imageWidth: number;
  imageHeight: number;
  createdAt: number;
}

interface StoredCompiledBundle {
  id: string;
  buffer: ArrayBuffer;
  portraitIds: string[];
  updatedAt: number;
}

export interface LoadedPortraitLibrary {
  portraits: PortraitConfig[];
  mindFileUrl: string;
  hasCustomMindBundle: boolean;
  compiledBuffer: ArrayBuffer | null;
  revokeObjectUrls: () => void;
}

function openDatabase(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    if (typeof indexedDB === 'undefined') {
      reject(new Error('IndexedDB is unavailable in this browser.'));
      return;
    }

    const request = indexedDB.open(DB_NAME, DB_VERSION);
    request.onupgradeneeded = () => {
      const db = request.result;
      if (!db.objectStoreNames.contains(STORE_PORTRAITS)) {
        db.createObjectStore(STORE_PORTRAITS, { keyPath: 'id' });
      }
      if (!db.objectStoreNames.contains(STORE_VIDEOS)) {
        const videoStore = db.createObjectStore(STORE_VIDEOS, { keyPath: 'key' });
        videoStore.createIndex('portraitId', 'portraitId', { unique: false });
      }
      if (!db.objectStoreNames.contains(STORE_COMPILED)) {
        db.createObjectStore(STORE_COMPILED, { keyPath: 'id' });
      }
    };
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error ?? new Error('Unable to open local storage.'));
  });
}

function runTransaction<T>(
  db: IDBDatabase,
  stores: string | string[],
  mode: IDBTransactionMode,
  executor: (tx: IDBTransaction) => IDBRequest<T>,
): Promise<T> {
  return new Promise((resolve, reject) => {
    const tx = db.transaction(stores, mode);
    const request = executor(tx);
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error ?? new Error('Local storage request failed.'));
  });
}

interface StoredVideoRow extends StoredAnimationRecord {
  key: string;
  portraitId: string;
}

export async function loadPortraitLibrary(): Promise<LoadedPortraitLibrary> {
  const objectUrls: string[] = [];
  const trackUrl = (url: string): string => {
    objectUrls.push(url);
    return url;
  };
  const revokeObjectUrls = () => {
    objectUrls.forEach((url) => URL.revokeObjectURL(url));
    objectUrls.length = 0;
  };

  try {
    const db = await openDatabase();
    const [storedPortraits, storedVideos, compiled] = await Promise.all([
      runTransaction<StoredPortraitRecord[]>(db, STORE_PORTRAITS, 'readonly', (tx) =>
        tx.objectStore(STORE_PORTRAITS).getAll(),
      ),
      runTransaction<StoredVideoRow[]>(db, STORE_VIDEOS, 'readonly', (tx) =>
        tx.objectStore(STORE_VIDEOS).getAll(),
      ),
      runTransaction<StoredCompiledBundle | undefined>(db, STORE_COMPILED, 'readonly', (tx) =>
        tx.objectStore(STORE_COMPILED).get(COMPILED_KEY),
      ),
    ]);
    db.close();

    const videosByPortrait = new Map<string, PortraitAnimationConfig[]>();
    storedVideos
      .sort((a, b) => a.createdAt - b.createdAt)
      .forEach((row) => {
        const list = videosByPortrait.get(row.portraitId) ?? [];
        list.push({
          id: row.id,
          label: row.label,
          videoUrl: trackUrl(URL.createObjectURL(row.blob)),
          aspectRatio: row.aspectRatio,
          isUserUploaded: true,
        });
        videosByPortrait.set(row.portraitId, list);
      });

    const hasCustomBundle = Boolean(compiled?.buffer && compiled.buffer.byteLength > 0);
    const activeMindUrl = hasCustomBundle
      ? trackUrl(URL.createObjectURL(new Blob([compiled!.buffer], { type: 'application/octet-stream' })))
      : DEFAULT_MIND_FILE_URL;

    // Built-in portraits merged with any user-added MP4 animation clips.
    const mergedBuiltIn: PortraitConfig[] = PORTRAIT_CONFIGS.filter((p) => p.enabled).map(
      (portrait) => {
        const extraVideos = videosByPortrait.get(portrait.id) ?? [];
        return {
          ...portrait,
          animations: [...portrait.animations, ...extraVideos],
          tracking: {
            ...portrait.tracking,
            mindFileUrl: activeMindUrl,
          },
        };
      },
    );

    const userPortraits: PortraitConfig[] = storedPortraits
      .sort((a, b) => a.createdAt - b.createdAt)
      .map((record) => {
        const imageUrl = trackUrl(URL.createObjectURL(record.imageBlob));
        return {
          id: record.id,
          displayName: record.displayName,
          subjectRole: record.subjectRole,
          era: record.era,
          printDimensions: `${record.imageWidth} × ${record.imageHeight} px`,
          description: record.description,
          referenceImageUrl: imageUrl,
          posterImageUrl: imageUrl,
          animations: videosByPortrait.get(record.id) ?? [],
          enabled: true,
          isUserUploaded: true,
          tracking: {
            targetIndex: 0,
            mindFileUrl: activeMindUrl,
            physicalWidthMeters: 0.21,
            aspectRatio:
              record.imageWidth > 0 && record.imageHeight > 0
                ? record.imageWidth / record.imageHeight
                : 3 / 4,
            imageWidth: record.imageWidth,
            imageHeight: record.imageHeight,
            filterMinCF: 0.0001,
            filterBeta: 0.001,
            warmupTolerance: 4,
            missTolerance: 6,
            videoFit: 'cover',
            videoMuted: true,
          },
        };
      });

    const allPortraits = [...mergedBuiltIn, ...userPortraits].map((portrait, index) => {
      // Align targetIndex with the exact order saved in the compiled .mind bundle.
      const indexInBundle =
        hasCustomBundle && compiled?.portraitIds?.length
          ? compiled.portraitIds.indexOf(portrait.id)
          : index;
      return {
        ...portrait,
        tracking: {
          ...portrait.tracking,
          targetIndex: indexInBundle >= 0 ? indexInBundle : index,
          mindFileUrl: activeMindUrl,
        },
      };
    });

    return {
      portraits: allPortraits,
      mindFileUrl: activeMindUrl,
      hasCustomMindBundle: hasCustomBundle,
      compiledBuffer: compiled?.buffer ?? null,
      revokeObjectUrls,
    };
  } catch {
    return {
      portraits: PORTRAIT_CONFIGS.filter((p) => p.enabled),
      mindFileUrl: DEFAULT_MIND_FILE_URL,
      hasCustomMindBundle: false,
      compiledBuffer: null,
      revokeObjectUrls,
    };
  }
}

export async function saveUploadedPortrait(
  record: StoredPortraitRecord,
  animations: StoredAnimationRecord[],
): Promise<void> {
  const db = await openDatabase();
  try {
    await runTransaction(db, STORE_PORTRAITS, 'readwrite', (tx) =>
      tx.objectStore(STORE_PORTRAITS).put(record),
    );
    for (const anim of animations) {
      const row: StoredVideoRow = {
        ...anim,
        key: `${record.id}::${anim.id}`,
        portraitId: record.id,
      };
      await runTransaction(db, STORE_VIDEOS, 'readwrite', (tx) =>
        tx.objectStore(STORE_VIDEOS).put(row),
      );
    }
  } finally {
    db.close();
  }
}

export async function addAnimationToPortrait(
  portraitId: string,
  animation: StoredAnimationRecord,
): Promise<void> {
  const db = await openDatabase();
  try {
    const row: StoredVideoRow = {
      ...animation,
      key: `${portraitId}::${animation.id}`,
      portraitId,
    };
    await runTransaction(db, STORE_VIDEOS, 'readwrite', (tx) =>
      tx.objectStore(STORE_VIDEOS).put(row),
    );
  } finally {
    db.close();
  }
}

export async function deleteUploadedAnimation(
  portraitId: string,
  animationId: string,
): Promise<void> {
  const db = await openDatabase();
  try {
    await runTransaction(db, STORE_VIDEOS, 'readwrite', (tx) =>
      tx.objectStore(STORE_VIDEOS).delete(`${portraitId}::${animationId}`),
    );
  } finally {
    db.close();
  }
}

export async function deleteUploadedPortrait(portraitId: string): Promise<void> {
  const db = await openDatabase();
  try {
    const videos = await runTransaction<StoredVideoRow[]>(db, STORE_VIDEOS, 'readonly', (tx) =>
      tx.objectStore(STORE_VIDEOS).getAll(),
    );
    for (const video of videos) {
      if (video.portraitId === portraitId) {
        await runTransaction(db, STORE_VIDEOS, 'readwrite', (tx) =>
          tx.objectStore(STORE_VIDEOS).delete(video.key),
        );
      }
    }
    await runTransaction(db, STORE_PORTRAITS, 'readwrite', (tx) =>
      tx.objectStore(STORE_PORTRAITS).delete(portraitId),
    );
  } finally {
    db.close();
  }
}

export async function saveCompiledMindBundle(
  buffer: ArrayBuffer,
  portraitIds: string[],
): Promise<void> {
  const db = await openDatabase();
  try {
    const record: StoredCompiledBundle = {
      id: COMPILED_KEY,
      buffer,
      portraitIds,
      updatedAt: Date.now(),
    };
    await runTransaction(db, STORE_COMPILED, 'readwrite', (tx) =>
      tx.objectStore(STORE_COMPILED).put(record),
    );
  } finally {
    db.close();
  }
}

export async function clearCompiledMindBundle(): Promise<void> {
  const db = await openDatabase();
  try {
    await runTransaction(db, STORE_COMPILED, 'readwrite', (tx) =>
      tx.objectStore(STORE_COMPILED).delete(COMPILED_KEY),
    );
  } finally {
    db.close();
  }
}

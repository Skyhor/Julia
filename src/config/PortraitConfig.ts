/**
 * Centralized multi-portrait configuration for Enchanted Portraits.
 *
 * Portrait 0 is pre-configured with the real uploaded portrait image, its
 * compiled MindAR v2 `.mind` descriptor bundle (`/targets/portraits.mind`),
 * and its associated MP4 animation video.
 *
 * Additional portraits and MP4 clips can be added directly here or uploaded
 * locally at runtime through the Portrait Studio (stored in IndexedDB).
 */

export type VideoFitMode = 'cover' | 'contain' | 'fill';

export interface PortraitAnimationConfig {
  /** Unique identifier within this portrait's animation pool. */
  id: string;
  /** Optional descriptive label for cataloging. */
  label: string;
  /** Optional short description of the animation movement. */
  description?: string;
  /** URL (bundled path or local object URL) to the HTML5 MP4/WebM video clip. */
  videoUrl: string;
  /** Optional poster image displayed while this clip buffers. */
  posterImageUrl?: string;
  /** Original video aspect ratio (width / height) if known. */
  aspectRatio?: number;
  /** True when uploaded by the user in the browser (stored in IndexedDB). */
  isUserUploaded?: boolean;
}

export interface PortraitTrackingConfig {
  /** Index of the target inside the compiled `.mind` descriptor bundle. */
  targetIndex: number;
  /** URL to the compiled MindAR `.mind` target file. */
  mindFileUrl: string;
  /** Approximate physical print width in meters for reference scaling. */
  physicalWidthMeters: number;
  /** Exact portrait reference image aspect ratio (width / height). */
  aspectRatio: number;
  /** Natural pixel width of the reference portrait image. */
  imageWidth?: number;
  /** Natural pixel height of the reference portrait image. */
  imageHeight?: number;
  /** OneEuroFilter minimum cutoff frequency (lower = smoother, higher = snappier). */
  filterMinCF: number;
  /** OneEuroFilter speed coefficient for reducing lag during fast pans. */
  filterBeta: number;
  /** Consecutive detected frames required before confirming target lock. */
  warmupTolerance: number;
  /** Consecutive missed frames tolerated before emitting target lost. */
  missTolerance: number;
  /** Video scaling strategy inside the tracked portrait boundaries. */
  videoFit: VideoFitMode;
  /** Keep muted by default to comply with iOS Safari and Android Chrome autoplay rules. */
  videoMuted: boolean;
}

export interface PortraitConfig {
  /** Unique, stable identifier used across tracking and animation managers. */
  id: string;
  /** Human-readable display title shown in the gallery. */
  displayName: string;
  /** Concise curatorial subtitle or subject label. */
  subjectRole: string;
  /** Historical era or collection label for the gallery plate. */
  era: string;
  /** Physical print guide dimensions (for printing the reference portrait). */
  printDimensions: string;
  /** Short note shown on the gallery plate. */
  description: string;
  /** Reference image used for physical printing and MindAR target compilation. */
  referenceImageUrl: string;
  /** Optional static poster displayed while video metadata buffers. */
  posterImageUrl?: string;
  /**
   * Ordered pool of animation clips exclusive to this portrait.
   * Playback automatically selects one at random and rotates on completion.
   */
  animations: readonly PortraitAnimationConfig[];
  /** Toggle availability without deleting an entry. */
  enabled: boolean;
  /** True when the portrait itself was created locally via Portrait Studio. */
  isUserUploaded?: boolean;
  /** Local image tracking and video mapping parameters. */
  tracking: PortraitTrackingConfig;
}

export const DEFAULT_MIND_FILE_URL = '/targets/portraits.mind';

export const HERO_GALLERY_BACKDROP_URL =
  '/src/assets/images/hero_gallery_backdrop_1798014001905.jpg';

const withBaseUrl = (assetPath: string): string =>
  `${import.meta.env.BASE_URL}${assetPath.replace(/^\/+/, '')}`;

/**
 * Centralized list of pre-packaged animations for the primary portrait.
 *
 * To add a new animation:
 * 1. Place the MP4 file (H.264 / yuv420p recommended) inside `public/assets/aistudio/`.
 * 2. Append an entry below with a unique `id`, `label`, optional `description`,
 *    and `videoUrl: withBaseUrl('assets/aistudio/<filename>.mp4')`.
 *
 * The random selector automatically includes every entry here and avoids
 * playing the same animation twice in a row when 2+ animations are present.
 */
export const STARLIGHT_PORTRAIT_ANIMATIONS: readonly PortraitAnimationConfig[] = [
  {
    id: 'smiling-and-waving',
    label: 'Smiling and Waving',
    description: 'Reference animation where the subject smiles warmly and waves.',
    videoUrl: withBaseUrl('assets/aistudio/Woman_smiling_and_waving_f1cde0ef_69932a78.mp4'),
    aspectRatio: 720 / 1280,
  },
  {
    id: 'casting-magical-spell',
    label: 'Casting a Magical Spell',
    description: 'Raises her wand to unleash swirling golden sparkles and glowing butterflies.',
    videoUrl: withBaseUrl('assets/aistudio/Woman_casting_magical_spell_e0b604f9_25da57e4.mp4'),
    aspectRatio: 720 / 1280,
  },
  {
    id: 'owl-post-delivery',
    label: 'Owl Post Delivery',
    description: 'A white barn owl swoops down carrying a wax-sealed letter onto the books.',
    videoUrl: withBaseUrl(
      'assets/aistudio/fotor-video_remover_object-preview-20261223153438_fca312b6.mp4',
    ),
    aspectRatio: 768 / 1024,
  },
  {
    id: 'potion-puff',
    label: 'Brewing a Potion',
    description: 'Waves her wand over a green potion bottle, puffing green smoke before smiling.',
    videoUrl: withBaseUrl('assets/aistudio/28252d8e3d254fb18eff434e37df53fd_20c197d6.mp4'),
    aspectRatio: 768 / 1024,
  },
  {
    id: 'invisibility-cloak',
    label: 'Invisibility Cloak',
    description: 'Pulls a shimmering invisibility cloak over her shoulders so the room shows through.',
    videoUrl: withBaseUrl('assets/aistudio/bbef6ae7f7384a87b03c613cf5028ee1_ea2cd5c7.mp4'),
    aspectRatio: 768 / 1024,
  },
] as const;

/**
 * Primary built-in portrait registry.
 *
 * `targetIndex: 0` matches the exact compiled MindAR v2 target stored in
 * `/public/targets/portraits.mind` (672×886, 3,721 features, 87 tracking points).
 */
export const PORTRAIT_CONFIGS: readonly PortraitConfig[] = [
  {
    id: 'enchanted-library-portrait',
    displayName: 'Starlight Portrait',
    subjectRole: 'First Enchanted Painting',
    era: 'Active Target',
    printDimensions: '672 × 886 px',
    description:
      'Compiled reference painting paired with its live MP4 animation anchored inside the frame.',
    referenceImageUrl: '/assets/aistudio/IMG_20261223_092128_4f95f14a.jpg',
    posterImageUrl: withBaseUrl('assets/aistudio/IMG_20261223_092128_4f95f14a.jpg'),
    animations: STARLIGHT_PORTRAIT_ANIMATIONS,
    enabled: true,
    isUserUploaded: false,
    tracking: {
      targetIndex: 0,
      mindFileUrl: DEFAULT_MIND_FILE_URL,
      physicalWidthMeters: 0.21,
      aspectRatio: 672 / 886,
      imageWidth: 672,
      imageHeight: 886,
      filterMinCF: 0.0001,
      filterBeta: 0.001,
      warmupTolerance: 4,
      missTolerance: 6,
      videoFit: 'cover',
      videoMuted: true,
    },
  },
] as const;

export const DEFAULT_PORTRAIT_ID = PORTRAIT_CONFIGS[0].id;

export function getEnabledPortraits(): PortraitConfig[] {
  return PORTRAIT_CONFIGS.filter((portrait) => portrait.enabled);
}

export function getPortraitById(
  portraitId: string | null | undefined,
  collection: readonly PortraitConfig[] = PORTRAIT_CONFIGS,
): PortraitConfig | undefined {
  if (!portraitId) return undefined;
  return collection.find((portrait) => portrait.id === portraitId);
}

export function getPortraitByTargetIndex(
  targetIndex: number,
  collection: readonly PortraitConfig[] = PORTRAIT_CONFIGS,
): PortraitConfig | undefined {
  return collection.find(
    (portrait) => portrait.enabled && portrait.tracking.targetIndex === targetIndex,
  );
}

export function getPortraitAnimations(config: PortraitConfig): readonly PortraitAnimationConfig[] {
  return config.animations;
}

export function validatePortraitConfig(config: PortraitConfig): string[] {
  const issues: string[] = [];
  if (!config.id.trim()) issues.push('Missing unique portrait id.');
  if (!config.displayName.trim()) issues.push(`Portrait "${config.id}" is missing displayName.`);
  if (!config.referenceImageUrl.trim()) {
    issues.push(`Portrait "${config.id}" is missing referenceImageUrl.`);
  }
  if (!config.animations.length) {
    issues.push(`Portrait "${config.id}" has no configured animations.`);
  } else {
    const seenIds = new Set<string>();
    config.animations.forEach((anim) => {
      if (!anim.id.trim() || !anim.videoUrl.trim()) {
        issues.push(`Portrait "${config.id}" contains an incomplete animation entry.`);
      } else if (seenIds.has(anim.id)) {
        issues.push(`Portrait "${config.id}" has duplicate animation id "${anim.id}".`);
      } else {
        seenIds.add(anim.id);
      }
    });
  }
  if (config.tracking.targetIndex < 0) {
    issues.push(`Portrait "${config.id}" has an invalid targetIndex.`);
  }
  if (config.tracking.aspectRatio <= 0) {
    issues.push(`Portrait "${config.id}" has an invalid aspectRatio.`);
  }
  return issues;
}

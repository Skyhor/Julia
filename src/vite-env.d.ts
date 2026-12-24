declare module 'virtual:portraits-mind' {
  export const MIND_TARGET_BYTE_LENGTH: number;
  export const MIND_TARGET_SOURCE: string;
  export function loadBundledMindBuffer(): ArrayBuffer;
}

import React, { useEffect, useRef, useState } from 'react';
import {
  ArrowLeft,
  Camera,
  Download,
  Film,
  ImagePlus,
  Loader2,
  Plus,
  Trash2,
} from 'lucide-react';
import type { PortraitConfig } from '../config/PortraitConfig';
import {
  compileMindTargetsFromUrls,
  loadImageElement,
  readVideoMetadata,
} from '../managers/MindARCompiler';
import {
  addAnimationToPortrait,
  clearCompiledMindBundle,
  deleteUploadedAnimation,
  deleteUploadedPortrait,
  saveCompiledMindBundle,
  saveUploadedPortrait,
  type StoredAnimationRecord,
} from '../services/portraitStorage';

interface PortraitStudioProps {
  portraits: PortraitConfig[];
  mindFileUrl: string;
  hasCustomMindBundle: boolean;
  compiledBuffer: ArrayBuffer | null;
  onLibraryChanged: () => Promise<void>;
  onOpenCamera: () => void;
  onBackHome: () => void;
}

interface PendingVideo {
  id: string;
  label: string;
  file: File;
  aspectRatio: number;
  width: number;
  height: number;
  duration: number;
}

const ACCEPTED_IMAGE_TYPES = ['image/jpeg', 'image/png', 'image/webp'];

function slugifyId(name: string): string {
  const base = name
    .toLowerCase()
    .trim()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 36);
  return `${base || 'portrait'}-${Date.now().toString(36)}`;
}

export const PortraitStudio: React.FC<PortraitStudioProps> = ({
  portraits,
  mindFileUrl,
  hasCustomMindBundle,
  compiledBuffer,
  onLibraryChanged,
  onOpenCamera,
  onBackHome,
}) => {
  const [title, setTitle] = useState('');
  const [subtitle, setSubtitle] = useState('');
  const [imageFile, setImageFile] = useState<File | null>(null);
  const [imagePreviewUrl, setImagePreviewUrl] = useState<string | null>(null);
  const [imageDims, setImageDims] = useState<{ width: number; height: number } | null>(null);
  const [pendingVideos, setPendingVideos] = useState<PendingVideo[]>([]);
  const [isCompiling, setIsCompiling] = useState(false);
  const [compileProgress, setCompileProgress] = useState(0);
  const [statusMessage, setStatusMessage] = useState<string | null>(null);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [busyPortraitId, setBusyPortraitId] = useState<string | null>(null);

  const imageInputRef = useRef<HTMLInputElement | null>(null);
  const videoInputRef = useRef<HTMLInputElement | null>(null);

  useEffect(() => {
    return () => {
      if (imagePreviewUrl) {
        URL.revokeObjectURL(imagePreviewUrl);
      }
    };
  }, [imagePreviewUrl]);

  const handleImageSelected = async (event: React.ChangeEvent<HTMLInputElement>) => {
    const file = event.target.files?.[0];
    event.target.value = '';
    if (!file) return;

    setErrorMessage(null);
    setStatusMessage(null);

    if (!ACCEPTED_IMAGE_TYPES.includes(file.type) && !/\.(jpe?g|png|webp)$/i.test(file.name)) {
      setErrorMessage('Please upload a JPG, JPEG, PNG, or WEBP portrait image.');
      return;
    }

    const previewUrl = URL.createObjectURL(file);
    try {
      const img = await loadImageElement(previewUrl);
      if (imagePreviewUrl) URL.revokeObjectURL(imagePreviewUrl);
      setImageFile(file);
      setImagePreviewUrl(previewUrl);
      setImageDims({ width: img.naturalWidth, height: img.naturalHeight });
      if (!title.trim()) {
        const cleanName = file.name.replace(/\.[^.]+$/, '').replace(/[_-]+/g, ' ').trim();
        setTitle(cleanName || 'New Portrait');
      }
    } catch {
      URL.revokeObjectURL(previewUrl);
      setErrorMessage('Could not decode the selected image. Try another JPG, PNG, or WEBP file.');
    }
  };

  const handleVideoFilesSelected = async (event: React.ChangeEvent<HTMLInputElement>) => {
    const files = Array.from(event.target.files ?? []);
    event.target.value = '';
    if (!files.length) return;

    setErrorMessage(null);
    setStatusMessage(null);

    const added: PendingVideo[] = [];
    for (const file of files) {
      if (file.type !== 'video/mp4' && !/\.mp4$/i.test(file.name)) {
        setErrorMessage(`"${file.name}" is not an MP4 video. Only MP4 files are supported.`);
        continue;
      }
      try {
        const meta = await readVideoMetadata(file);
        added.push({
          id: `clip-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 6)}`,
          label: file.name.replace(/\.[^.]+$/, '').replace(/[_-]+/g, ' ').trim() || 'Animation Clip',
          file,
          aspectRatio: meta.aspectRatio,
          width: meta.width,
          height: meta.height,
          duration: meta.duration,
        });
      } catch (err) {
        setErrorMessage(
          err instanceof Error ? err.message : `Unable to read "${file.name}".`,
        );
      }
    }

    if (added.length) {
      setPendingVideos((prev) => [...prev, ...added]);
    }
  };

  const handleCompileAndSave = async (event: React.FormEvent) => {
    event.preventDefault();
    setErrorMessage(null);
    setStatusMessage(null);

    if (!imageFile || !imagePreviewUrl || !imageDims) {
      setErrorMessage('Upload a portrait reference image first.');
      return;
    }
    if (!pendingVideos.length) {
      setErrorMessage('Add at least one MP4 animation video for this portrait.');
      return;
    }

    const portraitId = slugifyId(title);
    const displayName = title.trim() || 'Untitled Portrait';

    setIsCompiling(true);
    setCompileProgress(0);

    try {
      // Compile all active portrait images + the new portrait into one real MindAR `.mind` bundle
      // so every configured portrait tracks simultaneously with zero mock targets.
      const orderedUrls = [...portraits.map((p) => p.referenceImageUrl), imagePreviewUrl];
      const orderedIds = [...portraits.map((p) => p.id), portraitId];

      const compiled = await compileMindTargetsFromUrls(orderedUrls, (percent) => {
        setCompileProgress(Math.round(percent));
      });

      const animations: StoredAnimationRecord[] = pendingVideos.map((vid) => ({
        id: vid.id,
        label: vid.label,
        blob: vid.file,
        aspectRatio: vid.aspectRatio,
        createdAt: Date.now(),
      }));

      await saveUploadedPortrait(
        {
          id: portraitId,
          displayName,
          subjectRole: subtitle.trim() || 'Custom Enchanted Painting',
          era: 'Custom Upload',
          description: `Uploaded reference portrait (${imageDims.width}×${imageDims.height}) with locally compiled MindAR tracking.`,
          imageBlob: imageFile,
          imageWidth: imageDims.width,
          imageHeight: imageDims.height,
          createdAt: Date.now(),
        },
        animations,
      );

      await saveCompiledMindBundle(compiled.buffer, orderedIds);
      await onLibraryChanged();

      if (imagePreviewUrl) URL.revokeObjectURL(imagePreviewUrl);
      setImageFile(null);
      setImagePreviewUrl(null);
      setImageDims(null);
      setPendingVideos([]);
      setTitle('');
      setSubtitle('');
      setStatusMessage(
        `Saved "${displayName}" and compiled real MindAR tracking targets (${Math.round(compiled.buffer.byteLength / 1024)} KB).`,
      );
    } catch (err) {
      setErrorMessage(
        err instanceof Error
          ? err.message
          : 'Failed to compile the MindAR target file in the browser.',
      );
    } finally {
      setIsCompiling(false);
    }
  };

  const handleAddClipToPortrait = async (
    portrait: PortraitConfig,
    event: React.ChangeEvent<HTMLInputElement>,
  ) => {
    const file = event.target.files?.[0];
    event.target.value = '';
    if (!file) return;

    setErrorMessage(null);
    setStatusMessage(null);

    if (file.type !== 'video/mp4' && !/\.mp4$/i.test(file.name)) {
      setErrorMessage('Only MP4 video files are supported.');
      return;
    }

    setBusyPortraitId(portrait.id);
    try {
      const meta = await readVideoMetadata(file);
      const label =
        file.name.replace(/\.[^.]+$/, '').replace(/[_-]+/g, ' ').trim() || 'Animation Clip';
      await addAnimationToPortrait(portrait.id, {
        id: `clip-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 6)}`,
        label,
        blob: file,
        aspectRatio: meta.aspectRatio,
        createdAt: Date.now(),
      });
      await onLibraryChanged();
      setStatusMessage(`Added "${label}" to ${portrait.displayName}. Random rotation updated.`);
    } catch (err) {
      setErrorMessage(err instanceof Error ? err.message : 'Unable to add MP4 video.');
    } finally {
      setBusyPortraitId(null);
    }
  };

  const handleDeleteClip = async (portraitId: string, animationId: string) => {
    setBusyPortraitId(portraitId);
    setErrorMessage(null);
    try {
      await deleteUploadedAnimation(portraitId, animationId);
      await onLibraryChanged();
    } catch {
      setErrorMessage('Could not remove animation clip.');
    } finally {
      setBusyPortraitId(null);
    }
  };

  const handleDeletePortrait = async (portrait: PortraitConfig) => {
    setBusyPortraitId(portrait.id);
    setErrorMessage(null);
    setStatusMessage(null);
    try {
      const remaining = portraits.filter((item) => item.id !== portrait.id);
      await deleteUploadedPortrait(portrait.id);

      const hasRemainingCustom = remaining.some((item) => item.isUserUploaded);
      if (!hasRemainingCustom) {
        await clearCompiledMindBundle();
      } else if (remaining.length > 0) {
        const compiled = await compileMindTargetsFromUrls(
          remaining.map((item) => item.referenceImageUrl),
          (percent) => setCompileProgress(Math.round(percent)),
        );
        await saveCompiledMindBundle(
          compiled.buffer,
          remaining.map((item) => item.id),
        );
      }
      await onLibraryChanged();
      setStatusMessage(`Removed "${portrait.displayName}" and updated tracking targets.`);
    } catch {
      setErrorMessage('Could not remove portrait and rebuild tracking targets.');
    } finally {
      setBusyPortraitId(null);
    }
  };

  const handleDownloadMindBundle = async () => {
    try {
      let blob: Blob;
      if (compiledBuffer) {
        blob = new Blob([compiledBuffer], { type: 'application/octet-stream' });
      } else {
        const response = await fetch(mindFileUrl);
        if (!response.ok) throw new Error('Target bundle unavailable.');
        blob = await response.blob();
      }
      const downloadUrl = URL.createObjectURL(blob);
      const anchor = document.createElement('a');
      anchor.href = downloadUrl;
      anchor.download = 'portraits.mind';
      document.body.appendChild(anchor);
      anchor.click();
      anchor.remove();
      URL.revokeObjectURL(downloadUrl);
    } catch {
      setErrorMessage('Unable to download the compiled .mind file.');
    }
  };

  return (
    <div className="min-h-[100dvh] bg-[#0b0a09] text-[#ece3cf]">
      <header className="safe-top sticky top-0 z-20 border-b border-[#241f18] bg-[#0b0a09]/92 px-4 pb-3 sm:px-8">
        <div className="mx-auto flex max-w-6xl items-center justify-between gap-4">
          <button
            type="button"
            onClick={onBackHome}
            className="inline-flex min-h-[44px] items-center gap-2 whitespace-nowrap text-sm font-medium text-[#cdc2ac] transition-colors hover:text-[#dfc07f] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#c8a258]"
          >
            <ArrowLeft className="h-4 w-4 shrink-0" aria-hidden="true" />
            <span>Back</span>
          </button>

          <h1 className="font-display text-xl font-medium text-[#ece3cf] sm:text-2xl">
            Portrait Studio
          </h1>

          <button
            type="button"
            onClick={onOpenCamera}
            className="inline-flex min-h-[40px] items-center gap-1.5 whitespace-nowrap border border-[#7c6434]/70 bg-[#17130e] px-3.5 py-2 text-xs font-medium text-[#dfc07f] transition-colors hover:border-[#c8a258] hover:bg-[#221c14] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#c8a258]"
          >
            <Camera className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
            <span>Open Camera</span>
          </button>
        </div>
      </header>

      <main className="safe-bottom mx-auto max-w-6xl px-5 py-10 sm:px-8 sm:py-12">
        {(statusMessage || errorMessage) && (
          <div
            role={errorMessage ? 'alert' : 'status'}
            className={`mb-8 border px-4 py-3 text-sm ${
              errorMessage
                ? 'border-[#8f4339] bg-[#1e1210] text-[#f0c7c0]'
                : 'border-[#7c6434] bg-[#17130d] text-[#ece3cf]'
            }`}
          >
            {errorMessage ?? statusMessage}
          </div>
        )}

        <div className="grid grid-cols-1 gap-10 lg:grid-cols-12">
          {/* Upload & compile form */}
          <section className="lg:col-span-5">
            <form
              onSubmit={(event) => void handleCompileAndSave(event)}
              className="border border-[#2d271e] bg-[#13110e] p-6 portrait-plate-shadow"
            >
              <h2 className="font-display text-2xl font-medium text-[#ece3cf]">
                Add Portrait Target
              </h2>
              <p className="mt-1.5 text-sm leading-relaxed text-[#9e9482]">
                Upload a painting (JPG, PNG, or WEBP) and one or more MP4 animations. Targets compile locally in your browser into a real MindAR `.mind` file.
              </p>

              <div className="mt-6 space-y-4">
                <div>
                  <label htmlFor="portrait-title" className="block text-xs font-medium text-[#cdc2ac]">
                    Portrait Title
                  </label>
                  <input
                    id="portrait-title"
                    type="text"
                    value={title}
                    onChange={(event) => setTitle(event.target.value)}
                    placeholder="e.g. Library Witch Portrait"
                    className="mt-1.5 min-h-[44px] w-full border border-[#2d271e] bg-[#0b0a09] px-3.5 text-sm text-[#ece3cf] placeholder:text-[#6f6657] focus:border-[#c8a258] focus:outline-none"
                  />
                </div>

                <div>
                  <label htmlFor="portrait-role" className="block text-xs font-medium text-[#cdc2ac]">
                    Subtitle (optional)
                  </label>
                  <input
                    id="portrait-role"
                    type="text"
                    value={subtitle}
                    onChange={(event) => setSubtitle(event.target.value)}
                    placeholder="e.g. Second Floor Corridor"
                    className="mt-1.5 min-h-[44px] w-full border border-[#2d271e] bg-[#0b0a09] px-3.5 text-sm text-[#ece3cf] placeholder:text-[#6f6657] focus:border-[#c8a258] focus:outline-none"
                  />
                </div>

                {/* Reference Image Upload */}
                <div>
                  <span className="block text-xs font-medium text-[#cdc2ac]">
                    Reference Portrait Image
                  </span>
                  <input
                    ref={imageInputRef}
                    type="file"
                    accept=".jpg,.jpeg,.png,.webp,image/jpeg,image/png,image/webp"
                    onChange={(event) => void handleImageSelected(event)}
                    className="sr-only"
                  />
                  <button
                    type="button"
                    onClick={() => imageInputRef.current?.click()}
                    className="mt-1.5 flex w-full items-center gap-3 border border-dashed border-[#463b2b] bg-[#0e0c0a] p-4 text-left transition-colors hover:border-[#c8a258] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#c8a258]"
                  >
                    {imagePreviewUrl ? (
                      <img
                        src={imagePreviewUrl}
                        alt="Uploaded portrait preview"
                        className="h-20 w-16 shrink-0 border border-[#2d271e] object-cover"
                      />
                    ) : (
                      <div className="flex h-16 w-14 shrink-0 items-center justify-center border border-[#2d271e] bg-[#16130f] text-[#c8a258]">
                        <ImagePlus className="h-5 w-5" aria-hidden="true" />
                      </div>
                    )}
                    <div className="min-w-0 flex-1">
                      <p className="truncate text-sm font-medium text-[#ece3cf]">
                        {imageFile ? imageFile.name : 'Choose JPG, JPEG, PNG, or WEBP'}
                      </p>
                      <p className="mt-0.5 text-xs text-[#9e9482] tabular-nums">
                        {imageDims
                          ? `${imageDims.width} × ${imageDims.height} px · aspect ratio preserved`
                          : 'Original quality and aspect ratio preserved'}
                      </p>
                    </div>
                  </button>
                </div>

                {/* Animation MP4 Upload */}
                <div>
                  <span className="block text-xs font-medium text-[#cdc2ac]">
                    Animation Videos (MP4)
                  </span>
                  <input
                    ref={videoInputRef}
                    type="file"
                    accept=".mp4,video/mp4"
                    multiple
                    onChange={(event) => void handleVideoFilesSelected(event)}
                    className="sr-only"
                  />
                  <button
                    type="button"
                    onClick={() => videoInputRef.current?.click()}
                    className="mt-1.5 flex min-h-[48px] w-full items-center justify-center gap-2 border border-dashed border-[#463b2b] bg-[#0e0c0a] px-4 py-3 text-sm font-medium text-[#cdc2ac] transition-colors hover:border-[#c8a258] hover:text-[#ece3cf] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#c8a258]"
                  >
                    <Film className="h-4 w-4 text-[#c8a258]" aria-hidden="true" />
                    <span>Add MP4 Animation Video</span>
                  </button>

                  {pendingVideos.length > 0 && (
                    <ul className="mt-3 divide-y divide-[#221e17] border border-[#241f18] bg-[#0e0c0a] px-3">
                      {pendingVideos.map((vid) => (
                        <li key={vid.id} className="flex items-center justify-between gap-2 py-2.5 text-xs">
                          <div className="min-w-0">
                            <p className="truncate font-medium text-[#ece3cf]">{vid.label}</p>
                            <p className="text-[#9e9482] tabular-nums">
                              {vid.width}×{vid.height} · {vid.duration.toFixed(1)}s
                            </p>
                          </div>
                          <button
                            type="button"
                            onClick={() =>
                              setPendingVideos((prev) => prev.filter((item) => item.id !== vid.id))
                            }
                            aria-label={`Remove ${vid.label}`}
                            className="flex h-9 w-9 items-center justify-center text-[#9e9482] hover:text-[#ece3cf]"
                          >
                            <Trash2 className="h-4 w-4" aria-hidden="true" />
                          </button>
                        </li>
                      ))}
                    </ul>
                  )}
                </div>
              </div>

              {isCompiling && (
                <div className="mt-5">
                  <div className="flex items-center justify-between text-xs text-[#cdc2ac]">
                    <span>Compiling MindAR target locally...</span>
                    <span className="tabular-nums">{compileProgress}%</span>
                  </div>
                  <div className="mt-2 h-1.5 w-full overflow-hidden bg-[#221e17]">
                    <div
                      className="h-full bg-[#c8a258] transition-all duration-150"
                      style={{ width: `${compileProgress}%` }}
                    />
                  </div>
                </div>
              )}

              <button
                type="submit"
                disabled={isCompiling}
                className="mt-6 flex min-h-[48px] w-full items-center justify-center gap-2 whitespace-nowrap bg-[#c8a258] px-6 py-3 text-sm font-semibold text-[#0b0a09] transition-colors hover:bg-[#dfc07f] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#dfc07f] disabled:cursor-wait disabled:opacity-70"
              >
                {isCompiling ? (
                  <>
                    <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />
                    <span>Compiling Target...</span>
                  </>
                ) : (
                  <span>Compile Target &amp; Save Portrait</span>
                )}
              </button>
            </form>
          </section>

          {/* Existing configured portraits & clip management */}
          <section className="lg:col-span-7">
            <div className="flex flex-wrap items-end justify-between gap-4 border-b border-[#221e17] pb-4">
              <div>
                <h2 className="font-display text-2xl font-medium text-[#ece3cf]">
                  Active Targets
                </h2>
                <p className="mt-1 text-xs text-[#9e9482]">
                  {hasCustomMindBundle
                    ? 'Using local browser-compiled .mind bundle from IndexedDB'
                    : 'Using built-in compiled .mind target bundle'}
                </p>
              </div>
              <button
                type="button"
                onClick={() => void handleDownloadMindBundle()}
                className="inline-flex min-h-[40px] items-center gap-1.5 whitespace-nowrap border border-[#2d271e] bg-[#13110e] px-3.5 py-2 text-xs font-medium text-[#cdc2ac] transition-colors hover:border-[#7c6434] hover:text-[#ece3cf]"
              >
                <Download className="h-3.5 w-3.5" aria-hidden="true" />
                <span>Download .mind</span>
              </button>
            </div>

            <div className="mt-6 space-y-6">
              {portraits.map((portrait) => {
                const isBusy = busyPortraitId === portrait.id;
                return (
                  <article
                    key={portrait.id}
                    className="border border-[#2d271e] bg-[#13110e] p-5 portrait-plate-shadow"
                  >
                    <div className="flex flex-col gap-5 sm:flex-row">
                      <div className="w-full shrink-0 overflow-hidden border border-[#2d271e] bg-[#0b0a09] sm:w-32">
                        <img
                          src={portrait.referenceImageUrl}
                          alt={portrait.displayName}
                          referrerPolicy="no-referrer"
                          className="aspect-[3/4] h-full w-full object-cover"
                        />
                      </div>

                      <div className="min-w-0 flex-1">
                        <div className="flex items-start justify-between gap-3">
                          <div className="min-w-0">
                            <p className="text-xs text-[#9e9482] tabular-nums">
                              <span>Target {portrait.tracking.targetIndex}</span>
                              <span aria-hidden="true" className="mx-1.5">·</span>
                              <span>{portrait.printDimensions}</span>
                            </p>
                            <h3 className="mt-1 font-display text-2xl font-medium text-[#ece3cf]">
                              {portrait.displayName}
                            </h3>
                            <p className="text-xs text-[#c8a258]">{portrait.subjectRole}</p>
                          </div>

                          {portrait.isUserUploaded && (
                            <button
                              type="button"
                              disabled={isBusy}
                              onClick={() => void handleDeletePortrait(portrait)}
                              aria-label={`Delete ${portrait.displayName}`}
                              className="flex h-10 w-10 shrink-0 items-center justify-center border border-[#2d271e] text-[#9e9482] transition-colors hover:border-[#8f4339] hover:text-[#f0c7c0] disabled:opacity-50"
                            >
                              <Trash2 className="h-4 w-4" aria-hidden="true" />
                            </button>
                          )}
                        </div>

                        {/* Associated animation video clips */}
                        <div className="mt-4 border-t border-[#221e17] pt-3">
                          <div className="flex items-center justify-between gap-2">
                            <p className="text-xs font-medium text-[#cdc2ac] tabular-nums">
                              Animation Videos ({portrait.animations.length})
                            </p>
                            <label className="inline-flex min-h-[36px] cursor-pointer items-center gap-1.5 border border-[#2d271e] bg-[#0e0c0a] px-3 text-xs font-medium text-[#dfc07f] transition-colors hover:border-[#c8a258]">
                              <Plus className="h-3.5 w-3.5" aria-hidden="true" />
                              <span>Add MP4</span>
                              <input
                                type="file"
                                accept=".mp4,video/mp4"
                                disabled={isBusy}
                                onChange={(event) => void handleAddClipToPortrait(portrait, event)}
                                className="sr-only"
                              />
                            </label>
                          </div>

                          <ul className="mt-2.5 space-y-2">
                            {portrait.animations.map((anim) => (
                              <li
                                key={anim.id}
                                className="flex items-center justify-between gap-3 border border-[#221e17] bg-[#0e0c0a] px-3 py-2 text-xs"
                              >
                                <div className="flex min-w-0 items-center gap-2.5">
                                  <Film className="h-3.5 w-3.5 shrink-0 text-[#c8a258]" aria-hidden="true" />
                                  <span className="truncate text-[#ece3cf]">{anim.label}</span>
                                </div>
                                {anim.isUserUploaded && portrait.animations.length > 1 && (
                                  <button
                                    type="button"
                                    disabled={isBusy}
                                    onClick={() => void handleDeleteClip(portrait.id, anim.id)}
                                    aria-label={`Remove ${anim.label}`}
                                    className="flex h-8 w-8 shrink-0 items-center justify-center text-[#9e9482] hover:text-[#f0c7c0]"
                                  >
                                    <Trash2 className="h-3.5 w-3.5" aria-hidden="true" />
                                  </button>
                                )}
                              </li>
                            ))}
                          </ul>
                        </div>
                      </div>
                    </div>
                  </article>
                );
              })}
            </div>
          </section>
        </div>
      </main>
    </div>
  );
};

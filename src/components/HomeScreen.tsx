import React, { useState } from 'react';
import { Camera, Image as ImageIcon } from 'lucide-react';
import {
  HERO_GALLERY_BACKDROP_URL,
  type PortraitConfig,
} from '../config/PortraitConfig';

interface HomeScreenProps {
  portraits: PortraitConfig[];
  onStartCamera: () => void;
  onOpenStudio: () => void;
}

interface PortraitArtworkProps {
  src: string;
  alt: string;
  className?: string;
}

const PortraitArtwork: React.FC<PortraitArtworkProps> = ({ src, alt, className = '' }) => {
  const [failed, setFailed] = useState(false);

  if (failed) {
    return (
      <div
        className={`flex flex-col items-center justify-center bg-[#181410] p-6 text-center text-[#9e9482] ${className}`}
        role="img"
        aria-label={alt}
      >
        <ImageIcon className="h-7 w-7 text-[#7c6434]" aria-hidden="true" />
        <span className="mt-2 font-display text-sm text-[#cdc2ac]">{alt}</span>
      </div>
    );
  }

  return (
    <img
      src={src}
      alt={alt}
      referrerPolicy="no-referrer"
      onError={() => setFailed(true)}
      className={className}
    />
  );
};

export const HomeScreen: React.FC<HomeScreenProps> = ({
  portraits,
  onStartCamera,
  onOpenStudio,
}) => {
  const [heroImageFailed, setHeroImageFailed] = useState(false);

  return (
    <div className="min-h-[100dvh] bg-[#0b0a09] text-[#ece3cf]">
      {/* Minimal single-row architectural header */}
      <header className="safe-top sticky top-0 z-20 border-b border-[#241f18]/80 bg-[#0b0a09]/90 px-5 pb-3 sm:px-8">
        <div className="mx-auto flex max-w-6xl items-center justify-between gap-8">
          <a
            href="#top"
            className="font-display text-lg font-medium tracking-wide whitespace-nowrap text-[#ece3cf] shrink-0"
          >
            Enchanted Portraits
          </a>

          <nav
            aria-label="Primary"
            className="hidden items-center gap-6 text-sm text-[#9e9482] md:flex"
          >
            <a
              href="#how-it-works"
              className="whitespace-nowrap shrink-0 transition-colors hover:text-[#ece3cf]"
            >
              How It Works
            </a>
            <a
              href="#collection"
              className="whitespace-nowrap shrink-0 transition-colors hover:text-[#ece3cf]"
            >
              Collection
            </a>
            <button
              type="button"
              onClick={onOpenStudio}
              className="whitespace-nowrap shrink-0 transition-colors hover:text-[#ece3cf]"
            >
              Manage Portraits
            </button>
          </nav>

          <button
            type="button"
            onClick={onStartCamera}
            className="min-h-[40px] whitespace-nowrap shrink-0 border border-[#7c6434]/70 bg-[#17130e] px-4 py-2 text-xs font-medium text-[#dfc07f] transition-colors duration-150 hover:border-[#c8a258] hover:bg-[#221c14] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#c8a258]"
          >
            Open Camera
          </button>
        </div>
      </header>

      <main id="top">
        {/* Hero with dark candlelit gothic atmosphere */}
        <section className="relative overflow-hidden border-b border-[#221e17]">
          {!heroImageFailed && (
            <img
              src={HERO_GALLERY_BACKDROP_URL}
              alt=""
              aria-hidden="true"
              referrerPolicy="no-referrer"
              onError={() => setHeroImageFailed(true)}
              className="pointer-events-none absolute inset-0 h-full w-full object-cover object-center opacity-35"
            />
          )}
          <div
            aria-hidden="true"
            className="pointer-events-none absolute inset-0 bg-gradient-to-b from-[#0b0a09]/80 via-[#0b0a09]/68 to-[#0b0a09]"
          />
          <div
            aria-hidden="true"
            className="pointer-events-none absolute inset-0 candle-glow"
          />

          <div className="relative mx-auto flex min-h-[78dvh] max-w-6xl flex-col items-center justify-center px-6 py-20 text-center sm:px-8 lg:min-h-[74dvh] lg:py-24">
            <div className="relative w-full max-w-2xl border border-[#7c6434]/35 bg-[#0e0c0a]/62 px-6 py-12 sm:px-12 sm:py-16">
              <span aria-hidden="true" className="absolute -top-px -left-px h-4 w-4 border-t border-l border-[#c8a258]" />
              <span aria-hidden="true" className="absolute -top-px -right-px h-4 w-4 border-t border-r border-[#c8a258]" />
              <span aria-hidden="true" className="absolute -bottom-px -left-px h-4 w-4 border-b border-l border-[#c8a258]" />
              <span aria-hidden="true" className="absolute -bottom-px -right-px h-4 w-4 border-b border-r border-[#c8a258]" />

              <h1
                className="font-display text-[clamp(2.6rem,7vw,4.5rem)] leading-[1.06] font-medium tracking-[0.015em] text-[#ece3cf]"
                style={{ textWrap: 'balance' }}
              >
                Enchanted Portraits
              </h1>

              <p className="mx-auto mt-6 max-w-lg text-[15px] leading-relaxed text-[#cdc2ac] sm:text-base">
                Point your smartphone camera at any printed portrait in steady light. Once recognized locally in your browser, one of its animations begins automatically inside the frame.
              </p>

              <div className="mt-9 flex flex-col items-center justify-center gap-4">
                <button
                  type="button"
                  onClick={onStartCamera}
                  className="inline-flex min-h-[50px] w-full max-w-xs items-center justify-center gap-2.5 whitespace-nowrap bg-[#c8a258] px-7 py-3.5 text-sm font-semibold text-[#0b0a09] transition-colors duration-150 hover:bg-[#dfc07f] active:scale-[0.99] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#dfc07f]"
                >
                  <Camera className="h-4 w-4 shrink-0" aria-hidden="true" />
                  <span>Bring Portrait to Life</span>
                </button>

                <p className="text-xs text-[#9e9482]">
                  <span>On-device camera</span>
                  <span aria-hidden="true" className="mx-2">·</span>
                  <span>No cloud recognition</span>
                  <span aria-hidden="true" className="mx-2">·</span>
                  <span>iPhone &amp; Android</span>
                </p>
              </div>
            </div>
          </div>
        </section>

        {/* Quiet 3-step instruction strip */}
        <section
          id="how-it-works"
          className="border-b border-[#221e17] px-6 py-14 sm:px-8"
        >
          <div className="mx-auto max-w-6xl">
            <div className="grid grid-cols-1 gap-8 md:grid-cols-3 md:gap-10">
              <div className="border-t border-[#2d271e] pt-5">
                <p className="font-display text-lg text-[#c8a258] tabular-nums">01.</p>
                <h2 className="mt-2 font-display text-2xl font-medium text-[#ece3cf]">
                  Prepare the Print
                </h2>
                <p className="mt-2 text-sm leading-relaxed text-[#9e9482]">
                  Place a matte printed portrait on a wall or easel with even lighting and minimal glare.
                </p>
              </div>

              <div className="border-t border-[#2d271e] pt-5">
                <p className="font-display text-lg text-[#c8a258] tabular-nums">02.</p>
                <h2 className="mt-2 font-display text-2xl font-medium text-[#ece3cf]">
                  Point the Camera
                </h2>
                <p className="mt-2 text-sm leading-relaxed text-[#9e9482]">
                  Open the full-screen camera, allow rear-lens access, and aim directly at the painting.
                </p>
              </div>

              <div className="border-t border-[#2d271e] pt-5">
                <p className="font-display text-lg text-[#c8a258] tabular-nums">03.</p>
                <h2 className="mt-2 font-display text-2xl font-medium text-[#ece3cf]">
                  Watch It Awaken
                </h2>
                <p className="mt-2 text-sm leading-relaxed text-[#9e9482]">
                  Each recognized portrait automatically plays a random clip from its own collection inside the frame.
                </p>
              </div>
            </div>
          </div>
        </section>

        {/* Configured portrait collection gallery (read-only preview, no manual selection) */}
        <section id="collection" className="px-6 py-16 sm:px-8 sm:py-20">
          <div className="mx-auto max-w-6xl">
            <div className="flex flex-col justify-between gap-4 border-b border-[#221e17] pb-6 sm:flex-row sm:items-end">
              <div>
                <h2 className="font-display text-3xl font-medium text-[#ece3cf] sm:text-4xl">
                  Portrait Collection
                </h2>
                <p className="mt-2 max-w-xl text-sm leading-relaxed text-[#9e9482]">
                  Compiled reference artworks recognized automatically by the camera. Upload additional portraits or attach more MP4 clips inside Portrait Studio.
                </p>
              </div>
              <button
                type="button"
                onClick={onOpenStudio}
                className="inline-flex min-h-[42px] shrink-0 items-center justify-center whitespace-nowrap border border-[#7c6434]/70 bg-[#17130e] px-4 py-2 text-xs font-medium text-[#dfc07f] transition-colors hover:border-[#c8a258] hover:bg-[#221c14] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#c8a258]"
              >
                Manage Portraits
              </button>
            </div>

            <div className="mt-10 grid grid-cols-1 gap-8 md:grid-cols-2 lg:grid-cols-3">
              {portraits.map((portrait) => {
                const clipCount = portrait.animations.length;
                return (
                  <article
                    key={portrait.id}
                    className="flex h-full flex-col border border-[#2d271e] bg-[#13110e] portrait-plate-shadow"
                  >
                    <div className="aspect-[3/4] w-full overflow-hidden bg-[#181410]">
                      <PortraitArtwork
                        src={portrait.posterImageUrl ?? portrait.referenceImageUrl}
                        alt={portrait.displayName}
                        className="h-full w-full object-cover object-top"
                      />
                    </div>

                    <div className="flex flex-1 flex-col p-5">
                      <p className="text-xs text-[#9e9482]">
                        <span>{portrait.era}</span>
                        <span aria-hidden="true" className="mx-1.5">·</span>
                        <span className="tabular-nums">{portrait.printDimensions}</span>
                        <span aria-hidden="true" className="mx-1.5">·</span>
                        <span className="tabular-nums">
                          {clipCount} {clipCount === 1 ? 'animation' : 'animations'}
                        </span>
                      </p>

                      <h3 className="mt-2 font-display text-2xl font-medium text-[#ece3cf]">
                        {portrait.displayName}
                      </h3>

                      <p className="mt-0.5 text-xs text-[#c8a258]">{portrait.subjectRole}</p>

                      <p className="mt-3 flex-1 text-sm leading-relaxed text-[#9e9482]">
                        {portrait.description}
                      </p>
                    </div>
                  </article>
                );
              })}

              <button
                type="button"
                onClick={onOpenStudio}
                className="flex min-h-[280px] h-full flex-col items-center justify-center border border-dashed border-[#3a3124] bg-[#100e0b] p-8 text-center transition-colors duration-150 hover:border-[#c8a258] hover:bg-[#15120e] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#c8a258]"
              >
                <span className="font-display text-2xl font-medium text-[#ece3cf]">
                  Add Portrait or Video
                </span>
                <span className="mt-2 max-w-xs text-sm leading-relaxed text-[#9e9482]">
                  Upload JPG, PNG, or WEBP artwork, attach MP4 clips, and compile MindAR tracking targets locally in your browser.
                </span>
                <span className="mt-6 border border-[#7c6434]/70 px-4 py-2 text-xs font-medium text-[#dfc07f]">
                  Open Portrait Studio
                </span>
              </button>
            </div>
          </div>
        </section>
      </main>

      <footer className="safe-bottom border-t border-[#221e17] px-6 py-8 sm:px-8">
        <div className="mx-auto flex max-w-6xl flex-col items-start justify-between gap-2 text-xs text-[#9e9482] sm:flex-row sm:items-center">
          <span className="font-display text-sm text-[#cdc2ac]">Enchanted Portraits</span>
          <span>Local WebAR Architecture · MindAR &amp; Three.js Ready</span>
        </div>
      </footer>
    </div>
  );
};

import React from 'react';
import { ArrowLeft, Camera, Lock, RefreshCw, Smartphone } from 'lucide-react';
import type { CameraErrorInfo, CameraLifecycleState, DeviceCapabilities } from '../types/ar';

interface CameraPermissionProps {
  cameraState: CameraLifecycleState;
  error: CameraErrorInfo | null;
  capabilities: DeviceCapabilities;
  portraitName?: string;
  onRequestCamera: () => void;
  onBackHome: () => void;
}

export const CameraPermission: React.FC<CameraPermissionProps> = ({
  cameraState,
  error,
  capabilities,
  portraitName,
  onRequestCamera,
  onBackHome,
}) => {
  const isDenied = error?.code === 'permission-denied';
  const isInsecure = error?.code === 'insecure-context' || (!capabilities.isSecureContext && error !== null);
  const isRequesting =
    cameraState === 'checking-capabilities' || cameraState === 'requesting-permission';

  const heading = error
    ? error.title
    : isRequesting
      ? 'Opening Camera'
      : 'Allow Camera Access';

  const description = error
    ? error.message
    : isRequesting
      ? 'Confirm the browser prompt so Enchanted Portraits can open your rear camera locally.'
      : portraitName
        ? `Point your rear camera at the printed portrait of ${portraitName}. Video processing stays entirely on your device and is never uploaded.`
        : 'Point your rear camera at any printed portrait in the collection. Video processing stays entirely on your device and is never uploaded.';

  return (
    <div className="flex h-full w-full flex-col items-center justify-center px-6 py-8">
      <div className="w-full max-w-md border border-[#2d271e] bg-[#13110e] p-6 sm:p-8 portrait-plate-shadow">
        <div className="mb-6 flex h-12 w-12 items-center justify-center border border-[#7c6434]/60 bg-[#1c1914] text-[#dfc07f]">
          {isInsecure ? (
            <Lock className="h-5 w-5" aria-hidden="true" />
          ) : (
            <Camera className="h-5 w-5" aria-hidden="true" />
          )}
        </div>

        <h2
          className="font-display text-3xl font-medium tracking-tight text-[#ece3cf]"
          style={{ textWrap: 'balance' }}
        >
          {heading}
        </h2>

        <p className="mt-3 text-sm leading-relaxed text-[#b9ae9a]">{description}</p>

        {error && (
          <div className="mt-5 border-t border-[#2d271e] pt-4 text-xs leading-relaxed text-[#9e9482]">
            <p className="font-medium text-[#cdc2ac]">Suggested next step</p>
            <p className="mt-1">{error.recoveryHint}</p>

            {isDenied && (capabilities.isIOS || capabilities.isAndroid) && (
              <div className="mt-3 flex items-start gap-2.5 text-[#9e9482]">
                <Smartphone className="mt-0.5 h-4 w-4 shrink-0 text-[#c8a258]" aria-hidden="true" />
                <span>
                  {capabilities.isIOS
                    ? 'On iPhone Safari: tap the page menu icon in the address bar, open Website Settings, and switch Camera to Allow.'
                    : 'On Android Chrome: tap the site info icon in the address bar, open Permissions, and enable Camera access.'}
                </span>
              </div>
            )}
          </div>
        )}

        {!error && !isRequesting && (
          <div className="mt-5 flex flex-wrap items-center gap-x-2 gap-y-1 text-xs text-[#9e9482]">
            <span>Local browser stream</span>
            <span aria-hidden="true">·</span>
            <span>No cloud upload</span>
            <span aria-hidden="true">·</span>
            <span>Rear lens preferred</span>
          </div>
        )}

        <div className="mt-7 flex flex-col gap-3">
          {!isInsecure && error?.code !== 'unsupported-browser' && (
            <button
              type="button"
              onClick={onRequestCamera}
              disabled={isRequesting}
              className="flex min-h-[48px] w-full items-center justify-center gap-2 whitespace-nowrap bg-[#c8a258] px-6 py-3 text-sm font-semibold text-[#0b0a09] transition-colors duration-150 hover:bg-[#dfc07f] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#dfc07f] disabled:cursor-wait disabled:opacity-70"
            >
              {isRequesting ? (
                <>
                  <RefreshCw className="h-4 w-4 animate-spin" aria-hidden="true" />
                  <span>Waiting for Permission</span>
                </>
              ) : error ? (
                <>
                  <RefreshCw className="h-4 w-4" aria-hidden="true" />
                  <span>Retry Camera</span>
                </>
              ) : (
                <>
                  <Camera className="h-4 w-4" aria-hidden="true" />
                  <span>Enable Camera</span>
                </>
              )}
            </button>
          )}

          <button
            type="button"
            onClick={onBackHome}
            className="flex min-h-[44px] w-full items-center justify-center gap-2 whitespace-nowrap border border-[#2d271e] bg-transparent px-5 py-2.5 text-sm font-medium text-[#cdc2ac] transition-colors duration-150 hover:border-[#7c6434] hover:text-[#ece3cf] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#c8a258]"
          >
            <ArrowLeft className="h-4 w-4" aria-hidden="true" />
            <span>Back to Home</span>
          </button>
        </div>
      </div>
    </div>
  );
};

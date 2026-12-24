import React from 'react';
import {
  AlertTriangle,
  CheckCircle2,
  Loader2,
  Play,
  ScanSearch,
} from 'lucide-react';
import {
  TRACKING_STATUS_COPY,
  type TrackingEngineMode,
  type TrackingState,
} from '../types/ar';

interface TrackingStatusProps {
  currentState: TrackingState;
  engineMode?: TrackingEngineMode;
  errorMessage?: string | null;
}

export const TrackingStatus: React.FC<TrackingStatusProps> = ({
  currentState,
  engineMode = 'running',
  errorMessage,
}) => {
  const isError = engineMode === 'error' || Boolean(errorMessage);
  const isInitializing = engineMode === 'initializing';

  const label = isError
    ? `Tracker error: ${errorMessage || 'Initialization failed'}`
    : isInitializing
      ? 'Initializing MindAR...'
      : TRACKING_STATUS_COPY[currentState].label;

  const renderIcon = () => {
    if (isError) {
      return <AlertTriangle className="h-3.5 w-3.5 shrink-0 text-[#f0a599]" aria-hidden="true" />;
    }
    if (isInitializing || currentState === 'waiting-for-camera') {
      return <Loader2 className="h-3.5 w-3.5 shrink-0 animate-spin text-[#dfc07f]" aria-hidden="true" />;
    }
    switch (currentState) {
      case 'recognized':
        return <CheckCircle2 className="h-3.5 w-3.5 shrink-0 text-[#dfc07f]" aria-hidden="true" />;
      case 'playing':
        return <Play className="h-3.5 w-3.5 shrink-0 text-[#dfc07f]" aria-hidden="true" />;
      case 'searching':
      case 'lost':
      default:
        return <ScanSearch className="h-3.5 w-3.5 shrink-0 text-[#ece3cf]/80" aria-hidden="true" />;
    }
  };

  return (
    <div
      role={isError ? 'alert' : 'status'}
      aria-live="polite"
      className={`pointer-events-none flex max-w-[92vw] items-center gap-2 rounded-full border px-3.5 py-2 text-xs font-medium tracking-wide shadow-[0_6px_20px_rgba(0,0,0,0.45)] ${
        isError
          ? 'border-[#a64b3f]/80 bg-[#21110f]/90 text-[#f4cbc4]'
          : 'border-[#ece3cf]/18 bg-[#0b0a09]/68 text-[#ece3cf]'
      }`}
    >
      {renderIcon()}
      <span className={isError ? 'truncate' : 'whitespace-nowrap'}>{label}</span>
    </div>
  );
};

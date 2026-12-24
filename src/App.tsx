import { useCallback, useEffect, useRef, useState } from 'react';
import { CameraScreen } from './components/CameraScreen';
import { HomeScreen } from './components/HomeScreen';
import { PortraitStudio } from './components/PortraitStudio';
import {
  DEFAULT_MIND_FILE_URL,
  getEnabledPortraits,
  type PortraitConfig,
} from './config/PortraitConfig';
import { AnimationManager } from './managers/AnimationManager';
import { ARTrackingManager } from './managers/ARTrackingManager';
import { MindARThreeAdapter } from './managers/MindARThreeAdapter';
import { loadPortraitLibrary } from './services/portraitStorage';

type ActiveView = 'home' | 'camera' | 'studio';

export default function App() {
  const [activeView, setActiveView] = useState<ActiveView>('home');
  const [portraits, setPortraits] = useState<PortraitConfig[]>(() => getEnabledPortraits());
  const [mindFileUrl, setMindFileUrl] = useState<string>(DEFAULT_MIND_FILE_URL);
  const [hasCustomMindBundle, setHasCustomMindBundle] = useState<boolean>(false);
  const [compiledBuffer, setCompiledBuffer] = useState<ArrayBuffer | null>(null);

  const portraitsRef = useRef<PortraitConfig[]>(portraits);
  const revokeUrlsRef = useRef<(() => void) | null>(null);

  useEffect(() => {
    portraitsRef.current = portraits;
  }, [portraits]);

  // Single manager instances wired directly to the real MindAR + Three.js adapter.
  const [animationManager] = useState(() => new AnimationManager());
  const [trackingManager] = useState(() => {
    const adapter = new MindARThreeAdapter({
      animationManager,
      getPortraits: () => portraitsRef.current,
    });
    return new ARTrackingManager({ animationManager, adapter });
  });

  const refreshPortraitLibrary = useCallback(async () => {
    const loaded = await loadPortraitLibrary();
    revokeUrlsRef.current?.();
    revokeUrlsRef.current = loaded.revokeObjectUrls;

    portraitsRef.current = loaded.portraits;
    setPortraits(loaded.portraits);
    setMindFileUrl(loaded.mindFileUrl);
    setHasCustomMindBundle(loaded.hasCustomMindBundle);
    setCompiledBuffer(loaded.compiledBuffer);
    animationManager.syncPortraits(loaded.portraits);
  }, [animationManager]);

  useEffect(() => {
    void refreshPortraitLibrary();
  }, [refreshPortraitLibrary]);

  useEffect(() => {
    return () => {
      trackingManager.dispose();
      animationManager.dispose();
      revokeUrlsRef.current?.();
    };
  }, [trackingManager, animationManager]);

  const handleOpenCamera = () => {
    animationManager.unlockPlaybackPolicy();
    setActiveView('camera');
  };

  if (activeView === 'camera') {
    return (
      <CameraScreen
        portraits={portraits}
        mindFileUrl={mindFileUrl}
        trackingManager={trackingManager}
        animationManager={animationManager}
        onBackHome={() => setActiveView('home')}
      />
    );
  }

  if (activeView === 'studio') {
    return (
      <PortraitStudio
        portraits={portraits}
        mindFileUrl={mindFileUrl}
        hasCustomMindBundle={hasCustomMindBundle}
        compiledBuffer={compiledBuffer}
        onLibraryChanged={refreshPortraitLibrary}
        onOpenCamera={handleOpenCamera}
        onBackHome={() => setActiveView('home')}
      />
    );
  }

  return (
    <HomeScreen
      portraits={portraits}
      onStartCamera={handleOpenCamera}
      onOpenStudio={() => setActiveView('studio')}
    />
  );
}

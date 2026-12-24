import { useCallback, useRef, useState } from 'react';
import { DressPanel } from './DressPanel';
import { EmoteBar } from './EmoteBar';
import type {
  BodyPartView,
  GrabMode,
  HandGesture,
  LightingPreset,
  MotionPreset,
  OutfitId,
} from '../figure/core/types';
import { FigureViewer, type ViewerStateRef } from '../scene/FigureViewer';

export default function BodyStudio({ active }: { active: boolean }) {
  const [activePreset, setActivePreset] = useState<MotionPreset>('stand');
  const inspect=new URLSearchParams(location.search).get('bodyInspect');
  const partInitial:BodyPartView=inspect==='feet'?'feet':inspect==='hands'?'hands':'full';
  const [bodyPart, setBodyPart] = useState<BodyPartView>(partInitial);
  const [handGesture, setHandGesture] = useState<HandGesture | null>(null);
  const [lighting, setLighting] = useState<LightingPreset>('studio');
  const [speed, setSpeed] = useState(1.0);
  const [showClothes, setShowClothes] = useState(true);
  const [grabMode, setGrabMode] = useState<GrabMode>('body');
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [activeOutfit, setActiveOutfit] = useState<OutfitId>('magenta_kurti');
  const [gravityScale, setGravityScale] = useState(1.0);
  const [contextLost, setContextLost] = useState(false);
  const [restart,setRestart] = useState(0);

  const stateRef = useRef<ViewerStateRef>({
    preset: 'stand',
    presetSeq: 0,
    bodyPart: partInitial,
    bodyPartSeq: 0,
    handGesture: null,
    lighting: 'studio',
    speed: 1.0,
    showClothes: true,
    grabMode: 'body',
    outfit: 'magenta_kurti',
    gravityScale: 1.0,
    gustSeq: 0,
  });

  const handleSelectPreset = useCallback((preset: MotionPreset) => {
    setActivePreset(preset);
    stateRef.current.preset = preset;
    stateRef.current.presetSeq += 1;
    if (preset !== 'hands') {
      setHandGesture(null);
      stateRef.current.handGesture = null;
    }
  }, []);

  const handleSelectBodyPart = useCallback((part: BodyPartView) => {
    setBodyPart(part);
    stateRef.current.bodyPart = part;
    stateRef.current.bodyPartSeq += 1;
    stateRef.current.syncViewState?.();
  }, []);

  const handleSelectHandGesture = useCallback((gesture: HandGesture | null) => {
    setHandGesture(gesture);
    stateRef.current.handGesture = gesture;
    stateRef.current.syncViewState?.();
  }, []);

  const handleSelectLighting = useCallback((next: LightingPreset) => {
    setLighting(next);
    stateRef.current.lighting = next;
    stateRef.current.syncViewState?.();
  }, []);

  const handleSpeedChange = useCallback((nextSpeed: number) => {
    const clamped = Math.max(0.25, Math.min(2.5, nextSpeed));
    setSpeed(clamped);
    stateRef.current.speed = clamped;
  }, []);

  const handleToggleClothes = useCallback(() => {
    setShowClothes((prev) => {
      const next = !prev;
      stateRef.current.showClothes = next;
      stateRef.current.syncViewState?.();
      return next;
    });
  }, []);

  const handleSelectGrabMode = useCallback((mode: GrabMode) => {
    setGrabMode(mode);
    stateRef.current.grabMode = mode;
    stateRef.current.syncViewState?.();
  }, []);

  const handleToggleSettings = useCallback(() => {
    setSettingsOpen((prev) => !prev);
  }, []);

  const handleSelectOutfit = useCallback((outfitId: OutfitId) => {
    setActiveOutfit(outfitId);
    setShowClothes(true);
    stateRef.current.outfit = outfitId;
    stateRef.current.showClothes = true;
    stateRef.current.syncViewState?.();
  }, []);

  const handleGravityChange = useCallback((nextScale: number) => {
    const clamped = Math.max(0.2, Math.min(2.4, nextScale));
    setGravityScale(clamped);
    stateRef.current.gravityScale = clamped;
    stateRef.current.syncViewState?.();
  }, []);

  const handleForcePush = useCallback(() => {
    stateRef.current.gustSeq += 1;
    stateRef.current.syncViewState?.();
  }, []);

  return (
    <main style={{display:active?"block":"none"}} className="relative h-screen w-screen overflow-hidden bg-[#050506] select-none">
      <FigureViewer key={restart} active={active} stateRef={stateRef} onContextLost={() => setContextLost(true)} />

      {contextLost && <div className="fixed inset-0 z-30 grid place-items-center bg-black/80 text-white"><div className="text-center"><p>Graphics context interrupted</p><button className="mt-3 rounded-lg bg-white px-4 py-2 text-black" onClick={() => {setContextLost(false);setRestart(n=>n+1);}}>Retry body renderer</button></div></div>}
      {!contextLost && (
        <>
          <EmoteBar
            activePreset={activePreset}
            bodyPart={bodyPart}
            handGesture={handGesture}
            lighting={lighting}
            speed={speed}
            showClothes={showClothes}
            grabMode={grabMode}
            settingsOpen={settingsOpen}
            onSelectPreset={handleSelectPreset}
            onSelectBodyPart={handleSelectBodyPart}
            onSelectHandGesture={handleSelectHandGesture}
            onSelectLighting={handleSelectLighting}
            onSpeedChange={handleSpeedChange}
            onToggleClothes={handleToggleClothes}
            onSelectGrabMode={handleSelectGrabMode}
            onToggleSettings={handleToggleSettings}
          />
          <DressPanel
            open={settingsOpen}
            activeOutfit={activeOutfit}
            gravityScale={gravityScale}
            onSelectOutfit={handleSelectOutfit}
            onGravityChange={handleGravityChange}
            onForcePush={handleForcePush}
            onClose={() => setSettingsOpen(false)}
          />
        </>
      )}
    </main>
  );
}

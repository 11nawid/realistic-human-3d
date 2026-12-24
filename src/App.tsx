import { Camera, CameraOff, Eye, EyeOff, Rotate3D, Scan, UserRound } from 'lucide-react';
import { lazy, Suspense, useCallback, useEffect, useState } from 'react';
import { cathedralEye } from './artworks/catalog';
import { ArtworkCanvas } from './components/ArtworkCanvas';

const BodyStudio=lazy(()=>import("./components/BodyStudio"));

function HeadStudio({ active }: { active: boolean }) {
  const [cameraReflection, setCameraReflection] = useState(false);
  const [bothEyes, setBothEyes] = useState(true);
  const [eyes, setEyes] = useState(true);
  const [nose, setNose] = useState(true);
  const [mouth, setMouth] = useState(true);
  const [fitVersion, setFitVersion] = useState(0);
  const [orbitMode, setOrbitMode] = useState(false);
  const [bust, setBust] = useState(true);
  const [fullHairDensity, setFullHairDensity] = useState(false);
  const [headAvailable, setHeadAvailable] = useState(false);
  const fullHead = eyes && bothEyes && nose && mouth;

  useEffect(() => {
    if (!eyes) setCameraReflection(false);
  }, [eyes]);

  const handleCameraUnavailable = useCallback(() => {
    setCameraReflection(false);
  }, []);

  return (
    <main style={{display:active?"block":"none"}} className="relative w-screen h-screen overflow-hidden">
      <ArtworkCanvas
        active={active}
        artwork={cathedralEye}
        eyes={eyes}
        nose={nose}
        mouth={mouth}
        fitVersion={fitVersion}
        orbitMode={fullHead && orbitMode}
        bustVisible={bust}
        fullHairDensity={fullHairDensity}
        onHeadAvailability={setHeadAvailable}
        bothEyes={bothEyes}
        cameraReflection={cameraReflection&&active}
        onCameraUnavailable={handleCameraUnavailable}
      />
      {fullHead && headAvailable && (
        <button
          type="button"
          data-orbit-head="true"
          onClick={() => setOrbitMode((enabled) => !enabled)}
          aria-pressed={orbitMode}
          aria-label="Orbit head"
          title="Orbit head · Drag or use the arrow keys"
          className={'fixed left-4 top-4 z-20 flex h-9 w-9 items-center justify-center rounded-full border backdrop-blur-md cursor-pointer focus-visible:ring-2 focus-visible:ring-white/80 ' +
            (orbitMode ? 'border-white/90 bg-white/90 text-black' : 'border-white/25 bg-black/45 text-white/90 hover:border-white/60')}
        >
          <Rotate3D size={18} />
        </button>
      )}
      {fullHead && headAvailable && (
        <button type="button" aria-label="Render 100,000 scalp strands" aria-pressed={fullHairDensity}
          title={fullHairDensity ? '100,000 scalp strands · click for faster preview' : 'Render all 100,000 scalp strands · slower preview'}
          onClick={() => setFullHairDensity(on => !on)}
          className={'fixed left-28 top-4 z-20 flex h-9 w-11 items-center justify-center rounded-full border text-[10px] font-semibold backdrop-blur-md cursor-pointer focus-visible:ring-2 focus-visible:ring-white/80 ' +
            (fullHairDensity ? 'border-white/90 bg-white/90 text-black' : 'border-white/25 bg-black/45 text-white/90 hover:border-white/60')}>100K</button>
      )}
      {fullHead && headAvailable && (
        <button type="button" aria-label="Show neck and shoulders" aria-pressed={bust}
          title={bust ? 'Show head only · Press S to preview a swallow' : 'Show neck and shoulders'}
          onClick={() => setBust((enabled) => !enabled)}
          className={'fixed left-16 top-4 z-20 flex h-9 w-9 items-center justify-center rounded-full border backdrop-blur-md cursor-pointer focus-visible:ring-2 focus-visible:ring-white/80 ' +
            (bust ? 'border-white/90 bg-white/90 text-black' : 'border-white/25 bg-black/45 text-white/90 hover:border-white/60')}>
          <UserRound size={18} />
        </button>
      )}
      <div className="fixed right-40 top-4 z-20 flex gap-3" role="group" aria-label="Face parts">
        {(['eyes', 'nose', 'mouth'] as const).map((part) => {
          const enabled = { eyes, nose, mouth }[part];
          const label = (enabled ? 'Hide ' : 'Show ') + part;
          return (
            <button
              key={part}
              type="button"
              title={part === 'nose' && nose ? label + ' · Click a nostril to use the probe. Move up or down; click again to stop.' : label}
              aria-label={label}
              data-part={part}
              aria-pressed={enabled}
              disabled={part === 'eyes' && !nose && !mouth}
              onClick={() => {
                if (part === 'eyes') {
                  setEyes(!eyes);
                  if (eyes) setBothEyes(false);
                }
                if (part === 'nose') {
                  setNose(!nose);
                  if (nose && !mouth) setEyes(true);
                }
                if (part === 'mouth') {
                  setMouth(!mouth);
                  if (mouth && !nose) setEyes(true);
                }
              }}
              className={
                'flex h-9 w-9 items-center justify-center rounded-full border backdrop-blur-md transition-colors cursor-pointer disabled:cursor-default focus-visible:ring-2 focus-visible:ring-white/80 ' +
                (enabled
                  ? 'border-white/90 bg-white/90 text-black hover:bg-white'
                  : 'border-white/25 bg-black/45 text-white/90 hover:border-white/60')
              }
            >
              {part === 'eyes' ? (
                eyes ? (
                  <Eye size={17} />
                ) : (
                  <EyeOff size={17} />
                )
              ) : (
                <svg
                  width="21"
                  height="21"
                  viewBox="0 0 24 24"
                  fill="none"
                  stroke="currentColor"
                  strokeWidth="1.55"
                  strokeLinecap="round"
                  strokeLinejoin="round"
                  aria-hidden="true"
                >
                  {part === 'nose' ? (
                    <path d="M10 3c0 6-5 10-5 13 0 2 2 3 4 2m5-15c0 6 5 10 5 13 0 2-2 3-4 2M8 16c2 0 2 4 4 4s2-4 4-4" />
                  ) : (
                    <path d="M2 12Q9 5 12 8Q15 5 22 12Q13 23 2 12ZM2 12Q8 11 12 12Q16 11 22 12" />
                  )}
                </svg>
              )}
            </button>
          );
        })}
      </div>
      <button
        type="button"
        data-fit-face="true"
        onClick={() => setFitVersion((version) => version + 1)}
        aria-label="Fit portrait"
        title="Fit portrait · Scroll to zoom · Drag to pan"
        className="fixed top-4 right-28 z-20 flex h-9 w-9 items-center justify-center rounded-full border border-white/25 bg-black/45 text-white/90 backdrop-blur-md transition-colors cursor-pointer hover:bg-black/65 hover:border-white/45 focus-visible:ring-2 focus-visible:ring-white/80"
      >
        <Scan size={17} strokeWidth={1.75} />
      </button>
      <button
        type="button"
        data-eye-toggle="true"
        onClick={() => {
          setEyes(true);
          setBothEyes(!bothEyes);
        }}
        aria-pressed={bothEyes}
        aria-label="Show both eyes"
        title={bothEyes ? 'Show one eye' : 'Show both eyes'}
        className={`fixed top-4 right-16 z-20 flex h-9 w-9 items-center justify-center rounded-full border backdrop-blur-md transition-colors cursor-pointer focus:outline-none focus-visible:ring-2 focus-visible:ring-white/80 ${
          bothEyes
            ? 'border-white/90 bg-white/90 text-black hover:bg-white'
            : 'border-white/25 bg-black/45 text-white/90 hover:bg-black/65 hover:border-white/45'
        }`}
      >
        <Eye size={bothEyes ? 14 : 17} strokeWidth={1.75} />
        {bothEyes && <Eye size={14} strokeWidth={1.75} />}
      </button>
      <button
        type="button"
        data-camera-toggle="true"
        disabled={!eyes}
        onClick={() => setCameraReflection((prev) => !prev)}
        aria-pressed={cameraReflection}
        aria-label={cameraReflection ? 'Use live procedural reflection' : 'Use camera reflection'}
        title={
          cameraReflection
            ? 'Camera reflection active (click for procedural reflection)'
            : 'Use camera for eye reflection'
        }
        className={`fixed top-4 right-4 z-20 flex h-9 w-9 items-center justify-center rounded-full border backdrop-blur-md transition-all duration-200 cursor-pointer disabled:opacity-40 disabled:cursor-default focus:outline-none focus-visible:ring-2 focus-visible:ring-white/80 ${
          cameraReflection
            ? 'border-white/90 bg-white/90 text-black shadow-[0_0_20px_rgba(255,255,255,0.45)]'
            : 'border-white/25 bg-black/45 text-white/90 hover:bg-black/65 hover:border-white/45'
        }`}
      >
        {cameraReflection ? (
          <Camera className="h-4 w-4" strokeWidth={1.75} />
        ) : (
          <CameraOff className="h-4 w-4" strokeWidth={1.75} />
        )}
      </button>
    </main>
  );
}

export default function App() {
  const [view, setView] = useState<'head' | 'body'>(() => new URLSearchParams(window.location.search).get('view') === 'body' ? 'body' : 'head');
  const [bodyVisited,setBodyVisited]=useState(view==='body');
  const [headVisited,setHeadVisited]=useState(view==='head');
  return <>
    {(headVisited||view==='head') && <HeadStudio active={view==='head'} />}
    {(bodyVisited||view==='body') && <Suspense fallback={<div className='fixed inset-0 grid place-items-center bg-black text-white/70 text-sm'>Preparing body rig...</div>}><BodyStudio active={view === 'body'} /></Suspense>}
    <div role="group" aria-label="Artwork controls" className="fixed z-40 top-4 left-1/2 -translate-x-1/2 flex items-center rounded-full border border-white/25 bg-black/75 p-1 shadow-lg backdrop-blur-md">
      {(['head','body'] as const).map(mode => <button key={mode} type="button" data-artwork-mode={mode} aria-pressed={view===mode}
        className={'px-4 py-1.5 rounded-full text-xs font-medium capitalize cursor-pointer focus-visible:ring-2 focus-visible:ring-white ' + (view===mode ? 'bg-white text-black' : 'text-white/75 hover:text-white')}
        onClick={() => {if(mode==="body")setBodyVisited(true);else setHeadVisited(true);setView(mode);}}>{mode}</button>)}
    </div>
  </>;
}

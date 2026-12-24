import {
  Bone,
  Footprints,
  Gauge,
  Hand,
  Layers,
  Moon,
  PersonStanding,
  Settings,
  Shirt,
  Sparkles,
  Sun,
  Sunset,
  User,
} from 'lucide-react';
import type { ComponentType } from 'react';
import type {
  BodyPartView,
  GrabMode,
  HandGesture,
  LightingPreset,
  MotionPreset,
} from '../figure/core/types';

interface EmoteBarProps {
  activePreset: MotionPreset;
  bodyPart: BodyPartView;
  handGesture: HandGesture | null;
  lighting: LightingPreset;
  speed: number;
  showClothes: boolean;
  grabMode: GrabMode;
  settingsOpen: boolean;
  onSelectPreset: (preset: MotionPreset) => void;
  onSelectBodyPart: (part: BodyPartView) => void;
  onSelectHandGesture: (gesture: HandGesture | null) => void;
  onSelectLighting: (lighting: LightingPreset) => void;
  onSpeedChange: (speed: number) => void;
  onToggleClothes: () => void;
  onSelectGrabMode: (mode: GrabMode) => void;
  onToggleSettings: () => void;
}

const EMOTES: ReadonlyArray<{
  id: MotionPreset;
  label: string;
  Icon: ComponentType<{ className?: string; strokeWidth?: number }>;
}> = [
  { id: 'stand', label: 'Stand', Icon: User },
  { id: 'walk', label: 'Walk', Icon: Footprints },
  { id: 'wave', label: 'Wave', Icon: Hand },
  { id: 'hands', label: 'Hands', Icon: Sparkles },
  { id: 'pose', label: 'Pose', Icon: PersonStanding },
];

const BODY_PARTS: ReadonlyArray<{ id: BodyPartView; label: string }> = [
  { id: 'full', label: 'Full' },
  { id: 'hands', label: 'Hands' },
  { id: 'arms', label: 'Arms' },
  { id: 'torso', label: 'Torso' },
  { id: 'legs', label: 'Legs' },
  { id: 'feet', label: 'Feet' },
];

const HAND_GESTURE_OPTIONS: ReadonlyArray<{ id: HandGesture; label: string }> = [
  { id: 'rest', label: 'Rest' },
  { id: 'open', label: 'Open' },
  { id: 'fist', label: 'Fist' },
  { id: 'point', label: 'Point' },
  { id: 'pinch', label: 'Pinch' },
  { id: 'grip', label: 'Grip' },
  { id: 'peace', label: 'Peace' },
];

const LIGHTING_OPTIONS: ReadonlyArray<{
  id: LightingPreset;
  label: string;
  Icon: ComponentType<{ className?: string; strokeWidth?: number }>;
}> = [
  { id: 'studio', label: 'Studio', Icon: Sparkles },
  { id: 'daylight', label: 'Day', Icon: Sun },
  { id: 'warm', label: 'Warm', Icon: Sunset },
  { id: 'low', label: 'Low', Icon: Moon },
];

export function EmoteBar({
  activePreset,
  bodyPart,
  handGesture,
  lighting,
  speed,
  showClothes,
  grabMode,
  settingsOpen,
  onSelectPreset,
  onSelectBodyPart,
  onSelectHandGesture,
  onSelectLighting,
  onSpeedChange,
  onToggleClothes,
  onSelectGrabMode,
  onToggleSettings,
}: EmoteBarProps) {
  const effectiveGrabMode: GrabMode = showClothes ? grabMode : 'body';
  const showGestureBar = bodyPart === 'hands' || activePreset === 'hands';

  return (
    <>
      {/* Top-left compact body-part isolation selector (works with or without clothes) */}
      <nav
        aria-label="Body parts"
        className="pointer-events-auto fixed left-4 top-16 md:top-4 z-10 flex items-center gap-0.5 rounded-full border border-white/12 bg-black/55 p-1"
      >
        {BODY_PARTS.map(({ id, label }) => {
          const isActive = bodyPart === id;
          return (
            <button
              key={id}
              type="button"
              data-testid={`part-${id}`}
              aria-pressed={isActive}
              onClick={() => onSelectBodyPart(id)}
              className={`cursor-pointer rounded-full px-2.5 py-1 text-[11px] font-medium tracking-wide transition-colors duration-150 ${
                isActive
                  ? 'bg-white text-black'
                  : 'text-white/65 hover:bg-white/10 hover:text-white'
              }`}
            >
              {label}
            </button>
          );
        })}
      </nav>

      {/* Right-edge vertical emote, clothes, and grab-mode controls */}
      <nav
        aria-label="Controls"
        className="pointer-events-auto fixed right-4 top-1/2 z-10 flex -translate-y-1/2 flex-col items-center gap-2"
      >
        {EMOTES.map(({ id, label, Icon }) => {
          const isActive = activePreset === id;
          return (
            <button
              key={id}
              type="button"
              data-testid={`emote-${id}`}
              aria-label={label}
              title={label}
              aria-pressed={isActive}
              onClick={() => onSelectPreset(id)}
              className={`flex h-9 w-9 cursor-pointer items-center justify-center rounded-full border transition-colors duration-150 ${
                isActive
                  ? 'border-white/75 bg-white text-black'
                  : 'border-white/15 bg-black/55 text-white/70 hover:border-white/35 hover:bg-black/75 hover:text-white'
              }`}
            >
              <Icon className="h-4 w-4" strokeWidth={1.75} />
            </button>
          );
        })}

        <div className="my-0.5 h-px w-5 bg-white/18" aria-hidden="true" />

        <button
          type="button"
          data-testid="toggle-clothes"
          aria-label={showClothes ? 'Hide clothes' : 'Show clothes'}
          title={showClothes ? 'Hide clothes' : 'Show clothes'}
          aria-pressed={showClothes}
          onClick={onToggleClothes}
          className={`relative flex h-9 w-9 cursor-pointer items-center justify-center rounded-full border transition-colors duration-150 ${
            showClothes
              ? 'border-white/75 bg-white text-black'
              : 'border-white/15 bg-black/55 text-white/55 hover:border-white/35 hover:bg-black/75 hover:text-white'
          }`}
        >
          <Shirt className="h-4 w-4" strokeWidth={1.75} />
          {!showClothes && (
            <span
              aria-hidden="true"
              className="pointer-events-none absolute h-[1.5px] w-5 -rotate-45 rounded-full bg-current"
            />
          )}
        </button>

        <div
          role="group"
          aria-label="Drag target"
          className="flex flex-col gap-1 rounded-full border border-white/15 bg-black/55 p-1"
        >
          <button
            type="button"
            data-testid="grab-body"
            aria-label="Move body parts"
            title="Move body parts (C + drag)"
            aria-pressed={effectiveGrabMode === 'body'}
            onClick={() => onSelectGrabMode('body')}
            className={`flex h-7 w-7 cursor-pointer items-center justify-center rounded-full transition-colors duration-150 ${
              effectiveGrabMode === 'body'
                ? 'bg-white text-black'
                : 'text-white/60 hover:text-white'
            }`}
          >
            <Bone className="h-3.5 w-3.5" strokeWidth={1.85} />
          </button>

          <button
            type="button"
            data-testid="grab-clothes"
            aria-label="Move clothes"
            title="Move clothes (C + drag)"
            aria-pressed={effectiveGrabMode === 'clothes'}
            disabled={!showClothes}
            onClick={() => onSelectGrabMode('clothes')}
            className={`flex h-7 w-7 items-center justify-center rounded-full transition-colors duration-150 ${
              !showClothes
                ? 'cursor-not-allowed text-white/20'
                : effectiveGrabMode === 'clothes'
                  ? 'cursor-pointer bg-white text-black'
                  : 'cursor-pointer text-white/60 hover:text-white'
            }`}
          >
            <Layers className="h-3.5 w-3.5" strokeWidth={1.85} />
          </button>
        </div>

        <button
          type="button"
          data-testid="toggle-settings"
          aria-label="Outfit settings"
          title="Outfit & cloth settings"
          aria-expanded={settingsOpen}
          onClick={onToggleSettings}
          className={`flex h-9 w-9 cursor-pointer items-center justify-center rounded-full border transition-colors duration-150 ${
            settingsOpen
              ? 'border-white/75 bg-white text-black'
              : 'border-white/15 bg-black/55 text-white/70 hover:border-white/35 hover:bg-black/75 hover:text-white'
          }`}
        >
          <Settings className="h-4 w-4" strokeWidth={1.75} />
        </button>
      </nav>

      {/* Bottom-left compact lighting preset switcher */}
      <nav
        aria-label="Lighting"
        className="pointer-events-auto fixed bottom-4 left-4 z-10 flex items-center gap-0.5 rounded-full border border-white/12 bg-black/55 p-1"
      >
        {LIGHTING_OPTIONS.map(({ id, label, Icon }) => {
          const isActive = lighting === id;
          return (
            <button
              key={id}
              type="button"
              data-testid={`light-${id}`}
              aria-label={`${label} lighting`}
              title={`${label} lighting`}
              aria-pressed={isActive}
              onClick={() => onSelectLighting(id)}
              className={`flex cursor-pointer items-center gap-1 rounded-full px-2 py-1 text-[11px] font-medium transition-colors duration-150 ${
                isActive
                  ? 'bg-white text-black'
                  : 'text-white/65 hover:bg-white/10 hover:text-white'
              }`}
            >
              <Icon className="h-3 w-3" strokeWidth={1.8} />
              <span className="hidden sm:inline">{label}</span>
            </button>
          );
        })}
      </nav>

      {/* Contextual bottom-center hand gesture selector when inspecting hands */}
      {showGestureBar && (
        <nav
          aria-label="Hand gestures"
          className="pointer-events-auto fixed bottom-4 left-1/2 z-10 flex -translate-x-1/2 items-center gap-0.5 rounded-full border border-white/12 bg-black/55 p-1"
        >
          {HAND_GESTURE_OPTIONS.map(({ id, label }) => {
            const isActive = handGesture === id;
            return (
              <button
                key={id}
                type="button"
                data-testid={`gesture-${id}`}
                aria-pressed={isActive}
                onClick={() => onSelectHandGesture(isActive ? null : id)}
                className={`cursor-pointer rounded-full px-2.5 py-1 text-[11px] font-medium transition-colors duration-150 ${
                  isActive
                    ? 'bg-white text-black'
                    : 'text-white/65 hover:bg-white/10 hover:text-white'
                }`}
              >
                {label}
              </button>
            );
          })}
        </nav>
      )}

      {/* Bottom-right speed slider */}
      <div className="pointer-events-auto fixed bottom-4 right-4 z-10 flex items-center gap-2 rounded-full border border-white/12 bg-black/50 px-2.5 py-1.5">
        <Gauge className="h-3.5 w-3.5 shrink-0 text-white/60" strokeWidth={1.75} aria-hidden="true" />
        <input
          type="range"
          data-testid="speed-slider"
          aria-label="Speed"
          title="Speed"
          min={0.25}
          max={2.5}
          step={0.05}
          value={speed}
          onChange={(e) => onSpeedChange(parseFloat(e.target.value))}
          className="minimal-slider w-20 cursor-pointer"
        />
      </div>
    </>
  );
}

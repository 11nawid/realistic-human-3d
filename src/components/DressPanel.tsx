import { Wind, X } from 'lucide-react';
import type { OutfitId } from '../figure/core/types';
import { OUTFIT_CATALOG } from '../figure/outfits/catalog';

interface DressPanelProps {
  open: boolean;
  activeOutfit: OutfitId;
  gravityScale: number;
  onSelectOutfit: (outfitId: OutfitId) => void;
  onGravityChange: (scale: number) => void;
  onForcePush: () => void;
  onClose: () => void;
}

export function DressPanel({
  open,
  activeOutfit,
  gravityScale,
  onSelectOutfit,
  onGravityChange,
  onForcePush,
  onClose,
}: DressPanelProps) {
  if (!open) return null;

  return (
    <aside
      data-testid="dress-panel"
      aria-label="Outfit & Cloth Settings"
      className="pointer-events-auto fixed right-16 top-16 z-20 flex max-h-[calc(100vh-7rem)] w-[308px] flex-col overflow-hidden rounded-2xl border border-white/15 bg-zinc-950/95 shadow-2xl"
    >
      <div className="flex items-center justify-between border-b border-white/10 px-4 py-3">
        <div>
          <h2 className="text-xs font-semibold tracking-wider text-white uppercase">
            Wardrobe &amp; Physics
          </h2>
          <p className="text-[11px] text-white/50">
            Select an outfit or tune live cloth gravity
          </p>
        </div>
        <button
          type="button"
          data-testid="close-dress-panel"
          aria-label="Close outfit panel"
          onClick={onClose}
          className="flex h-7 w-7 cursor-pointer items-center justify-center rounded-full text-white/60 transition-colors hover:bg-white/10 hover:text-white"
        >
          <X className="h-4 w-4" strokeWidth={1.8} />
        </button>
      </div>

      <div className="flex-1 overflow-y-auto px-3 py-3">
        <div className="grid grid-cols-2 gap-2">
          {OUTFIT_CATALOG.map((item) => {
            const isActive = activeOutfit === item.id;
            return (
              <button
                key={item.id}
                type="button"
                data-testid={`outfit-${item.id}`}
                aria-pressed={isActive}
                onClick={() => onSelectOutfit(item.id)}
                className={`group flex cursor-pointer flex-col overflow-hidden rounded-xl border text-left transition-colors duration-150 ${
                  isActive
                    ? 'border-white bg-white/12'
                    : 'border-white/12 bg-zinc-900/80 hover:border-white/35 hover:bg-zinc-900'
                }`}
              >
                <div className="relative h-28 w-full overflow-hidden bg-neutral-100">
                  {item.previewImage ? (
                    <img
                      src={item.previewImage}
                      alt={item.name}
                      className="h-full w-full object-contain object-center p-1 transition-transform duration-200 group-hover:scale-105"
                    />
                  ) : (
                    <div
                      className="flex h-full w-full flex-col items-center justify-center gap-1.5"
                      style={{
                        background: `linear-gradient(160deg, ${item.swatchTop} 0%, ${item.swatchTop} 48%, ${item.swatchBottom} 48%, ${item.swatchBottom} 100%)`,
                      }}
                    >
                      <span
                        className="h-6 w-12 rounded-md border border-black/15 shadow-sm"
                        style={{ backgroundColor: item.swatchAccent }}
                      />
                    </div>
                  )}
                  {isActive && (
                    <span className="absolute right-1.5 top-1.5 rounded-full bg-black/80 px-1.5 py-0.5 text-[9px] font-semibold tracking-wide text-white uppercase">
                      Active
                    </span>
                  )}
                </div>
                <div className="px-2 py-2">
                  <div className="truncate text-[11px] font-semibold text-white">
                    {item.name}
                  </div>
                  <div className="mt-0.5 line-clamp-1 text-[10px] text-white/50">
                    {item.subtitle}
                  </div>
                </div>
              </button>
            );
          })}
        </div>
      </div>

      <div className="border-t border-white/10 bg-black/40 px-4 py-3">
        <div className="mb-2 flex items-center justify-between text-[11px]">
          <label htmlFor="gravity-slider" className="font-medium text-white/80">
            Cloth Gravity
          </label>
          <span className="tabular-nums text-white/55">{gravityScale.toFixed(1)}×</span>
        </div>
        <input
          id="gravity-slider"
          type="range"
          data-testid="gravity-slider"
          min={0.2}
          max={2.4}
          step={0.1}
          value={gravityScale}
          onChange={(e) => onGravityChange(parseFloat(e.target.value))}
          className="minimal-slider mb-3 w-full cursor-pointer"
        />
        <button
          type="button"
          data-testid="cloth-gust"
          onClick={onForcePush}
          className="flex w-full cursor-pointer items-center justify-center gap-2 rounded-lg border border-white/20 bg-white/10 px-3 py-1.5 text-[11px] font-semibold text-white transition-colors hover:bg-white hover:text-black"
        >
          <Wind className="h-3.5 w-3.5" strokeWidth={1.9} />
          Force Push Gust
        </button>
      </div>
    </aside>
  );
}

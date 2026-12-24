import { useEffect, useRef } from 'react';
import { createArtworkRenderer } from '../artworks';
import type { ArtworkMeta } from '../artworks/catalog';
import type { ArtworkRenderer, PointerState } from '../artworks/types';
import { createFullHead } from '../artworks/renderers/head/fullHead';
import { livePortrait } from '../artworks/renderers/head/livePortrait';

interface ArtworkCanvasProps {
  active?: boolean;
  artwork: ArtworkMeta;
  eyes?: boolean;
  nose?: boolean;
  mouth?: boolean;
  bothEyes?: boolean;
  fitVersion?: number;
  cameraReflection?: boolean;
  onCameraUnavailable?: () => void;
  orbitMode?: boolean;
  bustVisible?: boolean;
  fullHairDensity?: boolean;
  onHeadAvailability?: (available: boolean) => void;
}

export function ArtworkCanvas({
  active=true,
  artwork,
  eyes = true,
  nose = false,
  mouth = false,
  bothEyes = false,
  fitVersion = 0,
  cameraReflection = false,
  onCameraUnavailable,
  orbitMode = false,
  bustVisible = true,
  fullHairDensity = false,
  onHeadAvailability,
}: ArtworkCanvasProps) {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const activeRef=useRef(active);activeRef.current=active;
  const rendererRef = useRef<ArtworkRenderer | null>(null);
  const requestHiddenFrame = useRef<(() => void) | null>(null);
  const onCameraUnavailableRef = useRef<(() => void) | undefined>(onCameraUnavailable);
  onCameraUnavailableRef.current = onCameraUnavailable;
  const pointerRef = useRef<PointerState>({
    x: 0,
    y: 0,
    vx: 0,
    vy: 0,
    active: false,
    down: false,
    pulses: [],
  });
  const timeRef = useRef(0);
  const head = useRef<ReturnType<typeof createFullHead>>(null);
  const fullHead = eyes && bothEyes && nose && mouth;
  const wantsHead = useRef(fullHead);
  const wantsOrbit = useRef(orbitMode);
  const wantsBust = useRef(bustVisible);
  const wantsFullHair = useRef(fullHairDensity);
  const wantsCamera = useRef(cameraReflection);
  const reportHead = useRef(onHeadAvailability);
  reportHead.current = onHeadAvailability;
  wantsHead.current = fullHead;
  wantsOrbit.current = orbitMode;
  wantsBust.current = bustVisible;
  wantsFullHair.current = fullHairDensity;
  wantsCamera.current = cameraReflection;
  const portrait = artwork.id === 'cathedral-eye';
  const view = useRef({ x: 0, y: 0, zoom: 1 });

  useEffect(() => {
    view.current = { x: 0, y: 0, zoom: 1 };
    head.current?.reset();
  }, [eyes, nose, mouth, bothEyes, fitVersion, portrait, bustVisible]);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    let cancelled = false;
    let rafId = 0;
    let triedHead = false;
    let headAvailable = false;
    let width = window.innerWidth;
    let height = window.innerHeight;
    let dpr = Math.min(window.devicePixelRatio || 1, 2);
    const reducedMotion = window.matchMedia('(prefers-reduced-motion: reduce)').matches;

    const shared = portrait?livePortrait():undefined;
    const renderer = shared?.renderer??createArtworkRenderer();
    rendererRef.current = renderer;

    const resize = () => {
      view.current = { x: 0, y: 0, zoom: 1 };
      width = window.innerWidth;
      height = window.innerHeight;
      dpr = Math.min(window.devicePixelRatio || 1, 2);
      canvas.width = Math.round(width * dpr);
      canvas.height = Math.round(height * dpr);
      canvas.style.width = `${width}px`;
      canvas.style.height = `${height}px`;
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      renderer.resize(width, height, dpr);
      head.current?.resize(width, height, dpr);
    };

    resize();
    window.addEventListener('resize', resize);

    // Clear stale pulses on artwork switch
    pointerRef.current.pulses = [];
    let lastNow = performance.now();
    let lastFrame = -Infinity;
    let hiddenTimer: number | undefined;
    let parkedTimer: number | undefined;

    Promise.resolve(shared ? shared.initialize(width,height,dpr) : renderer.init(width, height, dpr)).catch(() => {
      // Safe no-op fallback if source image failed to decode
    });

    const tick = (now: number, force = false) => {
      if (cancelled) return;
      if(!activeRef.current){lastNow=now;parkedTimer=window.setTimeout(()=>{parkedTimer=undefined;tick(performance.now());},160);return;}
      // Real-time interaction remains available. Full-density hair is a
      // close-up preview and does not need duplicate GPU frames at 60 Hz.
      // Browser visibility pauses the full render instead of competing
      // with other work in a background tab.
      const touching=pointerRef.current.down||Math.abs(pointerRef.current.vx)+Math.abs(pointerRef.current.vy)>8;
      const cap = wantsFullHair.current && wantsHead.current ? 1000/24 : wantsHead.current ? 1000/(touching||wantsOrbit.current?45:27) : 1000/(touching?60:35);
      if(!force && (document.hidden || now-lastFrame<cap)){
        rafId=requestAnimationFrame(tick);return;
      }
      lastFrame=now;
      const dt = Math.min(0.05, Math.max(0.001, (now - lastNow) / 1000));
      lastNow = now;
      timeRef.current=shared?shared.advance(dt):timeRef.current+dt;

      // Draw and hit-test in CSS pixels, even if the backing context resets on Windows.
      ctx.setTransform(canvas.width / width, 0, 0, canvas.height / height, 0, 0);
      const p = pointerRef.current;
      // Smooth velocity decay
      p.vx *= Math.pow(0.04, dt);
      p.vy *= Math.pow(0.04, dt);
      // Prune expired click shockwave pulses
      if (p.pulses.length > 0) {
        p.pulses = p.pulses.filter((pl) => timeRef.current - pl.time < 3.0);
      }

      if (portrait) {
        const { x, y, zoom } = view.current;
        ctx.save();
        ctx.fillStyle = '#070707';
        ctx.fillRect(0, 0, width, height);
        ctx.translate(x, y);
        ctx.scale(zoom, zoom);
        ctx.beginPath();
        ctx.roundRect(0, 0, width, height, zoom < 1 ? 14 / zoom : 0);
        ctx.clip();
        const worldPointer = {
            ...p,
            pulses: p.pulses.map((event) => ({
              ...event,
              x: (event.x - x) / zoom,
              y: (event.y - y) / zoom,
            })),
            x: (p.x - x) / zoom,
            y: (p.y - y) / zoom,
            skinPartner: p.skinPartner ? { x: (p.skinPartner.x - x) / zoom, y: (p.skinPartner.y - y) / zoom } : undefined,
            vx: p.vx / zoom,
            vy: p.vy / zoom,
          };
        if (wantsHead.current && !triedHead) {
          triedHead = true;
          head.current = createFullHead(renderer, width, height, dpr, shared);
        }
        const available = wantsHead.current && !!head.current;
        if (headAvailable !== available) {
          headAvailable = available;
          reportHead.current?.(available);
        }
        const full = available && head.current;
        if (full) full.setBust(wantsBust.current);
        const renderedHead = full && full.draw(ctx, timeRef.current, dt, worldPointer, reducedMotion, wantsCamera.current, wantsFullHair.current);
        if (!renderedHead) renderer.render(ctx, timeRef.current, dt, worldPointer, width, height, reducedMotion);
        ctx.restore();
        if(renderedHead && new URLSearchParams(location.search).get('capturePreview')==='portrait' && !canvas.dataset.previewCaptured){
          canvas.dataset.previewCaptured='true';
          const link=document.createElement('a');link.href=canvas.toDataURL('image/png');link.download='realistic-human-portrait.png';link.click();
        }
        const hint = renderer.interactionHint?.() || (worldPointer.active && renderedHead
          ? full.hint(worldPointer.x, worldPointer.y) : '');
        if (hint) {
          // Draw in screen space so zooming and panning don't move the hint.
          ctx.save();
          ctx.font = '500 12px system-ui, sans-serif';
          ctx.textAlign = 'center';
          ctx.textBaseline = 'middle';
          ctx.fillStyle = '#e4e4e4';
          ctx.shadowColor = 'rgba(0,0,0,0.95)';
          ctx.shadowBlur = 5;
          ctx.shadowOffsetY = 1;
          ctx.fillText(hint, width / 2, height - 19, Math.max(30, width - 32));
          ctx.restore();
        }
        const depth = renderer.interactionDepth?.();
        if (typeof depth === 'number') {
          const percent = Math.round(100 * depth);
          // Screen-space scale: neither portrait zoom nor pan moves it.
          const x = width < 560 ? 102 : 120;
          const length = Math.min(136, height * 0.29);
          const top = height * 0.51 - length * 0.40;
          const bottom = top + length;
          const marker = bottom - depth * length;
          ctx.save();
          ctx.lineCap = 'round';
          ctx.font = '500 9px system-ui, sans-serif';
          ctx.textBaseline = 'middle';
          ctx.shadowColor = 'rgba(0,0,0,0.92)';
          ctx.shadowBlur = 5;
          ctx.fillStyle = '#f0f0f0';
          ctx.textAlign = 'left';
          ctx.fillText('PROBE DEPTH', x - 5, top - 19);
          ctx.strokeStyle = 'rgba(222,228,230,0.44)';
          ctx.lineWidth = 1.4;
          ctx.beginPath();
          ctx.moveTo(x, top);
          ctx.lineTo(x, bottom);
          ctx.stroke();
          ctx.lineWidth = 1;
          for (let j = 0; j <= 10; j++) {
            const tickY = bottom - j * length * 0.10;
            const major = j % 5 === 0;
            ctx.strokeStyle = major ? '#d4dbdd' : 'rgba(218,224,226,0.40)';
            ctx.beginPath();
            ctx.moveTo(x + 3, tickY);
            ctx.lineTo(x + (major ? 13 : 8), tickY);
            ctx.stroke();
            if (major) {
              ctx.fillStyle = '#ddd';
              ctx.fillText(String(j * 10), x + 18, tickY);
            }
          }
          ctx.strokeStyle = '#69c5d6';
          ctx.lineWidth = 2;
          ctx.beginPath();
          ctx.moveTo(x, bottom);
          ctx.lineTo(x, marker);
          ctx.stroke();
          ctx.fillStyle = '#93dfeb';
          ctx.beginPath();
          ctx.moveTo(x + 2, marker);
          ctx.lineTo(x - 6, marker - 3.5);
          ctx.lineTo(x - 6, marker + 3.5);
          ctx.fill();
          ctx.font = '600 13px system-ui, sans-serif';
          ctx.fillText(String(percent) + '%', x - 5, bottom + 19);
          ctx.restore();
        }
      } else {
        renderer.render(ctx, timeRef.current, dt, p, width, height, reducedMotion);
      }
      p.cancelInteraction = false;
      rafId = requestAnimationFrame(tick);
    };

    rafId = requestAnimationFrame(tick);
    // An inactive document normally pauses its animated GPU work. A user
    // changing the portrait controls, zoom or orbit should still get the
    // new still frame, even when Chrome considers the preview occluded.
    const requestStill = () => {
      if (!activeRef.current || !document.hidden || cancelled || hiddenTimer!==undefined) return;
      hiddenTimer=window.setTimeout(()=>{
        hiddenTimer=undefined;
        if(cancelled)return;
        cancelAnimationFrame(rafId);
        tick(performance.now(),true);
      },32);
    };
    requestHiddenFrame.current=requestStill;

    return () => {
      cancelled = true;
      if(hiddenTimer!==undefined)window.clearTimeout(hiddenTimer);
      if(parkedTimer!==undefined)window.clearTimeout(parkedTimer);
      if(requestHiddenFrame.current===requestStill)requestHiddenFrame.current=null;
      cancelAnimationFrame(rafId);
      window.removeEventListener('resize', resize);
      head.current?.dispose();
      head.current = null;
      if(!shared)renderer.dispose();
      if (rendererRef.current === renderer) {
        rendererRef.current = null;
      }
    };
  }, [artwork.id]);

  useEffect(() => {
    if(!active)return;
    rendererRef.current?.setCameraReflection?.(cameraReflection, () => {
      onCameraUnavailableRef.current?.();
    });
  }, [active,cameraReflection, artwork.id]);

  useEffect(() => {
    if(!active)return;
    if(portrait)livePortrait().enterHead();
    rendererRef.current?.setFaceParts?.(eyes, bothEyes, nose, mouth);
  }, [active,eyes, nose, mouth, bothEyes, artwork.id, portrait]);

  useEffect(()=>{
    if(!active){pointerRef.current.active=false;pointerRef.current.down=false;pointerRef.current.pulses=[];head.current?.release();}
    requestHiddenFrame.current?.();
  },[active,eyes,nose,mouth,bothEyes,fitVersion,orbitMode,bustVisible,fullHairDensity,cameraReflection,artwork.id]);

  useEffect(() => {
    const canvas = canvasRef.current!;
    let drag: { id: number; x: number; y: number; moved: boolean; skin: boolean; orbit: boolean } | undefined;
    let secondTouch: number | undefined;
    const clearSkinInput = () => {
      const p = pointerRef.current;
      p.skinPinch = false;
      p.skinPressure = undefined;
      p.skinPartner = undefined;
      secondTouch = undefined;
    };
    const setSkinInput = (e: PointerEvent) => {
      const p = pointerRef.current;
      p.skinPinch = e.altKey;
      // Mouse pressure is reported as a fixed 0.5. A held mouse press instead
      // builds force over time, while pen contact uses the hardware reading.
      p.skinPressure = e.pointerType === 'pen' ? e.pressure : undefined;
    };
    const place = (x: number, y: number, zoom: number) => {
      // Leave enough of the portrait visible to grab it again.
      const limit = (offset: number, size: number) =>
        Math.min(size * 0.75, Math.max(size * (0.25 - zoom), offset));
      view.current = { x: limit(x, canvas.clientWidth), y: limit(y, canvas.clientHeight), zoom };
      requestHiddenFrame.current?.();
    };
    const onWheel = (e: WheelEvent) => {
      if(!activeRef.current)return;
      e.preventDefault();
      const old = view.current;
      const delta = e.deltaY * (e.deltaMode === 1 ? 16 : e.deltaMode === 2 ? canvas.clientHeight : 1);
      const zoom = Math.min(4, Math.max(0.55, old.zoom * Math.exp(-delta * 0.0015)));
      const ratio = zoom / old.zoom;
      place(e.clientX - (e.clientX - old.x) * ratio, e.clientY - (e.clientY - old.y) * ratio, zoom);
    };
    const pulse = (p: PointerState) => {
      p.pulses.push({ x: p.x, y: p.y, time: timeRef.current, strength: 1 });
      if (p.pulses.length > 6) p.pulses.shift();
    };
    const onPointerMove = (e: PointerEvent) => {
      if(!activeRef.current)return;
      const p = pointerRef.current;
      if (drag?.orbit && e.pointerId === drag.id) {
        head.current?.orbit((e.clientX - drag.x) * 0.0072, (drag.y - e.clientY) * 0.0068);
        requestHiddenFrame.current?.();
        drag.x = e.clientX;
        drag.y = e.clientY;
        drag.moved = true;
        p.active = false;
        p.down = false;
        return;
      }
      if (drag?.skin && e.pointerId === secondTouch) {
        p.skinPartner = { x: e.clientX, y: e.clientY };
        return;
      }
      if (drag?.skin && e.pointerId !== drag.id) return;
      if (drag && e.pointerId === drag.id && drag.skin) {
        setSkinInput(e);
        p.x = e.clientX;
        p.y = e.clientY;
        p.active = true;
        return;
      }
      if (drag && e.pointerId === drag.id) {
        const dx = e.clientX - drag.x,
          dy = e.clientY - drag.y;
        if (!drag.moved && Math.hypot(dx, dy) < 5) return;
        drag.moved = true;
        drag.x = e.clientX;
        drag.y = e.clientY;
        const v = view.current;
        place(v.x + dx, v.y + dy, v.zoom);
        p.x = e.clientX;
        p.y = e.clientY;
        p.vx = p.vy = 0;
        p.down = false;
        canvas.style.cursor = 'grabbing';
        return;
      }
      if (portrait && e.target !== canvas) {
        p.active = false;
        return;
      }
      if (p.active) {
        p.vx = (e.clientX - p.x) * 28;
        p.vy = (e.clientY - p.y) * 28;
      }
      p.x = e.clientX;
      p.y = e.clientY;
      p.active = true;
    };

    const onPointerDown = (e: PointerEvent) => {
      if(!activeRef.current)return;
      if (portrait && (e.target !== canvas || e.button !== 0)) return;
      if (portrait && !e.isPrimary) {
        if (drag?.skin && e.pointerType === 'touch' && secondTouch === undefined) {
          secondTouch = e.pointerId;
          pointerRef.current.skinPartner = { x: e.clientX, y: e.clientY };
          canvas.setPointerCapture(e.pointerId);
        }
        return;
      }
      const target = e.target as HTMLElement | null;
      if (
        target &&
        (target.closest('nav[aria-label="Artworks"]') ||
          target.closest('[data-camera-toggle], [data-eye-toggle], [data-fit-face]'))
      ) {
        return;
      }

      const p = pointerRef.current;
      p.x = e.clientX;
      p.y = e.clientY;
      p.active = true;
      p.down = true;
      if (!portrait) return pulse(p);
      const v = view.current;
      const complete = wantsHead.current && head.current;
      const orbit = !!complete && wantsOrbit.current && !e.shiftKey;
      const atX = (p.x - v.x) / v.zoom, atY = (p.y - v.y) / v.zoom;
      const skin = !orbit && !e.shiftKey && (complete
        ? !window.matchMedia('(prefers-reduced-motion: reduce)').matches && complete.contact(atX, atY)
        : !!rendererRef.current?.beginSkinContact?.(atX, atY));
      drag = { id: e.pointerId, x: p.x, y: p.y, moved: false, skin, orbit };
      if (skin) setSkinInput(e);
      if (skin || orbit) canvas.style.cursor = 'grabbing';
      if (orbit) p.down = p.active = false;
      canvas.setPointerCapture(e.pointerId);
    };

    const onPointerUp = (e: PointerEvent) => {
      if(!activeRef.current)return;
      if (e.pointerId === secondTouch) {
        secondTouch = undefined;
        pointerRef.current.skinPartner = undefined;
        return;
      }
      if (drag && drag.id !== e.pointerId) return;
      clearSkinInput();
      if (drag?.skin) {
        if (wantsHead.current && head.current) head.current.release();
        else rendererRef.current?.endSkinContact?.();
      }
      else if (drag && !drag.orbit && !drag.moved && e.type === 'pointerup') pulse(pointerRef.current);
      drag = undefined;
      canvas.style.cursor = '';
      pointerRef.current.down = false;
    };

    const onPointerLeave = () => {
      clearSkinInput();
      pointerRef.current.active = false;
      pointerRef.current.down = false;
      pointerRef.current.cancelInteraction = true;
    };
    const onEscape = (e: KeyboardEvent) => {
      if(!activeRef.current)return;
      if (e.code === 'KeyS' && !e.repeat && !e.metaKey && !e.ctrlKey && !e.altKey &&
          wantsHead.current && wantsBust.current && head.current &&
          !(e.target instanceof HTMLElement && (e.target.isContentEditable || /^(INPUT|TEXTAREA|SELECT)$/.test(e.target.tagName)))) {
        head.current.swallow(timeRef.current);
      }
      const arrows: Record<string, [number, number]> = {
        ArrowLeft: [-0.16, 0], ArrowRight: [0.16, 0], ArrowUp: [0, 0.14], ArrowDown: [0, -0.14],
      };
      const step = arrows[e.key];
      if (step && wantsHead.current && wantsOrbit.current && head.current &&
          (e.target === document.body || e.target === canvas || (e.target as HTMLElement)?.closest?.('[data-orbit-head]'))) {
        e.preventDefault();
        head.current.orbit(...step);
      }
      if (portrait && e.key === 'Escape') {
        head.current?.release();
        pointerRef.current.cancelInteraction = true;
        if (drag?.skin) {
          rendererRef.current?.endSkinContact?.();
          pointerRef.current.down = false;
        }
      }
    };

    if (portrait) canvas.addEventListener('wheel', onWheel, { passive: false });
    window.addEventListener('pointercancel', onPointerUp);
    window.addEventListener('pointermove', onPointerMove, { passive: true });
    window.addEventListener('pointerdown', onPointerDown, { passive: true });
    window.addEventListener('pointerup', onPointerUp, { passive: true });
    document.addEventListener('pointerleave', onPointerLeave);
    window.addEventListener('blur', onPointerLeave);
    window.addEventListener('keydown', onEscape);

    return () => {
      canvas.removeEventListener('wheel', onWheel);
      window.removeEventListener('pointercancel', onPointerUp);
      canvas.style.cursor = '';
      pointerRef.current.down = false;
      window.removeEventListener('pointermove', onPointerMove);
      window.removeEventListener('pointerdown', onPointerDown);
      window.removeEventListener('pointerup', onPointerUp);
      document.removeEventListener('pointerleave', onPointerLeave);
      window.removeEventListener('blur', onPointerLeave);
      window.removeEventListener('keydown', onEscape);
      clearSkinInput();
      pointerRef.current.cancelInteraction = true;
    };
  }, [portrait]);

  return (
    <canvas
      ref={canvasRef}
      aria-description={portrait ? 'Scroll to zoom. Hold to press, drag to stretch, and Alt + drag or use two touch points to pinch. Enable Orbit head to rotate. Shift + drag to pan. Click an eye to blink.' : undefined}
      data-testid="artwork-canvas"
      data-artwork-id={artwork.id}
      className="fixed inset-0 w-screen h-screen block touch-none cursor-crosshair"
      style={{ backgroundColor: artwork.background }}
      aria-label={artwork.label}
      role="img"
    />
  );
}

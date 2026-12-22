import "fake-indexeddb/auto";

// jsdom kennt einige Browser-APIs nicht, die Recharts/uPlot erwarten.
class RO { observe() {} unobserve() {} disconnect() {} }
(globalThis as unknown as { ResizeObserver: unknown }).ResizeObserver ??= RO;
if (!window.matchMedia) {
  window.matchMedia = ((q: string) => ({
    matches: false, media: q, onchange: null, addListener() {}, removeListener() {},
    addEventListener() {}, removeEventListener() {}, dispatchEvent: () => false,
  })) as unknown as typeof window.matchMedia;
}

// jsdom (pretendToBeVisual) animiert mit 60 fps – im Test genuegt ein seltener Takt (Canvas ist nur nachgebaut)
window.requestAnimationFrame = ((cb: FrameRequestCallback) => setTimeout(() => cb(performance.now()), 250)) as unknown as typeof window.requestAnimationFrame;
window.cancelAnimationFrame = ((id: number) => clearTimeout(id)) as typeof window.cancelAnimationFrame;

// Node >= 22 hat ein eigenes (ohne --localstorage-file undefiniertes) localStorage, das jsdom ueberdeckt.
if (typeof globalThis.localStorage?.clear !== "function") {
  const data = new Map<string, string>();
  const mem: Storage = {
    get length() { return data.size; },
    clear: () => data.clear(),
    getItem: (k) => data.get(k) ?? null,
    key: (i) => [...data.keys()][i] ?? null,
    removeItem: (k) => { data.delete(k); },
    setItem: (k, v) => { data.set(k, String(v)); },
  };
  Object.defineProperty(globalThis, "localStorage", { value: mem, configurable: true });
}

// jsdom hat keinen Canvas: No-op-2D-Kontext, damit uPlot vollstaendig durchlaeuft.
const fakeCtx = new Proxy({} as Record<string | symbol, unknown>, {
  get(target, prop) {
    if (prop in target) return target[prop];
    if (prop === "measureText") return () => ({ width: 0 });
    if (prop === "createLinearGradient" || prop === "createRadialGradient") return () => ({ addColorStop() {} });
    if (prop === "canvas") return undefined;
    return () => {};
  },
  set(target, prop, value) { target[prop] = value; return true; },
});
HTMLCanvasElement.prototype.getContext = (() => fakeCtx) as unknown as typeof HTMLCanvasElement.prototype.getContext;
(globalThis as unknown as { Path2D: unknown }).Path2D ??= class { moveTo() {} lineTo() {} rect() {} arc() {} closePath() {} bezierCurveTo() {} addPath() {} };

// Lazy geladene Bildschirme vorab laden, damit Suspense in Tests sofort aufloest
import { configure } from "@testing-library/react";
configure({ asyncUtilTimeout: 30000 }); // unter voller Parallel-Last (alle Pakete) brauchen schwere Ansichten laenger
await Promise.all([
  import("../ProfileScreen"), import("../diary/DiaryScreen"), import("../diary/PeriodScreen"),
  import("../outdoor/OutdoorScreen"), import("../garage/GarageScreen"),
]);

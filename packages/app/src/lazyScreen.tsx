import { lazy, type ComponentType } from "react";

/**
 * Lazy geladener Bildschirm mit Vorladen: Ist das Modul schon geladen, wird direkt gerendert (kein Suspense-Umweg,
 * kein „Lade…“-Flackern beim Tab-Wechsel). Sonst wie React.lazy.
 */
export type LazyScreen<P> = ComponentType<P> & { preload: () => Promise<void> };

export function lazyScreen<P extends object>(load: () => Promise<ComponentType<P>>): LazyScreen<P> {
  let loaded: ComponentType<P> | null = null;
  let pending: Promise<void> | null = null;
  const preload = () => (pending ??= load().then((c) => { loaded = c; }));
  const Lazy = lazy(() => preload().then(() => ({ default: loaded as ComponentType<P> }))) as unknown as ComponentType<P>;
  const Screen = ((props: P) => {
    const C = loaded;
    return C ? <C {...props} /> : <Lazy {...props} />;
  }) as LazyScreen<P>;
  Screen.preload = preload;
  return Screen;
}

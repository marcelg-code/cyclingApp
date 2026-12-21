/** Datei lokal lesen (FileReader als Rueckfall fuer aeltere Umgebungen). Nichts verlaesst den Rechner. */
export function readBytes(f: Blob): Promise<Uint8Array> {
  if (typeof f.arrayBuffer === "function") return f.arrayBuffer().then((b) => new Uint8Array(b));
  return new Promise((resolve, reject) => {
    const r = new FileReader();
    r.onload = () => resolve(new Uint8Array(r.result as ArrayBuffer));
    r.onerror = () => reject(new Error("Datei konnte nicht gelesen werden"));
    r.readAsArrayBuffer(f);
  });
}

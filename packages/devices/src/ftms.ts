/// <reference types="web-bluetooth" />
import { RECONNECT_DELAYS, rememberDevice } from "./ble";
import type { ErgTrainer, DeviceInfo, SimParams } from "./types";
import {
  CYCLING_POWER_MEASUREMENT, CYCLING_POWER_SERVICE, FEC_NOTIFY, FEC_SERVICE, FEC_WRITE, PROTOCOL_LABEL, WAHOO_TRAINER_CHAR,
  cadenceFromCrank, fecTargetPower, fecTrackResistance, fecWindResistance, parseFec, parsePowerMeasurement, speedFromWheel,
  wahooErg, wahooGrade, wahooSimMode, wahooUnlock, type PowerMeasurement, type TrainerProtocol,
} from "./trainerProtocols";

// Fitness Machine Service (FTMS) – offener Bluetooth-Standard
export const FTMS_SERVICE = 0x1826;
export const INDOOR_BIKE_DATA = 0x2ad2;
export const FTMS_CONTROL_POINT = 0x2ad9;

export const OP = {
  requestControl: 0x00,
  reset: 0x01,
  setTargetPower: 0x05,
  start: 0x07,
  stop: 0x08,
  setSimulation: 0x11,
  response: 0x80,
} as const;

export interface IndoorBikeData {
  speedKmh?: number;
  cadenceRpm?: number;
  distanceM?: number;
  resistance?: number;
  powerW?: number;
  heartRate?: number;
  elapsedSec?: number;
}

/** Parst die Indoor Bike Data Characteristic (0x2AD2). Bit 0 ist invertiert: 0 = Speed vorhanden. */
export function parseIndoorBikeData(dv: DataView): IndoorBikeData {
  const flags = dv.getUint16(0, true);
  let o = 2;
  const out: IndoorBikeData = {};
  if (!(flags & 0x0001)) { out.speedKmh = dv.getUint16(o, true) / 100; o += 2; }
  if (flags & 0x0002) o += 2; // avg speed
  if (flags & 0x0004) { out.cadenceRpm = dv.getUint16(o, true) / 2; o += 2; }
  if (flags & 0x0008) o += 2; // avg cadence
  if (flags & 0x0010) { out.distanceM = dv.getUint16(o, true) + (dv.getUint8(o + 2) << 16); o += 3; }
  if (flags & 0x0020) { out.resistance = dv.getInt16(o, true); o += 2; }
  if (flags & 0x0040) { out.powerW = dv.getInt16(o, true); o += 2; }
  if (flags & 0x0080) o += 2; // avg power
  if (flags & 0x0100) o += 5; // energy
  if (flags & 0x0200) { out.heartRate = dv.getUint8(o); o += 1; }
  if (flags & 0x0400) o += 1; // MET
  if (flags & 0x0800) { out.elapsedSec = dv.getUint16(o, true); o += 2; }
  return out;
}

export function encodeTargetPower(watts: number): Uint8Array {
  const b = new Uint8Array(3);
  const dv = new DataView(b.buffer);
  dv.setUint8(0, OP.setTargetPower);
  dv.setInt16(1, Math.round(watts), true);
  return b;
}

/** Simulationsmodus: Steigung in %, Wind in m/s (spaeter fuer GPX-Strecken). */
export function encodeSimulation(gradePercent: number, crr = 0.004, cw = 0.51, windMs = 0): Uint8Array {
  const b = new Uint8Array(7);
  const dv = new DataView(b.buffer);
  const fin = (x: number, d: number) => (Number.isFinite(x) ? x : d);
  const clamp = (x: number, lo: number, hi: number) => Math.max(lo, Math.min(hi, Math.round(x)));
  dv.setUint8(0, OP.setSimulation);
  // Wertebereiche laut FTMS: sint16 (Wind 0,001 m/s, Steigung 0,01 %), uint8 (Crr 0,0001, Cw 0,01 kg/m) – nie ueberlaufen lassen
  dv.setInt16(1, clamp(fin(windMs, 0) * 1000, -32768, 32767), true);
  dv.setInt16(3, clamp(fin(gradePercent, 0) * 100, -4000, 4000), true);
  dv.setUint8(5, clamp(fin(crr, 0.004) * 10000, 0, 255));
  dv.setUint8(6, clamp(fin(cw, 0.51) * 100, 0, 255));
  return b;
}

/** Ergebnis-Codes des Control Points (FTMS 4.16.2.22); −1 = keine Antwort (Zeitueberschreitung/Schreibfehler). */
export const FTMS_RESULT = { success: 0x01, notSupported: 0x02, invalidParameter: 0x03, failed: 0x04, controlNotPermitted: 0x05, noResponse: -1 } as const;

/** Verstaendlicher Grund fuer einen abgelehnten Befehl. */
export function ftmsResultText(code: number): string {
  switch (code) {
    case FTMS_RESULT.notSupported: return "Befehl wird vom Trainer nicht unterstützt";
    case FTMS_RESULT.invalidParameter: return "Wert außerhalb des erlaubten Bereichs";
    case FTMS_RESULT.failed: return "Trainer meldet einen Fehler";
    case FTMS_RESULT.controlNotPermitted: return "Steuerung nicht erlaubt – läuft noch Zwift oder die Wahoo-App?";
    case FTMS_RESULT.noResponse: return "Trainer antwortet nicht";
    default: return `Fehlercode ${code}`;
  }
}

/** Wartezeit je Befehl (Schreiben + Antwort). Danach geht es weiter – ein haengender Befehl blockiert nie die folgenden. */
export const FTMS_CMD_TIMEOUT_MS = 2000;

/** Antwort vom Control Point: [0x80, angefragter Opcode, Ergebnis]. 0x01 = Erfolg. */
export function parseControlResponse(dv: DataView): { requestOp: number; ok: boolean; result: number } | null {
  if (dv.byteLength < 3 || dv.getUint8(0) !== OP.response) return null;
  const result = dv.getUint8(2);
  return { requestOp: dv.getUint8(1), ok: result === 0x01, result };
}

/** Gesamtgewicht fuer den Wahoo-Simulationsmodus, wenn nichts anderes bekannt ist (Fahrer + Rad). */
const WAHOO_DEFAULT_WEIGHT_KG = 85;

/**
 * Smarter Trainer ueber Bluetooth. Erkennt beim Verbinden das Protokoll (in dieser Reihenfolge):
 * FTMS (offener Standard, die meisten aktuellen Trainer) → Tacx FE-C → Wahoo-Protokoll (aeltere KICKR/SNAP) →
 * Cycling Power (nur Messwerte, z. B. Leistungsmesser oder Trainer ohne Steuerung).
 */
export class FtmsTrainer implements ErgTrainer {
  info: DeviceInfo = {
    id: "ftms-trainer", name: "Trainer (FTMS)", roles: ["trainer", "power", "cadence"],
    state: "disconnected", values: {},
  };
  /** erkanntes Protokoll (nach dem Verbinden) */
  protocol: TrainerProtocol = "ftms";
  /** Schreib-Characteristic fuer Wahoo/FE-C (bestaetigt nur per Schreib-Erfolg) */
  private raw?: BluetoothRemoteGATTCharacteristic;
  private lastCrank?: PowerMeasurement["crank"];
  private lastWheel?: PowerMeasurement["wheel"];
  private wahooSimSet = false;
  targetPower = 100;

  private listeners = new Set<(i: DeviceInfo) => void>();
  private gatt?: BluetoothRemoteGATTServer;
  private cp?: BluetoothRemoteGATTCharacteristic;
  private pending = new Map<number, (code: number) => void>();
  /** Ergebnis des letzten Befehls (FTMS_RESULT) */
  lastResult: number = FTMS_RESULT.success;
  private queue: Promise<unknown> = Promise.resolve();

  private device?: BluetoothDevice;
  private manual = false;
  private attempt = 0;
  private timer?: ReturnType<typeof setTimeout>;
  /** zuletzt gesetztes ERG-Ziel – wird nach einem Reconnect erneut gesendet */
  private ergActive = false;
  private simGrade: number | undefined;
  private simParams: SimParams = {};

  /** Ohne Argument: Auswahldialog (muss aus einem Klick kommen). Mit Geraet: Wiederverbinden ohne Dialog. */
  async connect(existing?: BluetoothDevice) {
    this.manual = false;
    clearTimeout(this.timer);
    this.set({ state: existing ? "connecting" : "scanning", error: undefined });
    try {
      const dev = existing ?? await navigator.bluetooth.requestDevice({
        filters: [{ services: [FTMS_SERVICE] }, { services: [FEC_SERVICE] }, { services: [CYCLING_POWER_SERVICE] }],
        optionalServices: ["battery_service", FTMS_SERVICE, FEC_SERVICE, CYCLING_POWER_SERVICE],
      });
      if (this.device !== dev) {
        this.device = dev;
        dev.addEventListener("gattserverdisconnected", () => this.onDisconnected());
      }
      this.set({ name: dev.name ?? "Trainer (FTMS)", bluetoothId: dev.id });
      await this.attach();
      rememberDevice("trainer", dev.id, dev.name ?? "Trainer");
    } catch (e) {
      // Einrichtung fehlgeschlagen: GATT-Verbindung wieder freigeben (der KICKR hat nur wenige Plaetze), kein Auto-Reconnect
      this.manual = true;
      try { if (this.gatt?.connected) this.gatt.disconnect(); } catch { /* egal */ }
      this.set({ state: "error", error: e instanceof Error ? e.message : String(e) });
    }
  }

  /** GATT verbinden und Dienste einrichten (auch nach Reconnect). */
  private async attach() {
    this.set({ state: "connecting" });
    this.pending.clear();
    this.queue = Promise.resolve();
    this.raw = undefined;
    this.cp = undefined;
    this.lastCrank = this.lastWheel = undefined;
    this.wahooSimSet = false;
    this.gatt = await this.device!.gatt!.connect();
    const service = async (uuid: number | string) => { try { return await this.gatt!.getPrimaryService(uuid); } catch { return null; } };
    const ftms = await service(FTMS_SERVICE);
    if (ftms) await this.attachFtms(ftms);
    else {
      const fec = await service(FEC_SERVICE);
      if (fec) await this.attachFec(fec);
      else {
        const cps = await service(CYCLING_POWER_SERVICE);
        if (!cps) throw new Error("Kein unterstützter Trainer-Dienst (FTMS, Tacx FE-C, Wahoo oder Cycling Power) gefunden");
        await this.attachCyclingPower(cps);
      }
    }
    this.attempt = 0;
    this.set({ state: "connected", reconnectAttempt: undefined, error: undefined, protocol: PROTOCOL_LABEL[this.protocol] });
    if (this.ergActive) await this.setTargetPower(this.targetPower); // ERG-Ziel wiederherstellen
    else if (this.simGrade !== undefined) await this.setSimulation(this.simGrade, this.simParams);
  }

  /** Live-Werte uebernehmen (alle Protokolle). */
  private values(d: { powerW?: number; cadenceRpm?: number; speedKmh?: number; heartRate?: number }) {
    const values: Record<string, number> = { ...this.info.values };
    if (d.powerW !== undefined && Number.isFinite(d.powerW)) values.power = Math.max(0, d.powerW);
    if (d.cadenceRpm !== undefined && Number.isFinite(d.cadenceRpm)) values.cadence = d.cadenceRpm;
    if (d.speedKmh !== undefined && Number.isFinite(d.speedKmh)) values.speed = Math.round(d.speedKmh * 10) / 10;
    if (d.heartRate) values.heartRate = d.heartRate;
    this.set({ state: "connected", lastSeen: Date.now(), values });
  }

  /** Tacx FE-C ueber Bluetooth: ANT-Seiten lesen und schreiben. */
  private async attachFec(svc: BluetoothRemoteGATTService) {
    this.protocol = "fec";
    const rx = await svc.getCharacteristic(FEC_NOTIFY);
    rx.addEventListener("characteristicvaluechanged", () => {
      const d = rx.value ? parseFec(rx.value) : null;
      if (d) this.values(d);
    });
    await rx.startNotifications();
    this.raw = await svc.getCharacteristic(FEC_WRITE);
  }

  /** Cycling Power (Leistungsmesser, aeltere Wahoo-Trainer). Mit Wahoo-Characteristic auch steuerbar. */
  private async attachCyclingPower(svc: BluetoothRemoteGATTService) {
    const m = await svc.getCharacteristic(CYCLING_POWER_MEASUREMENT);
    m.addEventListener("characteristicvaluechanged", () => {
      const p = m.value ? parsePowerMeasurement(m.value) : null;
      if (!p) return;
      const d: { powerW: number; cadenceRpm?: number; speedKmh?: number } = { powerW: p.powerW };
      if (p.crank) { const c = cadenceFromCrank(this.lastCrank, p.crank); if (c !== null) d.cadenceRpm = c; this.lastCrank = p.crank; }
      if (p.wheel) { const v = speedFromWheel(this.lastWheel, p.wheel); if (v !== null) d.speedKmh = v; this.lastWheel = p.wheel; }
      this.values(d);
    });
    await m.startNotifications();
    let wahoo: BluetoothRemoteGATTCharacteristic | null = null;
    try { wahoo = await svc.getCharacteristic(WAHOO_TRAINER_CHAR); } catch { wahoo = null; }
    if (wahoo) {
      this.protocol = "wahoo";
      this.raw = wahoo;
      try { await wahoo.startNotifications(); } catch { /* Antworten sind optional */ }
      if (!(await this.sendRaw(wahooUnlock()))) throw new Error("Trainer lässt sich nicht entsperren (läuft noch die Wahoo-App?)");
    } else this.protocol = "power";
  }

  /** FTMS: Control Point, Indoor Bike Data, Steuerung anfordern. */
  private async attachFtms(svc: BluetoothRemoteGATTService) {
    this.protocol = "ftms";

    // 1. Control Point (Indications) zuerst, damit Antworten ankommen
    const cp = await svc.getCharacteristic(FTMS_CONTROL_POINT);
    this.cp = cp;
    cp.addEventListener("characteristicvaluechanged", () => {
      const r = cp.value ? parseControlResponse(cp.value) : null;
      if (!r) return;
      const done = this.pending.get(r.requestOp);
      this.pending.delete(r.requestOp);
      done?.(r.result);
    });
    await cp.startNotifications();

    // 2. Live-Daten
    const data = await svc.getCharacteristic(INDOOR_BIKE_DATA);
    data.addEventListener("characteristicvaluechanged", () => {
      if (data.value) this.values(parseIndoorBikeData(data.value));
    });
    await data.startNotifications();

    // 3. Steuerung uebernehmen und starten
    const ok = await this.send(Uint8Array.of(OP.requestControl));
    if (!ok) throw new Error("Trainer hat die Steuerung abgelehnt (laeuft noch Zwift oder die Wahoo-App?)");
    await this.send(Uint8Array.of(OP.start));
  }

  private onDisconnected() {
    if (this.manual) { if (this.info.state !== "error") this.set({ state: "disconnected" }); return; } // Fehlermeldung stehen lassen
    this.scheduleReconnect();
  }

  /** Wiederverbinden mit wachsenden Pausen (1, 2, 4, 8, 16 s). */
  private scheduleReconnect() {
    if (this.attempt >= RECONNECT_DELAYS.length) {
      this.set({ state: "error", error: "Verbindung verloren – bitte neu verbinden", reconnectAttempt: undefined });
      return;
    }
    const delay = RECONNECT_DELAYS[this.attempt]! * 1000;
    this.attempt++;
    this.set({ state: "reconnecting", reconnectAttempt: this.attempt });
    this.timer = setTimeout(async () => {
      try { await this.attach(); } catch { this.scheduleReconnect(); }
    }, delay);
  }

  async disconnect() {
    this.manual = true;
    clearTimeout(this.timer);
    if (this.protocol === "ftms") { try { await this.send(Uint8Array.of(OP.stop, 0x01)); } catch { /* egal */ } }
    this.gatt?.disconnect();
    this.set({ state: "disconnected", reconnectAttempt: undefined });
  }

  /** ERG-Ziel setzen. `targetPower` = zuletzt angefordert, `info.values.targetPower` = vom Trainer bestaetigt. */
  async setTargetPower(watts: number) {
    const w = Math.max(0, Math.min(2000, Math.round(Number.isFinite(watts) ? watts : this.targetPower)));
    this.targetPower = w;
    this.ergActive = true;
    const ok = await this.command(() => (this.protocol === "wahoo" ? [wahooErg(w)] : this.protocol === "fec" ? [fecTargetPower(w)] : [encodeTargetPower(w)]));
    if (this.targetPower !== w) return ok; // inzwischen neueres Ziel angefordert
    if (ok) this.set({ error: undefined, values: { ...this.info.values, targetPower: w } });
    else this.set({ error: `Zielwatt ${w} W nicht übernommen: ${ftmsResultText(this.lastResult)}` });
    return ok;
  }

  /** Simulationsmodus: Widerstand folgt der Steigung (beendet den ERG-Modus). */
  async setSimulation(gradePercent: number, opts: SimParams = {}) {
    this.ergActive = false;
    this.simGrade = gradePercent;
    this.simParams = opts;
    const ok = await this.command(() => {
      if (this.protocol === "fec") return [fecWindResistance(opts.cw, opts.windMs), fecTrackResistance(gradePercent, opts.crr)];
      if (this.protocol === "wahoo") {
        const first = !this.wahooSimSet;
        this.wahooSimSet = true;
        return first ? [wahooSimMode(WAHOO_DEFAULT_WEIGHT_KG, opts.crr ?? 0.004, opts.cw ?? 0.51), wahooGrade(gradePercent)] : [wahooGrade(gradePercent)];
      }
      return [encodeSimulation(gradePercent, opts.crr, opts.cw, opts.windMs)];
    });
    if (this.simGrade !== gradePercent) return ok;
    if (ok) this.set({ error: undefined, values: { ...this.info.values, simGrade: Math.round(gradePercent * 10) / 10 } });
    else this.set({ error: `Steigung nicht übernommen: ${ftmsResultText(this.lastResult)}` });
    return ok;
  }

  onChange(cb: (i: DeviceInfo) => void) { this.listeners.add(cb); return () => this.listeners.delete(cb); }

  /** Befehl(e) im erkannten Protokoll senden. Ohne Steuerung (nur Leistung): abgelehnt mit verstaendlichem Grund. */
  private async command(build: () => Uint8Array[]): Promise<boolean> {
    if (this.protocol === "power") { this.lastResult = FTMS_RESULT.notSupported; return false; }
    const cmds = build();
    let ok = true;
    for (const c of cmds) ok = (this.protocol === "ftms" ? await this.send(c) : await this.sendRaw(c)) && ok;
    return ok;
  }

  /** Wahoo/FE-C: schreiben (nacheinander, mit Zeitgrenze und einer Wiederholung); Erfolg = Schreiben bestaetigt. */
  private sendRaw(bytes: Uint8Array): Promise<boolean> {
    const once = () => new Promise<boolean>((resolve) => {
      const ch = this.raw;
      if (!ch) { resolve(false); return; }
      const timer = setTimeout(() => resolve(false), FTMS_CMD_TIMEOUT_MS);
      const done = (ok: boolean) => { clearTimeout(timer); resolve(ok); };
      try { ch.writeValue(new Uint8Array(bytes)).then(() => done(true), () => done(false)); } catch { done(false); }
    });
    const run = async () => {
      const ok = (await once()) || (await once());
      this.lastResult = ok ? FTMS_RESULT.success : FTMS_RESULT.noResponse;
      return ok;
    };
    const p = this.queue.then(run, run);
    this.queue = p.catch(() => undefined);
    return p;
  }

  /** Ein Versuch: schreiben und auf die Antwort warten – hoechstens FTMS_CMD_TIMEOUT_MS, auch wenn das Schreiben selbst haengt. */
  private exec(bytes: Uint8Array): Promise<number> {
    const op = bytes[0]!;
    return new Promise<number>((resolve) => {
      const cp = this.cp;
      if (!cp) { resolve(FTMS_RESULT.noResponse); return; }
      let settled = false;
      const finish = (code: number) => { if (settled) return; settled = true; clearTimeout(timer); if (this.pending.get(op) === finish) this.pending.delete(op); resolve(code); };
      const timer = setTimeout(() => finish(FTMS_RESULT.noResponse), FTMS_CMD_TIMEOUT_MS);
      this.pending.set(op, finish);
      try { cp.writeValue(new Uint8Array(bytes)).catch(() => finish(FTMS_RESULT.noResponse)); } catch { finish(FTMS_RESULT.noResponse); }
    });
  }

  /**
   * Schreibt ein Kommando und wartet auf die Antwort. Kommandos laufen nacheinander.
   * Robust gegen typische KICKR-Situationen: keine Antwort → einmal wiederholen; „Steuerung nicht erlaubt“ (z. B. nach kurzem
   * Abbruch oder wenn eine andere App kurz zugegriffen hat) → Steuerung neu anfordern, starten, einmal wiederholen.
   */
  private send(bytes: Uint8Array): Promise<boolean> {
    const op = bytes[0]!;
    const control = op === OP.requestControl || op === OP.start || op === OP.stop;
    const run = async () => {
      let code = await this.exec(bytes);
      if (!control && code === FTMS_RESULT.controlNotPermitted) {
        if ((await this.exec(Uint8Array.of(OP.requestControl))) === FTMS_RESULT.success) {
          await this.exec(Uint8Array.of(OP.start));
          code = await this.exec(bytes);
        }
      } else if (!control && code === FTMS_RESULT.noResponse) code = await this.exec(bytes);
      this.lastResult = code;
      return code === FTMS_RESULT.success;
    };
    const p = this.queue.then(run, run);
    this.queue = p.catch(() => undefined);
    return p;
  }

  private set(p: Partial<DeviceInfo>) {
    this.info = { ...this.info, ...p };
    this.listeners.forEach((l) => l(this.info));
  }
}

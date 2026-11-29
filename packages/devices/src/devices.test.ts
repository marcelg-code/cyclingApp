import { describe, expect, it } from "vitest";
import { parseHeartRate, isGarmin } from "./heartRate";
import { parseIndoorBikeData, encodeTargetPower, encodeSimulation, parseControlResponse } from "./ftms";

describe("heart rate", () => {
  it("8-bit", () => expect(parseHeartRate(new DataView(new Uint8Array([0, 142]).buffer))).toBe(142));
  it("16-bit", () => expect(parseHeartRate(new DataView(new Uint8Array([1, 0x2c, 0x01]).buffer))).toBe(300));
  it("Garmin-Erkennung", () => expect(isGarmin("fenix 7")).toBe(true));
});

describe("ftms", () => {
  it("Indoor Bike Data: Speed, Cadence, Power", () => {
    // Flags 0x0044: Cadence + Power, Speed ist vorhanden (Bit 0 = 0)
    const bytes = [0x44, 0x00, 0x4e, 0x0c, 0xb0, 0x00, 0xd4, 0x00];
    const d = parseIndoorBikeData(new DataView(new Uint8Array(bytes).buffer));
    expect(d.speedKmh).toBeCloseTo(31.5);
    expect(d.cadenceRpm).toBe(88);
    expect(d.powerW).toBe(212);
  });
  it("Zielwatt kodieren", () => {
    expect([...encodeTargetPower(200)]).toEqual([0x05, 0xc8, 0x00]);
  });
  it("Simulation kodieren", () => {
    const b = encodeSimulation(5);
    expect(b[0]).toBe(0x11);
    expect(new DataView(b.buffer).getInt16(3, true)).toBe(500);
  });
  it("Antwort parsen", () => {
    const r = parseControlResponse(new DataView(new Uint8Array([0x80, 0x05, 0x01]).buffer));
    expect(r).toEqual({ requestOp: 5, ok: true, result: 1 });
  });
});

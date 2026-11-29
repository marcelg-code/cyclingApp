import { describe, expect, it } from "vitest";
import { parseHeartRate, isGarmin } from "./heartRate";

describe("heart rate", () => {
  it("8-bit", () => expect(parseHeartRate(new DataView(new Uint8Array([0, 142]).buffer))).toBe(142));
  it("16-bit", () => expect(parseHeartRate(new DataView(new Uint8Array([1, 0x2c, 0x01]).buffer))).toBe(300));
  it("Garmin-Erkennung", () => expect(isGarmin("fenix 7")).toBe(true));
});

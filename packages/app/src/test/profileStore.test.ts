import { beforeEach, describe, expect, it } from "vitest";
import { loadProfile } from "../profileStore";
import { withFtp } from "@rideapp/core";

beforeEach(() => localStorage.clear());
describe("Profil-Speicher", () => {
  it("kaputte oder unvollständige Profile verhindern den Start nicht", () => {
    for (const raw of ["null", "[]", "42", '{"name":"Alex"}', '{"id":"u1","ftpHistory":null,"weightKg":"x"}', "{kaputt"]) {
      localStorage.setItem("rideapp.profile.v1", raw);
      const p = loadProfile();
      expect(p.ftpHistory.length, raw).toBeGreaterThan(0);
      expect(p.weightKg, raw).toBeGreaterThan(20);
      expect(typeof p.id, raw).toBe("string");
    }
    localStorage.setItem("rideapp.profile.v1", '{"id":"u1","name":"Alex","weightKg":70,"ftpHistory":[{"date":"2026-01-01","watts":250}]}');
    const p = loadProfile();
    expect([p.id, p.name, p.weightKg, p.ftpHistory[0]!.watts]).toEqual(["u1", "Alex", 70, 250]);
  });
  it("FTP gilt ab dem lokalen Datum (nicht UTC)", () => {
    const d = new Date();
    const local = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
    expect(withFtp(loadProfile(), 260).ftpHistory.at(-1)).toEqual({ date: local, watts: 260 });
  });
});

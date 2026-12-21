import { describe, expect, it } from "vitest";
import { escapeXml, rideToTcx } from "./index";

const streams = { power: [200, 210, 220], hr: [120, 0, 130], cadence: [90, 91, 0], speed: [36, 36, 36], target: [null, null, null] };
const startedAt = Date.UTC(2026, 11, 21, 17, 0, 0);

describe("TCX-Export", () => {
  it("enthaelt Zeit, Leistung, Distanz und Kadenz je Sekunde", () => {
    const x = rideToTcx({ streams, startedAt, includeHr: true, notes: "Test <ERG> & mehr" });
    expect(x.match(/<Trackpoint>/g)).toHaveLength(3);
    expect(x).toContain("<Time>2026-12-21T17:00:02Z</Time>");
    expect(x).toContain("<ns3:Watts>220</ns3:Watts>");
    expect(x).toContain("<DistanceMeters>30</DistanceMeters>"); // 3 s * 10 m/s
    expect(x).toContain("<HeartRateBpm><Value>130</Value></HeartRateBpm>");
    expect(x).toContain("<AverageHeartRateBpm><Value>125</Value></AverageHeartRateBpm>");
    expect(x).toContain("<Notes>Test &lt;ERG&gt; &amp; mehr</Notes>");
    expect(x.match(/<Cadence>/g)).toHaveLength(3); // 2 Punkte + Lap
    // wohlgeformt: Oeffnende und schliessende Tags gleich oft
    for (const tag of ["Trackpoint", "Lap", "Track", "Activity", "Extensions"]) {
      expect(x.match(new RegExp(`<${tag}[ >]`, "g"))?.length).toBe(x.match(new RegExp(`</${tag}>`, "g"))?.length);
    }
  });
  it("laesst Herzfrequenz weg, wenn nicht freigegeben", () => {
    const x = rideToTcx({ streams, startedAt, includeHr: false });
    expect(x).not.toContain("HeartRate");
  });
  it("Position optional", () => {
    const x = rideToTcx({ streams, startedAt, includeHr: false, position: { lat: [49, NaN, 49.1], lon: [8.4, 8.4, 8.41], ele: [115, 116, 117] } });
    expect(x.match(/<Position>/g)).toHaveLength(2);
    expect(x).toContain("<AltitudeMeters>116</AltitudeMeters>");
  });
  it("escapeXml", () => expect(escapeXml(`a"b'c`)).toBe("a&quot;b&apos;c"));
});

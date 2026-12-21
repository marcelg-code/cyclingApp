// Schreibt den synthetischen Outdoor-Testdatensatz nach packages/core/test-data (nur mit WRITE_FIXTURES=1).
import { describe, it } from "vitest";
import { mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { encodeFitActivity, testCourse, testRide, toGpx } from "./index";

describe.runIf(process.env.WRITE_FIXTURES)("Testdaten schreiben", () => {
  it("schreibt GPX/FIT", () => {
    const dir = join(__dirname, "..", "test-data");
    mkdirSync(dir, { recursive: true });
    const ride = testRide();
    writeFileSync(join(dir, "testfahrt.gpx"), toGpx(ride, "RideApp Testdaten"));
    writeFileSync(join(dir, "testfahrt-wahoo.fit"), encodeFitActivity(ride.points, { manufacturer: 32 }));
    writeFileSync(join(dir, "testrunde-route.gpx"), toGpx(testCourse(), "RideApp Testdaten"));
  });
});

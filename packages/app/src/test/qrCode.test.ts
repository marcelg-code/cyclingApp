import { describe, expect, it } from "vitest";
import jsQR from "jsqr";
import { qrPath } from "../profile/QrCode";

describe("QR-Code zum Koppeln", () => {
  it("ist mit einem unabhängigen Leser lesbar und enthält genau den Link (auch lange Serveradressen)", () => {
    for (const text of ["https://myrideapp.duckdns.org/#qr=K7QM-2XHT", `https://${"community.".repeat(8)}example.org/#qr=AAAA-9999`]) {
      const { size, d } = qrPath(text), k = 6, w = size * k, px = new Uint8ClampedArray(w * w * 4).fill(255);
      for (const [, x, y] of d.matchAll(/M(\d+) (\d+)/g)) for (let i = 0; i < k * k; i++) {
        const p = ((Number(y) * k + Math.floor(i / k)) * w + Number(x) * k + (i % k)) * 4;
        px[p] = px[p + 1] = px[p + 2] = 0;
      }
      expect(jsQR(px, w, w)?.data).toBe(text);
    }
  });
});

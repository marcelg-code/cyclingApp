import { cleanup, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it } from "vitest";
import { courseFromLegs, makeUserRoute, virtualFromUserRoute, virtualRoute } from "@rideapp/core";
import { MiniMap, TurnaroundNotice } from "../RideScreen";

/** Hin & zurueck: Wende im Fahrbild angekuendigt, Rueckweg angezeigt, Wendepunkt in der Minikarte. */
describe("Wendepunkt bei A→B-Strecken", () => {
  afterEach(cleanup);
  const pts = courseFromLegs([{ len: 3000, grade: 0, turn: 0 }, { len: 2000, grade: 0.03, turn: 40 }], { lat: 47.9, lon: 8.0, ele: 300, heading: 90 });
  const route = virtualFromUserRoute(makeUserRoute({ id: "ab", name: "Zum See", origin: "file", points: pts }));
  const T = route.turnaroundM!;

  it("kuendigt die Wende an, sagt wann zu wenden ist und zeigt den Rueckweg", () => {
    const { rerender } = render(<TurnaroundNotice route={route} distM={1000} />);
    expect(screen.queryByRole("status")).toBeNull(); // weit weg: nichts
    rerender(<TurnaroundNotice route={route} distM={T - 300} />);
    expect(screen.getByRole("status").textContent).toBe("↶ Wendepunkt in 300 m");
    rerender(<TurnaroundNotice route={route} distM={T - 20} />);
    expect(screen.getByRole("status").textContent).toMatch(/Jetzt wenden/);
    rerender(<TurnaroundNotice route={route} distM={T + 100} />);
    expect(screen.getByRole("status").textContent).toMatch(/Rückweg · noch 4,9 km bis zum Start/);
    rerender(<TurnaroundNotice route={route} distM={T + 1000} />);
    expect(screen.queryByRole("status")).toBeNull();
  });

  it("Minikarte: Wendepunkt markiert, Punkt laeuft auf dem Rueckweg zurueck", () => {
    const { container, rerender } = render(<MiniMap route={route} distM={1000} gateAt={null} gateColor="#fff" />);
    expect(container.querySelector(".mm-turn")).not.toBeNull();
    const me = () => [Number(container.querySelector(".mm-me")!.getAttribute("cx")), Number(container.querySelector(".mm-me")!.getAttribute("cy"))];
    const out = me();
    rerender(<MiniMap route={route} distM={2 * T - 1000} gateAt={null} gateColor="#fff" />);
    const back = me();
    expect(Math.hypot(out[0]! - back[0]!, out[1]! - back[1]!)).toBeLessThan(1);
    expect(container.textContent).toMatch(/Rückweg/);
    // Rundkurs: keine Wende
    rerender(<MiniMap route={virtualRoute("seenrunde")} distM={1000} gateAt={null} gateColor="#fff" />);
    expect(container.querySelector(".mm-turn")).toBeNull();
  });
});

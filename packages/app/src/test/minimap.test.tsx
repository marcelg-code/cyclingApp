import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { virtualRoute } from "@rideapp/core";
import { MiniMap, type MapMate } from "../RideScreen";

/** Minikarte: Mitfahrer auf derselben Strecke als Punkte, Name beim Darueberfahren bzw. ausgewaehlt; Klick waehlt aus. */
describe("Minikarte mit Mitfahrern", () => {
  afterEach(cleanup);
  const route = virtualRoute("kehrenberg");
  const mates: MapMate[] = [
    { id: "pub-anna", name: "Anna", color: "#ff8c42", posM: 1200, paused: false },
    { id: "pub-ben", name: "Ben", color: "#33d17a", posM: route.lengthM - 50, paused: true },
  ];

  it("Punkte je Mitfahrer, Name nur beim Darueberfahren oder ausgewaehlt, Klick schaltet Auswahl", () => {
    const onSelect = vi.fn();
    const { container, rerender } = render(<MiniMap route={route} distM={500} gateAt={null} gateColor="#fff" mates={mates} selected={null} onSelect={onSelect} />);
    expect(screen.getByLabelText(/Streckenkarte Kehrenberg · 2 Mitfahrer/)).toBeTruthy();
    expect(container.querySelectorAll(".mm-mate")).toHaveLength(2);
    expect(container.querySelector(".mm-mate.paused")).toBeTruthy();
    expect(container.querySelector(".mm-tag")).toBeNull();
    const hits = container.querySelectorAll(".mm-hit");
    fireEvent.mouseEnter(hits[0]!);
    expect(container.querySelector(".mm-tag")!.textContent).toBe("Anna");
    fireEvent.mouseLeave(hits[0]!);
    expect(container.querySelector(".mm-tag")).toBeNull();
    fireEvent.click(hits[1]!);
    expect(onSelect).toHaveBeenCalledWith("pub-ben");
    // ausgewaehlt (z. B. links in „Gemeinsam fahren“): Name dauerhaft, Pause gekennzeichnet; erneuter Klick hebt auf
    rerender(<MiniMap route={route} distM={500} gateAt={null} gateColor="#fff" mates={mates} selected="pub-ben" onSelect={onSelect} />);
    expect(container.querySelector(".mm-tag")!.textContent).toBe("Ben · Pause");
    expect(container.querySelector(".mm-mate.on")).toBeTruthy();
    fireEvent.click(container.querySelectorAll(".mm-hit")[1]!);
    expect(onSelect).toHaveBeenLastCalledWith(null);
  });

  it("Position: Punkt liegt auf der Strecke (wie die eigene Position bei gleicher Distanz)", () => {
    const { container } = render(<MiniMap route={route} distM={1200} gateAt={null} gateColor="#fff" mates={[mates[0]!]} />);
    const me = container.querySelector(".mm-me")!, dot = container.querySelector(".mm-mate circle")!;
    expect(dot.getAttribute("cx")).toBe(me.getAttribute("cx"));
    expect(dot.getAttribute("cy")).toBe(me.getAttribute("cy"));
  });

  it("ohne Mitfahrer: keine Punkte (Performance: kein zusaetzlicher Aufwand)", () => {
    const { container } = render(<MiniMap route={route} distM={0} gateAt={null} gateColor="#fff" />);
    expect(container.querySelectorAll(".mm-mate")).toHaveLength(0);
    expect(screen.getByLabelText("Streckenkarte Kehrenberg")).toBeTruthy();
  });

  it("ab der zweiten Runde „Runde 2“, im letzten Block Ziel statt Tor", () => {
    const L = route.lengthM;
    const { container, rerender } = render(<MiniMap route={route} distM={500} gateAt={900} gateColor="#4caf50" />);
    expect(container.querySelector(".mm-lap")).toBeNull();
    expect(container.querySelector(".mm-gate-txt")!.textContent).toBe("Tor 400 m");
    rerender(<MiniMap route={route} distM={L + 1500} gateAt={L + 2700} gateColor="#f4f4f4" finish />);
    expect(container.querySelector(".mm-lap")!.textContent).toBe("Runde 2 · ");
    expect(container.querySelector(".mm-txt b")!.textContent).toBe("1,5");
    expect(container.querySelector(".mm-gate-txt")!.textContent).toBe("🏁 Ziel 1,2 km");
    expect(container.querySelector(".mm-gate.finish")).not.toBeNull();
  });
});

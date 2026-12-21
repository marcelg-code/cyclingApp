import { defineConfig } from "vitest/config";

// Grosszuegige Zeitgrenze: im Gesamtlauf laufen alle Pakete parallel, langsamere Rechner sollen nicht faelschlich scheitern
export default defineConfig({ test: { testTimeout: 30_000 } });

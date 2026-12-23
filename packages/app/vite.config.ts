/// <reference types="vitest/config" />
import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";
export default defineConfig({
  plugins: [react()],
  test: { environment: "jsdom", setupFiles: ["./src/test/setup.ts"], testTimeout: 30000,
    // Fahrt-Simulationen mit Fake-Timern sind zeitkritisch: weniger parallele jsdom-Worker, damit sie auch unter Volllast durchlaufen
    maxWorkers: 4 },
});

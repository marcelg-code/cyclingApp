# RideApp

Trainings-App für Wahoo KICKR Core + Zwift Controller + Garmin-Uhr (HF-Broadcast).
Läuft im Browser (Chrome/Edge) via Web Bluetooth.

## Start
```bash
corepack enable
pnpm install
pnpm test
pnpm dev
```
Standardmäßig starten Simulatoren (Trainer, Uhr). Echte Garmin-Uhr: Broadcast an der Uhr aktivieren, dann „Garmin-Uhr / HF-Sensor suchen".

## Struktur
- `packages/core` – Profil, Zonen, Metriken (NP/TSS/Mean-Max), Workout-Modell
- `packages/devices` – DeviceManager, HF-Treiber, Simulatoren
- `packages/app` – Vite + React UI

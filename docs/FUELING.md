# Verpflegung beim Training

RideApp empfiehlt für jedes Training, wie viel du **vorher, während und nachher** essen und trinken solltest – sichtbar auf den
Trainingskarten (Kurzfassung), im Fahrmodus rechts (Plan + nächste Einnahme) und als Erinnerung zur Einnahmezeit.
Richtwerte nach gängigen sportwissenschaftlichen Empfehlungen, **keine medizinische Beratung**. Code: `packages/core/src/fueling.ts`.

## Logik
| Dauer | Kohlenhydrate pro Stunde |
|---|---|
| < 45 min | keine (nur Wasser; bei sehr harten Intervallen Mundspülung) |
| 45–75 min | 15–40 g/h je nach Intensität |
| 75 min – 2 h | 30–60 g/h |
| 2–3 h | 60–80 g/h |
| > 3 h | 90 g/h (Glukose + Fruktose) |

- **Intensität (IF)** erhöht die Rate; der Anteil der Energie aus Kohlenhydraten steigt von ~40 % (locker) auf ~95 % (Schwelle).
- **Trainingsstand:** Ist die Belastung der letzten 7 Tage deutlich höher als die der letzten 6 Wochen (Form < −15) oder liegt eine harte
  Einheit (TSS ≥ 70) weniger als 24 h zurück, gibt es +10 g/h und den Hinweis, die Speicher vorher aufzufüllen.
- **Obergrenze:** was dein Darm verträgt (Profil, 40–120 g/h).
- **Trinken:** Schweißrate (wenig/normal/stark) × Intensität; indoor ohne Fahrtwind höher. Natrium ab ~400 mg/h.
- **Zeitplan:** Trinken alle 15 min; Kohlenhydrate alle 20/30/60 min je nach Rate. Fällt eine Einnahme in einen harten Block
  (≥ 100 % FTP), wird sie an den Anfang der nächsten Erholung verschoben (max. 6 min).
- **Nachher:** ~1 g/kg Kohlenhydrate + 0,3 g/kg Eiweiß in 1–2 h nach langen/harten Einheiten.

**Erinnerung im Fahrbild:** „Jetzt verpflegen“ bleibt 30 s stehen. Quittieren mit **A** am Zwift-Controller, der Leertaste oder dem Knopf
*Erledigt* – solange der Hinweis sichtbar ist, pausiert A/Leertaste die Fahrt nicht.

Einstellungen: Profil → Einstellungen → „Verpflegung beim Training“ (Quelle: Gel, Riegel, Iso-Getränk, Banane, Brezn).

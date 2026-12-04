# Catalyst: Cellular Balance, plan

A 3D puzzle-simulation inside a living cell. Players drag molecules into the enzyme pockets they
fit (lock and key), watch the enzyme clamp shut around them (induced fit) and convert them into
products that keep the cell's energy up. Scientifically grounded, playable without any chemistry.

## Decisions

- **Plain three.js modules, not React / react-three-fiber.** The original spec suggested R3F. The
  repo's rule is a static site with no build step that works offline from the hub; React + R3F
  would need a bundler or a stack of CDN shims. The module split mirrors the spec's anyway
  (model ≈ `useGameStore`, `scene/*` ≈ the `*Mesh.tsx` components, `ui/hud.js` ≈ `HudOverlay`).
- **The model is pure and deterministic** so waves replay the same for a seed (demo reliability)
  and every rule is unit-tested.
- **Real enzymes, plain names.** Hexokinase "Sugar tagger" (glucose + ATP → glucose-6-phosphate),
  catalase "Waste cleaner" (H₂O₂ → water + oxygen), pyruvate dehydrogenase "Fuel maker"
  (pyruvate → acetyl-CoA + CO₂). Decoys are real look-alikes: ribose (five-sided ring), lactate
  (same shape as pyruvate, no charge).
- **Non-punitive mistakes.** A wrong molecule bounces off with a one-line reason; it only breaks the
  streak. Energy loss comes from upkeep and from toxic peroxide left floating.

## Waves

1. First Fit: one enzyme, sugars and a ribose decoy. Teaches drag, shape match.
2. Two Jobs: add catalase and toxic peroxide that drains energy until cleared.
3. Look-alikes: the charged pocket (pyruvate vs lactate).
4. Energy Coin: the sugar tagger needs an ATP loaded before each sugar (cofactor).
5. Fever: 41 °C, enzymes run slower (bell curve around 37 °C; heat hurts more than cold).

## Milestones (from the spec)

- [x] M1 Scene and lock-and-key silhouette: cellular backdrop, procedural enzymes with a visible
      cleft and glowing pocket outline, distinct molecule shapes and colours.
- [x] M2 Drag, snap and mismatch: pointer drag on a camera-facing plane, proximity preview
      (green lock ring / amber pulse, tether), snap-to-dock, bounce with explanation.
- [x] M3 Induced fit and conversion: lobes swing shut, strain glow while catalysing, sparks and
      shockwave, products drift away, stability and score go up, one-sentence explanation.
- [x] M4 Loop and polish: stability decay, waves, HUD, result cards, sound, restart / next-wave
      demo buttons, keyboard shortcuts (R, P, L, N, M), phone portrait and landscape layouts,
      hub card and offline play.

## Next

- Feel: a short tutorial hand-hint on wave 1 (ghost hand dragging a sugar), hover tooltip delay,
  haptics on phones (`navigator.vibrate` on dock and reject).
- Depth: an "enzyme speed" mini-game in Fever (cool the cell), competitive inhibitors that occupy
  a pocket until flushed, a multi-step pathway wave (glucose → … → pyruvate → acetyl-CoA).
- Looks: subtle depth of field, protein surface shader (ambient occlusion from atom density),
  product export toward a visible mitochondrion.
- Standalone install: its own `manifest.webmanifest`, icons and `sw.js` (offline already works
  through the hub).
- Telemetry for tuning: per-wave time, mistakes by reason.

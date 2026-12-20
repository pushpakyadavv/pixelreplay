# PixelReplay — 16×16 Pixel Art Studio with Time-Lapse Replay

![Demo GIF](./screenshots/pixelreplay-demo.gif)

> A DOM-grid pixel art editor with click-and-drag painting, grouped Undo/Redo,
> and an animated Time-Lapse Replay that redraws every stroke in order.
> Pure Vanilla HTML/CSS/JS — no Canvas drawing, no frameworks.

---

## ✨ Features

| Feature | Description |
|---|---|
| **16×16 DOM Grid** | 256 `.cell` divs in a CSS Grid (`repeat(16, 1fr)`). No `<canvas>`. |
| **Click & Drag Painting** | Single delegated `pointerdown/move/up` listener set on `#grid`. `setPointerCapture` keeps the stroke alive if the mouse leaves the grid. |
| **Palette + Custom Color** | 8 preset swatches + native `<input type="color">` picker. |
| **Eraser** | Toggles `eraserMode` — paints `null` (transparent). |
| **Grouped Undo/Redo** | Each drag = one stroke on `undoStack`. Redo branch clears on new edit. `Ctrl+Z` / `Ctrl+Y` (and `Cmd+Z` / `Cmd+Shift+Z`). |
| **Time-Lapse Replay** | Reads a separate `replayLog` of atomic cell paints. Speeds: 1× (80ms), 2× (40ms), 4× (20ms). Grid locked during playback. |
| **Speed Change Mid-Replay** | Clears timer and reschedules with new delay — no restart. |
| **Clear Board** | Confirms, stops replay, wipes board + history, saves empty state. |
| **Persistence** | `localStorage` under `pixelreplay-state` — board + undoStack + redoStack + replayLog. |
| **Status Bar** | Live tool state, replay progress, and action count. |

---

## 🧰 Tech Stack

- **HTML5** — Semantic `<main>`, `<header>`, `<section>`, `<select>`, `<input type="color">`, ARIA roles (`role="grid"`, `role="gridcell"`, `aria-live`).
- **CSS3** — `grid-template-columns: repeat(16, var(--cell-size))`, `user-select: none`, `touch-action: none`, `pointer-events: none` lock state, active tool highlights.
- **JavaScript (ES6+)** — Event delegation, Pointer Events, `setPointerCapture`, Array stacks, `setTimeout`, `localStorage`, `performance.now()`.
- **Zero dependencies**

---

## 📁 Project Structure

# Single-Page Explorable Explanation with Built-in Presenter Mode

---
status: accepted
---

We are building a single Vite + TypeScript + HTML/CSS static site with SVG rendering and a built-in **Presenter Mode** (`P` toggle, keyboard chapter navigation, scaled canvas, and condensed takeaways), rather than using a heavy SPA framework or maintaining separate essay and slide-deck views. This keeps the codebase lightweight, ensures crisp projector scaling at any resolution, and guarantees that self-guided readers and live workshop facilitators always share the exact same scenarios and simulation behavior.

## Considered Options

- **Vite + TypeScript + vanilla DOM/SVG with Presenter Mode (chosen)**: Minimal dependencies, fast static builds, crisp vector rendering for graphs/arcs, and zero drift between essay and talk modes.
- **React / Svelte SPA**: Familiar component ergonomics, but unnecessary overhead for a self-contained interactive essay driven by a dedicated SVG simulation renderer.
- **HTML5 Canvas**: Higher raw particle throughput, but worse text crispness on projectors, harder hit-testing/accessibility for clickable Stages, and more boilerplate for curved labeled edges.

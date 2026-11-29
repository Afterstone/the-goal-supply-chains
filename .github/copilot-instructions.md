# Copilot Instructions — The Goal in Software Supply Chains

Interactive explorable explanation and Presenter Mode tool demonstrating Eliyahu M. Goldratt's *The Goal* (Theory of Constraints) applied to software delivery.

## Commands & Quality Gate

Use `pnpm` (`pnpm-lock.yaml` is committed). There are intentionally no pre-commit hooks; `pnpm check` is the unified local and CI gate.

- **Format & organize imports**: `pnpm format` (`biome check --write .`) — run this after creating or editing files and **before** `pnpm check` to avoid Biome import-sorting and line-width failures.
- **Full gate**: `pnpm check` (runs `pnpm typecheck && pnpm lint && pnpm test:run && pnpm build`).
- **Workflow lint**: `pnpm lint:workflows` (runs pinned `zizmor --persona pedantic` and `actionlint` Docker images from `.github/tools/workflow-linters.compose.yaml`; uses `GH_TOKEN` if set, otherwise `--offline`).
- **Single test file**: `pnpm vitest run tests/simulation.test.ts`
- **Single test by name**: `pnpm vitest run -t "Drum-Buffer-Rope"`
- **Coverage**: `pnpm test:coverage`
- **Dev / production build**: `pnpm dev` / `pnpm build`

## Architecture

Zero runtime JS dependencies: Vite + strict TypeScript + plain CSS + custom SVG. Targets modern Chrome and Firefox only (do not add legacy browser polyfills).

- **`src/engine/` (strictly DOM-free)**: Discrete-tick seeded simulation engine (`SupplyChainSimulation`), Mulberry32 PRNG (`createSeededRng`), preset topologies (`src/engine/topologies.ts`), dynamic Constraint detection, Drum-Buffer-Rope (Buffer + Rope WIP cap), Shared Constraints, Fan-In Assembly, and backward Rework edges.
- **`src/chapters/`**: Declarative 6-chapter pedagogical arc pairing narrative prose, condensed Presenter Mode takeaways, initial topologies, and one-click presets.
- **`src/ui/`**: Vanilla DOM/SVG renderers (`supplyChainSvg.ts`, `metricsChart.ts`), URL-hash serializer for Chapter 6 (`urlState.ts`), and app shell with built-in Presenter Mode (`app.ts`, toggled via `P` with `←`/`→` chapter navigation and `data-mode="presenter"` CSS overrides).
- **`docs/`**: Design specification (`docs/DESIGN.md`) and ADRs (`docs/adr/`).

## Key Conventions

- **Canonical domain vocabulary**: Follow [GLOSSARY.md](../GLOSSARY.md) in code, UI labels, and tests — use *Supply Chain*, *Stage*, *Work Item*, *Queue*, *Buffer*, *Constraint*, *Drum-Buffer-Rope*, *Shared Constraint*, *Fan-In Assembly*, *Rework*, *Throughput*, *WIP*, and *Lead Time* (avoid *Pipeline*, *Station*, *Ticket*, *Kanban*, *Inventory*).
- **Graph & metric invariants**:
  - Forward edges must remain acyclic (DAG) for topological processing and left-to-right layout; Rework is modeled as explicit backward edges (`reworkTargetId`, bounded probability `0–40%`) that re-enter an upstream Stage's Queue and remain counted in WIP.
  - Split/Fan-In sibling items share a `familyId` and must count as **1 logical Work Item** in WIP, Throughput, and Lead Time.
- **Strict TypeScript**: `tsconfig.json` enforces `strict`, `noUncheckedIndexedAccess`, `exactOptionalPropertyTypes`, `noUnusedLocals`, `noUnusedParameters`, and `verbatimModuleSyntax`.
- **Test environments**: Vitest defaults to `environment: "node"` to enforce the DOM-free `src/engine/` boundary. Opt into `happy-dom` per file with `// @vitest-environment happy-dom` for UI and URL-hash tests (`tests/app.test.ts`, `tests/urlState.test.ts`). Prefer `happy-dom` Vitest tests for DOM verification rather than assuming a local preview server port can be bound in sandboxed environments.
- **GitHub Pages, CI/CD & offline presenter support**: Keep `base: "./"` in `vite.config.ts` for subpath hosting (`https://afterstone.github.io/the-goal-supply-chains/`) and keep fonts self-hosted via `@fontsource-variable/*`. CI (`.github/workflows/ci.yml`) and GitHub Pages deployment (`.github/workflows/deploy.yml`, `build_type: workflow`) share `.github/workflows/_verify.yml`; all GitHub Actions must be SHA-pinned, least-privilege (`permissions: {}` at top level, job-scoped permissions with explanatory comments for writes), `persist-credentials: false`, and pass `zizmor --persona pedantic` + `actionlint`.

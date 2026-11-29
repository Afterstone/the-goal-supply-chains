# The Goal in Software Supply Chains — Design Specification

An interactive explorable explanation and live presentation tool demonstrating how Eliyahu M. Goldratt's *The Goal* (Theory of Constraints) applies to software delivery.

Domain terms used throughout this document are defined in [GLOSSARY.md](../GLOSSARY.md).

## Goals & Usage Modes

The application serves two audiences from a single interface:

1. **Self-guided exploration**: A scrollable interactive essay where readers move through progressively richer Supply Chains, reading short explanations and manipulating live simulations inline.
2. **Live presentation & workshop facilitation**: A built-in **Presenter Mode** (`P` key toggle) that hides long-form prose in favor of concise takeaway callouts, scales up the Supply Chain canvas and controls for projectors, and enables slide-style chapter navigation (`←` / `→`).

Every chapter provides one-click **scenario presets**, a **Reset** button, and **seeded randomness** so live demonstrations reliably reproduce the exact dynamics being taught.

## Pedagogical Arc (6 Chapters)

Each chapter builds on the same simulation engine, introducing one layer of complexity at a time:

| # | Chapter | Topology | Core Concept | Key Interactive Controls |
|---|---------|----------|--------------|--------------------------|
| 1 | **Two Steps & The Illusion of Balance** | 2 Stages (*Build → Verify*) | Dependent events + statistical fluctuations create Queues even when average capacities match. | Variance toggle/slider, arrival rate, Play/Pause/Step, presets (*Balanced & Deterministic* vs. *Add Variance*). |
| 2 | **Finding the Constraint** | 5-Stage linear chain (*Spec → Code → Review → Test → Deploy*) | One Stage limits system Throughput. Locally speeding up a non-Constraint inflates WIP and Lead Time without increasing Throughput. | Per-Stage capacity sliders, presets (*Baseline*, *Speed Up Coding — Local Optimization Trap*). |
| 3 | **Exploit & Subordinate (Drum-Buffer-Rope)** | 5-Stage linear chain + protective Buffer & Rope | Capping intake via a Rope and protecting the Constraint with a Buffer slashes WIP and Lead Time while keeping Throughput steady — without adding capacity. | DBR toggle, Buffer size slider, Rope WIP limit slider, presets (*Push System*, *Apply DBR*). |
| 4 | **Elevate & Watch the Constraint Move** | 5-Stage linear chain | Elevating the Constraint increases Throughput until another Stage becomes the new Constraint (the Five Focusing Steps as a continuous loop). | Elevate Constraint capacity controls, visual Constraint indicator that dynamically moves to the new limiting Stage. |
| 5 | **Beyond the Line: Shared Constraints, Fan-In & Rework** | Multi-branch Supply Chain (*Frontend*, *Backend*, *Platform* → *Shared Review / Security* → *Fan-In Integration* → *Release*, with backward Rework arc) | Real software organizations are branching graphs, not single lines. Independent streams compete at Shared Constraints, split features stall at Fan-In Assembly when one branch lags, and Rework cycles backward to steal Constraint capacity. | Topology switch (*Shared Constraint* / *Fan-In Assembly* / *Combined Org*), Rework probability slider, DBR toggle, per-Stage capacity sliders. |
| 6 | **Open Sandbox** | Switchable preset topologies (all of the above) | Freeform experimentation and workshop exercises. | Topology selector, click any Stage to edit capacity/variance/rework, arrival rate, DBR/Buffer/Rope controls, seed re-roll, shareable URL-hash state. |

## Simulation Engine Semantics

- **Discrete ticks**: Each tick, every Stage rolls an effective capacity from its nominal capacity and statistical variance (`nominal ± variance`, clamped at `>= 0`). Work Items advance from upstream Queues/Buffers into Stages and onward to downstream Queues.
- **Seeded PRNG**: Deterministic by default per scenario so Reset and presets replay identically; users can click **Re-roll seed** to observe different random realizations.
- **Constraint identification**: The engine highlights the current Constraint (lowest effective nominal capacity, or highest utilization/queue pressure when capacities tie) so users can watch it shift when elevated.
- **Drum-Buffer-Rope (DBR)**:
  - **Drum**: The Constraint's pace.
  - **Buffer**: A bounded reserve immediately ahead of the Constraint, visually distinct from uncontrolled Queues, preventing upstream variance from starving the Constraint.
  - **Rope**: Caps total WIP in the Supply Chain (or upstream of the Constraint), holding new arrivals at intake until finished Work Items exit.
- **Shared Constraint**: Multiple upstream branches feed into one Stage's Queue. Work Items are processed fairly (FIFO), showing how a burst in one branch delays all others.
- **Fan-In Assembly**: A split Stage forks a parent Work Item into parallel child Work Items across branches. At the Fan-In Assembly Stage, child items wait in a staging area until all siblings arrive, then recombine into the single parent Work Item. For system metrics (WIP, Throughput, Lead Time), a split family counts as **1 logical Work Item** so splitting work never artificially inflates Throughput or WIP.
- **Rework**: Configured on a Stage as a failure probability (`0%–40%`) and a target earlier Stage. Failed Work Items stay inside the Supply Chain (remaining in WIP, so DBR's Rope naturally throttles new intake), acquire a visual Rework badge, and re-enter the target Stage's Queue. Each pass through the Stage evaluates the same failure probability.
- **Metrics**:
  - **Throughput**: Rolling-window average of finished Work Items per tick.
  - **WIP**: Current count of active logical Work Items inside the Supply Chain.
  - **Lead Time**: Rolling-window average ticks elapsed from intake to exit for completed Work Items.

## Visual Design & UX

- **Aesthetic**: Warm editorial light theme (`#faf8f5` paper background, high-contrast dark ink typography) suitable for both reading on a laptop and viewing on a bright projector.
- **Colorblind-safe semantic palette**:
  - Slate / blue-gray: normal Work Items and Stages.
  - Amber / gold: the active Constraint and protective Buffer.
  - Coral / vermilion: Rework Work Items and overflowing Queues.
  - Teal: completed Throughput and healthy flow indicators.
- **Visualization**:
  - Crisp **SVG** Supply Chain diagram with curved paths for branches and dashed backward arcs for Rework edges.
  - Smooth animated transitions for Work Items moving between Queues and Stages, with step-by-step inspection when paused.
  - Synchronized **live KPI cards** (Throughput, WIP, Lead Time) and a compact **time-series chart** tracking WIP, Throughput, and Lead Time over ticks.
- **URL-hash state**: Chapter 6 (Open Sandbox) serializes topology, Stage overrides, arrival rate, DBR/Buffer/Rope, Rework rate, and seed into the URL hash for easy sharing and workshop bookmarking.

## Technical Architecture

- **Runtime & Build**: Vite + strict TypeScript + plain HTML/CSS + custom SVG (zero runtime JS dependencies; target recent Firefox & Chrome).
- **Package Manager**: `pnpm` (committed `pnpm-lock.yaml`).
- **Styling & Typography**: Plain modern CSS with design tokens in CSS custom properties (`data-mode="presenter"` overrides, `prefers-reduced-motion` support) and self-hosted variable fonts via `@fontsource-variable/newsreader`, `@fontsource-variable/inter`, and `@fontsource-variable/jetbrains-mono` for offline presenter reliability.
- **Quality & Testing**:
  - **Type-checking**: `tsc --noEmit` with `strict`, `noUncheckedIndexedAccess`, `exactOptionalPropertyTypes`, `noUnusedLocals`, `noUnusedParameters`, and `verbatimModuleSyntax`.
  - **Linting & Formatting**: Biome (`recommended` rules, 2-space indent, semicolons, 100-char line width, import sorting).
  - **Testing**: Vitest defaulting to `environment: 'node'` (enforcing a DOM-free `src/engine/`) with per-file `happy-dom` opt-in for UI/URL-hash tests, plus `@vitest/coverage-v8` for on-demand coverage.
  - **Unified Gate**: `pnpm check` runs `typecheck`, `lint`, `test:run`, and `build` locally and in CI.
- **CI & Deployment**:
  - **Shared verification workflow** (`.github/workflows/_verify.yml`, `workflow_call`): Least-privilege `contents: read` permissions, explicit job names, `timeout-minutes`, `.node-version` as single source of truth for Node, `persist-credentials: false`, SHA-pinned GitHub Actions, `pnpm install --frozen-lockfile`, `pnpm check`, and an optional `upload-pages-artifact` input.
  - **Pull-request CI** (`.github/workflows/ci.yml`): Top-level `permissions: {}`, PR concurrency cancellation (`cancel-in-progress: true`), runs `_verify.yml` (`Check`) alongside a `Lint Workflows` job executing `zizmor` (`--persona pedantic`, using `GH_TOKEN` when present else `--offline`, uploading a 14-day `zizmor.sarif` artifact via `if: always()`) and `actionlint` via pinned GitHub Actions.
  - **GitHub Pages deployment** (`.github/workflows/deploy.yml`): Triggered on `push` to `main` and `workflow_dispatch`, top-level `permissions: {}`, `pages` concurrency (`cancel-in-progress: false`), calls `_verify.yml` with `upload-pages-artifact: true`, and deploys via a separate `Deploy` job with job-scoped, documented `pages: write` and `id-token: write` permissions.
  - **Local workflow linting**: `pnpm lint:workflows` runs pinned `zizmor` and `actionlint` Docker images declared in `.github/tools/workflow-linters.compose.yaml` (using `GH_TOKEN` when set, otherwise `--offline`).
  - **Dependency & repository guardrails**: `.github/dependabot.yml` manages weekly grouped updates with a 7-day cooldown across `npm`, `github-actions`, and `docker-compose` (`.github/tools/`). The `main` branch uses a GitHub ruleset blocking force-push/deletion and requiring PRs plus passing `Check` and `Lint Workflows` checks (with admin bypass), and the `github-pages` environment is restricted to `main`.
- **Module separation**:
  - `src/engine/`: Pure, DOM-free discrete-tick simulation engine, seeded PRNG, topology definitions, DBR/Fan-In/Rework logic, and metrics calculation.
  - `src/ui/`: SVG Supply Chain renderer, time-series chart renderer, interactive controls, Presenter Mode controller, and URL-hash state codec.
  - `src/chapters/`: Declarative chapter definitions pairing narrative copy, concise presenter takeaways, initial Supply Chain topologies, and one-click presets.
  - `tests/`: Vitest unit tests verifying core TOC invariants (variance-induced queue growth, local optimization trap, DBR WIP/Lead Time reduction, constraint shifting, shared-constraint contention, fan-in synchronization, and rework amplification).

## Architecture Decision Records

- [ADR-0001: Discrete-Tick Seeded Simulation Engine](./adr/0001-discrete-tick-seeded-simulation.md)
- [ADR-0002: Backward Rework Edges on Acyclic Supply Chain Topologies](./adr/0002-cyclic-rework-on-dag-topologies.md)
- [ADR-0003: Single-Page Explorable Explanation with Built-in Presenter Mode](./adr/0003-dual-mode-explorable-explanation.md)

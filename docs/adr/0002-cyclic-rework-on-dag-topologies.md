# Backward Rework Edges on Acyclic Supply Chain Topologies

---
status: accepted
---

Supply Chain topologies are authored as directed acyclic graphs (DAGs) for forward flow, with optional **backward Rework edges** that bounce failed Work Items back to an earlier Stage's Queue. Reworked Work Items remain inside WIP (so Drum-Buffer-Rope's Rope naturally throttles new intake until rework clears) and carry a visual badge so audiences can watch defects steal capacity from the Constraint.

## Considered Options

- **DAG forward flow + explicit backward Rework edges (chosen)**: Accurately shows the real-world compounding effect of defects cycling back through a Constraint, while keeping forward layout and topological ordering clean.
- **Strictly acyclic capacity-drain model**: Simpler graph invariant, but hides the visible feedback loop of a failed Work Item re-entering an upstream Queue and competing with new work.

## Consequences

- Graph traversal and layout algorithms must separate forward edges (acyclic, left-to-right) from Rework edges (rendered as curved return arcs).
- Rework probability must be bounded (e.g., `0%–40%`) and tests must guard against infinite-loop edge cases when computing metrics or stepping.

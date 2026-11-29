# Discrete-Tick Seeded Simulation Engine

---
status: accepted
---

We model Supply Chain flow using a **discrete-tick engine with a seeded PRNG** rather than continuous-time discrete-event simulation or analytical queuing equations. Each tick rolls an integer capacity (`nominal ± variance`) per Stage — directly mirroring Goldratt's dice/matchstick game — making step-by-step inspection intuitive and guaranteeing that Reset and scenario presets reproduce the exact same dynamics during live talks and workshops.

## Considered Options

- **Discrete-tick + seeded PRNG (chosen)**: Easy to trace one tick at a time, visually crisp with smooth interpolation between ticks, deterministic for presenters, and simple to unit test.
- **Continuous-time discrete-event simulation (DES)**: More realistic for industrial engineering, but harder for an audience to follow step-by-step and adds scheduling complexity without pedagogical benefit.
- **Analytical / fluid-flow curves**: Instant to compute, but hides the discrete Work Items and individual queue pile-ups that make Theory of Constraints viscerally obvious.

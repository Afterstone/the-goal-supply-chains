import type { SimulationSnapshot, StageConfig, WorkItem } from "../engine/types";

const SVG_NS = "http://www.w3.org/2000/svg";

export interface SupplyChainSvgOptions {
  selectedStageId?: string | null;
  clickableStages?: boolean;
  onSelectStage?: (stageId: string) => void;
}

interface StageGeometry {
  stage: StageConfig;
  x: number;
  y: number;
  width: number;
  height: number;
  queueX: number;
  queueY: number;
  queueWidth: number;
  queueHeight: number;
}

function el<K extends keyof SVGElementTagNameMap>(
  tag: K,
  attrs: Record<string, string | number> = {},
  textContent?: string,
): SVGElementTagNameMap[K] {
  const node = document.createElementNS(SVG_NS, tag);
  for (const [key, value] of Object.entries(attrs)) {
    node.setAttribute(key, String(value));
  }
  if (textContent !== undefined) {
    node.textContent = textContent;
  }
  return node;
}

function computeLayout(stages: StageConfig[]): {
  width: number;
  height: number;
  byId: Map<string, StageGeometry>;
} {
  const maxCol = Math.max(0, ...stages.map((s) => s.col));
  const maxRow = Math.max(0, ...stages.map((s) => s.row));

  const stageWidth = 112;
  const stageHeight = 76;
  const queueWidth = 54;
  const queueHeight = 64;
  const queueGap = 8;
  const colSpacing = 205;
  const rowSpacing = 122;
  const padLeft = 48;
  const padRight = 56;
  const padTop = 58;
  const padBottom = 86;

  const width = padLeft + padRight + (maxCol + 1) * colSpacing;
  const height = Math.max(250, padTop + padBottom + (maxRow + 1) * rowSpacing);

  const byId = new Map<string, StageGeometry>();
  for (const stage of stages) {
    const cellX = padLeft + stage.col * colSpacing;
    const cellY = padTop + stage.row * rowSpacing;
    const queueX = cellX;
    const queueY = cellY + (stageHeight - queueHeight) / 2;
    const x = queueX + queueWidth + queueGap;
    const y = cellY;
    byId.set(stage.id, {
      stage,
      x,
      y,
      width: stageWidth,
      height: stageHeight,
      queueX,
      queueY,
      queueWidth,
      queueHeight,
    });
  }

  return { width, height, byId };
}

function renderWorkItemDots(
  parent: SVGElement,
  items: WorkItem[],
  boxX: number,
  boxY: number,
  boxW: number,
  boxH: number,
  isBuffer: boolean,
): void {
  const maxVisible = 16;
  const shown = items.slice(0, maxVisible);
  const cols = 4;
  const dotRadius = 4.2;
  const stepX = (boxW - 14) / cols;
  const stepY = 12.5;

  shown.forEach((item, index) => {
    const col = index % cols;
    const row = Math.floor(index / cols);
    const cx = boxX + 10 + col * stepX;
    const cy = boxY + boxH - 10 - row * stepY;
    const isRework = item.reworkCount > 0;
    const fill = isRework
      ? "var(--color-rework)"
      : isBuffer
        ? "var(--color-constraint)"
        : "var(--color-normal)";

    parent.appendChild(
      el("circle", {
        cx: cx.toFixed(1),
        cy: cy.toFixed(1),
        r: dotRadius,
        fill,
        class: isRework ? "sc-dot sc-dot-rework" : "sc-dot",
      }),
    );

    if (isRework) {
      parent.appendChild(
        el("circle", {
          cx: cx.toFixed(1),
          cy: cy.toFixed(1),
          r: dotRadius + 1.8,
          fill: "none",
          stroke: "var(--color-rework)",
          "stroke-width": 1,
          opacity: 0.75,
        }),
      );
    }
  });
}

export function renderSupplyChainSvg(
  container: HTMLElement,
  snapshot: SimulationSnapshot,
  options: SupplyChainSvgOptions = {},
): void {
  const { topology, dbr } = snapshot.config;
  const layout = computeLayout(topology.stages);
  const constraintId = snapshot.constraintStageId;

  const svg = el("svg", {
    viewBox: `0 0 ${layout.width} ${layout.height}`,
    class: "supply-chain-svg",
    role: "img",
    "aria-label": `${topology.name} Supply Chain diagram`,
  });

  // Arrowhead markers
  const defs = el("defs");
  const makeMarker = (id: string, color: string) => {
    const marker = el("marker", {
      id,
      viewBox: "0 0 10 10",
      refX: 8,
      refY: 5,
      markerWidth: 6,
      markerHeight: 6,
      orient: "auto-start-reverse",
    });
    marker.appendChild(el("path", { d: "M 0 1 L 10 5 L 0 9 z", fill: color }));
    return marker;
  };
  defs.appendChild(makeMarker("arrow-forward", "#64748b"));
  defs.appendChild(makeMarker("arrow-rework", "#dc2626"));
  defs.appendChild(makeMarker("arrow-rope", "#0d9488"));
  svg.appendChild(defs);

  // 1. Forward edges (smooth cubic curves)
  const edgesGroup = el("g", { class: "sc-edges" });
  for (const edge of topology.edges) {
    const fromGeo = layout.byId.get(edge.from);
    const toGeo = layout.byId.get(edge.to);
    if (!fromGeo || !toGeo) continue;

    const x1 = fromGeo.x + fromGeo.width;
    const y1 = fromGeo.y + fromGeo.height / 2;
    const x2 = toGeo.queueX - 2;
    const y2 = toGeo.queueY + toGeo.queueHeight / 2;
    const dx = Math.max(24, (x2 - x1) * 0.5);

    const d = `M ${x1} ${y1} C ${x1 + dx} ${y1}, ${x2 - dx} ${y2}, ${x2} ${y2}`;
    edgesGroup.appendChild(
      el("path", {
        d,
        fill: "none",
        stroke: "#94a3b8",
        "stroke-width": 2,
        "marker-end": "url(#arrow-forward)",
      }),
    );
  }
  svg.appendChild(edgesGroup);

  // 2. DBR Rope arc (from Constraint back to Intake)
  if (dbr.enabled) {
    const constraintGeo = layout.byId.get(constraintId);
    const intakeGeo = layout.byId.get(topology.intakeStageIds[0] ?? "");
    if (constraintGeo && intakeGeo && constraintGeo.stage.id !== intakeGeo.stage.id) {
      const startX = constraintGeo.x + constraintGeo.width / 2;
      const startY = constraintGeo.y - 4;
      const endX = intakeGeo.queueX + intakeGeo.queueWidth / 2;
      const endY = intakeGeo.queueY - 4;
      const archY = Math.min(startY, endY) - 34;

      const ropeGroup = el("g", { class: "sc-rope" });
      ropeGroup.appendChild(
        el("path", {
          d: `M ${startX} ${startY} Q ${(startX + endX) / 2} ${archY} ${endX} ${endY}`,
          fill: "none",
          stroke: "var(--color-flow)",
          "stroke-width": 2,
          "stroke-dasharray": "6 4",
          "marker-end": "url(#arrow-rope)",
        }),
      );
      ropeGroup.appendChild(
        el(
          "text",
          {
            x: ((startX + endX) / 2).toFixed(1),
            y: (archY + 12).toFixed(1),
            "text-anchor": "middle",
            class: "sc-arc-label sc-rope-label",
          },
          `Rope: WIP ≤ ${dbr.ropeWipLimit}`,
        ),
      );
      svg.appendChild(ropeGroup);
    }
  }

  // 3. Backward Rework arcs (dashed coral curves along bottom)
  const reworkGroup = el("g", { class: "sc-rework-edges" });
  for (const stage of topology.stages) {
    const prob = stage.reworkProbability ?? 0;
    if (prob <= 0 || !stage.reworkTargetId) continue;
    const fromGeo = layout.byId.get(stage.id);
    const toGeo = layout.byId.get(stage.reworkTargetId);
    if (!fromGeo || !toGeo) continue;

    const startX = fromGeo.x + fromGeo.width / 2;
    const startY = fromGeo.y + fromGeo.height + 4;
    const endX = toGeo.queueX + toGeo.queueWidth / 2;
    const endY = toGeo.queueY + toGeo.queueHeight + 6;
    const dipY = layout.height - 16;

    reworkGroup.appendChild(
      el("path", {
        d: `M ${startX} ${startY} C ${startX} ${dipY}, ${endX} ${dipY}, ${endX} ${endY}`,
        fill: "none",
        stroke: "var(--color-rework)",
        "stroke-width": 2,
        "stroke-dasharray": "5 4",
        "marker-end": "url(#arrow-rework)",
      }),
    );

    reworkGroup.appendChild(
      el(
        "text",
        {
          x: ((startX + endX) / 2).toFixed(1),
          y: (dipY - 6).toFixed(1),
          "text-anchor": "middle",
          class: "sc-arc-label sc-rework-label",
        },
        `Rework ${Math.round(prob * 100)}%`,
      ),
    );
  }
  svg.appendChild(reworkGroup);

  // 4. Intake / Exit markers
  for (const intakeId of topology.intakeStageIds) {
    const geo = layout.byId.get(intakeId);
    if (!geo) continue;
    const y = geo.queueY + geo.queueHeight / 2;
    svg.appendChild(
      el("line", {
        x1: geo.queueX - 24,
        y1: y,
        x2: geo.queueX - 4,
        y2: y,
        stroke: "#64748b",
        "stroke-width": 2,
        "marker-end": "url(#arrow-forward)",
      }),
    );
  }
  for (const exitId of topology.exitStageIds) {
    const geo = layout.byId.get(exitId);
    if (!geo) continue;
    const x1 = geo.x + geo.width;
    const y = geo.y + geo.height / 2;
    svg.appendChild(
      el("line", {
        x1,
        y1: y,
        x2: x1 + 26,
        y2: y,
        stroke: "var(--color-flow)",
        "stroke-width": 2.2,
        "marker-end": "url(#arrow-rope)",
      }),
    );
    svg.appendChild(
      el(
        "text",
        {
          x: x1 + 30,
          y: y + 4,
          class: "sc-exit-label",
        },
        `✓ ${snapshot.totalCompleted}`,
      ),
    );
  }

  // 5. Stages + Queues / Buffers
  for (const stage of topology.stages) {
    const geo = layout.byId.get(stage.id);
    const state = snapshot.stages[stage.id];
    if (!geo || !state) continue;

    const isConstraint = stage.id === constraintId;
    const isProtectiveBuffer = isConstraint && dbr.enabled;
    const isSelected = options.selectedStageId === stage.id;
    const queueCount = state.queue.length;
    const stagingCount = Object.values(state.stagingByFamily).reduce(
      (sum, list) => sum + list.length,
      0,
    );
    const isOverflowing = isProtectiveBuffer ? queueCount > dbr.bufferSize * 2 : queueCount >= 12;

    const group = el("g", {
      class: [
        "sc-stage-group",
        isConstraint ? "is-constraint" : "",
        isSelected ? "is-selected" : "",
        options.clickableStages ? "is-clickable" : "",
      ]
        .filter(Boolean)
        .join(" "),
      "data-stage-id": stage.id,
    });

    if (options.clickableStages && options.onSelectStage) {
      group.setAttribute("tabindex", "0");
      group.setAttribute("role", "button");
      group.setAttribute("aria-label", `Edit Stage ${stage.label}`);
      const handler = () => options.onSelectStage?.(stage.id);
      group.addEventListener("click", handler);
      group.addEventListener("keydown", (event) => {
        if (event.key === "Enter" || event.key === " ") {
          event.preventDefault();
          handler();
        }
      });
    }

    // Queue or Protective Buffer box
    const queueStroke = isProtectiveBuffer
      ? "var(--color-constraint)"
      : isOverflowing
        ? "var(--color-rework)"
        : "#cbd5e1";
    const queueFill = isProtectiveBuffer ? "#fffbeb" : isOverflowing ? "#fef2f2" : "#f8fafc";

    group.appendChild(
      el("rect", {
        x: geo.queueX,
        y: geo.queueY,
        width: geo.queueWidth,
        height: geo.queueHeight,
        rx: 6,
        fill: queueFill,
        stroke: queueStroke,
        "stroke-width": isProtectiveBuffer || isOverflowing ? 2 : 1.25,
      }),
    );

    group.appendChild(
      el(
        "text",
        {
          x: geo.queueX + geo.queueWidth / 2,
          y: geo.queueY - 6,
          "text-anchor": "middle",
          class: isProtectiveBuffer ? "sc-queue-title is-buffer" : "sc-queue-title",
        },
        isProtectiveBuffer ? `Buf ${queueCount}/${dbr.bufferSize}` : `Q: ${queueCount}`,
      ),
    );

    renderWorkItemDots(
      group,
      state.queue,
      geo.queueX,
      geo.queueY,
      geo.queueWidth,
      geo.queueHeight,
      isProtectiveBuffer,
    );

    if (queueCount > 16) {
      group.appendChild(
        el(
          "text",
          {
            x: geo.queueX + geo.queueWidth / 2,
            y: geo.queueY + 12,
            "text-anchor": "middle",
            class: "sc-overflow-badge",
          },
          `+${queueCount - 16}`,
        ),
      );
    }

    // Stage card
    const stageFill = isConstraint ? "#fffbeb" : "#ffffff";
    const stageStroke = isSelected
      ? "#0f172a"
      : isConstraint
        ? "var(--color-constraint)"
        : "#94a3b8";

    group.appendChild(
      el("rect", {
        x: geo.x,
        y: geo.y,
        width: geo.width,
        height: geo.height,
        rx: 10,
        fill: stageFill,
        stroke: stageStroke,
        "stroke-width": isConstraint || isSelected ? 2.6 : 1.5,
      }),
    );

    // Constraint badge pill
    if (isConstraint) {
      group.appendChild(
        el("rect", {
          x: geo.x + 12,
          y: geo.y - 11,
          width: geo.width - 24,
          height: 18,
          rx: 9,
          fill: "var(--color-constraint)",
        }),
      );
      group.appendChild(
        el(
          "text",
          {
            x: geo.x + geo.width / 2,
            y: geo.y + 1,
            "text-anchor": "middle",
            class: "sc-constraint-pill",
          },
          "CONSTRAINT",
        ),
      );
    }

    // Stage title
    group.appendChild(
      el(
        "text",
        {
          x: geo.x + geo.width / 2,
          y: geo.y + 24,
          "text-anchor": "middle",
          class: "sc-stage-name",
        },
        stage.label,
      ),
    );

    // Capacity ± variance
    const capText =
      stage.variance > 0 ? `Cap ${stage.capacity} ± ${stage.variance}` : `Cap ${stage.capacity}`;
    group.appendChild(
      el(
        "text",
        {
          x: geo.x + geo.width / 2,
          y: geo.y + 42,
          "text-anchor": "middle",
          class: "sc-stage-meta",
        },
        capText,
      ),
    );

    // Last tick rolled & processed
    const tickLine =
      snapshot.tick > 0 ? `Done ${state.lastProcessed}/${state.lastRolledCapacity}` : "Ready";
    group.appendChild(
      el(
        "text",
        {
          x: geo.x + geo.width / 2,
          y: geo.y + 58,
          "text-anchor": "middle",
          class: "sc-stage-tick",
        },
        tickLine,
      ),
    );

    // Fan-In staging indicator
    if (stage.kind === "fan-in") {
      group.appendChild(
        el(
          "text",
          {
            x: geo.x + geo.width / 2,
            y: geo.y + geo.height + 14,
            "text-anchor": "middle",
            class: "sc-staging-label",
          },
          `Staging: ${stagingCount} waiting`,
        ),
      );
    }

    svg.appendChild(group);
  }

  container.replaceChildren(svg);
}

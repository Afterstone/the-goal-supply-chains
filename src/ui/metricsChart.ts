import type { TickMetrics } from "../engine/types";

const SVG_NS = "http://www.w3.org/2000/svg";

function svgEl<K extends keyof SVGElementTagNameMap>(
  tag: K,
  attrs: Record<string, string | number> = {},
  text?: string,
): SVGElementTagNameMap[K] {
  const node = document.createElementNS(SVG_NS, tag);
  for (const [k, v] of Object.entries(attrs)) {
    node.setAttribute(k, String(v));
  }
  if (text !== undefined) {
    node.textContent = text;
  }
  return node;
}

function buildPolylinePath(
  values: number[],
  width: number,
  height: number,
  padLeft: number,
  padRight: number,
  padTop: number,
  padBottom: number,
  maxValue: number,
): string {
  if (values.length === 0) return "";
  const plotW = width - padLeft - padRight;
  const plotH = height - padTop - padBottom;
  const safeMax = Math.max(1, maxValue);

  return values
    .map((val, idx) => {
      const x =
        values.length === 1 ? padLeft + plotW : padLeft + (idx / (values.length - 1)) * plotW;
      const y = padTop + plotH - (Math.max(0, val) / safeMax) * plotH;
      return `${idx === 0 ? "M" : "L"} ${x.toFixed(1)} ${y.toFixed(1)}`;
    })
    .join(" ");
}

export function renderMetricsChart(container: HTMLElement, history: TickMetrics[]): void {
  const width = 640;
  const height = 148;
  const padLeft = 34;
  const padRight = 14;
  const padTop = 24;
  const padBottom = 22;

  const svg = svgEl("svg", {
    viewBox: `0 0 ${width} ${height}`,
    class: "metrics-chart-svg",
    role: "img",
    "aria-label": "Time-series chart of WIP, Lead Time, and Throughput",
  });

  // Subtle horizontal gridlines
  const plotH = height - padTop - padBottom;
  for (let i = 0; i <= 3; i++) {
    const y = padTop + (plotH * i) / 3;
    svg.appendChild(
      svgEl("line", {
        x1: padLeft,
        y1: y.toFixed(1),
        x2: width - padRight,
        y2: y.toFixed(1),
        stroke: "#e5dfd5",
        "stroke-width": 1,
      }),
    );
  }

  // Legend
  const legendItems: Array<{ label: string; color: string; x: number }> = [
    { label: "WIP (items)", color: "var(--color-normal)", x: padLeft },
    { label: "Lead Time (ticks)", color: "var(--color-constraint)", x: padLeft + 110 },
    { label: "Throughput (×5 scale)", color: "var(--color-flow)", x: padLeft + 255 },
  ];

  for (const item of legendItems) {
    svg.appendChild(
      svgEl("rect", {
        x: item.x,
        y: 6,
        width: 10,
        height: 4,
        rx: 2,
        fill: item.color,
      }),
    );
    svg.appendChild(
      svgEl(
        "text",
        {
          x: item.x + 15,
          y: 12,
          class: "chart-legend-text",
        },
        item.label,
      ),
    );
  }

  if (history.length === 0) {
    svg.appendChild(
      svgEl(
        "text",
        {
          x: width / 2,
          y: height / 2 + 4,
          "text-anchor": "middle",
          class: "chart-empty-text",
        },
        "Press Play or Step to record WIP, Lead Time, and Throughput over ticks.",
      ),
    );
    container.replaceChildren(svg);
    return;
  }

  const wipValues = history.map((m) => m.wip);
  const ltValues = history.map((m) => m.leadTime);
  const tpScaled = history.map((m) => m.throughput * 5);

  const maxY = Math.max(10, ...wipValues, ...ltValues, ...tpScaled);

  // Y-axis max & zero labels
  svg.appendChild(
    svgEl(
      "text",
      { x: padLeft - 6, y: padTop + 4, "text-anchor": "end", class: "chart-axis-text" },
      String(Math.ceil(maxY)),
    ),
  );
  svg.appendChild(
    svgEl(
      "text",
      { x: padLeft - 6, y: height - padBottom + 3, "text-anchor": "end", class: "chart-axis-text" },
      "0",
    ),
  );

  // X-axis tick range
  const firstTick = history[0]?.tick ?? 0;
  const lastTick = history[history.length - 1]?.tick ?? 0;
  svg.appendChild(
    svgEl("text", { x: padLeft, y: height - 5, class: "chart-axis-text" }, `Tick ${firstTick}`),
  );
  svg.appendChild(
    svgEl(
      "text",
      { x: width - padRight, y: height - 5, "text-anchor": "end", class: "chart-axis-text" },
      `Tick ${lastTick}`,
    ),
  );

  const series: Array<{ values: number[]; color: string; width: number }> = [
    { values: wipValues, color: "var(--color-normal)", width: 2.2 },
    { values: ltValues, color: "var(--color-constraint)", width: 2.2 },
    { values: tpScaled, color: "var(--color-flow)", width: 2.4 },
  ];

  for (const s of series) {
    const d = buildPolylinePath(
      s.values,
      width,
      height,
      padLeft,
      padRight,
      padTop,
      padBottom,
      maxY,
    );
    if (d) {
      svg.appendChild(
        svgEl("path", {
          d,
          fill: "none",
          stroke: s.color,
          "stroke-width": s.width,
          "stroke-linecap": "round",
          "stroke-linejoin": "round",
        }),
      );
    }
  }

  container.replaceChildren(svg);
}

import { CHAPTERS, type ChapterDefinition } from "../chapters";
import {
  addStageToTopology,
  removeStageFromTopology,
  toggleForwardEdge,
  updateStageMetadataInTopology,
  wouldCreateCycle,
} from "../engine/builder";
import { SupplyChainSimulation } from "../engine/simulation";
import { TOPOLOGY_BUILDERS, type TopologyId } from "../engine/topologies";
import type { SimulationConfig, StageKind, SupplyChainTopology } from "../engine/types";
import { renderMetricsChart } from "./metricsChart";
import { renderSupplyChainSvg } from "./supplyChainSvg";
import { decodeSandboxHash, encodeSandboxHash } from "./urlState";

interface ChapterController {
  chapter: ChapterDefinition;
  sectionEl: HTMLElement;
  pause: () => void;
  focus: () => void;
}

const TICK_INTERVAL_MS = 420;

function formatNumber(value: number, decimals = 1): string {
  return Number.isFinite(value) ? value.toFixed(decimals) : "0.0";
}

function createSliderField(options: {
  label: string;
  min: number;
  max: number;
  step: number;
  value: number;
  formatValue?: (val: number) => string;
  onChange: (val: number) => void;
}): HTMLElement {
  const wrapper = document.createElement("div");
  wrapper.className = "control-field";

  const labelRow = document.createElement("div");
  labelRow.className = "control-label-row";

  const labelEl = document.createElement("span");
  labelEl.textContent = options.label;

  const valueEl = document.createElement("span");
  valueEl.className = "control-value";
  const format = options.formatValue ?? ((v: number) => String(v));
  valueEl.textContent = format(options.value);

  labelRow.append(labelEl, valueEl);

  const input = document.createElement("input");
  input.type = "range";
  input.min = String(options.min);
  input.max = String(options.max);
  input.step = String(options.step);
  input.value = String(options.value);
  input.setAttribute("aria-label", options.label);

  input.addEventListener("input", () => {
    const next = Number(input.value);
    valueEl.textContent = format(next);
    options.onChange(next);
  });

  wrapper.append(labelRow, input);
  return wrapper;
}

function mountChapter(
  chapter: ChapterDefinition,
  initialOverride: SimulationConfig | null,
): ChapterController {
  const defaultPreset =
    chapter.presets.find((p) => p.id === chapter.defaultPresetId) ?? chapter.presets[0];
  if (!defaultPreset) {
    throw new Error(`Chapter ${chapter.id} has no presets.`);
  }

  let activePresetId = defaultPreset.id;
  let selectedStageId: string | null = chapter.controls.customSupplyChainBuilder
    ? ((initialOverride ?? defaultPreset.apply()).topology.stages[0]?.id ?? null)
    : null;
  let builderNotice = "";
  let playing = false;
  let timerId: number | null = null;

  const initialConfig = initialOverride ?? defaultPreset.apply();
  const sim = new SupplyChainSimulation(initialConfig);

  const section = document.createElement("section");
  section.className = "chapter-section";
  section.id = `chapter-${chapter.number}`;

  // Header
  const header = document.createElement("div");
  header.className = "chapter-header";

  const headingWrap = document.createElement("div");
  const eyebrow = document.createElement("div");
  eyebrow.className = "chapter-eyebrow";
  eyebrow.textContent = `Chapter ${chapter.number}`;

  const title = document.createElement("h2");
  title.className = "chapter-title";
  title.textContent = chapter.title;

  const subtitle = document.createElement("p");
  subtitle.className = "chapter-subtitle";
  subtitle.textContent = chapter.subtitle;

  headingWrap.append(eyebrow, title, subtitle);
  header.append(headingWrap);
  section.append(header);

  // Narrative prose (essay mode)
  const prose = document.createElement("div");
  prose.className = "chapter-prose";
  for (const paragraph of chapter.narrative) {
    const p = document.createElement("p");
    p.textContent = paragraph;
    prose.append(p);
  }
  section.append(prose);

  // Presenter takeaways (presenter mode)
  const takeaways = document.createElement("div");
  takeaways.className = "presenter-takeaways";
  const ul = document.createElement("ul");
  for (const bullet of chapter.presenterTakeaways) {
    const li = document.createElement("li");
    li.textContent = bullet;
    ul.append(li);
  }
  takeaways.append(ul);
  section.append(takeaways);

  // Toolbar: presets + playback
  const toolbar = document.createElement("div");
  toolbar.className = "sim-toolbar";

  const presetGroup = document.createElement("div");
  presetGroup.className = "sim-toolbar-group";
  const presetButtons = new Map<string, HTMLButtonElement>();

  const transportGroup = document.createElement("div");
  transportGroup.className = "sim-toolbar-group";

  const playBtn = document.createElement("button");
  playBtn.type = "button";
  playBtn.className = "btn btn-primary";
  playBtn.textContent = "Play";

  const stepBtn = document.createElement("button");
  stepBtn.type = "button";
  stepBtn.className = "btn";
  stepBtn.textContent = "Step +1";

  const stepTenBtn = document.createElement("button");
  stepTenBtn.type = "button";
  stepTenBtn.className = "btn";
  stepTenBtn.textContent = "Step +10";

  const resetBtn = document.createElement("button");
  resetBtn.type = "button";
  resetBtn.className = "btn";
  resetBtn.textContent = "Reset";

  const seedBtn = document.createElement("button");
  seedBtn.type = "button";
  seedBtn.className = "btn";
  seedBtn.textContent = "Re-roll Seed";

  const tickReadout = document.createElement("span");
  tickReadout.className = "tick-readout";

  transportGroup.append(playBtn, stepBtn, stepTenBtn, resetBtn, seedBtn, tickReadout);

  const shareToast = document.createElement("span");
  shareToast.className = "share-toast";
  shareToast.setAttribute("aria-live", "polite");

  if (chapter.controls.shareUrl) {
    const shareBtn = document.createElement("button");
    shareBtn.type = "button";
    shareBtn.className = "btn btn-accent";
    shareBtn.textContent = "Copy Share Link";
    shareBtn.addEventListener("click", () => {
      const hash = encodeSandboxHash(sim.getConfig());
      window.history.replaceState(null, "", hash);
      const fullUrl = window.location.href;
      if (navigator.clipboard?.writeText) {
        void navigator.clipboard.writeText(fullUrl).then(() => {
          shareToast.textContent = "Link copied!";
          window.setTimeout(() => {
            shareToast.textContent = "";
          }, 2200);
        });
      } else {
        shareToast.textContent = "URL hash updated!";
      }
    });
    transportGroup.append(shareBtn, shareToast);
  }

  toolbar.append(presetGroup, transportGroup);
  section.append(toolbar);

  // Diagram container
  const diagramFrame = document.createElement("div");
  diagramFrame.className = "diagram-frame";
  section.append(diagramFrame);

  // Metrics grid: KPI cards + Time-series chart
  const metricsGrid = document.createElement("div");
  metricsGrid.className = "metrics-grid";

  const kpiStack = document.createElement("div");
  kpiStack.className = "kpi-stack";

  const makeKpi = (cls: string, label: string, unit: string) => {
    const card = document.createElement("div");
    card.className = `kpi-card ${cls}`;
    const labelEl = document.createElement("span");
    labelEl.className = "kpi-label";
    labelEl.textContent = label;
    const valueEl = document.createElement("span");
    valueEl.className = "kpi-value";
    valueEl.textContent = "0.0";
    const unitEl = document.createElement("span");
    unitEl.className = "kpi-unit";
    unitEl.textContent = unit;
    card.append(labelEl, valueEl, unitEl);
    return { card, valueEl };
  };

  const kpiThroughput = makeKpi("kpi-throughput", "Throughput", "items / tick");
  const kpiWip = makeKpi("kpi-wip", "WIP", "logical items");
  const kpiLeadTime = makeKpi("kpi-leadtime", "Lead Time", "avg ticks");

  kpiStack.append(kpiThroughput.card, kpiWip.card, kpiLeadTime.card);

  const chartCard = document.createElement("div");
  chartCard.className = "chart-card";

  metricsGrid.append(kpiStack, chartCard);
  section.append(metricsGrid);

  // Dynamic controls panel
  const controlsPanel = document.createElement("div");
  controlsPanel.className = "controls-panel";
  section.append(controlsPanel);

  // Clickable stage editor (Chapter 6)
  const stageEditorContainer = document.createElement("div");
  section.append(stageEditorContainer);

  const syncSandboxHashIfNeeded = () => {
    if (chapter.controls.shareUrl) {
      const hash = encodeSandboxHash(sim.getConfig());
      window.history.replaceState(null, "", hash);
    }
  };

  const stopPlayback = () => {
    playing = false;
    if (timerId !== null) {
      window.clearInterval(timerId);
      timerId = null;
    }
    playBtn.textContent = "Play";
  };

  const applyCustomTopology = (
    nextTopology: SupplyChainTopology,
    nextSelectedId?: string | null,
  ) => {
    stopPlayback();
    if (nextSelectedId !== undefined) {
      selectedStageId = nextSelectedId;
    }
    sim.reset({ topology: nextTopology });
    renderAll();
  };

  const renderCustomBuilderEditor = () => {
    const config = sim.getConfig();
    const { topology } = config;
    const banner = document.createElement("div");
    banner.className = "stage-editor-banner builder-panel";

    // Top bar: Add Stage form
    const topBar = document.createElement("div");
    topBar.className = "builder-topbar";

    const addForm = document.createElement("div");
    addForm.className = "builder-add-form";

    const newLabelInput = document.createElement("input");
    newLabelInput.type = "text";
    newLabelInput.className = "text-input";
    newLabelInput.placeholder = `Stage ${topology.stages.length + 1} name`;
    newLabelInput.setAttribute("aria-label", "New Stage Name");

    const addStageBtn = document.createElement("button");
    addStageBtn.type = "button";
    addStageBtn.className = "btn btn-accent";
    addStageBtn.textContent = "+ Add Stage";
    addStageBtn.addEventListener("click", () => {
      builderNotice = "";
      const { topology: nextTopology, newStageId } = addStageToTopology(sim.getConfig().topology, {
        label: newLabelInput.value,
        connectFromStageId: selectedStageId,
      });
      applyCustomTopology(nextTopology, newStageId);
    });

    newLabelInput.addEventListener("keydown", (event) => {
      if (event.key === "Enter") {
        event.preventDefault();
        addStageBtn.click();
      }
    });

    addForm.append(newLabelInput, addStageBtn);

    // Quick Stage selector pills
    const stagePills = document.createElement("div");
    stagePills.className = "builder-stage-pills";
    for (const st of topology.stages) {
      const pill = document.createElement("button");
      pill.type = "button";
      pill.className = st.id === selectedStageId ? "btn btn-preset is-active" : "btn btn-preset";
      pill.textContent = st.label;
      pill.addEventListener("click", () => {
        selectedStageId = st.id;
        builderNotice = "";
        renderVisuals();
        renderStageEditor();
      });
      stagePills.append(pill);
    }

    topBar.append(addForm, stagePills);
    banner.append(topBar);

    if (builderNotice) {
      const noticeEl = document.createElement("div");
      noticeEl.className = "builder-notice";
      noticeEl.setAttribute("role", "alert");
      noticeEl.textContent = builderNotice;
      banner.append(noticeEl);
    }

    const stage = topology.stages.find((s) => s.id === selectedStageId);
    if (!stage) {
      const hint = document.createElement("p");
      hint.className = "builder-hint";
      hint.textContent =
        "Click any Stage in the Supply Chain diagram or choose one above to configure its rates, behavior, and connections.";
      banner.append(hint);
      stageEditorContainer.append(banner);
      return;
    }

    const headerRow = document.createElement("div");
    headerRow.className = "stage-editor-header";
    const heading = document.createElement("span");
    heading.textContent = `Configuring Stage: ${stage.label}`;

    const headerActions = document.createElement("div");
    headerActions.className = "sim-toolbar-group";

    const removeBtn = document.createElement("button");
    removeBtn.type = "button";
    removeBtn.className = "btn btn-danger";
    removeBtn.textContent = "Remove Stage";
    removeBtn.disabled = topology.stages.length <= 1;
    removeBtn.addEventListener("click", () => {
      builderNotice = "";
      const next = removeStageFromTopology(sim.getConfig().topology, stage.id);
      if (next) {
        applyCustomTopology(next, next.stages[0]?.id ?? null);
      }
    });

    headerActions.append(removeBtn);
    headerRow.append(heading, headerActions);
    banner.append(headerRow);

    // Stage metadata & rates grid
    const grid = document.createElement("div");
    grid.className = "controls-panel builder-stage-grid";

    // Label editor
    const nameField = document.createElement("div");
    nameField.className = "control-field";
    const nameLabel = document.createElement("div");
    nameLabel.className = "control-label-row";
    nameLabel.textContent = "Stage Label";
    const nameInput = document.createElement("input");
    nameInput.type = "text";
    nameInput.className = "text-input";
    nameInput.value = stage.label;
    nameInput.setAttribute("aria-label", "Stage Label");
    nameInput.addEventListener("change", () => {
      const trimmed = nameInput.value.trim();
      if (!trimmed) {
        nameInput.value = stage.label;
        return;
      }
      const next = updateStageMetadataInTopology(sim.getConfig().topology, stage.id, {
        label: trimmed,
      });
      applyCustomTopology(next, stage.id);
    });
    nameField.append(nameLabel, nameInput);
    grid.append(nameField);

    // Stage Kind selector
    const kindField = document.createElement("div");
    kindField.className = "control-field";
    const kindLabel = document.createElement("div");
    kindLabel.className = "control-label-row";
    kindLabel.textContent = "Stage Behavior";
    const kindSelect = document.createElement("select");
    kindSelect.setAttribute("aria-label", "Stage Behavior");
    const kindOptions: Array<{ value: StageKind; label: string }> = [
      { value: "normal", label: "Normal (round-robin outputs)" },
      { value: "split", label: "Split (duplicate to all outputs)" },
      { value: "fan-in", label: "Fan-In Assembly (sync siblings)" },
    ];
    for (const optDef of kindOptions) {
      const opt = document.createElement("option");
      opt.value = optDef.value;
      opt.textContent = optDef.label;
      opt.selected = (stage.kind ?? "normal") === optDef.value;
      kindSelect.append(opt);
    }
    kindSelect.addEventListener("change", () => {
      const next = updateStageMetadataInTopology(sim.getConfig().topology, stage.id, {
        kind: kindSelect.value as StageKind,
      });
      applyCustomTopology(next, stage.id);
    });
    kindField.append(kindLabel, kindSelect);
    grid.append(kindField);

    // Capacity & Variance sliders
    grid.append(
      createSliderField({
        label: "Nominal Capacity",
        min: 1,
        max: 10,
        step: 1,
        value: stage.capacity,
        formatValue: (v) => `${v}/tick`,
        onChange: (v) => {
          sim.updateStage(stage.id, { capacity: v });
          renderVisuals();
        },
      }),
      createSliderField({
        label: "Statistical Variance",
        min: 0,
        max: 4,
        step: 1,
        value: stage.variance,
        formatValue: (v) => `±${v}`,
        onChange: (v) => {
          sim.updateStage(stage.id, { variance: v });
          renderVisuals();
        },
      }),
    );

    // Rework target & rate
    const reworkTargetField = document.createElement("div");
    reworkTargetField.className = "control-field";
    const reworkTargetLabel = document.createElement("div");
    reworkTargetLabel.className = "control-label-row";
    reworkTargetLabel.textContent = "Rework Loop Target";
    const reworkSelect = document.createElement("select");
    reworkSelect.setAttribute("aria-label", "Rework Loop Target");
    const noneOpt = document.createElement("option");
    noneOpt.value = "";
    noneOpt.textContent = "None (no Rework loop)";
    noneOpt.selected = !stage.reworkTargetId;
    reworkSelect.append(noneOpt);
    for (const candidate of topology.stages) {
      if (candidate.id === stage.id) continue;
      const opt = document.createElement("option");
      opt.value = candidate.id;
      opt.textContent = candidate.label;
      opt.selected = stage.reworkTargetId === candidate.id;
      reworkSelect.append(opt);
    }
    reworkSelect.addEventListener("change", () => {
      const targetId = reworkSelect.value;
      const next = updateStageMetadataInTopology(sim.getConfig().topology, stage.id, {
        reworkTargetId: targetId,
        reworkProbability: targetId ? stage.reworkProbability || 0.15 : 0,
      });
      applyCustomTopology(next, stage.id);
    });
    reworkTargetField.append(reworkTargetLabel, reworkSelect);
    grid.append(reworkTargetField);

    if (stage.reworkTargetId) {
      grid.append(
        createSliderField({
          label: "Rework Rate",
          min: 0,
          max: 40,
          step: 5,
          value: Math.round((stage.reworkProbability ?? 0) * 100),
          formatValue: (v) => `${v}%`,
          onChange: (v) => {
            sim.updateStage(stage.id, { reworkProbability: v / 100 });
            renderVisuals();
          },
        }),
      );
    }

    banner.append(grid);

    // Multi-input & Multi-output connection checklists
    const otherStages = topology.stages.filter((s) => s.id !== stage.id);
    if (otherStages.length > 0) {
      const connectionsGrid = document.createElement("div");
      connectionsGrid.className = "builder-connections-grid";

      const makeConnectionColumn = (direction: "inputs" | "outputs") => {
        const col = document.createElement("div");
        col.className = "builder-connection-col";

        const colTitle = document.createElement("div");
        colTitle.className = "control-label-row";
        colTitle.textContent =
          direction === "inputs"
            ? `Incoming Connections (→ ${stage.label})`
            : `Outgoing Connections (${stage.label} →)`;
        col.append(colTitle);

        const list = document.createElement("div");
        list.className = "builder-connection-list";

        for (const other of otherStages) {
          const fromId = direction === "inputs" ? other.id : stage.id;
          const toId = direction === "inputs" ? stage.id : other.id;
          const connected = topology.edges.some((e) => e.from === fromId && e.to === toId);
          const cyclic =
            !connected && wouldCreateCycle(topology.stages, topology.edges, fromId, toId);

          const label = document.createElement("label");
          label.className = cyclic
            ? "builder-connection-chip is-disabled"
            : connected
              ? "builder-connection-chip is-connected"
              : "builder-connection-chip";
          if (cyclic) {
            label.title = "Would create a forward cycle — use Rework for backward loops.";
          }

          const cb = document.createElement("input");
          cb.type = "checkbox";
          cb.checked = connected;
          cb.disabled = cyclic;
          cb.setAttribute(
            "aria-label",
            direction === "inputs"
              ? `Connect ${other.label} into ${stage.label}`
              : `Connect ${stage.label} into ${other.label}`,
          );
          cb.addEventListener("change", () => {
            const result = toggleForwardEdge(sim.getConfig().topology, fromId, toId);
            builderNotice = result.error ?? "";
            if (!result.error) {
              applyCustomTopology(result.topology, stage.id);
            } else {
              renderStageEditor();
            }
          });

          const text = document.createElement("span");
          text.textContent = direction === "inputs" ? `${other.label} →` : `→ ${other.label}`;

          label.append(cb, text);
          list.append(label);
        }

        col.append(list);
        return col;
      };

      connectionsGrid.append(makeConnectionColumn("inputs"), makeConnectionColumn("outputs"));
      banner.append(connectionsGrid);
    }

    stageEditorContainer.append(banner);
  };

  const renderStageEditor = () => {
    stageEditorContainer.replaceChildren();
    if (chapter.controls.customSupplyChainBuilder) {
      renderCustomBuilderEditor();
      return;
    }
    if (!chapter.controls.clickableStageEditor) {
      return;
    }

    const config = sim.getConfig();
    const stage = config.topology.stages.find((s) => s.id === selectedStageId);
    const banner = document.createElement("div");
    banner.className = "stage-editor-banner";

    if (!stage) {
      banner.textContent =
        "Tip: Click any Stage in the Supply Chain diagram above to edit its capacity, variance, or Rework probability.";
      stageEditorContainer.append(banner);
      return;
    }

    const headerRow = document.createElement("div");
    headerRow.className = "stage-editor-header";
    const heading = document.createElement("span");
    heading.textContent = `Editing Stage: ${stage.label}`;
    const closeBtn = document.createElement("button");
    closeBtn.type = "button";
    closeBtn.className = "btn";
    closeBtn.textContent = "Done";
    closeBtn.addEventListener("click", () => {
      selectedStageId = null;
      renderAll();
    });
    headerRow.append(heading, closeBtn);

    const grid = document.createElement("div");
    grid.className = "controls-panel";
    grid.style.padding = "0";
    grid.style.border = "none";
    grid.style.background = "transparent";

    grid.append(
      createSliderField({
        label: "Nominal Capacity",
        min: 1,
        max: 10,
        step: 1,
        value: stage.capacity,
        formatValue: (v) => `${v}/tick`,
        onChange: (v) => {
          sim.updateStage(stage.id, { capacity: v });
          syncSandboxHashIfNeeded();
          renderVisuals();
        },
      }),
      createSliderField({
        label: "Statistical Variance",
        min: 0,
        max: 4,
        step: 1,
        value: stage.variance,
        formatValue: (v) => `±${v}`,
        onChange: (v) => {
          sim.updateStage(stage.id, { variance: v });
          syncSandboxHashIfNeeded();
          renderVisuals();
        },
      }),
    );

    if (stage.reworkTargetId) {
      grid.append(
        createSliderField({
          label: "Rework Probability",
          min: 0,
          max: 40,
          step: 5,
          value: Math.round((stage.reworkProbability ?? 0) * 100),
          formatValue: (v) => `${v}%`,
          onChange: (v) => {
            sim.updateStage(stage.id, { reworkProbability: v / 100 });
            syncSandboxHashIfNeeded();
            renderVisuals();
          },
        }),
      );
    }

    banner.append(headerRow, grid);
    stageEditorContainer.append(banner);
  };

  const renderControls = () => {
    controlsPanel.replaceChildren();
    const config = sim.getConfig();
    const flags = chapter.controls;

    if (flags.topologySwitch && flags.topologySwitch.length > 0) {
      const field = document.createElement("div");
      field.className = "control-field";
      const labelRow = document.createElement("div");
      labelRow.className = "control-label-row";
      labelRow.textContent = "Supply Chain Topology";

      const select = document.createElement("select");
      select.setAttribute("aria-label", "Supply Chain Topology");
      for (const topoId of flags.topologySwitch) {
        const built = TOPOLOGY_BUILDERS[topoId]();
        const opt = document.createElement("option");
        opt.value = topoId;
        opt.textContent = built.name;
        opt.selected = config.topology.id === topoId;
        select.append(opt);
      }

      select.addEventListener("change", () => {
        const nextTopoId = select.value as TopologyId;
        const nextTopo = TOPOLOGY_BUILDERS[nextTopoId]();
        selectedStageId = null;
        sim.reset({ topology: nextTopo });
        syncSandboxHashIfNeeded();
        renderAll();
      });

      field.append(labelRow, select);
      controlsPanel.append(field);
    }

    if (flags.arrivalRate) {
      controlsPanel.append(
        createSliderField({
          label: "Arrival Rate",
          min: 0.5,
          max: 8,
          step: 0.5,
          value: config.arrivalRate,
          formatValue: (v) => `${v.toFixed(1)}/tick`,
          onChange: (v) => {
            sim.updateArrivalRate(v);
            syncSandboxHashIfNeeded();
          },
        }),
      );
    }

    if (flags.varianceSlider) {
      const currentVar = config.topology.stages[0]?.variance ?? 0;
      controlsPanel.append(
        createSliderField({
          label: "Statistical Variance (all Stages)",
          min: 0,
          max: 3,
          step: 1,
          value: currentVar,
          formatValue: (v) => `±${v}`,
          onChange: (v) => {
            for (const stage of sim.getConfig().topology.stages) {
              sim.updateStage(stage.id, { variance: v });
            }
            renderVisuals();
          },
        }),
      );
    }

    if (flags.elevateConstraint) {
      const snap = sim.getSnapshot();
      const constraintStage = config.topology.stages.find((s) => s.id === snap.constraintStageId);
      if (constraintStage) {
        const field = document.createElement("div");
        field.className = "control-field";
        const labelRow = document.createElement("div");
        labelRow.className = "control-label-row";
        labelRow.textContent = `Active Constraint: ${constraintStage.label}`;

        const btn = document.createElement("button");
        btn.type = "button";
        btn.className = "btn btn-accent";
        btn.textContent = `Elevate ${constraintStage.label} (+1 Capacity)`;
        btn.addEventListener("click", () => {
          const latest = sim.getSnapshot();
          const current = latest.config.topology.stages.find(
            (s) => s.id === latest.constraintStageId,
          );
          if (current) {
            sim.updateStage(current.id, { capacity: Math.min(10, current.capacity + 1) });
            renderAll();
          }
        });
        field.append(labelRow, btn);
        controlsPanel.append(field);
      }
    }

    if (flags.dbrControls) {
      const toggleField = document.createElement("div");
      toggleField.className = "control-field";
      const label = document.createElement("label");
      label.className = "checkbox-row";
      const checkbox = document.createElement("input");
      checkbox.type = "checkbox";
      checkbox.checked = config.dbr.enabled;
      checkbox.addEventListener("change", () => {
        sim.updateDbr({ enabled: checkbox.checked });
        syncSandboxHashIfNeeded();
        renderVisuals();
      });
      const text = document.createElement("span");
      text.textContent = "Enable Drum-Buffer-Rope (DBR)";
      label.append(checkbox, text);
      toggleField.append(label);
      controlsPanel.append(toggleField);

      controlsPanel.append(
        createSliderField({
          label: "Protective Buffer Size",
          min: 1,
          max: 12,
          step: 1,
          value: config.dbr.bufferSize,
          formatValue: (v) => `${v} items`,
          onChange: (v) => {
            sim.updateDbr({ bufferSize: v });
            syncSandboxHashIfNeeded();
            renderVisuals();
          },
        }),
        createSliderField({
          label: "Rope WIP Limit",
          min: 3,
          max: 24,
          step: 1,
          value: config.dbr.ropeWipLimit,
          formatValue: (v) => `≤ ${v} WIP`,
          onChange: (v) => {
            sim.updateDbr({ ropeWipLimit: v });
            syncSandboxHashIfNeeded();
            renderVisuals();
          },
        }),
      );
    }

    if (flags.reworkSlider) {
      const reworkStage = config.topology.stages.find((s) => s.reworkTargetId !== undefined);
      if (reworkStage) {
        controlsPanel.append(
          createSliderField({
            label: `Rework Rate (${reworkStage.label})`,
            min: 0,
            max: 40,
            step: 5,
            value: Math.round((reworkStage.reworkProbability ?? 0) * 100),
            formatValue: (v) => `${v}%`,
            onChange: (v) => {
              sim.updateStage(reworkStage.id, { reworkProbability: v / 100 });
              syncSandboxHashIfNeeded();
              renderVisuals();
            },
          }),
        );
      }
    }

    if (flags.stageCapacitySliders) {
      for (const stage of config.topology.stages) {
        controlsPanel.append(
          createSliderField({
            label: `${stage.label} Capacity`,
            min: 1,
            max: 10,
            step: 1,
            value: stage.capacity,
            formatValue: (v) => `${v}/tick`,
            onChange: (v) => {
              sim.updateStage(stage.id, { capacity: v });
              renderVisuals();
            },
          }),
        );
      }
    }
  };

  const renderVisuals = () => {
    const snap = sim.getSnapshot();
    tickReadout.textContent = `Tick ${snap.tick} · Seed ${snap.config.seed}`;
    kpiThroughput.valueEl.textContent = formatNumber(snap.metrics.throughput, 2);
    kpiWip.valueEl.textContent = String(snap.metrics.wip);
    kpiLeadTime.valueEl.textContent = formatNumber(snap.metrics.leadTime, 1);

    renderSupplyChainSvg(diagramFrame, snap, {
      selectedStageId,
      clickableStages: Boolean(chapter.controls.clickableStageEditor),
      onSelectStage: (stageId) => {
        selectedStageId = stageId;
        renderVisuals();
        renderStageEditor();
      },
    });

    renderMetricsChart(chartCard, snap.history);

    for (const [id, btn] of presetButtons.entries()) {
      btn.classList.toggle("is-active", id === activePresetId);
    }
  };

  const renderAll = () => {
    renderControls();
    renderStageEditor();
    renderVisuals();
  };

  // Build preset buttons
  for (const preset of chapter.presets) {
    const btn = document.createElement("button");
    btn.type = "button";
    btn.className = "btn btn-preset";
    btn.textContent = preset.label;
    btn.title = preset.description;
    btn.addEventListener("click", () => {
      stopPlayback();
      activePresetId = preset.id;
      const nextConfig = preset.apply();
      selectedStageId = chapter.controls.customSupplyChainBuilder
        ? (nextConfig.topology.stages[0]?.id ?? null)
        : null;
      builderNotice = "";
      sim.reset(nextConfig);
      syncSandboxHashIfNeeded();
      renderAll();
    });
    presetButtons.set(preset.id, btn);
    presetGroup.append(btn);
  }

  // Transport listeners
  playBtn.addEventListener("click", () => {
    if (playing) {
      stopPlayback();
      return;
    }
    playing = true;
    playBtn.textContent = "Pause";
    timerId = window.setInterval(() => {
      sim.step(1);
      renderVisuals();
    }, TICK_INTERVAL_MS);
  });

  stepBtn.addEventListener("click", () => {
    stopPlayback();
    sim.step(1);
    renderVisuals();
  });

  stepTenBtn.addEventListener("click", () => {
    stopPlayback();
    sim.step(10);
    renderVisuals();
  });

  resetBtn.addEventListener("click", () => {
    stopPlayback();
    sim.reset();
    renderVisuals();
  });

  seedBtn.addEventListener("click", () => {
    stopPlayback();
    sim.rerollSeed();
    syncSandboxHashIfNeeded();
    renderVisuals();
  });

  renderAll();

  return {
    chapter,
    sectionEl: section,
    pause: stopPlayback,
    focus: () => {
      section.scrollIntoView({ behavior: "smooth", block: "start" });
    },
  };
}

export function mountApp(root: HTMLElement): void {
  const sandboxHashConfig = decodeSandboxHash(window.location.hash);
  const sandboxChapterIndex = CHAPTERS.findIndex((c) => c.number === 6);

  let presenterMode = false;
  let activeChapterIndex = sandboxHashConfig && sandboxChapterIndex >= 0 ? sandboxChapterIndex : 0;

  // Sticky Header
  const header = document.createElement("header");
  header.className = "app-header";

  const headerInner = document.createElement("div");
  headerInner.className = "app-header-inner";

  const brand = document.createElement("p");
  brand.className = "brand-title";
  brand.textContent = "The Goal in Software Supply Chains";

  const nav = document.createElement("nav");
  nav.className = "chapter-nav";
  nav.setAttribute("aria-label", "Chapters");

  const navButtons: HTMLButtonElement[] = [];

  const modeBtn = document.createElement("button");
  modeBtn.type = "button";
  modeBtn.className = "mode-toggle-btn";
  modeBtn.setAttribute("aria-pressed", "false");
  modeBtn.innerHTML = `<span>Presenter Mode</span><span class="kbd-hint">P</span>`;

  headerInner.append(brand, nav, modeBtn);
  header.append(headerInner);

  // Presenter slide navigation bar
  const slideNav = document.createElement("div");
  slideNav.className = "presenter-slide-nav";

  const prevSlideBtn = document.createElement("button");
  prevSlideBtn.type = "button";
  prevSlideBtn.className = "btn";
  prevSlideBtn.textContent = "← Previous Chapter";

  const slideCounter = document.createElement("span");
  slideCounter.className = "tick-readout";

  const nextSlideBtn = document.createElement("button");
  nextSlideBtn.type = "button";
  nextSlideBtn.className = "btn";
  nextSlideBtn.textContent = "Next Chapter →";

  slideNav.append(prevSlideBtn, slideCounter, nextSlideBtn);

  // Main content
  const main = document.createElement("main");
  main.className = "app-main";

  const hero = document.createElement("section");
  hero.className = "hero-intro";
  hero.innerHTML = `
    <h1>The Goal in Software Supply Chains</h1>
    <p>
      An interactive explorable explanation of Eliyahu M. Goldratt's Theory of Constraints applied
      to software delivery. Step through seven live Supply Chain simulations — or press
      <strong>P</strong> for Presenter Mode during talks and workshops.
    </p>
  `;
  main.append(hero);

  const controllers: ChapterController[] = [];

  for (const [index, chapter] of CHAPTERS.entries()) {
    const override = chapter.number === 6 ? sandboxHashConfig : null;
    const controller = mountChapter(chapter, override);
    controllers.push(controller);
    main.append(controller.sectionEl);

    const navBtn = document.createElement("button");
    navBtn.type = "button";
    navBtn.className = "chapter-nav-btn";
    navBtn.textContent = `${chapter.number}. ${chapter.title.split(":")[0]}`;
    navBtn.addEventListener("click", () => {
      setActiveChapter(index, !presenterMode);
    });
    navButtons.push(navBtn);
    nav.append(navBtn);
  }

  const syncModeUI = () => {
    document.documentElement.dataset.mode = presenterMode ? "presenter" : "essay";
    modeBtn.setAttribute("aria-pressed", String(presenterMode));
    slideCounter.textContent = `Slide ${activeChapterIndex + 1} / ${CHAPTERS.length}`;
    prevSlideBtn.disabled = activeChapterIndex <= 0;
    nextSlideBtn.disabled = activeChapterIndex >= CHAPTERS.length - 1;

    controllers.forEach((ctrl, idx) => {
      const isActive = idx === activeChapterIndex;
      ctrl.sectionEl.classList.toggle("is-presenter-active", isActive);
      navButtons[idx]?.classList.toggle("is-active", isActive);
      if (presenterMode && !isActive) {
        ctrl.pause();
      }
    });
  };

  const setActiveChapter = (index: number, shouldScroll: boolean) => {
    activeChapterIndex = Math.max(0, Math.min(CHAPTERS.length - 1, index));
    syncModeUI();
    if (shouldScroll) {
      controllers[activeChapterIndex]?.focus();
    }
  };

  modeBtn.addEventListener("click", () => {
    presenterMode = !presenterMode;
    syncModeUI();
  });

  prevSlideBtn.addEventListener("click", () => {
    setActiveChapter(activeChapterIndex - 1, false);
  });

  nextSlideBtn.addEventListener("click", () => {
    setActiveChapter(activeChapterIndex + 1, false);
  });

  window.addEventListener("keydown", (event) => {
    const target = event.target as HTMLElement | null;
    if (
      target &&
      (target.tagName === "INPUT" || target.tagName === "SELECT" || target.tagName === "TEXTAREA")
    ) {
      return;
    }

    if (event.key === "p" || event.key === "P") {
      presenterMode = !presenterMode;
      syncModeUI();
    } else if (presenterMode && event.key === "ArrowRight") {
      event.preventDefault();
      setActiveChapter(activeChapterIndex + 1, false);
    } else if (presenterMode && event.key === "ArrowLeft") {
      event.preventDefault();
      setActiveChapter(activeChapterIndex - 1, false);
    }
  });

  root.replaceChildren(header, slideNav, main);
  syncModeUI();

  if (sandboxHashConfig && sandboxChapterIndex >= 0) {
    controllers[sandboxChapterIndex]?.focus();
  }
}

import { spawnSync } from "node:child_process";
import { readFileSync } from "node:fs";
import { relative, resolve } from "node:path";

const repoRoot = resolve(import.meta.dirname, "../..");
const MAX_OUTPUT_CHARS = 8000;

const BIOME_PATHS = [
  /^src\//,
  /^tests\//,
  /^(vite\.config\.ts|vitest\.config\.ts|package\.json|tsconfig\.json|biome\.json)$/,
];

const WORKFLOW_PATHS = [
  /^\.github\/workflows\/.+\.(yml|yaml)$/,
  /^\.github\/actionlint\.yaml$/,
  /^\.github\/tools\/workflow-linters\.compose\.yaml$/,
];

function readPayload() {
  const raw = readFileSync(0, "utf8").trim();
  if (!raw) return null;
  try {
    return JSON.parse(raw);
  } catch {
    return null;
  }
}

function extractTargetPath(payload) {
  let args = payload?.toolArgs ?? payload?.tool_input;
  if (typeof args === "string") {
    try {
      args = JSON.parse(args);
    } catch {
      return null;
    }
  }
  const filePath = args?.path ?? args?.filePath ?? args?.file_path;
  if (typeof filePath !== "string" || !filePath) return null;
  const abs = resolve(payload?.cwd || repoRoot, filePath);
  const rel = relative(repoRoot, abs).replaceAll("\\", "/");
  if (rel.startsWith("..")) return null;
  return rel;
}

function runCommand(cmd, args) {
  const result = spawnSync(cmd, args, {
    cwd: repoRoot,
    encoding: "utf8",
  });
  const combined = [result.stdout, result.stderr].filter(Boolean).join("\n").trim();
  return {
    ok: !result.error && result.status === 0,
    output: combined || result.error?.message || `Exited with status ${result.status}`,
  };
}

function truncate(text) {
  if (text.length <= MAX_OUTPUT_CHARS) return text;
  return `${text.slice(0, MAX_OUTPUT_CHARS)}\n... (truncated)`;
}

function main() {
  const payload = readPayload();
  const relPath = extractTargetPath(payload);
  if (!relPath) return;

  const feedback = [];

  if (BIOME_PATHS.some((re) => re.test(relPath))) {
    const res = runCommand("pnpm", ["exec", "biome", "check", relPath]);
    if (!res.ok) {
      feedback.push(`Biome check failed for ${relPath}:\n${res.output}`);
    }
  }

  if (WORKFLOW_PATHS.some((re) => re.test(relPath))) {
    const res = runCommand("node", ["scripts/lint-workflows.mjs"]);
    if (!res.ok) {
      feedback.push(`Workflow lint (zizmor + actionlint) failed after editing ${relPath}:\n${res.output}`);
    }
  }

  if (feedback.length > 0) {
    process.stdout.write(
      JSON.stringify({
        additionalContext: truncate(feedback.join("\n\n")),
      }),
    );
  }
}

main();

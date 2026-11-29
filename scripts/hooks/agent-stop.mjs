import { spawnSync } from "node:child_process";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";

const repoRoot = resolve(import.meta.dirname, "../..");
const MAX_OUTPUT_CHARS = 8000;

const CODE_PATHS = [
  /^src\//,
  /^tests\//,
  /^(package\.json|tsconfig\.json|vite\.config\.ts|vitest\.config\.ts|index\.html)$/,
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

function getChangedFiles() {
  const res = spawnSync("git", ["status", "--porcelain", "-uall"], {
    cwd: repoRoot,
    encoding: "utf8",
  });
  if (res.error || res.status !== 0) return [];

  return res.stdout
    .split(/\r?\n/)
    .filter(Boolean)
    .map((line) => {
      const entry = line.slice(3).trim();
      const arrowIdx = entry.lastIndexOf(" -> ");
      return (arrowIdx >= 0 ? entry.slice(arrowIdx + 4) : entry).replace(/^"|"$/g, "");
    });
}

function runCheck(label, cmd, args) {
  const res = spawnSync(cmd, args, {
    cwd: repoRoot,
    encoding: "utf8",
  });
  if (!res.error && res.status === 0) return null;
  const output = [res.stdout, res.stderr].filter(Boolean).join("\n").trim();
  return `### ${label}\n${output || res.error?.message || `Exited with status ${res.status}`}`;
}

function truncate(text) {
  if (text.length <= MAX_OUTPUT_CHARS) return text;
  return `${text.slice(0, MAX_OUTPUT_CHARS)}\n... (truncated)`;
}

function main() {
  const payload = readPayload();
  // Avoid an infinite continuation loop if a previous stop-hook block already forced this turn.
  if (payload?.stop_hook_active) return;

  const changed = getChangedFiles();
  if (changed.length === 0) return;

  const failures = [];

  if (changed.some((f) => CODE_PATHS.some((re) => re.test(f)))) {
    const typecheck = runCheck("pnpm typecheck", "pnpm", ["typecheck"]);
    if (typecheck) failures.push(typecheck);

    const tests = runCheck("pnpm test:run", "pnpm", ["test:run"]);
    if (tests) failures.push(tests);
  }

  if (changed.some((f) => WORKFLOW_PATHS.some((re) => re.test(f)))) {
    const wf = runCheck("pnpm lint:workflows", "node", ["scripts/lint-workflows.mjs"]);
    if (wf) failures.push(wf);
  }

  if (failures.length > 0) {
    process.stdout.write(
      JSON.stringify({
        decision: "block",
        reason: truncate(
          `Automated stop-hook checks failed. Fix the issues below before finishing:\n\n${failures.join("\n\n")}`,
        ),
      }),
    );
  }
}

main();

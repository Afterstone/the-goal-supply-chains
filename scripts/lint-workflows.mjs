import { spawnSync } from "node:child_process";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";

const repoRoot = resolve(import.meta.dirname, "..");
const composePath = resolve(repoRoot, ".github/tools/workflow-linters.compose.yaml");

function loadPinnedImages(filePath) {
  const content = readFileSync(filePath, "utf8");
  const images = {};
  let currentService = null;

  for (const line of content.split(/\r?\n/)) {
    const serviceMatch = line.match(/^  ([a-z0-9_-]+):\s*$/i);
    if (serviceMatch) {
      currentService = serviceMatch[1];
      continue;
    }
    const imageMatch = line.match(/^    image:\s*(\S+)\s*$/);
    if (currentService && imageMatch) {
      images[currentService] = imageMatch[1];
    }
  }

  if (!images.zizmor || !images.actionlint) {
    throw new Error(`Expected zizmor and actionlint image pins in ${filePath}`);
  }
  return images;
}

function runDocker(label, args) {
  console.log(`\n==> ${label}`);
  const result = spawnSync("docker", args, {
    cwd: repoRoot,
    stdio: "inherit",
  });
  if (result.error) {
    if (result.error.code === "ENOENT") {
      console.error(
        "Error: docker is required for `pnpm lint:workflows` but was not found on PATH.",
      );
      process.exit(1);
    }
    throw result.error;
  }
  return result.status ?? 1;
}

const images = loadPinnedImages(composePath);
const ghToken = process.env.GH_TOKEN || process.env.GITHUB_TOKEN || "";

const zizmorArgs = ["run", "--rm", "-v", `${repoRoot}:/repo:ro`, "-w", "/repo"];
if (ghToken) {
  zizmorArgs.push("-e", `GH_TOKEN=${ghToken}`);
}
zizmorArgs.push(images.zizmor, "--persona", "pedantic");
if (!ghToken) {
  zizmorArgs.push("--offline");
}
zizmorArgs.push(".github/workflows/");

const actionlintArgs = [
  "run",
  "--rm",
  "-v",
  `${repoRoot}:/repo:ro`,
  "-w",
  "/repo",
  images.actionlint,
  "-color",
];

const zizmorStatus = runDocker(
  `zizmor (${ghToken ? "online" : "offline"}, pedantic)`,
  zizmorArgs,
);
const actionlintStatus = runDocker("actionlint", actionlintArgs);

if (zizmorStatus !== 0 || actionlintStatus !== 0) {
  process.exit(1);
}

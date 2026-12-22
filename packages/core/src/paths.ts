import os from "node:os";
import path from "node:path";

/**
 * A relative path starts at the folder the person ran the command in. `pnpm --filter` changes the
 * working folder to the package, and keeps the first one in INIT_CWD.
 */
function resolveFromCaller(dir: string): string {
  return path.resolve(process.env.INIT_CWD ?? process.cwd(), dir);
}

export function resolveHomeDir(homeOverride?: string): string {
  if (homeOverride) return resolveFromCaller(homeOverride);
  if (process.env.SIGNALS_HOME) return resolveFromCaller(process.env.SIGNALS_HOME);
  return path.join(os.homedir(), ".signals-ontology");
}

export function resolveRegistryPath(homeDir: string): string {
  return path.join(homeDir, "registry", "tech-registry.json");
}

export function resolveConnectionsPath(homeDir: string): string {
  return path.join(homeDir, "registry", "tech-connections.json");
}

export function resolveOrgsDir(homeDir: string): string {
  return path.join(homeDir, "orgs");
}

export function resolveOrgRepoDir(homeDir: string, orgSlug: string): string {
  const safeSlug = orgSlug.replace(/^org:/, "").replace(/[^a-z0-9-]/gi, "-").toLowerCase();
  return path.join(resolveOrgsDir(homeDir), `org-${safeSlug}`);
}

export function slugify(input: string): string {
  return input
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 64);
}

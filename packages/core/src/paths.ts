import os from "node:os";
import path from "node:path";

export function resolveHomeDir(homeOverride?: string): string {
  if (homeOverride) return path.resolve(homeOverride);
  if (process.env.SIGNALS_HOME) return path.resolve(process.env.SIGNALS_HOME);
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

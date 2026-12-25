import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import {
  InvariantRefusal,
  loadOrgRepo,
  resolveOrgRepoDir,
  triageProposalItem,
} from "@signals-ontology/core";

/**
 * A SIGNALS_HOME in a temp folder with one org repo in which every staged item is accepted. The real repo
 * stays as it is: there, `pnpm accept:map` accepts by rule. The caller removes `home`.
 */
export function acceptedCopy(from: string, slug: string, registryDir?: string) {
  const source = resolveOrgRepoDir(from, slug);
  const home = fs.mkdtempSync(path.join(os.tmpdir(), "ontology-accepted-"));
  if (registryDir) fs.symlinkSync(registryDir, path.join(home, "registry"));
  const repo = resolveOrgRepoDir(home, slug);
  // Without its history, so every accepted item commits into a small repo.
  fs.cpSync(source, repo, {
    recursive: true,
    filter: (f) => !f.startsWith(path.join(source, ".git")),
  });
  fs.mkdirSync(path.join(repo, ".git"));

  const pending = loadOrgRepo(repo)
    .proposals.filter((p) => p.status !== "completed")
    .sort((a, b) => a.created_at.localeCompare(b.created_at) || a.id.localeCompare(b.id));
  // Items can depend on items of a later proposal, so go round until nothing more is accepted.
  let open = pending.flatMap((p) =>
    p.items.filter((i) => i.triage.status === "pending").map((i) => ({ p: p.id, i: i.item_id })),
  );
  const staged = open.length;
  /** What could not be accepted, and the reason */
  let why = new Map<string, string>();
  const gated = new Map<string, string>();
  for (let before = -1; open.length && open.length !== before; ) {
    before = open.length;
    why = new Map();
    open = open.filter(({ p, i }) => {
      try {
        triageProposalItem(
          repo,
          p,
          { itemId: i, action: "accept", actor: "audit" },
          { commit: false },
        );
        return false;
      } catch (e) {
        const reason = String((e as Error).message).slice(0, 200);
        if (e instanceof InvariantRefusal) {
          gated.set(`${p} ${i}`, reason);
          return false;
        }
        why.set(`${p} ${i}`, reason);
        return true;
      }
    });
  }
  return { home, repo, staged, why: new Map([...gated, ...why]) };
}

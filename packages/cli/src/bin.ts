#!/usr/bin/env node
import fs from "node:fs";
import path from "node:path";
import {
  InvariantRefusal,
  SignalPocketSchema,
  acceptAuditLines,
  acceptCollected,
  addSigner,
  briefCandidates,
  collectedWaiting,
  commitAuditLog,
  createSampleRegistry,
  createSignerKey,
  exportEvidence,
  issueWarrant,
  keysDirOf,
  listSigners,
  listWarrants,
  loadOrgRepo,
  loadTechRegistry,
  localPublicKey,
  moveBrief,
  releaseView,
  revokeSigner,
  viewName,
  viewPagesOf,
  pullOrg,
  pushOrg,
  renderBrief,
  resolveHomeDir,
  resolveOrgRepoDir,
  resolveRegistryPath,
  runCollectSignals,
  runCompetencyTestsSkill,
  runDetectGapsSkill,
  runDiscoverSignalsSkill,
  runExplainSignals,
  runMapUrlSkill,
  runOnboardSkill,
  runRefreshAllSkill,
  runStageMap,
  runSyncStarlingsSkill,
  runPanel,
  runWeeklySignals,
  searchRequestFor,
  triageProposalItem,
  validateOrgRepo,
  verifyAuditLog,
  weeklyMail,
  writeJsonFile,
} from "@signals-ontology/core";
import { exportTechRegistryFromCms } from "./export-registry.js";
import { seedFourPilots } from "./seed-pilots.js";

function parseArgs(argv: string[]): {
  command: string;
  positional: string[];
  flags: Record<string, string | boolean>;
} {
  const [command = "help", ...rest] = argv;
  const positional: string[] = [];
  const flags: Record<string, string | boolean> = {};

  for (let i = 0; i < rest.length; i++) {
    const arg = rest[i];
    if (!arg) continue;
    if (arg.startsWith("--")) {
      const key = arg.slice(2);
      const next = rest[i + 1];
      if (next && !next.startsWith("--")) {
        flags[key] = next;
        i++;
      } else {
        flags[key] = true;
      }
    } else {
      positional.push(arg);
    }
  }
  return { command, positional, flags };
}

function flagString(flags: Record<string, string | boolean>, key: string): string | undefined {
  const v = flags[key];
  return typeof v === "string" ? v : undefined;
}

function printHelp(): void {
  console.log(`signals-ontology CLI (v0.1 — Week 1 Core)

Usage:
  signals-ontology export-registry [--home <dir>] [--token <token>]
  signals-ontology export-evidence [--home <dir>]
  signals-ontology seed-pilots [--home <dir>]
  signals-ontology map-url <url> [--org <slug>] [--name <name>] [--locale <loc>] [--public-only] [--model <spec>] [--home <dir>]
  signals-ontology discover-signals <org> [--pocket <events|legislation|competition|tech|association-moments|culture>] [--model <spec>] [--home <dir>]
  signals-ontology collect-signals <org> [--watchlist <id>] [--urls <a,b>] [--days <n>] [--max <n>] [--per-source <n>] [--again] [--list] [--model <spec>] [--home <dir>]
  signals-ontology search-request <org> [--watchlist <id>] [--days <n>] [--home <dir>]   what an outside engine gets to see (decision 0012)
  signals-ontology explain-signals <org> [--model <spec>] [--home <dir>]
  signals-ontology weekly-signals [<org> ...] [--days <n>] [--out <dir>] [--failure <text>] [--no-sync] [--model <spec>] [--home <dir>]
  signals-ontology panel <org> [--home <dir>]                                 is a track of panel/panel.json getting stronger or weaker
  signals-ontology accept-signals <org> [--list] [--except <signalId,signalId>] [--reason <text>] [--actor <name>] [--home <dir>]
  signals-ontology stage <org> --file <payload.json> [--home <dir>]
  signals-ontology brief <org> --for <item> [--days <n>]                      what the next brief for one reader can hold
  signals-ontology view <org> --id <view> [--release --actor <name>]          a page for people who may not open the map
  signals-ontology brief <org> --id <brief> [--html <file>] [--approve --actor <name>] [--sent]
  signals-ontology validate [<org>] [--dir <path>] [--home <dir>]
  signals-ontology audit-log [<org>] [--dir <path>] [--home <dir>]           is the audit log whole, and are its signatures valid (decisions 0013, 0014)
  signals-ontology signer keygen <id> [--kind person|agent] [--home <dir>]   create an Ed25519 key in <home>/keys (decision 0014)
  signals-ontology signer list <org> [--home <dir>]                          show enrolled signers for a map
  signals-ontology signer add <org> <id> [--kind person|agent] [--pub <b64>] [--names a,b] [--by <signer>] [--home <dir>]
  signals-ontology signer revoke <org> <id> --reason <text> [--by <signer>] [--home <dir>]
  signals-ontology signer accept <org> --lines <sha256,...> --reason <text> [--by <signer>] [--home <dir>]
  signals-ontology warrant issue <org> --proposal <id> --item <itemId> --reason <text> [--by <signer>] [--expires <iso>] [--invariants a,b] [--home <dir>]
  signals-ontology warrant list <org> [--proposal <id>] [--home <dir>]       show signed warrants in audit.jsonl (decision 0015)
  signals-ontology detect-gaps <org> [--home <dir>]
  signals-ontology triage <org> [--proposal <id>] [--accept-all] [--accept <itemId>] [--dismiss <itemId> --reason <text>] [--actor <name>] [--signer <id>] [--home <dir>]
  signals-ontology run-tests <org> [--model <spec>] [--structural-only] [--home <dir>]
  signals-ontology sync-starlings <org> [--from-dir <dir>] [--from-url <url>] [--mcp-url <url>] [--starlings <url>] [--dry-run] [--push] [--home <dir>]
  signals-ontology onboard <url> [--org <slug>] [--name <name>] [--locale <loc>] [--public-only] [--model <spec>] [--skip-probe] [--home <dir>]
  signals-ontology refresh-all [--home <dir>]

Model specs (Vox Silici adapter pattern):
  claude | claude:sonnet | codex | gemini | agy   (local subscription CLIs, zero extra cost)
  anthropic | minimax                              (own API key via env or macOS Keychain)
  mock:claude                                      (deterministic offline simulator)
`);
}

async function main(): Promise<void> {
  const { command, positional, flags } = parseArgs(process.argv.slice(2));
  const homeDir = resolveHomeDir(flagString(flags, "home"));

  if (command === "help" || command === "--help" || command === "-h") {
    printHelp();
    return;
  }

  if (command === "export-registry") {
    const res = await exportTechRegistryFromCms({
      homeDir,
      cmsWorkerToken: flagString(flags, "token"),
      cmsWorkerUrl: flagString(flags, "url"),
    });
    console.log(
      `Exported ${res.techCount} technologies (${res.connectionCount} connections) to ${res.registryPath}`,
    );
    return;
  }

  if (command === "export-evidence") {
    const { items, maps } = exportEvidence(homeDir);
    const out = path.join(path.dirname(resolveRegistryPath(homeDir)), "evidence-items.json");
    writeJsonFile(out, items);
    console.log(`Exported ${items.length} pages from ${maps} maps to ${out}`);
    return;
  }

  if (command === "seed-pilots") {
    const dirs = seedFourPilots(homeDir);
    console.log(`Seeded ${dirs.length} pilot org repos:\n${dirs.map((d) => `- ${d}`).join("\n")}`);
    return;
  }

  if (command === "map-url") {
    const url = positional[0];
    if (!url) throw new Error("Usage: map-url <url> [--org <slug>] [--model <spec>]");
    const orgSlug =
      flagString(flags, "org") ??
      new URL(url).hostname.replace(/^www\./, "").split(".")[0] ??
      "org";
    const repoDir = resolveOrgRepoDir(homeDir, orgSlug);
    const registry = loadTechRegistry(homeDir) ?? createSampleRegistry();

    const result = await runMapUrlSkill({
      url,
      orgSlug,
      orgName: flagString(flags, "name"),
      locale: flagString(flags, "locale") ?? "en",
      sensitivityPolicy: flags["public-only"] ? "public_only" : "internal_allowed",
      modelSpec: flagString(flags, "model") ?? "claude",
      repoDir,
      registry,
      skipReachabilityProbe: Boolean(flags["skip-probe"]),
    });

    console.log(
      JSON.stringify(
        {
          org_repo: repoDir,
          proposal_id: result.proposal.id,
          proposal_path: result.proposalPath,
          items: result.proposal.items.length,
          resolved_model: result.resolvedModel,
          latency_ms: result.latencyMs,
          web_search_requests: result.webSearchRequests,
        },
        null,
        2,
      ),
    );
    return;
  }

  if (command === "discover-signals") {
    const orgSlug = positional[0];
    if (!orgSlug)
      throw new Error(
        "Usage: discover-signals <org> [--pocket events|legislation|competition|tech|association-moments|culture] [--model <spec>]",
      );
    const pocket = SignalPocketSchema.parse(flagString(flags, "pocket") ?? "tech");
    const repoDir = resolveOrgRepoDir(homeDir, orgSlug);
    const registry = loadTechRegistry(homeDir) ?? createSampleRegistry();
    const res = await runDiscoverSignalsSkill({
      repoDir,
      pocket,
      modelSpec: flagString(flags, "model") ?? "claude",
      registry,
      skipReachabilityProbe: Boolean(flags["skip-probe"]),
    });
    console.log(
      JSON.stringify(
        {
          org: orgSlug,
          pocket: res.pocket,
          proposal_id: res.proposal.id,
          items: res.proposal.items.length,
          resolved_model: res.resolvedModel,
          latency_ms: res.latencyMs,
        },
        null,
        2,
      ),
    );
    return;
  }

  if (command === "collect-signals") {
    const orgSlug = positional[0];
    if (!orgSlug)
      throw new Error("Usage: collect-signals <org> [--watchlist <id>] [--days <n>] [--list]");
    const res = await runCollectSignals({
      repoDir: resolveOrgRepoDir(homeDir, orgSlug),
      registry: loadTechRegistry(homeDir) ?? createSampleRegistry(),
      modelSpec: flagString(flags, "model") ?? "claude:sonnet",
      watchlistId: flagString(flags, "watchlist"),
      urls: flagString(flags, "urls")?.split(","),
      days: flagString(flags, "days") ? Number(flagString(flags, "days")) : undefined,
      maxSignals: flagString(flags, "max") ? Number(flagString(flags, "max")) : undefined,
      maxPerSource: flagString(flags, "per-source")
        ? Number(flagString(flags, "per-source"))
        : undefined,
      again: Boolean(flags.again),
      listOnly: Boolean(flags.list),
    });
    for (const s of res.sources) {
      console.log(
        `${s.error ? "FAILED" : "ok"}  ${s.watchlist}  ${s.name}: ${s.error ?? `${s.fresh} new of ${s.found}`}`,
      );
    }
    if (flags.list) for (const i of res.items) console.log(`${i.date}  ${i.source}: ${i.title}`);
    for (const d of res.dropped) console.log(`dropped  ${d.title}: ${d.reason}`);
    console.log(
      res.proposal
        ? `Staged ${res.proposal.id}: ${res.proposal.items.filter((i) => i.entity_type === "signal").length} signals to review`
        : "Nothing staged",
    );
    if (res.sources.some((s) => s.error)) process.exitCode = 2;
    return;
  }

  if (command === "search-request") {
    const orgSlug = positional[0];
    if (!orgSlug) throw new Error("Usage: search-request <org> [--watchlist <id>] [--days <n>]");
    const { request, leftOut } = searchRequestFor(resolveOrgRepoDir(homeDir, orgSlug), {
      watchlistId: flagString(flags, "watchlist"),
      days: flagString(flags, "days") ? Number(flagString(flags, "days")) : undefined,
    });
    console.log(JSON.stringify(request, null, 2));
    // Apart from the request, so a pipe never carries it.
    for (const l of leftOut) console.error(`left out  ${l.what}: ${l.why}`);
    return;
  }

  if (command === "explain-signals") {
    const orgSlug = positional[0];
    if (!orgSlug) throw new Error("Usage: explain-signals <org> [--model <spec>]");
    const { asked, proposal } = await runExplainSignals({
      repoDir: resolveOrgRepoDir(homeDir, orgSlug),
      registry: loadTechRegistry(homeDir) ?? createSampleRegistry(),
      modelSpec: flagString(flags, "model") ?? "claude:sonnet",
    });
    console.log(
      proposal
        ? `Staged ${proposal.id}: ${proposal.items.length} implications for ${asked} signals`
        : `Nothing staged (${asked} signals without an implication)`,
    );
    return;
  }

  if (command === "panel") {
    const { strength, failures } = await runPanel({ repoDir: resolveOrgRepoDir(homeDir, positional[0] ?? ""), homeDir });
    for (const f of failures) console.error(f);
    if (!strength) throw new Error("Nothing was measured. Does the map have a panel/panel.json?");
    console.log(`${strength.stories.recent} stories of ${strength.newsrooms} newsrooms, ${strength.recent.from} to ${strength.recent.to}`);
    for (const t of strength.tracks) console.log([t.trend, t.name, `${t.before} > ${t.recent}`, `${t.ratio}x (${t.low} to ${t.high})`, `${t.newsrooms} newsrooms`].join("\t"));
    return;
  }

  if (command === "weekly-signals") {
    // The sample registry would fail every map, so a machine without the real one stops here.
    const registry = loadTechRegistry(homeDir);
    if (!registry) throw new Error(`No technology registry in ${homeDir}. Run export-registry.`);
    const report = await runWeeklySignals({
      homeDir,
      registry,
      modelSpec: flagString(flags, "model") ?? "claude:sonnet",
      orgs: positional.length > 0 ? positional : undefined,
      days: flagString(flags, "days") ? Number(flagString(flags, "days")) : undefined,
      sync: !flags["no-sync"],
      review: !flags["no-review"],
      log: (line) => console.log(line),
    });
    const failure = flagString(flags, "failure");
    if (failure) report.failures.push(failure);
    const mail = weeklyMail(report);
    const out = flagString(flags, "out");
    if (out) {
      const dir = path.resolve(process.env.INIT_CWD ?? ".", out);
      writeJsonFile(path.join(dir, "report.json"), report);
      writeJsonFile(path.join(dir, "mail.json"), mail);
    } else console.log(`\n${mail.subject}\n\n${mail.text}`);
    return;
  }

  if (command === "accept-signals") {
    const orgSlug = positional[0];
    if (!orgSlug) throw new Error("Usage: accept-signals <org> [--list] [--except <id,id>]");
    const repoDir = resolveOrgRepoDir(homeDir, orgSlug);
    if (!flags["no-sync"]) pullOrg(repoDir);
    if (flags.list) {
      for (const i of collectedWaiting(loadOrgRepo(repoDir)))
        console.log(`${i.id}\n  ${i.date}  ${i.title}\n  ${i.line}\n  ${i.url}`);
      return;
    }
    const { accepted, dismissed, refused } = acceptCollected(repoDir, {
      except: flagString(flags, "except")?.split(",").filter(Boolean),
      reason: flagString(flags, "reason"),
      actor: flagString(flags, "actor") ?? process.env.USER ?? "human",
    });
    if (!flags["no-sync"]) pushOrg(repoDir);
    for (const i of accepted) console.log(`accepted  ${i.title}`);
    for (const i of dismissed) console.log(`dismissed  ${i.title}`);
    for (const i of refused) console.log(`refused  ${i.title}\n  ${i.why}`);
    if (refused.length) process.exitCode = 1;
    if (accepted.length + dismissed.length + refused.length === 0)
      console.log("Nothing waits for review.");
    return;
  }

  if (command === "stage") {
    const orgSlug = positional[0];
    const file = flagString(flags, "file");
    if (!orgSlug || !file) throw new Error("Usage: stage <org> --file <payload.json>");
    const payload = JSON.parse(
      fs.readFileSync(path.resolve(process.env.INIT_CWD ?? ".", file), "utf8"),
    );
    console.log(JSON.stringify(runStageMap({ orgSlug, payload, homeDir }), null, 2));
    return;
  }

  if (command === "view") {
    const orgSlug = positional[0];
    const id = flagString(flags, "id");
    if (!orgSlug || !id) throw new Error("Usage: view <org> --id <view> [--release --actor <name>]");
    const repoDir = resolveOrgRepoDir(homeDir, orgSlug);
    if (flags.release) {
      const by = flagString(flags, "actor");
      if (!by) throw new Error("Say who in the organization releases it: --actor <name>");
      releaseView(repoDir, id, by);
    }
    const view = viewPagesOf(repoDir).find((v) => v.name === viewName(id));
    if (!view) throw new Error(`No view ${id}`);
    for (const s of view.slices) console.log(`${s.title}: ${s.changes.length} changes, ${s.ideas.length} ideas`);
    console.log(`${view.title}: ${view.draft ? "draft" : "released"}`);
    return;
  }

  if (command === "brief") {
    const orgSlug = positional[0];
    const reader = flagString(flags, "for");
    const id = flagString(flags, "id");
    if (!orgSlug || (!reader && !id))
      throw new Error("Usage: brief <org> --for <item> | --id <brief>");
    const repoDir = resolveOrgRepoDir(homeDir, orgSlug);
    if (reader) {
      const days = flagString(flags, "days");
      const found = briefCandidates(loadOrgRepo(repoDir), reader, {
        days: days ? Number(days) : undefined,
      });
      for (const { signal, implication, upcoming } of found) {
        console.log(
          `${signal.observed_at.slice(0, 10)}  ${signal.title}\n  ${signal.id}  ${implication.id}\n  ${implication.impact_summary}`,
        );
        for (const u of upcoming) console.log(`  ${u.date}  ${u.title}  ${u.id}`);
      }
      console.log(`${found.length} signals for ${reader}`);
      return;
    }
    if (flags.approve) {
      const by = flagString(flags, "actor");
      if (!by) throw new Error("Say who approves it: --actor <name>");
      moveBrief(repoDir, id!, { status: "approved", by });
    }
    if (flags.sent) moveBrief(repoDir, id!, { status: "sent" });
    const snap = loadOrgRepo(repoDir);
    const brief = snap.briefs.find((b) => b.id === id);
    if (!brief) throw new Error(`No brief ${id}`);
    const html = flagString(flags, "html");
    if (html)
      fs.writeFileSync(path.resolve(process.env.INIT_CWD ?? ".", html), renderBrief(brief, snap));
    console.log(`${brief.date}  ${brief.title}: ${brief.status}, ${brief.items.length} items`);
    return;
  }

  if (command === "validate") {
    const dirFlag = flagString(flags, "dir");
    const orgSlug = positional[0];
    if (!dirFlag && !orgSlug) throw new Error("Usage: validate <org> | validate --dir <path>");
    const repoDir = dirFlag
      ? path.resolve(process.env.INIT_CWD ?? ".", dirFlag)
      : resolveOrgRepoDir(homeDir, orgSlug!);
    const registry = loadTechRegistry(homeDir);
    const res = validateOrgRepo(repoDir, registry);
    console.log(JSON.stringify(res, null, 2));
    if (!res.ok) process.exitCode = 1;
    return;
  }

  if (command === "audit-log") {
    const dirFlag = flagString(flags, "dir");
    const orgSlug = positional[0];
    if (!dirFlag && !orgSlug) throw new Error("Usage: audit-log <org> | audit-log --dir <path>");
    const repoDir = dirFlag
      ? path.resolve(process.env.INIT_CWD ?? ".", dirFlag)
      : resolveOrgRepoDir(homeDir, orgSlug!);
    const issues = verifyAuditLog(repoDir);
    console.log(JSON.stringify({ ok: issues.length === 0, issues }, null, 2));
    if (issues.some((i) => i.severity === "error")) process.exitCode = 1;
    return;
  }

  if (command === "detect-gaps") {
    const orgSlug = positional[0];
    if (!orgSlug) throw new Error("Usage: detect-gaps <org>");
    const repoDir = resolveOrgRepoDir(homeDir, orgSlug);
    const report = runDetectGapsSkill(repoDir);
    console.log(JSON.stringify(report, null, 2));
    return;
  }

  if (command === "triage") {
    const orgSlug = positional[0];
    if (!orgSlug)
      throw new Error(
        "Usage: triage <org> [--accept-all | --accept <itemId> | --dismiss <itemId>]",
      );
    const repoDir = resolveOrgRepoDir(homeDir, orgSlug);
    const snapshot = loadOrgRepo(repoDir);
    const propId =
      flagString(flags, "proposal") ?? snapshot.proposals.find((p) => p.status !== "completed")?.id;

    if (!propId) {
      console.log("No pending proposals found.");
      return;
    }

    const actor = flagString(flags, "actor") ?? process.env.USER ?? "human";
    const signer = flagString(flags, "signer");
    const proposal = snapshot.proposals.find((p) => p.id === propId);
    if (!proposal) throw new Error(`Proposal '${propId}' not found.`);

    if (flags["accept-all"]) {
      let lastSha: string | null = null;
      const refused: string[] = [];
      for (const item of proposal.items) {
        if (item.triage.status !== "pending") continue;
        try {
          const res = triageProposalItem(repoDir, propId, {
            itemId: item.item_id,
            action: "accept",
            actor,
            signer,
          });
          lastSha = res.commitSha;
        } catch (err) {
          if (!(err instanceof InvariantRefusal)) throw err;
          refused.push(`refused  ${item.item_id}\n  ${err.message}`);
        }
      }
      for (const line of refused) console.log(line);
      if (refused.length) process.exitCode = 1;
      console.log(
        `Accepted ${refused.length ? "the other" : "all"} pending items in ${propId} (HEAD ${lastSha ?? "unchanged"}).`,
      );
      return;
    }

    const acceptId = flagString(flags, "accept");
    const dismissId = flagString(flags, "dismiss");
    if (acceptId) {
      const res = triageProposalItem(repoDir, propId, {
        itemId: acceptId,
        action: "accept",
        actor,
        signer,
      });
      console.log(`Accepted ${acceptId} in ${propId} (commit ${res.commitSha}).`);
      return;
    }
    if (dismissId) {
      const res = triageProposalItem(repoDir, propId, {
        itemId: dismissId,
        action: "dismiss",
        actor,
        signer,
        reason: flagString(flags, "reason") ?? "Dismissed via CLI",
      });
      console.log(`Dismissed ${dismissId} in ${propId} (commit ${res.commitSha}).`);
      return;
    }

    console.log(JSON.stringify(proposal, null, 2));
    return;
  }

  if (command === "run-tests") {
    const orgSlug = positional[0];
    if (!orgSlug) throw new Error("Usage: run-tests <org> [--model <spec>] [--structural-only]");
    const repoDir = resolveOrgRepoDir(homeDir, orgSlug);
    const report = await runCompetencyTestsSkill(repoDir, {
      modelSpec: flagString(flags, "model"),
      structuralOnly: Boolean(flags["structural-only"]),
    });
    console.log(JSON.stringify(report, null, 2));
    return;
  }

  if (command === "sync-starlings") {
    const orgSlug = positional[0];
    if (!orgSlug) {
      throw new Error(
        "Usage: sync-starlings <org> [--from-dir <dir>] [--from-url <url>] [--mcp-url <url>] [--starlings <url>] [--dry-run] [--push]",
      );
    }
    const result = await runSyncStarlingsSkill({
      orgSlug,
      homeDir,
      fromDir: flagString(flags, "from-dir"),
      fromUrl: flagString(flags, "from-url"),
      mcpUrl: flagString(flags, "mcp-url"),
      starlingsHome: flagString(flags, "starlings"),
      dryRun: Boolean(flags["dry-run"]),
      push: Boolean(flags.push),
    });
    console.log(JSON.stringify(result, null, 2));
    return;
  }

  if (command === "onboard") {
    const url = positional[0];
    if (!url) {
      throw new Error(
        "Usage: onboard <url> [--org <slug>] [--name <name>] [--locale <loc>] [--public-only] [--model <spec>] [--home <dir>]",
      );
    }
    const result = await runOnboardSkill({
      url,
      slug: flagString(flags, "org") ?? flagString(flags, "slug"),
      orgName: flagString(flags, "name"),
      locale: flagString(flags, "locale") ?? "en",
      model: flagString(flags, "model") ?? "claude",
      homeDir,
      publicOnly: Boolean(flags["public-only"]),
      skipReachabilityProbe: Boolean(flags["skip-probe"]),
    });
    console.log(JSON.stringify(result, null, 2));
    if (!result.validation.ok) process.exitCode = 1;
    return;
  }

  if (command === "refresh-all") {
    const result = runRefreshAllSkill({ homeDir });
    console.log(JSON.stringify(result, null, 2));
    if (result.totals.errors > 0) process.exitCode = 1;
    return;
  }

  if (command === "signer") {
    const sub = positional[0];
    if (sub === "keygen") {
      const id = positional[1];
      const kind = (flagString(flags, "kind") ?? "person") as "person" | "agent";
      if (!id || (kind !== "person" && kind !== "agent")) {
        throw new Error("Usage: signer keygen <id> [--kind person|agent]");
      }
      const keysDir = path.join(homeDir, "keys");
      const pub = createSignerKey(keysDir, id, kind);
      console.log(JSON.stringify({ id, kind, keysDir, public_key: pub }, null, 2));
      return;
    }

    if (sub === "list") {
      const orgSlug = positional[1];
      if (!orgSlug) throw new Error("Usage: signer list <org>");
      const repoDir = resolveOrgRepoDir(homeDir, orgSlug);
      console.log(JSON.stringify(listSigners(repoDir), null, 2));
      return;
    }

    if (sub === "add") {
      const orgSlug = positional[1];
      const id = positional[2];
      const kind = (flagString(flags, "kind") ?? "person") as "person" | "agent";
      if (!orgSlug || !id || (kind !== "person" && kind !== "agent")) {
        throw new Error(
          "Usage: signer add <org> <id> [--kind person|agent] [--pub <base64>] [--names a,b] [--by <signer>]",
        );
      }
      const repoDir = resolveOrgRepoDir(homeDir, orgSlug);
      const publicKey =
        flagString(flags, "pub") ?? localPublicKey(keysDirOf(repoDir), id) ?? null;
      const namesRaw = flagString(flags, "names");
      const names = namesRaw ? namesRaw.split(",").map((s) => s.trim()).filter(Boolean) : [];
      addSigner(repoDir, {
        signer: id,
        kind,
        publicKey,
        names,
        bySigner: flagString(flags, "by"),
      });
      commitAuditLog(repoDir, `audit: add signer ${id}`);
      console.log(`Added signer "${id}" (${kind}) to ${orgSlug}.`);
      return;
    }

    if (sub === "revoke") {
      const orgSlug = positional[1];
      const id = positional[2];
      const reason = flagString(flags, "reason");
      if (!orgSlug || !id || !reason) {
        throw new Error("Usage: signer revoke <org> <id> --reason <text> [--by <signer>]");
      }
      const repoDir = resolveOrgRepoDir(homeDir, orgSlug);
      revokeSigner(repoDir, { signer: id, reason, bySigner: flagString(flags, "by") });
      commitAuditLog(repoDir, `audit: revoke signer ${id}`);
      console.log(`Revoked signer "${id}" in ${orgSlug}.`);
      return;
    }

    if (sub === "accept") {
      const orgSlug = positional[1];
      const linesRaw = flagString(flags, "lines");
      const reason = flagString(flags, "reason");
      if (!orgSlug || !linesRaw || !reason) {
        throw new Error(
          "Usage: signer accept <org> --lines <sha256,...> --reason <text> [--by <signer>]",
        );
      }
      const repoDir = resolveOrgRepoDir(homeDir, orgSlug);
      const lines = linesRaw.split(",").map((s) => s.trim()).filter(Boolean);
      acceptAuditLines(repoDir, { lines, reason, bySigner: flagString(flags, "by") });
      commitAuditLog(repoDir, `audit: accept ${lines.length} line(s)`);
      console.log(`Accepted ${lines.length} audit line(s) in ${orgSlug}.`);
      return;
    }

    throw new Error("Usage: signer <keygen|list|add|revoke|accept> ...");
  }

  if (command === "warrant") {
    const sub = positional[0];
    if (sub === "list") {
      const orgSlug = positional[1];
      if (!orgSlug) throw new Error("Usage: warrant list <org> [--proposal <id>]");
      const repoDir = resolveOrgRepoDir(homeDir, orgSlug);
      const propFilter = flagString(flags, "proposal");
      const all = listWarrants(repoDir);
      const filtered = propFilter ? all.filter((w) => w.proposal_id === propFilter) : all;
      console.log(JSON.stringify(filtered, null, 2));
      return;
    }

    if (sub === "issue") {
      const orgSlug = positional[1];
      const proposalId = flagString(flags, "proposal");
      const itemId = flagString(flags, "item");
      const reason = flagString(flags, "reason");
      if (!orgSlug || !proposalId || !itemId || !reason) {
        throw new Error(
          "Usage: warrant issue <org> --proposal <id> --item <itemId> --reason <text> [--by <signer>] [--expires <iso>] [--invariants a,b]",
        );
      }
      const repoDir = resolveOrgRepoDir(homeDir, orgSlug);
      const invRaw = flagString(flags, "invariants");
      const invariants = invRaw
        ? invRaw
            .split(",")
            .map((s) => s.trim())
            .filter(Boolean)
        : undefined;
      const res = issueWarrant(repoDir, {
        proposalId,
        itemId,
        reason,
        bySigner: flagString(flags, "by"),
        expiresAt: flagString(flags, "expires"),
        invariants,
      });
      commitAuditLog(repoDir, `audit: issue warrant for ${proposalId}/${itemId}`);
      console.log(JSON.stringify(res, null, 2));
      return;
    }

    throw new Error("Usage: warrant <issue|list> ...");
  }

  throw new Error(`Unknown command '${command}'. Run with --help for usage.`);
}

main().catch((err) => {
  console.error(err instanceof Error ? err.message : String(err));
  process.exit(1);
});

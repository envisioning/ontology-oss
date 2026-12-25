#!/usr/bin/env node
import fs from "node:fs";
import path from "node:path";
import readline from "node:readline";
import {
  type DocLinkRole,
  type EdgeImpactsArtifact,
  MeasureSchema,
  ProposalItemSchema,
  auditCompanyMap,
  computeScenarioSpread,
  createSampleRegistry,
  getMapNode,
  getNodeDocs,
  getOntologySchema,
  loadCompanyMap,
  loadDocLinks,
  loadOrgRepo,
  loadTechRegistry,
  rankBottlenecks,
  resolveHomeDir,
  resolveOrgRepoDir,
  resolveOrgsDir,
  runDetectGapsSkill,
  searchRegistry,
  stageProposal,
  traverseCompanyMap,
  validateMapGovernance,
  validateOrgRepo,
} from "@signals-ontology/core";

const HOME_DIR = resolveHomeDir(process.env.SIGNALS_HOME);

const TOOLS = [
  {
    name: "list_orgs",
    description:
      "List available organization ontology repositories in $SIGNALS_HOME with entity and pending proposal counts.",
    annotations: { readOnlyHint: true },
    inputSchema: { type: "object", properties: {}, additionalProperties: false },
  },
  {
    name: "get_org_model",
    description:
      "Return the organization profile, challenges, tracked technologies, and company_map summary for an org.",
    annotations: { readOnlyHint: true },
    inputSchema: {
      type: "object",
      properties: {
        org_id: { type: "string", description: "Org slug (e.g. envisioning, meridian-health, northport)" },
      },
      required: ["org_id"],
      additionalProperties: false,
    },
  },
  {
    name: "search_tech_registry",
    description:
      "Search Envisioning's ~1,600 canonical emerging technologies (with optional 2-hop similarity neighbors).",
    annotations: { readOnlyHint: true },
    inputSchema: {
      type: "object",
      properties: {
        query: { type: "string" },
        include_adjacent: { type: "boolean" },
        limit: { type: "number" },
      },
      required: ["query"],
      additionalProperties: false,
    },
  },
  {
    name: "query_implications",
    description:
      "Return grounded signals and strategic implications for an org, optionally filtered by target_node_id, tech_id, or challenge_id.",
    annotations: { readOnlyHint: true },
    inputSchema: {
      type: "object",
      properties: {
        org_id: { type: "string" },
        target_node_id: { type: "string" },
        tech_id: { type: "string" },
        challenge_id: { type: "string" },
      },
      required: ["org_id"],
      additionalProperties: false,
    },
  },
  {
    name: "get_gaps",
    description: "Run deterministic /detect-gaps against an organization ontology repository.",
    annotations: { readOnlyHint: true },
    inputSchema: {
      type: "object",
      properties: { org_id: { type: "string" } },
      required: ["org_id"],
      additionalProperties: false,
    },
  },
  {
    name: "get_measures",
    description:
      "Return latest weekly measures (Numbers to Count) for an org, flagging any 'needs_baseline' metrics and week-over-week deltas.",
    annotations: { readOnlyHint: true },
    inputSchema: {
      type: "object",
      properties: { org_id: { type: "string" } },
      required: ["org_id"],
      additionalProperties: false,
    },
  },
  {
    name: "record_measure",
    description:
      "Append a weekly measure observation to measures.jsonl for an org (used for 2-minute Monday check-ins). Supports value: null for needs_baseline.",
    annotations: { readOnlyHint: false },
    inputSchema: {
      type: "object",
      properties: {
        org_id: { type: "string" },
        metric: { type: "string" },
        label: { type: "string" },
        group: { type: "string", description: "Heading of the comparison this number belongs to" },
        value: { type: ["number", "null"] },
        status: { type: "string", enum: ["actual", "needs_baseline", "ok"] },
        unit: { type: "string" },
        node_id: { type: "string" },
        as_of: { type: "string" },
        source: { type: "string" },
        note: { type: "string" },
      },
      required: ["org_id", "metric", "value"],
      additionalProperties: false,
    },
  },
  {
    name: "list_proposals",
    description: "List pending proposals and their items for an organization ontology repository.",
    annotations: { readOnlyHint: true },
    inputSchema: {
      type: "object",
      properties: {
        org_id: { type: "string" },
        include_completed: { type: "boolean" },
      },
      required: ["org_id"],
      additionalProperties: false,
    },
  },
  {
    name: "validate_org",
    description:
      "Run validateOrgRepo() on an organization ontology repository and return structured errors and warnings.",
    annotations: { readOnlyHint: true },
    inputSchema: {
      type: "object",
      properties: { org_id: { type: "string" } },
      required: ["org_id"],
      additionalProperties: false,
    },
  },
  {
    name: "run_monday_brief",
    description:
      "Return a complete Monday operating brief bundle: competency questions (bets), latest measures (flagging needs_baseline), open gaps, and recent implications.",
    annotations: { readOnlyHint: true },
    inputSchema: {
      type: "object",
      properties: { org_id: { type: "string" } },
      required: ["org_id"],
      additionalProperties: false,
    },
  },
  {
    name: "get_themes",
    description:
      "List the organization's themes (macrotrends): the outside change, why it matters to the organization, and the signals it groups.",
    annotations: { readOnlyHint: true },
    inputSchema: {
      type: "object",
      properties: { org_id: { type: "string" } },
      required: ["org_id"],
      additionalProperties: false,
    },
  },
  {
    name: "propose_diff",
    description:
      "Validate and stage a pending Proposal under proposals/ awaiting human triage. Never mutates canonical files on main and blocks agent self-certification.",
    annotations: { readOnlyHint: false },
    inputSchema: {
      type: "object",
      properties: {
        org_id: { type: "string" },
        rationale: { type: "string" },
        model: { type: "string" },
        items: { type: "array", items: { type: "object" } },
      },
      required: ["org_id", "rationale", "items"],
      additionalProperties: false,
    },
  },
  {
    name: "get_ontology_schema",
    description:
      "Return the discoverable ontology vocabulary, 8 classes, link rules, discovered types, governance rules, and org stats.",
    annotations: { readOnlyHint: true },
    inputSchema: {
      type: "object",
      properties: {
        org_id: { type: "string" },
        layer: { type: "string", enum: ["public", "client", "internal"] },
      },
      required: ["org_id"],
      additionalProperties: false,
    },
  },
  {
    name: "get_map_node",
    description:
      "Retrieve one company_map node by id with its hierarchy, incoming/outgoing typed links, linked signals, and linked implications.",
    annotations: { readOnlyHint: true },
    inputSchema: {
      type: "object",
      properties: {
        org_id: { type: "string" },
        node_id: { type: "string" },
        layer: { type: "string", enum: ["public", "client", "internal"] },
      },
      required: ["org_id", "node_id"],
      additionalProperties: false,
    },
  },
  {
    name: "traverse_company_map",
    description:
      "Traverse typed dependency, ownership, process, or competition links in company-map.json from a starting node, returning exact paths and edge notes.",
    annotations: { readOnlyHint: true },
    inputSchema: {
      type: "object",
      properties: {
        org_id: { type: "string" },
        start_id: { type: "string" },
        link_types: { type: "array", items: { type: "string" } },
        direction: { type: "string", enum: ["in", "out", "both"] },
        max_hops: { type: "number" },
        min_weight: { type: "number" },
        include_part_of: { type: "boolean" },
        filter_class: { type: "string" },
        layer: { type: "string", enum: ["public", "client", "internal"] },
      },
      required: ["org_id", "start_id"],
      additionalProperties: false,
    },
  },
  {
    name: "rank_bottlenecks",
    description:
      "Identify structural bottlenecks, key-person dependencies, or critical resources in company-map.json ranked by weighted link concentration.",
    annotations: { readOnlyHint: true },
    inputSchema: {
      type: "object",
      properties: {
        org_id: { type: "string" },
        class: { type: "string" },
        type: { type: "string" },
        link_types: { type: "array", items: { type: "string" } },
        direction: { type: "string", enum: ["in", "out", "both"] },
        min_weight: { type: "number" },
        limit: { type: "number" },
        layer: { type: "string", enum: ["public", "client", "internal"] },
      },
      required: ["org_id"],
      additionalProperties: false,
    },
  },
  {
    name: "audit_org_ontology",
    description:
      "Run a live semantic & operational health check on company-map.json: certification coverage, duplicate titles, unlinked nodes, and prioritized human certification queue.",
    annotations: { readOnlyHint: true },
    inputSchema: {
      type: "object",
      properties: {
        org_id: { type: "string" },
        layer: { type: "string", enum: ["public", "client", "internal"] },
        certification_queue_limit: { type: "number" },
      },
      required: ["org_id"],
      additionalProperties: false,
    },
  },
  {
    name: "evaluate_edge_impacts",
    description:
      "Validate generative edge impacts (modify, add, retire, no_material_effect + proposedNodes) and compute deterministic scenario spread deltas without mutating baseline company-map.json.",
    annotations: { readOnlyHint: true },
    inputSchema: {
      type: "object",
      properties: {
        org_id: { type: "string" },
        artifact: { type: "object" },
        include_proposed: { type: "boolean" },
        layer: { type: "string", enum: ["public", "client", "internal"] },
      },
      required: ["org_id", "artifact"],
      additionalProperties: false,
    },
  },
  {
    name: "get_node_docs",
    description:
      "Return linked Starlings documents (governing /house rules, evidence docs, briefs) from doc-links.json for an org, optionally filtered by node_id and/or role.",
    annotations: { readOnlyHint: true },
    inputSchema: {
      type: "object",
      properties: {
        org_id: { type: "string", description: "Org slug (e.g. envisioning)" },
        node_id: { type: "string", description: "Optional company-map node id to filter by" },
        role: { type: "string", enum: ["rule", "evidence", "brief"], description: "Optional link role filter" },
      },
      required: ["org_id"],
      additionalProperties: false,
    },
  },
];

function handleToolCall(name: string, args: Record<string, unknown>): unknown {
  const registry = loadTechRegistry(HOME_DIR) ?? createSampleRegistry();

  if (name === "list_orgs") {
    const orgsDir = resolveOrgsDir(HOME_DIR);
    if (!fs.existsSync(orgsDir)) return { orgs: [] };
    const orgs = fs
      .readdirSync(orgsDir)
      .filter((d) => d.startsWith("org-") && fs.statSync(path.join(orgsDir, d)).isDirectory())
      .sort()
      .map((dirName) => {
        const slug = dirName.replace(/^org-/, "");
        const snap = loadOrgRepo(path.join(orgsDir, dirName));
        const pending = snap.proposals
          .filter((p) => p.status !== "completed")
          .reduce((s, p) => s + p.items.filter((i) => i.triage.status === "pending").length, 0);
        return {
          org_id: slug,
          name: snap.org?.name ?? slug,
          sector: snap.org?.sector ?? "unknown",
          sensitivity_policy: snap.org?.sensitivity_policy ?? "internal_allowed",
          challenges: snap.challenges.length,
          technologies: snap.technologies.length,
          signals: snap.signals.length,
          implications: snap.implications.length,
          pending_proposals: pending,
        };
      });
    return { home_dir: HOME_DIR, orgs };
  }

  if (name === "get_org_model") {
    const orgId = String(args.org_id ?? "");
    const repoDir = resolveOrgRepoDir(HOME_DIR, orgId);
    const snap = loadOrgRepo(repoDir);
    const cmPath = path.join(repoDir, "company-map.json");
    const companyMapCount = fs.existsSync(cmPath)
      ? ((JSON.parse(fs.readFileSync(cmPath, "utf8")) as { nodes?: unknown[] }).nodes?.length ?? 0)
      : 0;
    const measuresRes = handleToolCall("get_measures", { org_id: orgId });
    const docLinks = loadDocLinks(repoDir);
    return {
      org: snap.org,
      company_map_nodes: companyMapCount,
      doc_links_count: docLinks.length,
      doc_links: docLinks,
      challenges: snap.challenges,
      technologies: snap.technologies.map((t) => ({
        ...t,
        canonical_title: registry.technologies.get(t.tech_id)?.title ?? t.tech_id,
      })),
      measures: measuresRes,
    };
  }

  if (name === "get_node_docs") {
    const orgId = String(args.org_id ?? "");
    const repoDir = resolveOrgRepoDir(HOME_DIR, orgId);
    const nodeId = typeof args.node_id === "string" ? args.node_id : undefined;
    const role =
      args.role === "rule" || args.role === "evidence" || args.role === "brief"
        ? (args.role as DocLinkRole)
        : undefined;
    const docs = getNodeDocs(repoDir, { nodeId, role });
    return {
      org_id: orgId,
      node_id: nodeId ?? null,
      role: role ?? null,
      count: docs.length,
      docs,
    };
  }

  if (name === "search_tech_registry") {
    const query = String(args.query ?? "");
    const includeAdjacent = Boolean(args.include_adjacent);
    const limit = typeof args.limit === "number" ? Math.min(25, Math.max(1, args.limit)) : 10;
    return searchRegistry(registry, query, { includeAdjacent, limit });
  }

  if (name === "query_implications") {
    const orgId = String(args.org_id ?? "");
    const repoDir = resolveOrgRepoDir(HOME_DIR, orgId);
    const snap = loadOrgRepo(repoDir);
    const sigById = new Map(snap.signals.map((s) => [s.id, s]));
    const chgById = new Map(snap.challenges.map((c) => [c.id, c]));

    const filtered = snap.implications.filter((imp) => {
      if (args.tech_id && imp.tech_id !== String(args.tech_id)) return false;
      if (args.challenge_id && imp.challenge_id !== String(args.challenge_id)) return false;
      if (
        args.target_node_id &&
        !(imp.target_node_ids ?? []).includes(String(args.target_node_id))
      ) {
        return false;
      }
      return true;
    });

    return {
      count: filtered.length,
      implications: filtered.map((imp) => ({
        ...imp,
        signal: sigById.get(imp.signal_id ?? "") ?? null,
        theme: snap.themes.find((t) => t.id === imp.theme_id) ?? null,
        challenge: chgById.get(imp.challenge_id ?? "") ?? null,
        canonical_technology:
          registry.technologies.get(imp.tech_id ?? "")?.title ?? imp.tech_id ?? null,
      })),
    };
  }

  if (name === "get_themes") {
    const snap = loadOrgRepo(resolveOrgRepoDir(HOME_DIR, String(args.org_id ?? "")));
    const titles = new Map(snap.signals.map((s) => [s.id, s.title]));
    return {
      count: snap.themes.length,
      themes: snap.themes.map((t) => ({
        ...t,
        signals: t.signal_ids.map((id) => ({ id, title: titles.get(id) ?? null })),
      })),
    };
  }

  if (name === "get_gaps") {
    const orgId = String(args.org_id ?? "");
    const repoDir = resolveOrgRepoDir(HOME_DIR, orgId);
    return runDetectGapsSkill(repoDir);
  }

  if (name === "get_measures") {
    const orgId = String(args.org_id ?? "");
    const repoDir = resolveOrgRepoDir(HOME_DIR, orgId);
    const measuresPath = path.join(repoDir, "measures.jsonl");
    const rows = fs.existsSync(measuresPath)
      ? fs
          .readFileSync(measuresPath, "utf8")
          .split("\n")
          .filter((l) => l.trim().length > 0)
          .map((l) => JSON.parse(l) as Record<string, unknown>)
      : [];
    const latest = new Map<string, Record<string, unknown>>();
    const prev = new Map<string, Record<string, unknown>>();
    for (const r of rows) {
      const k = String(r.metric ?? "");
      if (latest.has(k)) prev.set(k, latest.get(k)!);
      latest.set(k, r);
    }
    const items = [...latest.values()].map((cur) => {
      const k = String(cur.metric ?? "");
      const p = prev.get(k);
      const delta =
        typeof cur.value === "number" && typeof p?.value === "number"
          ? Number((cur.value - p.value).toFixed(2))
          : null;
      const row: Record<string, unknown> = { ...cur, previous_value: p?.value ?? null, delta };
      return row;
    });
    return {
      org_id: orgId,
      needs_baseline_count: items.filter((i) => i.value === null || i.status === "needs_baseline")
        .length,
      measures: items,
    };
  }

  if (name === "record_measure") {
    const orgId = String(args.org_id ?? "");
    const repoDir = resolveOrgRepoDir(HOME_DIR, orgId);
    const rawValue = args.value === null ? null : Number(args.value);
    const defaultStatus = rawValue === null ? "needs_baseline" : "actual";
    const entry = MeasureSchema.parse({
      metric: String(args.metric ?? ""),
      label: String(args.label ?? args.metric ?? ""),
      group: typeof args.group === "string" ? args.group : undefined,
      value: rawValue,
      status: typeof args.status === "string" ? args.status : defaultStatus,
      unit: typeof args.unit === "string" ? args.unit : "",
      node_id: typeof args.node_id === "string" ? args.node_id : undefined,
      as_of: typeof args.as_of === "string" ? args.as_of : new Date().toISOString().slice(0, 10),
      source: typeof args.source === "string" ? args.source : "mcp_checkin",
      note: typeof args.note === "string" ? args.note : undefined,
    });
    fs.appendFileSync(path.join(repoDir, "measures.jsonl"), `${JSON.stringify(entry)}\n`, "utf8");
    return { ok: true, recorded: entry };
  }

  if (name === "list_proposals") {
    const orgId = String(args.org_id ?? "");
    const repoDir = resolveOrgRepoDir(HOME_DIR, orgId);
    const snap = loadOrgRepo(repoDir);
    const includeCompleted = Boolean(args.include_completed);
    const proposals = includeCompleted
      ? snap.proposals
      : snap.proposals.filter((p) => p.status !== "completed");
    return {
      org_id: orgId,
      count: proposals.length,
      proposals: proposals.map((p) => ({
        id: p.id,
        status: p.status,
        skill: p.skill,
        model: p.model,
        origin: p.origin,
        created_at: p.created_at,
        rationale: p.rationale,
        items: p.items,
      })),
    };
  }

  if (name === "validate_org") {
    const orgId = String(args.org_id ?? "");
    const repoDir = resolveOrgRepoDir(HOME_DIR, orgId);
    const result = validateOrgRepo(repoDir, registry);
    return {
      org_id: orgId,
      ok: result.ok,
      error_count: result.issues.filter((i) => i.severity === "error").length,
      warning_count: result.issues.filter((i) => i.severity === "warning").length,
      issues: result.issues,
    };
  }

  if (name === "run_monday_brief") {
    const orgId = String(args.org_id ?? "");
    const repoDir = resolveOrgRepoDir(HOME_DIR, orgId);
    const snap = loadOrgRepo(repoDir);
    const measuresRes = handleToolCall("get_measures", { org_id: orgId });
    const gapsRes = runDetectGapsSkill(repoDir);
    return {
      org: snap.org,
      monday_bets: snap.competencyQuestions.questions,
      measures: measuresRes,
      gaps: gapsRes,
      active_challenges: snap.challenges.filter((c) => c.status !== "dismissed"),
      recent_implications: snap.implications.filter((i) => i.status !== "dismissed"),
      pending_proposals: snap.proposals
        .filter((p) => p.status !== "completed")
        .map((p) => ({ id: p.id, rationale: p.rationale, items: p.items.length })),
    };
  }

  if (name === "propose_diff") {
    const orgId = String(args.org_id ?? "");
    const repoDir = resolveOrgRepoDir(HOME_DIR, orgId);
    const rawItems = Array.isArray(args.items) ? args.items : [];
    const items = rawItems.map((it) => ProposalItemSchema.parse(it));
    const model = typeof args.model === "string" ? args.model : "external-mcp-agent";
    const gov = validateMapGovernance(repoDir, {
      actor: { id: model, kind: "agent" },
      items,
    });
    if (!gov.ok) {
      return { ok: false, errors: gov.errors };
    }
    const stamp = new Date()
      .toISOString()
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, "-")
      .slice(0, 19);
    const staged = stageProposal(
      repoDir,
      {
        id: `prop-mcp-${stamp}`,
        skill: "signals-mcp@v0.1",
        model,
        origin: "agent_mcp",
        created_at: new Date().toISOString(),
        rationale: String(args.rationale ?? "Staged via signals-mcp"),
        items,
        status: "pending",
      },
      registry,
    );
    return { ok: true, proposal_id: staged.proposal.id, path: staged.path, status: "pending" };
  }

  if (name === "get_ontology_schema") {
    const repoDir = resolveOrgRepoDir(HOME_DIR, String(args.org_id ?? ""));
    const layer = args.layer === "public" || args.layer === "client" || args.layer === "internal" ? args.layer : undefined;
    return getOntologySchema(repoDir, { layer });
  }

  if (name === "get_map_node") {
    const repoDir = resolveOrgRepoDir(HOME_DIR, String(args.org_id ?? ""));
    const layer = args.layer === "public" || args.layer === "client" || args.layer === "internal" ? args.layer : undefined;
    return getMapNode(repoDir, String(args.node_id ?? ""), { layer });
  }

  if (name === "traverse_company_map") {
    const repoDir = resolveOrgRepoDir(HOME_DIR, String(args.org_id ?? ""));
    const layer = args.layer === "public" || args.layer === "client" || args.layer === "internal" ? args.layer : undefined;
    return traverseCompanyMap(repoDir, {
      startId: String(args.start_id ?? ""),
      linkTypes: Array.isArray(args.link_types) ? args.link_types.map(String) : undefined,
      direction:
        args.direction === "in" || args.direction === "out" || args.direction === "both"
          ? args.direction
          : undefined,
      maxHops: typeof args.max_hops === "number" ? args.max_hops : undefined,
      minWeight: typeof args.min_weight === "number" ? args.min_weight : undefined,
      includePartOf: Boolean(args.include_part_of),
      filterClass: typeof args.filter_class === "string" ? args.filter_class : undefined,
      layer,
    });
  }

  if (name === "rank_bottlenecks") {
    const repoDir = resolveOrgRepoDir(HOME_DIR, String(args.org_id ?? ""));
    const layer = args.layer === "public" || args.layer === "client" || args.layer === "internal" ? args.layer : undefined;
    return rankBottlenecks(repoDir, {
      class: typeof args.class === "string" ? args.class : undefined,
      type: typeof args.type === "string" ? args.type : undefined,
      linkTypes: Array.isArray(args.link_types) ? args.link_types.map(String) : undefined,
      direction:
        args.direction === "in" || args.direction === "out" || args.direction === "both"
          ? args.direction
          : undefined,
      minWeight: typeof args.min_weight === "number" ? args.min_weight : undefined,
      limit: typeof args.limit === "number" ? args.limit : undefined,
      layer,
    });
  }

  if (name === "audit_org_ontology") {
    const repoDir = resolveOrgRepoDir(HOME_DIR, String(args.org_id ?? ""));
    const layer = args.layer === "public" || args.layer === "client" || args.layer === "internal" ? args.layer : undefined;
    return auditCompanyMap(repoDir, {
      layer,
      certificationQueueLimit:
        typeof args.certification_queue_limit === "number"
          ? args.certification_queue_limit
          : undefined,
    });
  }

  if (name === "evaluate_edge_impacts") {
    const repoDir = resolveOrgRepoDir(HOME_DIR, String(args.org_id ?? ""));
    const layer = args.layer === "public" || args.layer === "client" || args.layer === "internal" ? args.layer : undefined;
    const map = loadCompanyMap(repoDir, { layer });
    if (!map) return { error: "company-map.json not found for this org" };
    const snap = loadOrgRepo(repoDir);
    return computeScenarioSpread(map, snap.signals, args.artifact as EdgeImpactsArtifact, {
      includeProposed: typeof args.include_proposed === "boolean" ? args.include_proposed : true,
    });
  }

  throw new Error(`Unknown tool: ${name}`);
}

function send(msg: Record<string, unknown>): void {
  process.stdout.write(`${JSON.stringify(msg)}\n`);
}

const rl = readline.createInterface({ input: process.stdin, crlfDelay: Number.POSITIVE_INFINITY });
rl.on("line", (line) => {
  const trimmed = line.trim();
  if (!trimmed) return;
  let req: { id?: unknown; method?: string; params?: Record<string, unknown> };
  try {
    req = JSON.parse(trimmed);
  } catch {
    return;
  }

  const { id, method, params = {} } = req;
  if (method === "notifications/initialized") return;

  try {
    if (method === "initialize") {
      return send({
        jsonrpc: "2.0",
        id,
        result: {
          protocolVersion: "2024-11-05",
          capabilities: { tools: {} },
          serverInfo: { name: "signals-mcp", version: "0.1.0" },
        },
      });
    }
    if (method === "ping") {
      return send({ jsonrpc: "2.0", id, result: {} });
    }
    if (method === "tools/list") {
      return send({ jsonrpc: "2.0", id, result: { tools: TOOLS } });
    }
    if (method === "tools/call") {
      const toolName = String(params.name ?? "");
      const toolArgs = (params.arguments ?? {}) as Record<string, unknown>;
      const output = handleToolCall(toolName, toolArgs);
      return send({
        jsonrpc: "2.0",
        id,
        result: { content: [{ type: "text", text: JSON.stringify(output, null, 2) }] },
      });
    }
    send({ jsonrpc: "2.0", id, error: { code: -32601, message: `Method not found: ${method}` } });
  } catch (err) {
    send({
      jsonrpc: "2.0",
      id,
      result: {
        isError: true,
        content: [{ type: "text", text: err instanceof Error ? err.message : String(err) }],
      },
    });
  }
});

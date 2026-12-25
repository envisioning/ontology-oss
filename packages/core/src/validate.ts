import fs from "node:fs";
import path from "node:path";
import type { TechRegistryIndex } from "./registry.js";
import { verifyAuditLog } from "./audit-log.js";
import { loadActiveInvariants, RULES_WITH_CHECK } from "./invariants.js";
import { briefIssues } from "./brief.js";
import { loadCompanyMap } from "./company-map.js";
import { viewIssues } from "./view.js";
import { mapNodeIssues } from "./map-node.js";
import { loadOrgRepo } from "./repo.js";
import {
  ChallengeSchema,
  type EntityType,
  ImplicationSchema,
  MapNodeProposalSchema,
  MeasureSchema,
  OrganizationSchema,
  type Proposal,
  type ProposalItem,
  SignalSchema,
  StateInvariantSchema,
  TechnologyRefSchema,
  ThemeSchema,
  UpcomingSchema,
  VendorDependencySchema,
} from "./schemas.js";

export interface ValidationIssue {
  severity: "error" | "warning";
  code: string;
  message: string;
  entity_id?: string;
}

/** The folder each kind of item is written to. A node has none: it goes into the map file. */
const ITEM_FOLDERS: Record<Exclude<EntityType, "organization" | "node">, string> = {
  challenge: "challenges",
  technology: "technologies",
  signal: "signals",
  theme: "themes",
  upcoming: "upcoming",
  implication: "implications",
  vendor_dependency: "dependencies",
  invariant: "invariants",
};

/** What is wrong with the file an item asks for, or null. It keeps an item in its own folder. */
export function itemPathIssue(item: Pick<ProposalItem, "item_id" | "entity_type" | "path">) {
  if (item.entity_type === "node") return null;
  if (item.entity_type === "organization")
    return item.path === "org.json"
      ? null
      : `Item '${item.item_id}' (organization) must have the path org.json, not '${item.path}'.`;
  const folder = ITEM_FOLDERS[item.entity_type];
  const [dir, file, ...rest] = item.path.split("/");
  return dir === folder && rest.length === 0 && /^[A-Za-z0-9_][A-Za-z0-9._-]*\.json$/.test(file ?? "")
    ? null
    : `Item '${item.item_id}' (${item.entity_type}) must have a path like ${folder}/<name>.json, not '${item.path}'.`;
}

/** Where a number comes from when nobody measured or published it */
const INVENTED = /simulat|estimat|model+ed|assum|illustrat|example|placeholder/i;

export interface ValidationResult {
  ok: boolean;
  issues: ValidationIssue[];
}

export function validateEntityPayload(entityType: EntityType, value: unknown): void {
  switch (entityType) {
    case "organization":
      OrganizationSchema.parse(value);
      return;
    case "challenge":
      ChallengeSchema.parse(value);
      return;
    case "technology":
      TechnologyRefSchema.parse(value);
      return;
    case "signal":
      SignalSchema.parse(value);
      return;
    case "theme":
      ThemeSchema.parse(value);
      return;
    case "upcoming":
      UpcomingSchema.parse(value);
      return;
    case "implication":
      ImplicationSchema.parse(value);
      return;
    case "node":
      MapNodeProposalSchema.parse(value);
      return;
    case "vendor_dependency":
      VendorDependencySchema.parse(value);
      return;
    case "invariant":
      StateInvariantSchema.parse(value);
      return;
  }
}

export function validateOrgRepo(
  repoDir: string,
  registry: TechRegistryIndex | null = null,
): ValidationResult {
  const issues: ValidationIssue[] = [];
  let snapshot: ReturnType<typeof loadOrgRepo>;
  try {
    snapshot = loadOrgRepo(repoDir);
  } catch (err) {
    return {
      ok: false,
      issues: [
        {
          severity: "error",
          code: "schema_parse_error",
          message: err instanceof Error ? err.message : String(err),
        },
      ],
    };
  }

  issues.push(...verifyAuditLog(repoDir));

  try {
    for (const rule of loadActiveInvariants(repoDir)) {
      if (RULES_WITH_CHECK.includes(rule.id)) continue;
      issues.push({
        severity: rule.enforcement === "advisory" ? "warning" : "error",
        code: "invariant_without_check",
        message: `The rule '${rule.id}' is active, but the engine has no check for it. It stops nothing.`,
        entity_id: rule.id,
      });
    }
  } catch (err) {
    issues.push({
      severity: "error",
      code: "invalid_invariant_file",
      message: err instanceof Error ? err.message : String(err),
    });
  }

  const challengeMap = new Map(snapshot.challenges.map((c) => [c.id, c]));
  const techMap = new Map(snapshot.technologies.map((t) => [t.tech_id, t]));
  const signalMap = new Map(snapshot.signals.map((s) => [s.id, s]));

  // What an organization is does not carry a recent year. A founding year passes, and so does a target such as "Vision 2040".
  const thisYear = new Date().getUTCFullYear();
  const dated = (snapshot.org?.summary.match(/\b20\d{2}\b/g) ?? []).find(
    (y) => Number(y) >= thisYear - 3 && Number(y) <= thisYear,
  );
  if (dated) {
    issues.push({
      severity: "warning",
      code: "dated_summary",
      entity_id: "org.json",
      message: `The summary names ${dated}. Say what the organization is, and move what is recent to latest_read.`,
    });
  }

  // Every sentence of the latest read rests on a signal of this map.
  for (const { text, signal_ids } of snapshot.org?.latest_read?.sentences ?? []) {
    if (signal_ids.length === 0) {
      issues.push({
        severity: "warning",
        code: "read_without_signal",
        entity_id: "org.json",
        message: `No signal behind this sentence of latest_read: "${text}". Name one in signal_ids, or drop the sentence.`,
      });
    }
    for (const id of signal_ids) {
      const sig = signalMap.get(id);
      if (sig && sig.grounding !== "rejected") continue;
      issues.push({
        severity: "error",
        code: sig ? "rejected_signal_ref" : "dangling_signal_ref",
        entity_id: "org.json",
        message: `The latest read cites ${sig ? "rejected" : "missing"} signal '${id}'.`,
      });
    }
  }

  // Load company-map.json node IDs/slugs when present for target_node_ids validation
  const companyMapPath = path.join(repoDir, "company-map.json");
  let companyMapNodeIds: Set<string> | null = null;
  if (fs.existsSync(companyMapPath)) {
    try {
      const rawMap = JSON.parse(fs.readFileSync(companyMapPath, "utf8")) as {
        nodes?: Array<{ id?: unknown; slug?: unknown; source?: unknown }>;
      };
      if (Array.isArray(rawMap.nodes)) {
        companyMapNodeIds = new Set<string>();
        for (const node of rawMap.nodes) {
          if (typeof node.source === "string" && /simulat/i.test(node.source)) {
            issues.push({
              severity: "error",
              code: "invented_number",
              entity_id: String(node.id),
              message: `Map item '${String(node.id)}' comes from '${node.source}'. Keep only what a source says.`,
            });
          }
          if (typeof node.id === "string" && node.id.length > 0) {
            companyMapNodeIds.add(node.id);
          }
          if (typeof node.slug === "string" && node.slug.length > 0) {
            companyMapNodeIds.add(node.slug);
          }
        }
      }
    } catch (err) {
      issues.push({
        severity: "error",
        code: "invalid_company_map_json",
        entity_id: "company-map.json",
        message: `Failed to parse company-map.json: ${err instanceof Error ? err.message : String(err)}`,
      });
    }
  }

  // Validate measures.jsonl lines against MeasureSchema when present
  const measuresPath = path.join(repoDir, "measures.jsonl");
  if (fs.existsSync(measuresPath)) {
    const lines = fs.readFileSync(measuresPath, "utf8").split("\n");
    for (let idx = 0; idx < lines.length; idx++) {
      const trimmed = lines[idx]?.trim() ?? "";
      if (!trimmed) continue;
      try {
        const m = MeasureSchema.parse(JSON.parse(trimmed));
        if (m.value === null) continue;
        if (INVENTED.test(m.source)) {
          issues.push({
            severity: "error",
            code: "invented_number",
            entity_id: m.metric,
            message: `Measure '${m.metric}' has a value from '${m.source}'. Use a published or measured value, or null.`,
          });
        } else if (/^(public)?$/i.test(m.source.trim())) {
          issues.push({
            severity: "warning",
            code: "measure_without_source",
            entity_id: m.metric,
            message: `Measure '${m.metric}' does not say where its value was read. Put the page's address in source.`,
          });
        }
      } catch (err) {
        issues.push({
          severity: "error",
          code: "invalid_measure_row",
          entity_id: `measures.jsonl:${idx + 1}`,
          message: `Invalid measure row at measures.jsonl line ${idx + 1}: ${
            err instanceof Error ? err.message : String(err)
          }`,
        });
      }
    }
  }

  if (!snapshot.org) {
    issues.push({
      severity: "warning",
      code: "missing_org_profile",
      message: "org.json is not yet accepted on main (check pending proposals).",
    });
  }

  for (const tech of snapshot.technologies) {
    if (registry && !registry.technologies.has(tech.tech_id)) {
      issues.push({
        severity: "error",
        code: "unknown_canonical_tech_id",
        entity_id: tech.tech_id,
        message: `TechnologyRef '${tech.tech_id}' does not exist in tech-registry.json.`,
      });
    }
    if (companyMapNodeIds) {
      if (tech.owner_node_id && !companyMapNodeIds.has(tech.owner_node_id)) {
        issues.push({
          severity: "warning",
          code: "dangling_tech_owner_ref",
          entity_id: tech.tech_id,
          message: `TechnologyRef '${tech.tech_id}' references unknown owner_node_id '${tech.owner_node_id}'.`,
        });
      }
      for (const overlap of tech.overlaps ?? []) {
        if (!companyMapNodeIds.has(overlap.node_id)) {
          issues.push({
            severity: "warning",
            code: "dangling_tech_overlap_ref",
            entity_id: tech.tech_id,
            message: `TechnologyRef '${tech.tech_id}' overlap references unknown company-map node '${overlap.node_id}'.`,
          });
        }
      }
    }
  }

  for (const sig of snapshot.signals) {
    for (const techId of sig.tech_ids) {
      if (!techMap.has(techId)) {
        issues.push({
          severity: "error",
          code: "signal_untracked_tech",
          entity_id: sig.id,
          message: `Signal '${sig.id}' references untracked tech_id '${techId}'.`,
        });
      }
      if (registry && !registry.technologies.has(techId)) {
        issues.push({
          severity: "error",
          code: "unknown_canonical_tech_id",
          entity_id: sig.id,
          message: `Signal '${sig.id}' references unknown canonical tech_id '${techId}'.`,
        });
      }
    }

    // ADR-0034 invariant: automatic terminal verified requires >= 1 supports source
    if (sig.grounding === "verified" && !sig.grounding_override) {
      const hasSupports = sig.sources.some((s) => s.verdict === "supports");
      if (!hasSupports) {
        issues.push({
          severity: "error",
          code: "ungrounded_verified_signal",
          entity_id: sig.id,
          message: `Signal '${sig.id}' is marked verified without a 'supports' source or grounding_override.`,
        });
      }
    }
  }

  const themeMap = new Map(snapshot.themes.map((t) => [t.id, t]));
  for (const theme of snapshot.themes) {
    for (const id of theme.signal_ids) {
      if (!signalMap.has(id)) {
        issues.push({
          severity: "warning",
          code: "theme_missing_signal",
          entity_id: theme.id,
          message: `Theme '${theme.id}' groups signal '${id}', which is not in the map.`,
        });
      }
    }
  }

  for (const imp of snapshot.implications) {
    const theme = imp.theme_id ? themeMap.get(imp.theme_id) : undefined;
    if (!imp.signal_id && !imp.theme_id) {
      issues.push({
        severity: "error",
        code: "implication_without_basis",
        entity_id: imp.id,
        message: `Implication '${imp.id}' names no signal and no theme that it follows from.`,
      });
    }
    if (imp.theme_id && (!theme || theme.status === "dismissed")) {
      issues.push({
        severity: "error",
        code: "dangling_theme_ref",
        entity_id: imp.id,
        message: `Implication '${imp.id}' references missing or dismissed theme '${imp.theme_id}'.`,
      });
    }

    const sig = imp.signal_id ? signalMap.get(imp.signal_id) : undefined;
    if (imp.signal_id && !sig) {
      issues.push({
        severity: "error",
        code: "dangling_signal_ref",
        entity_id: imp.id,
        message: `Implication '${imp.id}' references missing signal '${imp.signal_id}'.`,
      });
    } else if (sig?.grounding === "rejected") {
      issues.push({
        severity: "error",
        code: "rejected_signal_ref",
        entity_id: imp.id,
        message: `Implication '${imp.id}' references rejected signal '${imp.signal_id}'.`,
      });
    }

    if (!imp.challenge_id && !imp.target_node_ids?.length) {
      issues.push({
        severity: "error",
        code: "implication_without_target",
        entity_id: imp.id,
        message: `Implication '${imp.id}' names no challenge and no map item that it changes.`,
      });
    }

    const chg = imp.challenge_id ? challengeMap.get(imp.challenge_id) : undefined;
    if (imp.challenge_id && !chg) {
      issues.push({
        severity: "error",
        code: "dangling_challenge_ref",
        entity_id: imp.id,
        message: `Implication '${imp.id}' references missing challenge '${imp.challenge_id}'.`,
      });
    } else if (chg?.status === "dismissed") {
      issues.push({
        severity: "error",
        code: "dismissed_challenge_ref",
        entity_id: imp.id,
        message: `Implication '${imp.id}' references dismissed challenge '${imp.challenge_id}'.`,
      });
    }

    const tech = imp.tech_id ? techMap.get(imp.tech_id) : undefined;
    if (imp.tech_id && !tech) {
      issues.push({
        severity: "error",
        code: "dangling_tech_ref",
        entity_id: imp.id,
        message: `Implication '${imp.id}' references missing technology '${imp.tech_id}'.`,
      });
    } else if (tech?.status === "dismissed") {
      issues.push({
        severity: "error",
        code: "dismissed_tech_ref",
        entity_id: imp.id,
        message: `Implication '${imp.id}' references dismissed technology '${imp.tech_id}'.`,
      });
    }

    for (const { node_id } of imp.changes ?? []) {
      if (imp.target_node_ids?.includes(node_id)) continue;
      issues.push({
        severity: "error",
        code: "change_without_target",
        entity_id: imp.id,
        message: `Implication '${imp.id}' says what changes for '${node_id}', which is not one of its targets.`,
      });
    }

    if (companyMapNodeIds && imp.target_node_ids) {
      for (const nodeId of imp.target_node_ids) {
        if (!companyMapNodeIds.has(nodeId)) {
          issues.push({
            severity: "warning",
            code: "dangling_target_node_ref",
            entity_id: imp.id,
            message: `Implication '${imp.id}' references unknown company-map node '${nodeId}'.`,
          });
        }
      }
    }
  }

  issues.push(...briefIssues(snapshot, companyMapNodeIds));
  if (snapshot.views.length > 0) issues.push(...viewIssues(snapshot, loadCompanyMap(repoDir)?.nodes ?? []));

  return {
    ok: issues.every((i) => i.severity !== "error"),
    issues,
  };
}

export function validateProposalAgainstRepo(
  repoDir: string,
  proposal: Proposal,
  registry: TechRegistryIndex | null = null,
): ValidationResult {
  const issues: ValidationIssue[] = [];
  const snapshot = loadOrgRepo(repoDir);

  if (
    snapshot.org?.sensitivity_policy === "public_only" &&
    proposal.origin === "internal_context"
  ) {
    issues.push({
      severity: "error",
      code: "sensitivity_policy_violation",
      message: `Org '${snapshot.org.id}' has sensitivity_policy='public_only'; refusing internal_context proposal '${proposal.id}'.`,
    });
  }

  const existingChallenges = new Map(snapshot.challenges.map((c) => [c.id, c]));

  for (const item of proposal.items) {
    try {
      validateEntityPayload(item.entity_type, item.value);
    } catch (err) {
      issues.push({
        severity: "error",
        code: "invalid_proposal_item_schema",
        entity_id: item.item_id,
        message: `Item '${item.item_id}' (${item.entity_type}) failed schema validation: ${
          err instanceof Error ? err.message : String(err)
        }`,
      });
      continue;
    }
    const wrongPath = itemPathIssue(item);
    if (wrongPath) {
      issues.push({
        severity: "error",
        code: "invalid_proposal_item_path",
        message: wrongPath,
        entity_id: item.item_id,
      });
      continue;
    }

    if (
      item.entity_type === "implication" &&
      !item.value.signal_id &&
      !item.value.theme_id
    ) {
      issues.push({
        severity: "error",
        code: "implication_without_basis",
        entity_id: item.item_id,
        message: `Item '${item.item_id}' names no signal and no theme that it follows from.`,
      });
    }

    if (item.entity_type === "node") {
      const staged = proposal.items
        .filter((i) => i.entity_type === "node")
        .map((i) => String(i.value.id));
      for (const message of mapNodeIssues(repoDir, item.value, staged)) {
        issues.push({
          severity: "error",
          code: "invalid_map_item",
          entity_id: item.item_id,
          message,
        });
      }
    }

    // Guard human_override-protected fields on Challenge
    if (item.entity_type === "challenge") {
      const challengeId = String(item.value.id ?? "");
      const existing = existingChallenges.get(challengeId);
      if (existing?.human_override) {
        const protectedFields = [
          "title",
          "scope",
          "unit_name",
          "description",
          "priority",
          "status",
        ] as const;
        const mutatedFields = protectedFields.filter((field) => {
          const proposedVal = item.value[field];
          return proposedVal !== undefined && proposedVal !== existing[field];
        });
        const clearsOverride =
          item.value.human_override === null || item.value.human_override === undefined;
        if (mutatedFields.length > 0 || clearsOverride) {
          issues.push({
            severity: "error",
            code: "human_override_protected",
            entity_id: item.item_id,
            message: `Challenge '${challengeId}' has an active human_override (by ${existing.human_override.actor}); agent proposal cannot overwrite protected field(s): ${
              mutatedFields.length > 0 ? mutatedFields.join(", ") : "human_override"
            }.`,
          });
        }
      }
    }

    if (registry) {
      if (item.entity_type === "technology") {
        const techId = String(item.value.tech_id ?? "");
        if (!registry.technologies.has(techId)) {
          issues.push({
            severity: "error",
            code: "unknown_canonical_tech_id",
            entity_id: item.item_id,
            message: `Proposed technology '${techId}' not found in tech-registry.json.`,
          });
        }
      }
      if (item.entity_type === "signal") {
        const techIds = Array.isArray(item.value.tech_ids) ? item.value.tech_ids : [];
        for (const tid of techIds) {
          if (!registry.technologies.has(String(tid))) {
            issues.push({
              severity: "error",
              code: "unknown_canonical_tech_id",
              entity_id: item.item_id,
              message: `Proposed signal references unknown tech_id '${String(tid)}'.`,
            });
          }
        }
      }
    }
  }

  return {
    ok: issues.every((i) => i.severity !== "error"),
    issues,
  };
}

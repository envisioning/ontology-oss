import { z } from "zod";

export const IsoDateTimeSchema = z.string().min(10);

export const HumanOverrideSchema = z.object({
  actor: z.string().min(1),
  reason: z.string().min(1),
  at: IsoDateTimeSchema,
});
export type HumanOverride = z.infer<typeof HumanOverrideSchema>;

export const InferredAssumptionSchema = z.object({
  id: z.string().min(1),
  statement: z.string().min(1),
  confidence: z.enum(["high", "medium", "low"]),
  status: z.enum(["unverified", "confirmed", "refuted"]).default("unverified"),
  evidence_urls: z.array(z.string().url()).default([]),
});
export type InferredAssumption = z.infer<typeof InferredAssumptionSchema>;

export const OrganizationSchema = z.object({
  id: z.string().regex(/^org:[a-z0-9-]+$/, "Expected org:<slug>"),
  name: z.string().min(1),
  url: z.string().url(),
  locale: z.string().default("en"),
  sector: z.string().min(1),
  summary: z.string().min(1),
  inferred_assumptions: z.array(InferredAssumptionSchema).default([]),
  sensitivity_policy: z.enum(["public_only", "internal_allowed"]).default("internal_allowed"),
  updated_at: IsoDateTimeSchema,
});
export type Organization = z.infer<typeof OrganizationSchema>;

export const ChallengeSchema = z.object({
  id: z.string().regex(/^chg-[a-z0-9-]+$/, "Expected chg-<id>"),
  title: z.string().min(1),
  scope: z.enum(["org-wide", "unit"]),
  unit_name: z.string().optional(),
  description: z.string().min(1),
  priority: z.enum(["high", "medium", "low"]).default("medium"),
  status: z.enum(["hypothesis", "validated", "dismissed"]).default("hypothesis"),
  origin: z.enum(["outside_in", "internal_context", "human"]).default("outside_in"),
  human_override: HumanOverrideSchema.nullable().default(null),
});
export type Challenge = z.infer<typeof ChallengeSchema>;

export const TechnologyPostureSchema = z.enum([
  "observe",
  "assess",
  "pilot",
  "invest",
  "internalize",
  "retire",
  "pass",
]);
export type TechnologyPosture = z.infer<typeof TechnologyPostureSchema>;

export const TechnologyOverlapKindSchema = z.enum([
  "implemented_by",
  "augments",
  "replaces",
  "enables_new",
]);
export type TechnologyOverlapKind = z.infer<typeof TechnologyOverlapKindSchema>;

export const TechnologyOverlapSchema = z.object({
  node_id: z.string().min(1),
  kind: TechnologyOverlapKindSchema,
  note: z.string().optional(),
});
export type TechnologyOverlap = z.infer<typeof TechnologyOverlapSchema>;

export const TechnologyRefSchema = z.object({
  tech_id: z.string().min(1),
  relevance: z.enum(["high", "medium", "watch"]),
  discovery_hop: z.enum(["direct", "adjacent_2hop", "manual"]).default("direct"),
  org_context: z.string().min(1),
  status: z.enum(["proposed", "active", "dismissed"]).default("proposed"),
  posture: TechnologyPostureSchema.optional(),
  owner_node_id: z.string().min(1).optional(),
  overlaps: z.array(TechnologyOverlapSchema).optional(),
  posture_updated_at: IsoDateTimeSchema.optional(),
  last_scanned_at: IsoDateTimeSchema.nullable().default(null),
});
export type TechnologyRef = z.infer<typeof TechnologyRefSchema>;

export const SourceReachabilitySchema = z.enum(["reachable", "unreachable", "inconclusive"]);
export type SourceReachability = z.infer<typeof SourceReachabilitySchema>;

export const SourceVerdictSchema = z.enum(["supports", "contradicts", "unrelated", "unreachable"]);
export type SourceVerdict = z.infer<typeof SourceVerdictSchema>;

export const SignalSourceSchema = z.object({
  url: z.string().url(),
  title: z.string().optional(),
  excerpt: z.string().optional(),
  http_status: z.number().int().optional(),
  reachability: SourceReachabilitySchema.default("inconclusive"),
  evidence_seen: z.boolean().default(false),
  verdict: SourceVerdictSchema.default("supports"),
  checked_at: IsoDateTimeSchema.optional(),
});
export type SignalSource = z.infer<typeof SignalSourceSchema>;

export const SignalPocketSchema = z.enum([
  "events",
  "legislation",
  "competition",
  "tech",
  "association-moments",
]);
export type SignalPocket = z.infer<typeof SignalPocketSchema>;

export const SignalSchema = z.object({
  id: z.string().regex(/^sig-[a-z0-9-]+$/, "Expected sig-<id>"),
  pocket: SignalPocketSchema.optional(),
  title: z.string().min(1),
  summary: z.string().min(1),
  observed_at: z.string().min(4),
  tech_ids: z.array(z.string().min(1)).default([]),
  target_node_ids: z.array(z.string().min(1)).optional(),
  sources: z.array(SignalSourceSchema).default([]),
  grounding: z.enum(["verified", "rejected", "pending"]).default("pending"),
  grounding_rationale: z.string().default(""),
  grounding_override: HumanOverrideSchema.nullable().default(null),
  /** Where the signal sits on the organization's own radar, in the radar's words. */
  radar: z
    .object({
      number: z.number().int().optional(),
      url: z.string().url().optional(),
      dimension: z.string().optional(),
      horizon: z.string().optional(),
      impact: z.string().optional(),
      stage: z.string().optional(),
    })
    .optional(),
});
export type Signal = z.infer<typeof SignalSchema>;

/** An outside change that several signals point to, such as a macrotrend. Not a challenge: it happens with or without the organization. */
export const ThemeSchema = z.object({
  id: z.string().regex(/^thm-[a-z0-9-]+$/, "Expected thm-<id>"),
  number: z.number().int().optional(),
  title: z.string().min(1),
  subtitle: z.string().optional(),
  summary: z.string().min(1),
  /** The change as the source states it: from X to Y. */
  shift: z.object({ from: z.string().min(1), to: z.string().min(1) }).optional(),
  /** Why it matters to this organization, in the source's words. */
  relevance: z.string().optional(),
  opportunities: z.array(z.string().min(1)).default([]),
  tensions: z.array(z.string().min(1)).default([]),
  signal_ids: z.array(z.string().regex(/^sig-[a-z0-9-]+$/)).default([]),
  source: z.object({ url: z.string().url(), title: z.string().optional() }).optional(),
  status: z.enum(["proposed", "active", "dismissed"]).default("proposed"),
});
export type Theme = z.infer<typeof ThemeSchema>;

export const ImplicationSchema = z.object({
  id: z.string().regex(/^imp-[a-z0-9-]+$/, "Expected imp-<id>"),
  /** What it follows from: a signal, or a theme that groups signals. At least one. */
  signal_id: z.string().regex(/^sig-[a-z0-9-]+$/).optional(),
  theme_id: z.string().regex(/^thm-[a-z0-9-]+$/).optional(),
  /** Only when the event is about a tracked technology. Many are not: a tender, a law, a price. */
  tech_id: z.string().min(1).optional(),
  challenge_id: z
    .string()
    .regex(/^chg-[a-z0-9-]+$/)
    .optional(),
  /** What it changes. Needed when there is no challenge. Optional links to company_map node UUIDs (e.g. specific offering, channel, customer, or player). */
  target_node_ids: z.array(z.string().min(1)).optional(),
  direction: z.enum(["opportunity", "threat", "compliance_risk", "operational_shift"]),
  impact_summary: z.string().min(1),
  time_horizon: z.enum(["0-12m", "1-3y", "3-5y", "5y+"]),
  confidence: z.enum(["high", "medium", "low"]),
  status: z.enum(["proposed", "accepted", "dismissed"]).default("proposed"),
});
export type Implication = z.infer<typeof ImplicationSchema>;

/**
 * A map item that a proposal adds to or updates in company-map.json.
 * A new item needs class, type, title and summary; an update names only what changes.
 */
export const MapNodeProposalSchema = z
  .object({
    id: z.string().min(1),
    class: z
      .enum([
        "offering",
        "customer",
        "channel",
        "capability",
        "process",
        "resource",
        "context",
        "player",
      ])
      .optional(),
    type: z.string().min(1).optional(),
    title: z.string().min(1).optional(),
    summary: z.string().min(1).optional(),
    part_of: z.string().min(1).nullable().optional(),
    visibility: z.enum(["public", "internal"]).optional(),
    verified_date: z.string().min(4).optional(),
    sources: z.array(z.object({ url: z.string().url(), title: z.string().optional() })).optional(),
    /** Relations that arrive with the item. `from` and `to` default to the item itself. */
    links: z
      .array(
        z.object({
          from: z.string().min(1).optional(),
          to: z.string().min(1).optional(),
          kind: z.string().min(1),
          note: z.string().optional(),
        }),
      )
      .optional(),
  })
  .passthrough();
export type MapNodeProposal = z.infer<typeof MapNodeProposalSchema>;

export const VendorDependencySchema = z.object({
  id: z.string().regex(/^vendor-[a-z0-9-]+$/, "Expected vendor-<slug>"),
  title: z.string().min(1),
  class: z.literal("resource").default("resource"),
  type: z.string().default("third_party_vendor"),
  repo_count: z.number().int().min(0).default(0),
  repos: z.array(z.string().min(1)).default([]),
  signals: z.array(z.string().min(1)).default([]),
  blast_radius: z.enum(["low", "medium", "high", "critical"]).optional(),
  verified_date: z.string().min(4).optional(),
  status: z.enum(["proposed", "active", "dismissed"]).default("proposed"),
});
export type VendorDependency = z.infer<typeof VendorDependencySchema>;

export const StateInvariantSchema = z.object({
  id: z.string().regex(/^inv-[a-z0-9-]+$/, "Expected inv-<slug>"),
  title: z.string().min(1),
  severity: z.enum(["low", "medium", "high", "critical"]).default("medium"),
  summary: z.string().min(1),
  enforcement: z.enum(["advisory", "gate", "hard_reject"]).default("advisory"),
  target_node_ids: z.array(z.string().min(1)).default([]),
  status: z.enum(["proposed", "active", "dismissed"]).default("proposed"),
});
export type StateInvariant = z.infer<typeof StateInvariantSchema>;

export const EntityTypeSchema = z.enum([
  "organization",
  "challenge",
  "technology",
  "signal",
  "theme",
  "implication",
  "node",
  "vendor_dependency",
  "invariant",
]);
export type EntityType = z.infer<typeof EntityTypeSchema>;

export const ProposalItemTriageSchema = z.object({
  status: z.enum(["pending", "accepted", "edited", "dismissed", "blocked_by_dismissal"]),
  actor: z.string().optional(),
  reason: z.string().optional(),
  at: IsoDateTimeSchema.optional(),
});
export type ProposalItemTriage = z.infer<typeof ProposalItemTriageSchema>;

export const ProposalItemSchema = z.object({
  item_id: z.string().min(1),
  op: z.enum(["add", "update"]),
  entity_type: EntityTypeSchema,
  path: z.string().min(1),
  value: z.record(z.unknown()),
  depends_on: z.array(z.string()).default([]),
  triage: ProposalItemTriageSchema.default({ status: "pending" }),
});
export type ProposalItem = z.infer<typeof ProposalItemSchema>;

export const ProposalSchema = z.object({
  id: z.string().regex(/^prop-[a-z0-9-]+$/, "Expected prop-<id>"),
  skill: z.string().min(1),
  model: z.string().min(1),
  origin: z
    .enum(["outside_in", "internal_context", "recurring_scan", "agent_mcp"])
    .default("outside_in"),
  created_at: IsoDateTimeSchema,
  rationale: z.string().min(1),
  items: z.array(ProposalItemSchema).min(1),
  status: z.enum(["pending", "partial", "completed"]).default("pending"),
});
export type Proposal = z.infer<typeof ProposalSchema>;

export const CompetencyQuestionSchema = z.object({
  id: z.string().min(1),
  category: z.enum(["compliance_risk", "opportunity", "threat", "horizon", "blind_spot"]),
  question: z.string().min(1),
  required_entities: z
    .array(z.enum(["challenge", "technology", "signal", "implication"]))
    .default(["challenge", "technology", "signal", "implication"]),
  min_verified_signals: z.number().int().min(0).default(1),
  max_signal_age_days: z.number().int().min(1).default(180),
});
export type CompetencyQuestion = z.infer<typeof CompetencyQuestionSchema>;

export const CompetencyQuestionsFileSchema = z.object({
  questions: z.array(CompetencyQuestionSchema),
});
export type CompetencyQuestionsFile = z.infer<typeof CompetencyQuestionsFileSchema>;

export const RejectionEntrySchema = z.object({
  at: IsoDateTimeSchema,
  actor: z.string().min(1),
  proposal_id: z.string().optional(),
  entity_type: EntityTypeSchema,
  title_or_summary: z.string().min(1),
  tech_id: z.string().optional(),
  challenge_id: z.string().optional(),
  reason: z.string().min(1),
});
export type RejectionEntry = z.infer<typeof RejectionEntrySchema>;

export const AuditEntrySchema = z.object({
  at: IsoDateTimeSchema,
  event: z.enum([
    "proposal_staged",
    "proposal_accepted",
    "proposal_dismissed",
    "grounding_overridden",
    "grounding_override_cleared",
    "grounding_skipped",
    "human_override_set",
  ]),
  actor: z.string().min(1),
  entity_id: z.string().optional(),
  proposal_id: z.string().optional(),
  detail: z.record(z.unknown()).default({}),
});
export type AuditEntry = z.infer<typeof AuditEntrySchema>;

export const CanonicalTechnologySchema = z.object({
  id: z.string().min(1),
  original_id: z.union([z.string(), z.number()]).optional().nullable(),
  title: z.string().min(1),
  summary: z.string().optional().nullable(),
  description: z.string().optional().nullable(),
  collection_id: z.string().optional().nullable(),
  collection_label: z.string().optional().nullable(),
  metric1: z.number().optional().nullable(),
  metric2: z.number().optional().nullable(),
  metric3: z.number().optional().nullable(),
});
export type CanonicalTechnology = z.infer<typeof CanonicalTechnologySchema>;

export const TechRegistryFileSchema = z.object({
  exported_at: IsoDateTimeSchema,
  source: z.string().default("cms.envisioning.workers.dev"),
  count: z.number().int().min(0),
  technologies: z.array(CanonicalTechnologySchema),
});
export type TechRegistryFile = z.infer<typeof TechRegistryFileSchema>;

export const TechConnectionSchema = z.object({
  source_tech_id: z.string().min(1),
  target_tech_id: z.string().min(1),
  score: z.number().optional(),
});
export type TechConnection = z.infer<typeof TechConnectionSchema>;

export const TechConnectionsFileSchema = z.object({
  exported_at: IsoDateTimeSchema,
  count: z.number().int().min(0),
  connections: z.array(TechConnectionSchema),
});
export type TechConnectionsFile = z.infer<typeof TechConnectionsFileSchema>;

export const MeasureSchema = z.object({
  metric: z.string().min(1),
  label: z.string().min(1),
  value: z.number().nullable(),
  status: z.enum(["actual", "needs_baseline", "ok"]).optional(),
  unit: z.string().default(""),
  node_id: z.string().optional(),
  as_of: IsoDateTimeSchema,
  source: z.string().default("manual"),
  note: z.string().optional(),
});
export type Measure = z.infer<typeof MeasureSchema>;

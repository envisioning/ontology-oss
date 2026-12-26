import { z } from "zod";

export const IsoDateTimeSchema = z.string().min(10);

export const HumanOverrideSchema = z.object({
  actor: z.string().min(1),
  reason: z.string().min(1),
  at: IsoDateTimeSchema,
});
export type HumanOverride = z.infer<typeof HumanOverrideSchema>;

/**
 * Who may read an item (decision 0004). "internal": only us, the team that keeps the map. "client": us and
 * the organization on the map. "public" or absent: everyone. An export leaves out what its reader may not see.
 */
export const VisibilitySchema = z.enum(["public", "client", "internal"]);

export const InferredAssumptionSchema = z.object({
  id: z.string().min(1),
  statement: z.string().min(1),
  confidence: z.enum(["high", "medium", "low"]),
  status: z.enum(["unverified", "confirmed", "refuted"]).default("unverified"),
  evidence_urls: z.array(z.string().url()).default([]),
  visibility: VisibilitySchema.optional(),
});
export type InferredAssumption = z.infer<typeof InferredAssumptionSchema>;

/** Each sentence names the signals it rests on. The older form, one `text`, reads as one sentence without a signal. */
export const LatestReadSchema = z.preprocess(
  (v) => {
    if (!v || typeof v !== "object" || !("text" in v) || "sentences" in v) return v;
    const { text, ...rest } = v;
    return { ...rest, sentences: [{ text }] };
  },
  z.object({
    sentences: z
      .array(z.object({ text: z.string().min(1), signal_ids: z.array(z.string().min(1)).default([]) }))
      .min(1),
    as_of: z.string().date(),
  }),
);

export const OrganizationSchema = z.object({
  id: z.string().regex(/^org:[a-z0-9-]+$/, "Expected org:<slug>"),
  name: z.string().min(1),
  url: z.string().url(),
  locale: z.string().default("en"),
  sector: z.string().min(1),
  /** What the organization is: short, and still true in some years. No year, figure or event: those go in `latest_read`. */
  summary: z.string().min(1),
  /** What moves it now, as read on `as_of`. A new read replaces it; the repo's history keeps the earlier ones. */
  latest_read: LatestReadSchema.optional(),
  inferred_assumptions: z.array(InferredAssumptionSchema).default([]),
  sensitivity_policy: z.enum(["public_only", "internal_allowed"]).default("internal_allowed"),
  /**
   * The second language of the map. The map opens in this one and offers English; "en" is a map with no second
   * language. `translations/<language>.json` holds the texts. The interface speaks each of these (`lang/` in web).
   */
  language: z.enum(["en", "de", "et", "nl", "pt"]).optional(),
  /** Set to "en" when the readers of this map want English first. Its `language` is then the one on the switch. */
  opens_in: z.literal("en").optional(),
  /** A public door to the map: www.envisioning.com/map/for/<token>. The token is the only key. */
  door: z
    .object({
      token: z.string().regex(/^[A-Za-z0-9_-]{16,128}$/, "Expected 16+ unguessable URL-safe characters"),
      note: z.string().optional(),
      note_by: z.string().optional(),
    })
    .optional(),
  updated_at: IsoDateTimeSchema,
});
export type Organization = z.infer<typeof OrganizationSchema>;

export const ChallengeSchema = z.object({
  id: z.string().regex(/^chg-[a-z0-9-]+$/, "Expected chg-<id>"),
  /** "goal": what the organization wants to reach. "challenge": a problem it has to solve. */
  kind: z.enum(["challenge", "goal"]).optional(),
  title: z.string().min(1),
  scope: z.enum(["org-wide", "unit"]),
  unit_name: z.string().optional(),
  description: z.string().min(1),
  priority: z.enum(["high", "medium", "low"]).default("medium"),
  status: z.enum(["hypothesis", "validated", "dismissed"]).default("hypothesis"),
  origin: z.enum(["outside_in", "internal_context", "human"]).default("outside_in"),
  /** What came from internal context is "internal" unless this says "client" or "public". */
  visibility: VisibilitySchema.optional(),
  /** Map items that work towards it */
  target_node_ids: z.array(z.string().min(1)).optional(),
  /** Where the organization says it */
  sources: z.array(z.object({ url: z.string().url(), title: z.string().optional() })).optional(),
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
  /** The exact words of the page. `quotes.json` says whether they are there. */
  excerpt: z.string().optional(),
  /** What the page shows, in our own words. Never a quote. */
  shows: z.string().optional(),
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
  "culture",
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
  /** Why it changes nothing for this organization. A signal has an implication or this. */
  touches_nothing: z.string().min(10).optional(),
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

/** One dated page that saw what a signal says, after or beside the pages that prove it (`sightings.jsonl`). */
export const SightingSchema = z
  .object({
    signal_id: z.string().regex(/^sig-[a-z0-9-]+$/),
    url: z.string().url(),
    title: z.string().min(1),
    /** The day the page was published */
    date: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
    /** The state or region where it was seen. Left out when the page is about the whole country. */
    place: z.string().min(1).max(60).optional(),
    /** "against": the page reports criticism, a ban or a dispute */
    stance: z.enum(["seen", "against"]).default("seen"),
    /** The words of the page */
    quote: z.string().min(1),
    added_at: z.string().min(10),
  })
  .strict();
export type Sighting = z.infer<typeof SightingSchema>;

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

/** A dated event ahead that matters to the organization: a vote, a deadline, a launch. Outside the organization. */
export const UpcomingSchema = z.object({
  id: z.string().regex(/^upc-[a-z0-9-]+$/, "Expected upc-<id>"),
  /** A day "YYYY-MM-DD" or a month "YYYY-MM" */
  date: z.string().regex(/^\d{4}-\d{2}(-\d{2})?$/, "Expected YYYY-MM-DD or YYYY-MM"),
  title: z.string().min(1),
  /** One sentence: why it matters to this organization */
  why: z.string().min(1),
  sources: z.array(z.object({ url: z.string().url(), title: z.string().optional() })).default([]),
  target_node_ids: z.array(z.string().min(1)).default([]),
  status: z.enum(["expected", "happened", "cancelled"]).default("expected"),
  visibility: VisibilitySchema.optional(),
  /** The day it was added to the map, so a reader can see it is new */
  added_at: z.string().min(10).optional(),
});
export type Upcoming = z.infer<typeof UpcomingSchema>;

export const BRIEF_ID = /^brf-(\d{4}-\d{2}(?:-\d{2})?)-([a-z][a-z0-9-]*)$/;

/** One item of a brief, in the reader's language and words. What it rests on is in the map. */
export const BriefItemSchema = z
  .object({
    /** Every fact in the item is in one of these */
    signal_ids: z.array(z.string().regex(/^sig-[a-z0-9-]+$/)).min(1),
    /** What it changes for this reader */
    implication_id: z.string().regex(/^imp-[a-z0-9-]+$/).optional(),
    /** The dated event that sets the deadline */
    upcoming_id: z.string().regex(/^upc-[a-z0-9-]+$/).optional(),
    title: z.string().min(1),
    /** What happened */
    what: z.string().min(1),
    /** What it means for the reader */
    means: z.string().min(1),
    /** What the reader can do now */
    action: z.string().min(1),
    /** The last day to do it, when a source sets one. "YYYY-MM-DD" or "YYYY-MM" */
    by: z.string().regex(/^\d{4}-\d{2}(-\d{2})?$/, "Expected YYYY-MM-DD or YYYY-MM").optional(),
  })
  .strict();
export type BriefItem = z.infer<typeof BriefItemSchema>;

/**
 * What the organization sends to one group of its stakeholders: a few signals, chosen and put in their words.
 * An output of the map and never a source for it (decision 0006).
 */
export const BriefSchema = z
  .object({
    /** The issue and its readers: "brf-2027-01-retail". It is also the permalink, /briefs/retail/2027-01, so it never changes. */
    id: z.string().regex(BRIEF_ID, "Expected brf-<YYYY-MM or YYYY-MM-DD>-<readers>"),
    title: z.string().min(1),
    /** The day or month it goes out */
    date: z.string().regex(/^\d{4}-\d{2}(-\d{2})?$/, "Expected YYYY-MM-DD or YYYY-MM"),
    /** The language it is written in, "de" */
    language: z.string().regex(/^[a-z]{2}$/),
    /** The map items it is written for, such as one group of members */
    audience_ids: z.array(z.string().min(1)).min(1),
    /** The offering or publication that this is one issue of */
    series_id: z.string().min(1).optional(),
    intro: z.string().min(1).optional(),
    items: z.array(BriefItemSchema).min(1),
    status: z.enum(["draft", "approved", "sent"]).default("draft"),
    /** Who in the organization signed it off, and when */
    approved_by: z.string().min(1).optional(),
    approved_at: z.string().min(10).optional(),
    /** Without it a brief stays with our team, unlike other items */
    visibility: VisibilitySchema.optional(),
  })
  .strict();
export type Brief = z.infer<typeof BriefSchema>;

/** `note` says in one sentence how to read it */
const ViewScaleSchema = z.object({ label: z.string().min(1), note: z.string().min(1).optional(), steps: z.array(z.string().min(1)).min(2).max(4) }).strict();

export const VIEW_ID = /^viw-([a-z][a-z0-9-]*)$/;

/**
 * A page for people who may not open the map: a few signals and items, chosen and explained for them (decision 0008).
 * It holds what somebody put there and nothing else. Unlike a brief it stays online and changes.
 */
export const ViewSchema = z
  .object({
    /** "viw-futuros". The part after "viw-" is its address, so it never changes. */
    id: z.string().regex(VIEW_ID, "Expected viw-<name>"),
    title: z.string().min(1),
    intro: z.string().min(1),
    language: z.string().regex(/^[a-z]{2}$/),
    slices: z
      .array(
        z
          .object({
            /** Its address below the view: "mulheres" is at /<map>/views/<view>/mulheres. When every slice has one, each is a page of its own (decision 0011), so it never changes */
            id: z.string().regex(/^[a-z][a-z0-9-]*$/).refine((id) => !["front", "trends", "relations", "sources"].includes(id), "Is the address of another page").optional(),
            /** The map item this slice is written for, such as one trade. Its briefs are the issues of this page */
            audience_id: z.string().min(1).optional(),
            title: z.string().min(1),
            /** Its name at the rim of the radar */
            short: z.string().min(1).max(24).optional(),
            /** Its colour, when the organization shows this theme in a colour of its own elsewhere. Else the app gives one */
            color: z.string().regex(/^#[0-9a-f]{6}$/, "Expected #rrggbb").optional(),
            intro: z.string().min(1).optional(),
            /** Without title or what, the words of the signal stand there. A release writes them down. */
            changes: z
              .array(
                z
                  .object({
                    signal_id: z.string().regex(/^sig-[a-z0-9-]+$/),
                    title: z.string().min(1).optional(),
                    what: z.string().min(1).optional(),
                    /** Why it matters to this reader, never what it means for the organization */
                    matters: z.string().min(1),
                    /** Its place on the radar: one of the steps of `radar`, and a fact its page supports. Without a radar, a label on its card */
                    stage: z.string().min(1).optional(),
                    reach: z.string().min(1).optional(),
                    /** Its short name, for the radar and the sightings */
                    short: z.string().min(1).max(24).optional(),
                    /** Where it was seen, in words: "Belém, PA" */
                    place: z.string().min(1).max(80).optional(),
                    /**
                     * The share image of one of its sources, chosen by somebody who looked at it: it shows the subject,
                     * and no child. The page names the site and links to it.
                     */
                    photo: z.object({ url: z.string().url().startsWith("https://"), page: z.string().url() }).strict().optional(),
                  })
                  .strict(),
              )
              .default([]),
            ideas: z
              .array(z.object({ node_id: z.string().min(1), title: z.string().min(1).optional(), text: z.string().min(1).optional() }).strict())
              .default([]),
          })
          .strict(),
      )
      .min(1),
    /** What this edition says, the changes that carry it, and the best page against it */
    claim: z
      .object({
        title: z.string().min(1),
        text: z.string().min(1),
        signal_ids: z.array(z.string().regex(/^sig-[a-z0-9-]+$/)).min(2),
        against: z.object({ text: z.string().min(1), sources: z.array(z.object({ url: z.string().url(), title: z.string().min(1) })).min(1) }).strict(),
      })
      .strict()
      .optional(),
    /**
     * Shows when and where each change was seen in the last twelve months, from `sightings.jsonl`. The weekly run
     * then looks for new pages about every signal of this view.
     */
    sightings: z.boolean().optional(),
    /** Shows which tracks of `panel/panel.json` gain or lose strength, from `panel/strength.json` */
    strength: z.boolean().optional(),
    /**
     * Draws the changes as a radar: a colour for each slice, a ring for how far a change is (the centre is the first
     * step), a size for how far it reaches (small first). Facts and no scores.
     */
    radar: z.object({ stage: ViewScaleSchema, reach: ViewScaleSchema }).strict().optional(),
    status: z.enum(["draft", "released"]).default("draft"),
    /** Who in the organization released it, and when */
    released_by: z.string().min(1).optional(),
    released_at: z.string().min(10).optional(),
    /** Who sees the draft: without it only our team, with "client" the organization too */
    visibility: VisibilitySchema.optional(),
  })
  .strict();
export type View = z.infer<typeof ViewSchema>;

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
  /** What becomes different for each item it reaches: one sentence for one of target_node_ids */
  changes: z.array(z.object({ node_id: z.string().min(1), change: z.string().min(1) })).optional(),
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
    /** Its shelf on Human & Governance, when a map has many bodies there */
    shelf: z.string().min(1).optional(),
    visibility: VisibilitySchema.optional(),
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
  "upcoming",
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
  visibility: VisibilitySchema.optional(),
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
    "proposal_refused",
    "grounding_overridden",
    "grounding_override_cleared",
    "grounding_skipped",
    "human_override_set",
    "signer_added",
    "signer_revoked",
    "audit_accepted",
    "warrant_issued",
  ]),
  actor: z.string().min(1),
  entity_id: z.string().optional(),
  proposal_id: z.string().optional(),
  detail: z.record(z.unknown()).default({}),
  /** Fingerprints of the lines before this one. Lines from before decision 0013 have none. */
  prev: z.array(z.string()).optional(),
  /** The key that signed this line, and its signature (decision 0014). `sig` is always the last field. */
  signer: z.string().optional(),
  sig: z.string().optional(),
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
  /** Numbers of one kind compare in one chart under this heading; `label` is then the name of the row */
  group: z.string().min(1).optional(),
  value: z.number().nullable(),
  status: z.enum(["actual", "needs_baseline", "ok"]).optional(),
  unit: z.string().default(""),
  /** The map item or the goal it measures */
  node_id: z.string().optional(),
  as_of: IsoDateTimeSchema,
  source: z.string().default("manual"),
  note: z.string().optional(),
  visibility: VisibilitySchema.optional(),
});
export type Measure = z.infer<typeof MeasureSchema>;

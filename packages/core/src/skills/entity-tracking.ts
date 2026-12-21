import { z } from "zod";
import { SignalPocketSchema } from "../schemas.js";

/**
 * Entity-anchored tracking (#58) and the `association-moments` facet (#59).
 *
 * Two layers:
 * 1. Search layer: anchored on ontology entities (organizations, topics,
 *    associations, existing clients) on a standing cadence. Deterministic
 *    pre-LLM filter drops any candidate without a date or a named actor.
 * 2. Generative layer: turns each surviving finding into a small dated brief
 *    answering who it touches, what decision it puts on the table, and by when.
 */

export const TrackingCadenceSchema = z.enum(["daily", "weekly", "biweekly", "monthly"]);
export type TrackingCadence = z.infer<typeof TrackingCadenceSchema>;

export const EntityAnchorSchema = z.object({
  entity_id: z.string().min(1),
  name: z.string().min(1),
  kind: z.enum(["organization", "topic", "association", "client"]),
  cadence: TrackingCadenceSchema.default("weekly"),
  standing_queries: z.array(z.string().min(3)).min(1),
});
export type EntityAnchor = z.infer<typeof EntityAnchorSchema>;

export const TrackingFacetSchema = z.object({
  id: z.string().regex(/^[a-z0-9-]+$/),
  title: z.string().min(1),
  pocket: SignalPocketSchema,
  /** Envisioning's own facets look for buyers; client facets track what moves their members/units. */
  scope: z.enum(["envisioning", "client"]),
  /** Which concrete events count as news for this facet (e.g. congress, tender deadline, new strategy). */
  event_criteria: z.array(z.string().min(3)).min(1),
  require_date: z.boolean().default(true),
  require_named_actor: z.boolean().default(true),
  anchors: z.array(EntityAnchorSchema).default([]),
});
export type TrackingFacet = z.infer<typeof TrackingFacetSchema>;

export const TrackingCandidateSchema = z.object({
  url: z.string().url(),
  title: z.string().min(1),
  snippet: z.string().default(""),
  /** ISO date YYYY-MM-DD when known */
  date: z.string().optional(),
  /** Named organization, association, regulator, or person */
  actor: z.string().optional(),
  entity_id: z.string().min(1),
  facet_id: z.string().min(1),
});
export type TrackingCandidate = z.infer<typeof TrackingCandidateSchema>;

export interface DroppedCandidate {
  candidate: TrackingCandidate;
  reason: "missing_date" | "missing_named_actor";
}

const ISO_DATE_RE = /^\d{4}-\d{2}-\d{2}$/;

/**
 * Deterministic pre-LLM gate (#58):
 * Drop anything without a valid YYYY-MM-DD date or a named actor before the
 * generative layer sees it.
 */
export function filterTrackingCandidates(
  candidates: readonly TrackingCandidate[],
  facet: Pick<TrackingFacet, "require_date" | "require_named_actor">,
): { kept: TrackingCandidate[]; dropped: DroppedCandidate[] } {
  const kept: TrackingCandidate[] = [];
  const dropped: DroppedCandidate[] = [];

  for (const candidate of candidates) {
    if (facet.require_date && (!candidate.date || !ISO_DATE_RE.test(candidate.date.trim()))) {
      dropped.push({ candidate, reason: "missing_date" });
      continue;
    }
    if (facet.require_named_actor && (!candidate.actor || candidate.actor.trim().length < 2)) {
      dropped.push({ candidate, reason: "missing_named_actor" });
      continue;
    }
    kept.push(candidate);
  }

  return { kept, dropped };
}

/**
 * Generative layer output (#58): every surviving signal becomes a small dated brief.
 */
export const DatedSignalBriefSchema = z.object({
  entity_id: z.string().min(1),
  facet_id: z.string().min(1),
  headline: z.string().min(1),
  /** Who this finding touches (team, member segment, business unit, or client). */
  touches: z.string().min(1),
  /** What concrete decision it puts on the table. */
  decision: z.string().min(1),
  /** Deadline or decision window (e.g. "2027-06-30" or "Q2 2027"). */
  by_when: z.string().min(1),
  source_url: z.string().url(),
  observed_at: z.string().regex(ISO_DATE_RE),
});
export type DatedSignalBrief = z.infer<typeof DatedSignalBriefSchema>;

/**
 * Built-in Envisioning facet for tracking association moments (#59):
 * congresses, anniversaries, member reports, 2030/2040 strategy cycles,
 * and existing-client leadership/strategy moments.
 */
export const ASSOCIATION_MOMENTS_FACET: TrackingFacet = TrackingFacetSchema.parse({
  id: "association-moments",
  title: "Association & Client Moments",
  pocket: "association-moments",
  scope: "envisioning",
  event_criteria: [
    "Annual congress or flagship member summit with announced dates",
    "Milestone anniversary or multi-year strategy cycle (2030 / 2040 plan)",
    "Flagship annual member report or sector outlook call",
    "Existing-client leadership change, new strategy, or major public event",
  ],
  require_date: true,
  require_named_actor: true,
  anchors: [
    {
      entity_id: "org-nordic-chamber",
      name: "Nordic Retail Chamber",
      kind: "client",
      cadence: "weekly",
      standing_queries: [
        '"NordicChamber" (Strategie OR Innovation OR Handel OR Tourismus) 2027',
        '"Wirtschaftskammer" (Kongress OR Zukunftsbericht OR Programm)',
      ],
    },
    {
      entity_id: "org-apex-finance",
      name: "ApexFinance",
      kind: "client",
      cadence: "weekly",
      standing_queries: [
        '"ApexFinance" (congresso OR relatorio anual OR estrategia OR inovacao)',
      ],
    },
    {
      entity_id: "org-global-standards",
      name: "GlobalStandards",
      kind: "client",
      cadence: "weekly",
      standing_queries: [
        '"GlobalStandards" (strategic plan OR flagship summit OR member report OR foresight)',
      ],
    },
  ],
});

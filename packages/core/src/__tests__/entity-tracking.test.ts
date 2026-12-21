import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { SignalSchema } from "../schemas.js";
import {
  ASSOCIATION_MOMENTS_FACET,
  DatedSignalBriefSchema,
  filterTrackingCandidates,
  type TrackingCandidate,
} from "../skills/entity-tracking.js";

describe("entity-anchored tracking (#58) & association-moments facet (#59)", () => {
  it("accepts association-moments as a valid signal pocket", () => {
    const sig = SignalSchema.parse({
      id: "sig-nordic-retail-2027",
      pocket: "association-moments",
      title: "NordicChamber announces 2027 retail modernization congress",
      summary: "Dated congress agenda for Austrian retail members.",
      observed_at: "2026-12-21",
    });
    assert.equal(sig.pocket, "association-moments");
    assert.equal(ASSOCIATION_MOMENTS_FACET.pocket, "association-moments");
    assert.equal(ASSOCIATION_MOMENTS_FACET.scope, "envisioning");
    assert.ok(ASSOCIATION_MOMENTS_FACET.anchors.length >= 3);
  });

  it("drops undated and actor-less candidates before the generative layer", () => {
    const candidates: TrackingCandidate[] = [
      {
        url: "https://example.org/congress-2027",
        title: "Annual Member Congress 2027",
        snippet: "Registration opens for June 2027 congress.",
        date: "2026-12-20",
        actor: "ApexFinance",
        entity_id: "org-apex-finance",
        facet_id: "association-moments",
      },
      {
        url: "https://example.org/undated-blog",
        title: "Generic thoughts on the future of retail",
        snippet: "No date attached.",
        actor: "NordicChamber",
        entity_id: "org-nordic-chamber",
        facet_id: "association-moments",
      },
      {
        url: "https://example.org/no-actor",
        title: "Industry trends for next year",
        snippet: "Dated but no named organization.",
        date: "2026-12-19",
        entity_id: "org-global-standards",
        facet_id: "association-moments",
      },
    ];

    const { kept, dropped } = filterTrackingCandidates(candidates, ASSOCIATION_MOMENTS_FACET);
    assert.equal(kept.length, 1);
    assert.equal(kept[0]?.actor, "ApexFinance");
    assert.equal(dropped.length, 2);
    assert.equal(dropped[0]?.reason, "missing_date");
    assert.equal(dropped[1]?.reason, "missing_named_actor");
  });

  it("validates dated signal briefs with touches, decision, and by_when", () => {
    const brief = DatedSignalBriefSchema.parse({
      entity_id: "org-nordic-chamber",
      facet_id: "association-moments",
      headline: "Nordic Retail Chamber sets 2027 member priorities",
      touches: "Nordic Retail Chamber leadership & member shops",
      decision: "Pitch the monthly German retail brief + Innovation Map archive",
      by_when: "2027-01-31",
      source_url: "https://nordic-chamber.example/retail/strategy-2027",
      observed_at: "2026-12-21",
    });
    assert.equal(brief.entity_id, "org-nordic-chamber");
    assert.equal(brief.by_when, "2027-01-31");
  });
});

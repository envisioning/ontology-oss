import type { ShelfName } from "./glossary";
export interface SourceRef {
  url?: string;
  title?: string;
  publisher?: string;
  date?: string;
  /** What the source proves */
  shows?: string;
  excerpt?: string;
  /** Whether the page says what the item claims: "supports" */
  verdict?: string;
  checked_at?: string;
}

export interface SignalPhoto {
  key: string;
  url: string;
  /** The page it comes from */
  page: string;
}

export interface OrgSummary {
  slug: string;
  name: string;
  url: string;
  sector: string;
  sensitivity_policy: string;
  counts: {
    challenges: number;
    technologies: number;
    signals: number;
    implications: number;
    pending_triage: number;
  };
}

export interface TechnologyResearch {
  /** Its readiness today */
  level?: number;
  /** File name of its animated explainer */
  explainer?: string;
  /** What the explainer shows, in words */
  explainer_text?: { headline: string; caption?: string };
  /** The full description on its page, by paragraph */
  description?: string[];
  /** The earliest dated event for each readiness level */
  history?: Array<{ level: number; reached_on: string; event: string; confidence: string; source: { url: string; title: string | null } }>;
  /** Published forecasts, graded by Hindsight */
  forecasts?: Array<{ year: number; statement: string; verdict: string | null; about: { title: string; relation: "same" | "broader" | "narrower" }; url: string }>;
}

export interface DocLink {
  node_id: string;
  role: "rule" | "evidence" | "brief";
  door: string;
  path?: string | null;
  title: string;
  url: string;
  note?: string;
}

export interface OrgGraphPayload {
  slug: string;
  /** For whom the deploy build cut it. Not there in the local dashboard. */
  edition?: "full" | "client" | "public";
  repo_dir: string;
  registry_count: number;
  doc_links?: DocLink[];
  /** What the research on www says today, by technology. Set by the deploy build. */
  research?: Record<string, TechnologyResearch>;
  /** The org's own mark, as SVG text */
  symbol?: string;
  /** Its full logo, wide or tall, for the welcome */
  logo?: string;
  /** Its texts in other languages: language, then the text as written, then the translation */
  translations?: Record<string, Record<string, string>>;
  org: {
    id: string;
    name: string;
    url: string;
    locale: string;
    sector: string;
    /** What it is: stable */
    summary: string;
    /** What moves it now, as read on a day */
    latest_read?: { sentences: Array<{ text: string; signal_ids: string[] }>; as_of: string };
    sensitivity_policy: string;
    /** The language the map opens in, next to English; "en": it is only in English */
    language?: string;
    /** "en": it opens in English all the same */
    opens_in?: "en";
    /** The public door to this map: www.envisioning.com/map/for/<token> */
    door?: { token: string; note?: string; note_by?: string };
    inferred_assumptions?: Array<{
      id: string;
      statement: string;
      confidence: string;
      status: string;
    }>;
  } | null;
  company_map: {
    nodes: Array<{
      id: string;
      class?: string;
      type?: string | null;
      type_title?: string;
      part_of?: string | null;
      /** Its shelf on Human & Governance, for a map with many bodies there. One of `SHELF_HELP`. */
      shelf?: ShelfName;
      title?: string;
      summary?: string | null;
      /** The longer text, shown only on the item's own page */
      description?: string | null;
      url?: string | null;
      status?: string | null;
      signed?: number | null;
      pipeline?: number | null;
      responsible?: string | null;
      responsible_name?: string | null;
      people?: Array<string | { id?: string }>;
      assertion_status?: string | null;
      verified_date?: string | null;
      visibility?: string | null;
      sources?: SourceRef[];
    }>;
    as_of?: string;
    links: Array<{
      from?: string;
      to?: string;
      source?: string;
      target?: string;
      type?: string;
      kind?: string;
      note?: string;
      assertion_status?: string;
    }>;
  } | null;
  starlings_live?: {
    synced_at: string;
    /** The workspace these records live in, for links that act on one */
    home?: string | null;
    licenses: Array<{
      id: string;
      subject_id?: string | null;
      subject_title: string;
      client_name: string;
      lead_id?: string | null;
      /** A short remark, such as "Renewal in progress, not signed" */
      note?: string | null;
      product: string;
      /** What the client bought: an offering on the map */
      offering?: { id: string; title: string } | null;
      ends_at?: string | null;
      start_date?: string | null;
      /** Contract cadence: recurring (annual/monthly), one-off (fixed), or open-ended (evergreen). */
      term?: "annual" | "monthly" | "fixed" | "evergreen" | null;
      /** Commercial renewal state so Overview and badges don't rely on free-text notes. */
      renewal_status?: "active" | "renewing" | "at_risk" | "ending" | null;
      amount?: number | null;
      currency?: string;
    }>;
    /** Absent in records synced before the leads were kept */
    leads?: Array<{
      id: string;
      subject_id?: string | null;
      title: string;
      client_name: string;
      stage: string;
      /** open, won or lost */
      category: string;
      motion?: string | null;
      channel?: string | null;
      owner?: string | null;
      next_step?: string | null;
      next_step_due?: string | null;
      last_activity?: string | null;
      /** Why it is stuck, by the rule of Starlings; empty when it moves */
      stuck?: string[];
    }>;
    open_offers: Array<{
      id: string;
      subject_id?: string | null;
      lead_id?: string | null;
      title: string;
      subject_title: string;
      status: string;
      raw_status?: string;
      currency?: string;
      total?: number | null;
      valid_until?: string | null;
      updated_at?: string | null;
    }>;
    upcoming_meetings: Array<{
      id: string;
      title: string;
      starts_at?: string | null;
      ends_at?: string | null;
      all_day?: boolean;
      attendees?: string[];
      subject?: string | null;
    }>;
    funnel?: {
      pipeline_id: string;
      pipeline_label: string;
      total_leads: number;
      channels_count: number;
      offering_uses: number;
      /** What this pipeline sells. Absent in older records. */
      offering?: { id: string; title: string } | null;
      stages: Record<string, number>;
    };
  } | null;
  competency_questions?: Array<{
    id: string;
    category: string;
    question: string;
    min_verified_signals?: number;
    max_signal_age_days?: number;
  }>;
  watchlists?: Array<{
    id: string;
    title: string;
    mandate: string;
    why?: string;
    pocket: "events" | "legislation" | "competition" | "tech" | "association-moments" | "culture";
    target_node_ids: string[];
  }>;
  briefs?: Brief[];
  measures?: Array<{
    metric: string;
    label: string;
    group?: string;
    value: number | null;
    status?: "actual" | "needs_baseline" | "estimated";
    unit: string;
    node_id?: string;
    as_of: string;
    source?: string;
    note?: string;
  }>;
  challenges: Array<{
    id: string;
    title: string;
    description: string;
    status: string;
    priority: string;
    origin?: string;
    kind?: "challenge" | "goal";
    visibility?: "public" | "client" | "internal";
    target_node_ids?: string[];
    sources?: SourceRef[];
  }>;
  technologies: Array<{
    tech_id: string;
    canonical_title: string;
    canonical_summary: string;
    collection_label?: string | null;
    metric1?: number | null;
    org_context: string;
    relevance: string;
    discovery_hop: string;
    status: string;
    posture?: "observe" | "assess" | "pilot" | "invest" | "internalize" | "retire" | "pass";
    owner_node_id?: string;
    overlaps?: Array<{
      node_id: string;
      kind: "implemented_by" | "augments" | "replaces" | "enables_new";
      note?: string;
    }>;
    posture_updated_at?: string;
    adjacent_neighbors?: Array<{
      tech_id: string;
      title: string;
      summary: string;
      score: number | null;
    }>;
  }>;
  signals: Array<{
    id: string;
    pocket?: "events" | "legislation" | "competition" | "tech" | "association-moments" | "culture";
    title: string;
    summary: string;
    observed_at?: string;
    grounding: string;
    grounding_rationale: string;
    tech_ids: string[];
    target_node_ids?: string[];
    sources: Array<SourceRef & { reachability: string; verdict: string }>;
    /** A photo of a page it cites, when somebody chose one */
    photo?: SignalPhoto;
  }>;
  /** Its pages for the public: what is new, by theme. Maps built before they existed have none. */
  views?: Array<{
    name: string;
    title: string;
    intro: string;
    draft?: boolean;
    language: string;
    slices: Array<{ id?: string; title: string; short?: string; changes: Array<{ signal_id?: string }> }>;
    strength?: {
      /** Steps of four weeks, oldest first: the dates of every `series` */
      intake?: { steps: Array<{ from: string }> };
      tracks: Array<{
        name: string;
        trend: "rising" | "steady" | "falling" | "few";
        recent: number;
        before: number;
        newsrooms: number;
        series: number[];
        signal_ids?: string[];
      }>;
    };
  }>;
  themes?: Array<{
    id: string;
    number?: number;
    title: string;
    subtitle?: string;
    summary: string;
    shift?: { from: string; to: string };
    relevance?: string;
    opportunities?: string[];
    tensions?: string[];
    signal_ids: string[];
    source?: { url: string; title?: string };
    status: string;
  }>;
  /** Dated events ahead, such as a vote or a deadline. Absent in maps built before they existed. */
  upcoming?: Upcoming[];
  /** When the data was exported */
  built_at?: string;
  implications: Array<{
    id: string;
    signal_id?: string;
    theme_id?: string;
    tech_id?: string;
    challenge_id?: string;
    target_node_ids?: string[];
    direction: string;
    impact_summary: string;
    /** What becomes different for each item it reaches */
    changes?: Array<{ node_id: string; change: string }>;
    time_horizon: string;
    confidence: string;
    status?: string;
  }>;
  proposals: Array<{
    id: string;
    skill: string;
    model: string;
    rationale: string;
    status: string;
    items: Array<{
      item_id: string;
      op?: string;
      entity_type: string;
      path: string;
      value: Record<string, unknown>;
      triage: { status: string; reason?: string };
    }>;
  }>;
  gaps: { gaps: Array<{ kind: string; severity: string; entity_id: string; message: string }> };
}

export type MapNode = NonNullable<OrgGraphPayload["company_map"]>["nodes"][number];

export interface Upcoming {
  id: string;
  /** "YYYY-MM-DD" or "YYYY-MM" */
  date: string;
  title: string;
  why: string;
  sources: Array<{ url: string; title?: string }>;
  target_node_ids: string[];
  status: "expected" | "happened" | "cancelled";
  added_at?: string;
}

/** What the organization sends to one group of its stakeholders. Its texts are in its own language. */
export interface Brief {
  id: string;
  /** Its page, below the address of the map: "briefs/retail/2027-01" */
  path: string;
  title: string;
  date: string;
  language: string;
  audience_ids: string[];
  series_id?: string;
  intro?: string;
  status: "draft" | "approved" | "sent";
  approved_by?: string;
  approved_at?: string;
  items: Array<{
    signal_ids: string[];
    implication_id?: string;
    upcoming_id?: string;
    title: string;
    what: string;
    means: string;
    action: string;
    by?: string;
  }>;
}

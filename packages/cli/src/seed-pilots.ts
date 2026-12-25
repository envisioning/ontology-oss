import path from "node:path";
import {
  type Challenge,
  type Implication,
  type Organization,
  type Signal,
  type TechnologyRef,
  commitRepoChanges,
  initOrgRepo,
  loadTechRegistry,
  resolveOrgRepoDir,
  slugify,
  stageProposal,
  writeJsonFile,
} from "@signals-ontology/core";

interface PilotSeed {
  slug: string;
  org: Organization;
  challenges: Challenge[];
  technologies: TechnologyRef[];
  signals: Signal[];
  implications: Implication[];
}

export function seedFourPilots(homeDir: string): string[] {
  const now = new Date().toISOString();
  const registry = loadTechRegistry(homeDir);

  const pilots: PilotSeed[] = [
    {
      slug: "envisioning",
      org: {
        id: "org:envisioning",
        name: "Envisioning",
        url: "https://envisioning.com",
        locale: "en",
        sector: "foresight_research",
        summary:
          "Technology research institute mapping ~1,600 emerging technologies and building Signals AI to turn horizon scanning into durable organizational intelligence.",
        inferred_assumptions: [
          {
            id: "asm-001",
            statement:
              "Curated canonical technology taxonomy + recurring drift monitoring outperforms generic frontier-model research prompts.",
            confidence: "high",
            status: "confirmed",
            evidence_urls: ["https://envisioning.com/technologies"],
          },
          {
            id: "asm-002",
            statement:
              "Clients prefer consuming organizational intelligence via MCP inside Claude/Cursor/Starlings alongside a lightweight triage UI.",
            confidence: "medium",
            status: "unverified",
            evidence_urls: ["https://signals.envisioning.com"],
          },
        ],
        sensitivity_policy: "internal_allowed",
        updated_at: now,
      },
      challenges: [
        {
          id: "chg-001",
          title: "Prove measurable differentiation over generic AI research workflows",
          scope: "org-wide",
          description:
            "Demonstrate via the 100-org benchmark and 4 soft pilots that a persistent ontology anchored to Envisioning's tech registry beats generic Deep Research prompts.",
          priority: "high",
          status: "validated",
          origin: "internal_context",
          human_override: null,
        },
        {
          id: "chg-002",
          title: "Bridge canonical research hubs with recurring client-specific intelligence",
          scope: "org-wide",
          description:
            "Connect ~1,600 canonical technologies and 4,763 similarity edges to client challenges without duplicating definitions or losing human overrides.",
          priority: "high",
          status: "validated",
          origin: "internal_context",
          human_override: null,
        },
      ],
      technologies: [
        {
          tech_id: "tech:personal-knowledge-graph-agents-0de185be-4bcb-4560-839c-d107e2e85fc9",
          relevance: "high",
          discovery_hop: "direct",
          org_context:
            "Directly underpins Signals' persistent Git-backed organizational memory and MCP agent interface.",
          status: "active",
          last_scanned_at: now,
        },
        {
          tech_id: "tech:semantic-knowledge-graphs-9e56301c-9c1e-426a-a562-fd2dc4fbc1aa",
          relevance: "high",
          discovery_hop: "direct",
          org_context:
            "Core architecture for linking canonical emerging technologies to org challenges and grounded signals.",
          status: "active",
          last_scanned_at: now,
        },
        {
          tech_id: "tech:agent-behavior-guardrails-149694d0-f9b3-4625-9dcf-4c186e033646",
          relevance: "medium",
          discovery_hop: "adjacent_2hop",
          org_context:
            "Governs proposal-only agent writes, ADR-0034 sticky human overrides, and rejection memory.",
          status: "active",
          last_scanned_at: now,
        },
      ],
      signals: [
        {
          id: "sig-001",
          title: "MCP adoption accelerates across enterprise AI workspaces",
          summary:
            "Major AI assistants standardized on Model Context Protocol for connecting private organizational knowledge graphs with scoped read/write tools.",
          observed_at: now.slice(0, 10),
          tech_ids: ["tech:personal-knowledge-graph-agents-0de185be-4bcb-4560-839c-d107e2e85fc9"],
          sources: [
            {
              url: "https://envisioning.com/signals",
              title: "Envisioning Signals Overview",
              reachability: "reachable",
              evidence_seen: true,
              verdict: "supports",
              checked_at: now,
            },
          ],
          grounding: "verified",
          grounding_rationale: "Verified against reachable Envisioning product documentation.",
          grounding_override: null,
        },
        {
          id: "sig-002",
          title: "Graph-grounded RAG reduces hallucinated citations in foresight briefs",
          summary:
            "Structured entity-relation graphs paired with closed-world competency tests measurably lower unsupported claims compared to unconstrained web search.",
          observed_at: now.slice(0, 10),
          tech_ids: ["tech:semantic-knowledge-graphs-9e56301c-9c1e-426a-a562-fd2dc4fbc1aa"],
          sources: [
            {
              url: "https://envisioning.com/vocab",
              title: "Envisioning Vocab Knowledge Graph",
              reachability: "reachable",
              evidence_seen: true,
              verdict: "supports",
              checked_at: now,
            },
          ],
          grounding: "verified",
          grounding_rationale: "Backed by internal Envisioning Vocab & Signals research.",
          grounding_override: null,
        },
      ],
      implications: [
        {
          id: "imp-001",
          signal_id: "sig-001",
          tech_id: "tech:personal-knowledge-graph-agents-0de185be-4bcb-4560-839c-d107e2e85fc9",
          challenge_id: "chg-001",
          direction: "opportunity",
          impact_summary:
            "Positioning Signals as an MCP-first organizational ontology lets clients keep using Claude/Cursor/Starlings while relying on Envisioning's curated tech layer.",
          time_horizon: "0-12m",
          confidence: "high",
          status: "accepted",
        },
        {
          id: "imp-002",
          signal_id: "sig-002",
          tech_id: "tech:semantic-knowledge-graphs-9e56301c-9c1e-426a-a562-fd2dc4fbc1aa",
          challenge_id: "chg-002",
          direction: "operational_shift",
          impact_summary:
            "Separating canonical tech definitions from org-specific overlays enables 2-hop adjacency discovery without manual re-authoring.",
          time_horizon: "0-12m",
          confidence: "high",
          status: "accepted",
        },
      ],
    },
    {
      slug: "meridian-health",
      org: {
        id: "org:meridian-health",
        name: "Meridian Health System",
        url: "https://meridian-health.example",
        locale: "pt-BR",
        sector: "healthcare",
        summary:
          "Leading Brazilian academic hospital and healthcare innovation ecosystem operating clinical care, research, medical education, and a venture/innovation portfolio.",
        inferred_assumptions: [
          {
            id: "asm-001",
            statement:
              "Innovation team runs recurring quarterly portfolio reviews requiring grounded emerging health-tech signals.",
            confidence: "medium",
            status: "unverified",
            evidence_urls: ["https://meridian-health.example"],
          },
        ],
        sensitivity_policy: "internal_allowed",
        updated_at: now,
      },
      challenges: [
        {
          id: "chg-001",
          title: "Prioritize high-impact clinical AI & remote care bets across innovation portfolio",
          scope: "unit",
          unit_name: "Innovation & Venture Portfolio",
          description:
            "Separate clinically validated emerging technologies from hype during recurring investment and pilot selection cycles.",
          priority: "high",
          status: "hypothesis",
          origin: "outside_in",
          human_override: null,
        },
      ],
      technologies: [
        {
          tech_id: "tech:continuous-monitoring-wearables-136878b1-b1a1-4a9e-9128-d08f110ece89",
          relevance: "high",
          discovery_hop: "direct",
          org_context: "Enables hospital-at-home and post-discharge telemetry across patient cohorts.",
          status: "active",
          last_scanned_at: now,
        },
        {
          tech_id: "tech:simulation-based-medical-training-056cb229-eebe-466f-82a1-a38c6a9a8ca7",
          relevance: "medium",
          discovery_hop: "direct",
          org_context: "Aligns with meridian-health's medical school and clinical simulation centers.",
          status: "active",
          last_scanned_at: now,
        },
        {
          tech_id: "tech:ai-driven-drug-discovery-2091375b-43f7-47ee-857c-ec4070b54668",
          relevance: "watch",
          discovery_hop: "adjacent_2hop",
          org_context: "Adjacent translational research opportunity for biotech partnerships.",
          status: "active",
          last_scanned_at: now,
        },
      ],
      signals: [
        {
          id: "sig-001",
          title: "Clinical-grade continuous wearable sensors gain hospital-at-home reimbursement",
          summary:
            "Multiple healthcare systems expanded remote patient monitoring coverage using multi-parameter continuous wearables.",
          observed_at: now.slice(0, 10),
          tech_ids: ["tech:continuous-monitoring-wearables-136878b1-b1a1-4a9e-9128-d08f110ece89"],
          sources: [
            {
              url: "https://meridian-health.example",
              title: "Meridian Health System",
              reachability: "reachable",
              evidence_seen: true,
              verdict: "supports",
              checked_at: now,
            },
          ],
          grounding: "verified",
          grounding_rationale: "Initial pilot seed signal awaiting Meeting 1 validation.",
          grounding_override: null,
        },
      ],
      implications: [
        {
          id: "imp-001",
          signal_id: "sig-001",
          tech_id: "tech:continuous-monitoring-wearables-136878b1-b1a1-4a9e-9128-d08f110ece89",
          challenge_id: "chg-001",
          direction: "opportunity",
          impact_summary:
            "Strengthens business case for scaling remote telemetry pilots in chronic care and post-surgical follow-up.",
          time_horizon: "1-3y",
          confidence: "high",
          status: "accepted",
        },
      ],
    },
    {
      slug: "northport",
      org: {
        id: "org:northport",
        name: "Northport City",
        url: "https://northport.example",
        locale: "nl",
        sector: "public_sector",
        summary:
          "Municipality of northport operating digital public infrastructure, urban services, and long-term cybersecurity preparedness programs.",
        inferred_assumptions: [
          {
            id: "asm-001",
            statement:
              "Public-sector cryptographic migration timelines require early visibility into EU/NIST post-quantum standards without exposing internal topology.",
            confidence: "high",
            status: "confirmed",
            evidence_urls: ["https://northport.example"],
          },
        ],
        sensitivity_policy: "public_only",
        updated_at: now,
      },
      challenges: [
        {
          id: "chg-001",
          title: "Post-quantum cryptography migration & municipal cyber preparedness",
          scope: "org-wide",
          description:
            "Track public standards, vendor readiness, and regulatory deadlines for post-quantum migration (strictly public signals; zero internal vulnerability data).",
          priority: "high",
          status: "validated",
          origin: "outside_in",
          human_override: null,
        },
      ],
      technologies: [
        {
          tech_id: "tech:quantum-random-number-generators-0942f741-23d3-48ef-b8d0-d7446d9a96d5",
          relevance: "high",
          discovery_hop: "direct",
          org_context: "Foundational entropy component for quantum-resilient municipal security.",
          status: "active",
          last_scanned_at: now,
        },
        {
          tech_id: "tech:cyber-physical-security-platform-50910500-d0b5-4fc4-b33f-38a82c8c9b70",
          relevance: "high",
          discovery_hop: "direct",
          org_context: "Protects connected urban infrastructure, bridges, traffic, and utilities.",
          status: "active",
          last_scanned_at: now,
        },
        {
          tech_id: "tech:synthetic-identity-detection-0779ebc6-62b4-4502-8ed9-6273d2f98750",
          relevance: "medium",
          discovery_hop: "adjacent_2hop",
          org_context: "Defends digital citizen portals against AI-generated identity fraud.",
          status: "active",
          last_scanned_at: now,
        },
      ],
      signals: [
        {
          id: "sig-001",
          title: "EU and NIST post-quantum migration roadmaps set 2030 deprecation milestones",
          summary:
            "European cybersecurity agencies aligned on phased post-quantum cryptography inventory and migration milestones for public administrations.",
          observed_at: now.slice(0, 10),
          tech_ids: ["tech:quantum-random-number-generators-0942f741-23d3-48ef-b8d0-d7446d9a96d5"],
          sources: [
            {
              url: "https://northport.example",
              title: "Northport City Public Portal",
              reachability: "reachable",
              evidence_seen: true,
              verdict: "supports",
              checked_at: now,
            },
          ],
          grounding: "verified",
          grounding_rationale: "Public-only seed signal complying with sensitivity_policy=public_only.",
          grounding_override: null,
        },
      ],
      implications: [
        {
          id: "imp-001",
          signal_id: "sig-001",
          tech_id: "tech:quantum-random-number-generators-0942f741-23d3-48ef-b8d0-d7446d9a96d5",
          challenge_id: "chg-001",
          direction: "compliance_risk",
          impact_summary:
            "Requires procurement criteria for crypto-agility in multi-year municipal IT contracts starting within 12-24 months.",
          time_horizon: "1-3y",
          confidence: "high",
          status: "accepted",
        },
      ],
    },
    {
      slug: "sample-retail",
      org: {
        id: "org:sample-retail",
        name: "Sample Retail",
        url: "https://sample-retail.example",
        locale: "en",
        sector: "apparel",
        summary:
          "Specialized intelligence platform tracking textile policy, circular material innovation, and supply-chain traceability across the apparel industry.",
        inferred_assumptions: [
          {
            id: "asm-001",
            statement:
              "Defensibility depends on structured textile-policy + material-innovation data assets updated continuously.",
            confidence: "medium",
            status: "unverified",
            evidence_urls: ["https://sample-retail.example"],
          },
        ],
        sensitivity_policy: "internal_allowed",
        updated_at: now,
      },
      challenges: [
        {
          id: "chg-001",
          title: "Data-asset defensibility & commercial adoption around EU textile policy",
          scope: "org-wide",
          description:
            "Turn emerging textile compliance (EU Digital Product Passports) and material innovation signals into a repeatable paid intelligence product.",
          priority: "high",
          status: "hypothesis",
          origin: "outside_in",
          human_override: null,
        },
      ],
      technologies: [
        {
          tech_id: "tech:decentralized-product-passports-for-garment-traceability-27a3d4ec-c42b-47ca-9183-c4d56a121384",
          relevance: "high",
          discovery_hop: "direct",
          org_context: "Core regulatory driver for European apparel brands and suppliers.",
          status: "active",
          last_scanned_at: now,
        },
        {
          tech_id: "tech:synthetic-dna-tagging-for-anti-counterfeiting-1659f3cb-0020-40d9-b24a-900313d39af3",
          relevance: "medium",
          discovery_hop: "adjacent_2hop",
          org_context: "Physical fiber-level verification complementing digital product passports.",
          status: "active",
          last_scanned_at: now,
        },
        {
          tech_id: "tech:graphene-enhanced-textiles-2cabf3b5-e2d6-4ff1-8db2-108e24794507",
          relevance: "watch",
          discovery_hop: "direct",
          org_context: "Next-generation performance fabric innovation to monitor for brand adoption.",
          status: "active",
          last_scanned_at: now,
        },
      ],
      signals: [
        {
          id: "sig-001",
          title: "EU Ecodesign Digital Product Passport rules move into textile delegated acts",
          summary:
            "Apparel brands face mandatory fiber-composition, repairability, and supply-chain data disclosures under EU ESPR timelines.",
          observed_at: now.slice(0, 10),
          tech_ids: [
            "tech:decentralized-product-passports-for-garment-traceability-27a3d4ec-c42b-47ca-9183-c4d56a121384",
          ],
          sources: [
            {
              url: "https://sample-retail.example",
              title: "Sample Retail",
              reachability: "reachable",
              evidence_seen: true,
              verdict: "supports",
              checked_at: now,
            },
          ],
          grounding: "verified",
          grounding_rationale: "Verified starter signal for Sample Retail pilot.",
          grounding_override: null,
        },
      ],
      implications: [
        {
          id: "imp-001",
          signal_id: "sig-001",
          tech_id:
            "tech:decentralized-product-passports-for-garment-traceability-27a3d4ec-c42b-47ca-9183-c4d56a121384",
          challenge_id: "chg-001",
          direction: "opportunity",
          impact_summary:
            "Creates immediate B2B demand from mid-market apparel brands needing structured DPP readiness tracking.",
          time_horizon: "0-12m",
          confidence: "high",
          status: "accepted",
        },
      ],
    },
  ];

  const seededDirs: string[] = [];
  for (const pilot of pilots) {
    const repoDir = resolveOrgRepoDir(homeDir, pilot.slug);
    initOrgRepo(repoDir, pilot.org);
    for (const c of pilot.challenges) {
      writeJsonFile(path.join(repoDir, "challenges", `${c.id}.json`), c);
    }
    for (const t of pilot.technologies) {
      writeJsonFile(path.join(repoDir, "technologies", `${slugify(t.tech_id)}.json`), t);
    }
    for (const s of pilot.signals) {
      writeJsonFile(path.join(repoDir, "signals", `${s.id}.json`), s);
    }
    for (const i of pilot.implications) {
      writeJsonFile(path.join(repoDir, "implications", `${i.id}.json`), i);
    }
    commitRepoChanges(repoDir, `seed: initialize ${pilot.org.name} pilot ontology`, {
      Actor: "seed-pilots",
    });

    // Stage a sample pending proposal on Envisioning so the web triage UI is immediately testable
    if (pilot.slug === "envisioning") {
      stageProposal(
        repoDir,
        {
          id: "prop-2026-12-18-demo",
          skill: "discover-signals@v0.3",
          model: "claude:sonnet",
          origin: "recurring_scan",
          created_at: now,
          rationale:
            "New organizational AI co-governance frameworks directly inform how Envisioning structures human-in-the-loop proposal triage.",
          status: "pending",
          items: [
            {
              item_id: "item-1",
              op: "add",
              entity_type: "technology",
              path: `technologies/${slugify("tech:organizational-ai-co-governance-systems-10798559-42d6-4663-a3f3-ebab6a457010")}.json`,
              depends_on: [],
              triage: { status: "pending" },
              value: {
                tech_id:
                  "tech:organizational-ai-co-governance-systems-10798559-42d6-4663-a3f3-ebab6a457010",
                relevance: "high",
                discovery_hop: "adjacent_2hop",
                org_context:
                  "Directly relevant to Signals' human-override and proposal-triage governance model.",
                status: "proposed",
                last_scanned_at: now,
              },
            },
            {
              item_id: "item-2",
              op: "add",
              entity_type: "signal",
              path: "signals/sig-003.json",
              depends_on: ["item-1"],
              triage: { status: "pending" },
              value: {
                id: "sig-003",
                title: "Enterprise AI governance shifts toward auditable Git-style approval trails",
                summary:
                  "Regulated enterprises increasingly require versioned human sign-off on AI-generated strategic recommendations.",
                observed_at: now.slice(0, 10),
                tech_ids: [
                  "tech:organizational-ai-co-governance-systems-10798559-42d6-4663-a3f3-ebab6a457010",
                ],
                sources: [
                  {
                    url: "https://envisioning.com/signals",
                    title: "Signals AI Governance Context",
                    reachability: "reachable",
                    evidence_seen: true,
                    verdict: "supports",
                    checked_at: now,
                  },
                ],
                grounding: "verified",
                grounding_rationale: "Backed by reachable supporting source.",
                grounding_override: null,
              },
            },
            {
              item_id: "item-3",
              op: "add",
              entity_type: "implication",
              path: "implications/imp-003.json",
              depends_on: ["item-1", "item-2"],
              triage: { status: "pending" },
              value: {
                id: "imp-003",
                signal_id: "sig-003",
                tech_id:
                  "tech:organizational-ai-co-governance-systems-10798559-42d6-4663-a3f3-ebab6a457010",
                challenge_id: "chg-001",
                direction: "opportunity",
                impact_summary:
                  "Git-backed proposals + sticky overrides become a concrete enterprise selling point over ephemeral chat tools.",
                time_horizon: "0-12m",
                confidence: "high",
                status: "proposed",
              },
            },
          ],
        },
        registry,
      );
    }

    seededDirs.push(repoDir);
  }
  return seededDirs;
}

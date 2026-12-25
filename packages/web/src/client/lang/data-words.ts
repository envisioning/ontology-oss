/**
 * Words that come from the data and not from the code: statuses, directions, types, topics. A view passes them
 * through `t()` like any other text. Nothing imports this list: `scripts/check-ui.mjs` reads it, so each word
 * has a line in every language. A type or link that only one organization has stays as that organization wrote it.
 * @words
 */
export const DATA_WORDS = [
  // Priority, relevance, confidence
  "High", "Medium", "Low", "Watch",
  // Status
  "Proposed", "Accepted", "Dismissed", "Retired", "Expected", "Happened", "Cancelled", "Archived", "Draft", "Approved", "Sent",
  "Viewed", "Active",
  // Direction and category
  "Opportunity", "Threat", "Compliance risk", "Operational shift", "Horizon", "Blind spot",
  // Topic
  "Legislation", "Competition", "Tech", "Events", "Association moments", "Culture",
  // What a source says about the claim
  "Supports this", "Contradicts this", "Unrelated this", "Unreachable this",
  // Where a number comes from
  "Public", "Manual", "Company register", "Company claim", "Human",
  // What an item is
  "Challenge", "Goal", "Question", "Strategic question", "KPI", "Technology", "Emerging tech", "Signal", "Upcoming", "Theme",
  "Implication", "Watchlist", "Brief", "Layer", "View", "Organization", "Word", "Link type", "Node", "Items",
  "Past / dormant client", "Area", "Person", "People", "Agent", "AI agent", "Segment", "Customer segment", "Occasion",
  "Client organization", "Client engagement", "Process step", "Core process", "Support process", "Offering",
  "Customer offering", "Capability", "Process", "Resource", "Customer", "Channel", "Player", "Context",
  "Market context", "Policy context", "Service", "Product", "Platform", "Industrial product", "Partner", "Supplier",
  "Competitor", "Regulator", "Regulation", "Market", "Policy", "Asset", "System", "Tool", "Software", "Data",
  "Business unit", "Startup", "Strategic option", "Generation", "Flexibility", "Trading", "Retail", "Industrial",
  "Strategy", "Forecast supplier", "VPP and flexibility supplier",
  // Payments
  "Core infrastructure", "Api infrastructure", "Financial asset", "Identity asset", "Registry", "Payment rail",
  "Data rail", "Settlement rail", "Core settlement", "Security", "Data governance", "Settlement", "International",
  "Governance", "Operations", "Compliance", "Treasury", "R and d", "Institutional", "Public sector", "Digital",
  "Merchant", "Embedded", "B2b", "Ecosystem player", "Commercial",
  // A record in Starlings
  "Licence", "Expired",
];

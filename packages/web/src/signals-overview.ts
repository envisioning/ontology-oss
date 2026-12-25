import fs from "node:fs";
import path from "node:path";
import {
  isCollected,
  loadOrgRepo,
  loadWatchlists,
  resolveOrgsDir,
  type WeeklyReport,
} from "@signals-ontology/core";

export interface TopicSourceSummary {
  name: string;
  type: string;
  url?: string;
  ok: boolean | null;
  error?: string;
  found?: number;
  fresh?: number;
}

export interface TopicSummary {
  id: string;
  title: string;
  mandate: string;
  use: "publish" | "internal";
  pocket: string;
  target_node_ids: string[];
  sources: TopicSourceSummary[];
  sources_ok: number;
  sources_failed: number;
}

export interface InstallationScanSummary {
  slug: string;
  name: string;
  topics: TopicSummary[];
  signals_count: number;
  waiting_count: number;
  sources_ok: number;
  sources_failed: number;
}

export interface CrossInstallationSignal {
  id: string;
  org: string;
  org_name: string;
  topic_id?: string;
  status: "published" | "waiting";
  date: string;
  title: string;
  summary: string;
  url: string;
  source_host?: string;
  quote?: string;
  checked_at?: string;
  photo_url?: string;
  verification_status?: string;
  model?: string;
  target_node_ids?: string[];
  tech_ids?: string[];
  pocket?: string;
  proposal_id?: string;
  item_id?: string;
}

export interface LastRunDropped {
  org: string;
  title: string;
  reason: string;
}

export interface SignalsOverviewPayload {
  generated_at: string;
  home_dir: string;
  installations: InstallationScanSummary[];
  signals: CrossInstallationSignal[];
  telemetry: WeeklyReport | null;
  last_run_dropped: LastRunDropped[];
}

function readLatestWeeklyReport(homeDir: string): WeeklyReport | null {
  const candidates = [
    path.join(homeDir, "weekly-report.json"),
    path.join(homeDir, "reports", "weekly-report.json"),
  ];
  for (const file of candidates) {
    if (!fs.existsSync(file)) continue;
    try {
      return JSON.parse(fs.readFileSync(file, "utf8")) as WeeklyReport;
    } catch {
      // ignore malformed report
    }
  }
  return null;
}

type RawSourceHealth = {
  name: string;
  ok: boolean;
  error?: string;
  found?: number;
  fresh?: number;
};

function readSourceHealthMap(
  repoDir: string,
  report: WeeklyReport | null,
  slug: string,
): Map<string, RawSourceHealth> {
  const map = new Map<string, RawSourceHealth>();
  const mapRow = report?.maps.find((m) => m.org === slug);
  const rawSources = (mapRow?.sources ?? []) as Array<{
    name?: string;
    found?: number;
    fresh?: number;
    ok?: boolean;
    error?: string;
  }>;
  if (rawSources.length > 0) {
    for (const s of rawSources) {
      if (!s.name) continue;
      map.set(s.name, {
        name: s.name,
        ok: s.ok !== undefined ? Boolean(s.ok) : !s.error,
        error: s.error,
        found: s.found,
        fresh: s.fresh,
      });
    }
    return map;
  }
  const file = path.join(repoDir, "collected.json");
  if (!fs.existsSync(file)) return map;
  try {
    const raw = JSON.parse(fs.readFileSync(file, "utf8")) as {
      sources?: Array<{ name?: string; ok?: boolean; error?: string }>;
    };
    for (const s of raw.sources ?? []) {
      if (!s.name) continue;
      map.set(s.name, { name: s.name, ok: Boolean(s.ok), error: s.error });
    }
  } catch {
    // ignore
  }
  return map;
}

function matchTopicId(
  topics: TopicSummary[],
  pocket?: string,
  targetNodes?: string[],
): string | undefined {
  if (topics.length === 0) return undefined;
  if (targetNodes && targetNodes.length > 0) {
    const set = new Set(targetNodes);
    const byNode = topics.find((t) => t.target_node_ids.some((n) => set.has(n)));
    if (byNode) return byNode.id;
  }
  if (pocket) {
    const byPocket = topics.find((t) => t.pocket === pocket);
    if (byPocket) return byPocket.id;
  }
  return undefined;
}

function hostOf(url: string): string | undefined {
  try {
    return new URL(url).hostname.replace(/^www\./, "");
  } catch {
    return undefined;
  }
}

export function buildSignalsOverview(homeDir: string): SignalsOverviewPayload {
  const orgsDir = resolveOrgsDir(homeDir);
  const telemetry = readLatestWeeklyReport(homeDir);
  const installations: InstallationScanSummary[] = [];
  const signals: CrossInstallationSignal[] = [];
  const last_run_dropped: LastRunDropped[] = [];

  if (telemetry) {
    for (const m of telemetry.maps) {
      for (const d of m.dropped ?? []) {
        last_run_dropped.push({ org: m.org, title: d.title, reason: d.reason });
      }
    }
  }

  if (fs.existsSync(orgsDir)) {
    const dirs = fs
      .readdirSync(orgsDir)
      .filter(
        (name) => name.startsWith("org-") && fs.statSync(path.join(orgsDir, name)).isDirectory(),
      )
      .sort();

    for (const dirName of dirs) {
      const slug = dirName.replace(/^org-/, "");
      const repoDir = path.join(orgsDir, dirName);
      const snap = loadOrgRepo(repoDir);
      const orgName = snap.org?.name ?? slug;
      const healthMap = readSourceHealthMap(repoDir, telemetry, slug);

      const topics: TopicSummary[] = loadWatchlists(repoDir).map((w) => {
        const srcs: TopicSourceSummary[] = w.sources.map((src) => {
          const h = healthMap.get(src.name);
          const url = "url" in src && typeof src.url === "string" ? src.url : undefined;
          return {
            name: src.name,
            type: src.type,
            url,
            ok: h ? h.ok : null,
            error: h?.error,
            found: h?.found,
            fresh: h?.fresh,
          };
        });
        const ok = srcs.filter((s) => s.ok === true).length;
        const failed = srcs.filter((s) => s.ok === false).length;
        return {
          id: w.id,
          title: w.title,
          mandate: w.mandate,
          use: (w as { use?: "publish" | "internal" }).use ?? "internal",
          pocket: w.pocket,
          target_node_ids: w.target_node_ids ?? [],
          sources: srcs,
          sources_ok: ok,
          sources_failed: failed,
        };
      });

      let waitingCount = 0;
      for (const p of snap.proposals.filter(isCollected)) {
        const open = p.items.filter((i) => i.triage.status === "pending");
        const meanings = open.filter((i) => i.entity_type === "implication");
        for (const item of open.filter((i) => i.entity_type === "signal")) {
          waitingCount += 1;
          const v = item.value as Record<string, unknown>;
          const meaning = meanings.find((m) => m.value.signal_id === v.id);
          const sources = v.sources as
            | Array<{ url: string; quote?: string; checked_at?: string }>
            | undefined;
          const firstSrc = sources?.[0];
          const photo = v.photo as { url?: string } | undefined;
          const pocket = typeof v.pocket === "string" ? v.pocket : undefined;
          const targetNodes = Array.isArray(v.target_node_ids)
            ? (v.target_node_ids as string[])
            : undefined;
          const techIds = Array.isArray(v.tech_ids) ? (v.tech_ids as string[]) : undefined;
          signals.push({
            id: String(v.id ?? item.item_id),
            org: slug,
            org_name: orgName,
            topic_id: matchTopicId(topics, pocket, targetNodes),
            status: "waiting",
            date: String(v.observed_at ?? p.created_at).slice(0, 10),
            title: String(v.title ?? "Untitled signal"),
            summary: String(meaning?.value.impact_summary ?? v.summary ?? ""),
            url: firstSrc?.url ?? "",
            source_host: firstSrc?.url ? hostOf(firstSrc.url) : undefined,
            quote: firstSrc?.quote,
            checked_at: firstSrc?.checked_at?.slice(0, 10),
            photo_url: photo?.url,
            verification_status:
              typeof v.verification_status === "string" ? v.verification_status : undefined,
            model: typeof (p as { model?: string }).model === "string" ? (p as { model?: string }).model : telemetry?.model,
            target_node_ids: targetNodes,
            tech_ids: techIds,
            pocket,
            proposal_id: p.id,
            item_id: item.item_id,
          });
        }
      }

      for (const s of snap.signals) {
        const firstSrc = s.sources?.[0];
        const photo = (s as { photo?: { url?: string } }).photo;
        signals.push({
          id: s.id,
          org: slug,
          org_name: orgName,
          topic_id: matchTopicId(topics, s.pocket, s.target_node_ids),
          status: "published",
          date: String(s.observed_at).slice(0, 10),
          title: s.title,
          summary: s.summary,
          url: firstSrc?.url ?? "",
          source_host: firstSrc?.url ? hostOf(firstSrc.url) : undefined,
          quote: firstSrc?.excerpt,
          checked_at: firstSrc?.checked_at?.slice(0, 10),
          photo_url: photo?.url,
          verification_status:
            firstSrc?.verdict === "supports" ? "verified" : firstSrc?.verdict,
          target_node_ids: s.target_node_ids,
          tech_ids: s.tech_ids,
          pocket: s.pocket,
        });
      }

      const sourcesOk =
        topics.reduce((n, t) => n + t.sources_ok, 0) ||
        [...healthMap.values()].filter((h) => h.ok).length;
      const sourcesFailed =
        topics.reduce((n, t) => n + t.sources_failed, 0) ||
        [...healthMap.values()].filter((h) => !h.ok).length;

      installations.push({
        slug,
        name: orgName,
        topics,
        signals_count: snap.signals.length,
        waiting_count: waitingCount,
        sources_ok: sourcesOk,
        sources_failed: sourcesFailed,
      });
    }
  }

  signals.sort((a, b) => b.date.localeCompare(a.date));

  return {
    generated_at: new Date().toISOString(),
    home_dir: homeDir,
    installations,
    signals,
    telemetry,
    last_run_dropped,
  };
}

export function renderSignalsPage(): string {
  return `<!doctype html>
<html lang="en">
<head>
  <meta charset="utf-8" />
  <meta name="viewport" content="width=device-width,initial-scale=1" />
  <title>Signals</title>
  <style>
    :root {
      color-scheme: dark;
      --bg: #09090b;
      --card: #111114;
      --border: rgb(255 255 255 / 0.1);
      --text: #f4f4f6;
      --muted: #9a9da8;
      --accent: #d6f249;
      --ok: #51fb9e;
      --warn: #eeb400;
      --pub: #4390ff;
      --bad: #ff772f;
    }
    * { box-sizing: border-box; }
    body { margin: 0; font: 14px/1.5 -apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif; background: var(--bg); color: var(--text); }
    :focus-visible { outline: 2px solid var(--accent); outline-offset: 2px; }
    header { display: flex; justify-content: space-between; align-items: center; padding: 14px 24px; border-bottom: 1px solid var(--border); gap: 16px; }
    .crumbs { display: flex; align-items: center; gap: 8px; font-size: 14px; min-width: 0; }
    .crumbs button { background: none; border: 0; color: var(--muted); padding: 0; font: inherit; cursor: pointer; }
    .crumbs button:hover { color: var(--accent); }
    .crumbs .sep { color: rgb(255 255 255 / 0.25); }
    .crumbs .cur { color: #fff; font-weight: 600; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
    .top-link { color: var(--accent); text-decoration: none; font-size: 13px; white-space: nowrap; }
    main { max-width: 1040px; margin: 0 auto; padding: 20px 24px 64px; display: grid; gap: 18px; }
    .kpis { display: grid; grid-template-columns: repeat(auto-fit, minmax(170px, 1fr)); gap: 12px; }
    .kpi { background: var(--card); border: 1px solid var(--border); border-radius: 10px; padding: 12px 14px; }
    .kpi .label { font-size: 11px; text-transform: uppercase; letter-spacing: .05em; color: var(--muted); }
    .kpi .val { font-size: 18px; font-weight: 600; margin-top: 2px; color: #fff; font-variant-numeric: tabular-nums; }
    .kpi .sub { font-size: 12px; color: var(--muted); margin-top: 2px; }
    .card { background: var(--card); border: 1px solid var(--border); border-radius: 10px; overflow: hidden; }
    .card-head { display: flex; justify-content: space-between; align-items: center; padding: 12px 16px; border-bottom: 1px solid var(--border); }
    .card-head h2 { margin: 0; font-size: 14px; font-weight: 600; color: #fff; }
    .row-head { display: grid; grid-template-columns: minmax(180px, 1fr) 64px 68px 76px 96px 56px; gap: 10px; padding: 8px 16px; font-size: 11px; text-transform: uppercase; letter-spacing: .05em; color: var(--muted); border-bottom: 1px solid var(--border); }
    .row { display: grid; grid-template-columns: minmax(180px, 1fr) 64px 68px 76px 96px 56px; gap: 10px; align-items: center; padding: 11px 16px; border-bottom: 1px solid var(--border); cursor: pointer; }
    .row:last-child { border-bottom: 0; }
    .row:hover { background: rgb(255 255 255 / 0.03); }
    .row-title { font-weight: 500; color: #fff; line-height: 1.35; }
    .row-sub { display: block; font-size: 12px; color: var(--muted); margin-top: 2px; font-weight: 400; }
    .num { text-align: right; font-variant-numeric: tabular-nums; white-space: nowrap; font-size: 13px; }
    .num.zero { color: var(--muted); }
    .num.warn { color: var(--warn); font-weight: 600; }
    .num.ok { color: var(--ok); }
    .num.bad { color: var(--bad); }
    .map-link { text-align: right; font-size: 12px; color: var(--muted); text-decoration: none; white-space: nowrap; }
    .map-link:hover { color: var(--accent); }
    .topic-row { display: grid; grid-template-columns: minmax(220px, 1fr) 84px 84px 110px; gap: 12px; align-items: center; padding: 14px 16px; border-bottom: 1px solid var(--border); cursor: pointer; }
    .topic-row:last-child { border-bottom: 0; }
    .topic-row:hover { background: rgb(255 255 255 / 0.03); }
    .topic-mandate { font-size: 12px; color: var(--muted); margin-top: 3px; display: -webkit-box; -webkit-line-clamp: 2; -webkit-box-orient: vertical; overflow: hidden; }
    .tag-pub { font-size: 11px; color: var(--pub); border: 1px solid var(--pub); border-radius: 4px; padding: 0 5px; margin-left: 8px; font-weight: 500; }
    .mandate-box { padding: 14px 16px; color: var(--text); font-size: 13px; line-height: 1.55; }
    .sig { padding: 14px 16px; border-bottom: 1px solid var(--border); display: flex; gap: 14px; align-items: flex-start; }
    .sig:last-child { border-bottom: 0; }
    .sig-thumb { width: 64px; height: 48px; flex-shrink: 0; border-radius: 6px; object-fit: cover; background: rgb(255 255 255 / 0.06); }
    .sig-body { flex: 1; min-width: 0; }
    .sig-head { display: flex; justify-content: space-between; gap: 12px; align-items: baseline; }
    .sig-title { font-weight: 500; color: #fff; text-decoration: none; }
    .sig-title:hover { color: var(--accent); }
    .sig-date { font-size: 12px; color: var(--muted); white-space: nowrap; font-variant-numeric: tabular-nums; }
    .sig-meta { display: flex; flex-wrap: wrap; gap: 6px 10px; margin-top: 4px; font-size: 12px; color: var(--muted); align-items: center; }
    .sig-tag { font-size: 11px; color: var(--text); border: 1px solid var(--border); border-radius: 4px; padding: 0 6px; }
    .sig-tag.ok { border-color: var(--ok); color: var(--ok); }
    .sig-sum { margin: 6px 0 0; color: var(--text); font-size: 13px; }
    .sig-quote { margin: 8px 0 0; padding: 4px 0 4px 10px; border-left: 2px solid rgb(255 255 255 / 0.2); font-size: 12px; color: var(--muted); font-style: italic; }
    .actions { display: flex; gap: 6px; margin-top: 8px; }
    button.btn { background: var(--bg); color: var(--text); border: 1px solid var(--border); border-radius: 6px; padding: 5px 10px; font-size: 12px; cursor: pointer; min-height: 30px; }
    button.btn.accept { border-color: var(--ok); color: var(--ok); }
    button.btn.dismiss { border-color: var(--bad); color: var(--bad); }
    .empty { padding: 16px; color: var(--muted); font-size: 13px; }
    details.fold > summary { padding: 12px 16px; cursor: pointer; font-weight: 600; font-size: 13px; color: #fff; list-style: none; display: flex; justify-content: space-between; }
    details.fold > summary::-webkit-details-marker { display: none; }
    .src-row { display: flex; justify-content: space-between; gap: 12px; padding: 8px 16px; border-top: 1px solid var(--border); font-size: 13px; }
    .src-row a { color: var(--text); text-decoration: none; }
    .src-row a:hover { color: var(--accent); }
    .alert { background: rgb(238 180 0 / 0.08); border: 1px solid rgb(238 180 0 / 0.35); border-radius: 10px; padding: 10px 14px; font-size: 13px; display: flex; justify-content: space-between; align-items: center; gap: 12px; }
  </style>
</head>
<body>
  <header>
    <nav class="crumbs" id="crumbs"></nav>
    <a class="top-link" id="header-right" href="/">← Map App</a>
  </header>
  <main id="app">Loading…</main>
  <script>
    let DATA = null;
    let STATE = { org: null, topic: null };
    const esc = (s) => String(s ?? "").replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" }[c]));

    function nav(org, topic) {
      STATE = { org: org || null, topic: topic || null };
      const nextUrl = org
        ? (topic
            ? "/signals/" + encodeURIComponent(org) + "/" + encodeURIComponent(topic)
            : "/signals/" + encodeURIComponent(org))
        : "/signals";
      if (location.pathname !== nextUrl) {
        history.pushState(null, "", nextUrl);
      }
      render();
    }

    function parsePath() {
      const parts = location.pathname.replace(/^\/signals\/?/, "").split("/").filter(Boolean);
      return {
        org: parts[0] ? decodeURIComponent(parts[0]) : null,
        topic: parts[1] ? decodeURIComponent(parts[1]) : null,
      };
    }

    async function triage(org, proposalId, itemId, action) {
      const res = await fetch("/api/orgs/" + encodeURIComponent(org) + "/triage", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ proposalId, itemId, action }),
      });
      if (res.ok) await load();
    }

    function sigCard(s) {
      const thumb = s.photo_url
        ? '<img class="sig-thumb" src="' + esc(s.photo_url) + '" alt="" loading="lazy" onerror="this.remove()" />'
        : '';
      const metaParts = [
        s.source_host ? '<span>' + esc(s.source_host) + '</span>' : '',
        s.checked_at ? '<span>Checked ' + esc(s.checked_at) + '</span>' : '',
        s.model ? '<span>' + esc(s.model) + '</span>' : '',
        s.verification_status === "verified" ? '<span class="sig-tag ok">verified</span>' : '',
        ...(s.target_node_ids || []).slice(0, 3).map((n) => '<span class="sig-tag">' + esc(n) + '</span>'),
      ].filter(Boolean).join("");
      const quote = s.quote ? '<blockquote class="sig-quote">“' + esc(s.quote) + '”</blockquote>' : '';
      return '<div class="sig">' + thumb + '<div class="sig-body"><div class="sig-head">' +
        (s.url ? '<a class="sig-title" target="_blank" rel="noreferrer" href="' + esc(s.url) + '">' + esc(s.title) + '</a>' : '<span class="sig-title">' + esc(s.title) + '</span>') +
        '<span class="sig-date">' + esc(s.date) + '</span></div>' +
        (metaParts ? '<div class="sig-meta">' + metaParts + '</div>' : '') +
        '<p class="sig-sum">' + esc(s.summary) + '</p>' +
        quote +
        (s.status === "waiting" && s.proposal_id && s.item_id
          ? '<div class="actions"><button class="btn accept" data-triage="accept" data-org="' + esc(s.org) + '" data-proposal="' + esc(s.proposal_id) + '" data-item="' + esc(s.item_id) + '">Accept</button><button class="btn dismiss" data-triage="dismiss" data-org="' + esc(s.org) + '" data-proposal="' + esc(s.proposal_id) + '" data-item="' + esc(s.item_id) + '">Dismiss</button></div>'
          : '') +
      '</div></div>';
    }

    function renderCrumbs(inst, topic) {
      const el = document.getElementById("crumbs");
      const right = document.getElementById("header-right");
      if (!inst) {
        document.title = "Signals — Envisioning";
        el.innerHTML = '<span class="cur">Signals</span>';
        right.href = "/";
        right.textContent = "← Map App";
        return;
      }
      right.href = "/" + encodeURIComponent(inst.slug);
      right.textContent = "Open " + inst.name + " map →";
      if (!topic) {
        document.title = inst.name + " — Signals";
        el.innerHTML = '<button data-nav-org="">Signals</button><span class="sep">/</span><span class="cur">' + esc(inst.name) + '</span>';
      } else {
        document.title = topic.title + " · " + inst.name + " — Signals";
        el.innerHTML = '<button data-nav-org="">Signals</button><span class="sep">/</span><button data-nav-org="' + esc(inst.slug) + '">' + esc(inst.name) + '</button><span class="sep">/</span><span class="cur">' + esc(topic.title) + '</span>';
      }
    }

    function renderRoot() {
      const t = DATA.telemetry;
      const totalWaiting = DATA.installations.reduce((n, i) => n + i.waiting_count, 0);
      const totalFail = DATA.installations.reduce((n, i) => n + i.sources_failed, 0);
      const totalOk = DATA.installations.reduce((n, i) => n + i.sources_ok, 0);
      const totalPub = DATA.installations.reduce((n, i) => n + i.signals_count, 0);

      const kpis = '<div class="kpis">' + [
        ["Last Run Cost", t ? (t.provider_tier === "cli" ? "$0.0000 (sub)" : "$" + Number(t.estimated_cost_usd ?? 0).toFixed(4)) : "$0.0000", t ? (Number(t.tokens || 0).toLocaleString() + " tok · " + t.model) : "No weekly-report.json yet"],
        ["Waiting Triage", String(totalWaiting), totalPub + " published across " + DATA.installations.length + " maps"],
        ["Sources", (totalOk + totalFail) ? (totalOk + "/" + (totalOk + totalFail) + " ok") : "—", totalFail ? (totalFail + " failing") : "All healthy"],
      ].map(([l, v, s]) => '<div class="kpi"><div class="label">' + esc(l) + '</div><div class="val">' + esc(v) + '</div><div class="sub">' + esc(s) + '</div></div>').join("") + '</div>';

      const attention = (totalWaiting > 0 || totalFail > 0)
        ? '<div class="alert"><span><strong>Needs attention:</strong> ' + totalWaiting + ' waiting review · ' + totalFail + ' failing sources</span></div>'
        : '';

      const rows = DATA.installations.map((i) => {
        const totalSrc = i.sources_ok + i.sources_failed;
        const srcTxt = totalSrc ? (i.sources_failed ? i.sources_ok + "/" + totalSrc + " (" + i.sources_failed + " fail)" : i.sources_ok + "/" + totalSrc + " ok") : "—";
        const srcCls = !totalSrc ? "zero" : (i.sources_failed ? "bad" : "ok");
        return '<div class="row" data-nav-org="' + esc(i.slug) + '">' +
          '<div class="row-title">' + esc(i.name) + '<span class="row-sub">' + esc(i.slug) + '</span></div>' +
          '<div class="num ' + (i.topics.length ? '' : 'zero') + '">' + i.topics.length + '</div>' +
          '<div class="num ' + (i.waiting_count ? 'warn' : 'zero') + '">' + i.waiting_count + '</div>' +
          '<div class="num ' + (i.signals_count ? '' : 'zero') + '">' + i.signals_count + '</div>' +
          '<div class="num ' + srcCls + '">' + esc(srcTxt) + '</div>' +
          '<a class="map-link" href="/' + esc(i.slug) + '">Map →</a>' +
        '</div>';
      }).join("");

      document.getElementById("app").innerHTML = kpis + attention +
        '<div class="card"><div class="card-head"><h2>Installations</h2><span class="row-sub">Click a row to inspect its topics</span></div>' +
        '<div class="row-head"><div>Installation</div><div class="num">Topics</div><div class="num">Waiting</div><div class="num">Published</div><div class="num">Sources</div><div></div></div>' +
        rows + '</div>';
    }

    function renderInstallation(inst) {
      const orgSigs = DATA.signals.filter((s) => s.org === inst.slug);
      const topicRows = inst.topics.map((tp) => {
        const sigs = orgSigs.filter((s) => s.topic_id === tp.id);
        const w = sigs.filter((s) => s.status === "waiting").length;
        const p = sigs.filter((s) => s.status === "published").length;
        const totalSrc = tp.sources.length;
        const srcTxt = tp.sources_failed ? (tp.sources_ok + "/" + totalSrc + " (" + tp.sources_failed + " fail)") : (totalSrc + " sources");
        const srcCls = tp.sources_failed ? "bad" : (tp.sources_ok ? "ok" : "zero");
        return '<div class="topic-row" data-nav-org="' + esc(inst.slug) + '" data-nav-topic="' + esc(tp.id) + '">' +
          '<div><div class="row-title">' + esc(tp.title) + (tp.use === "publish" ? '<span class="tag-pub">publish</span>' : '') + '</div>' +
          '<div class="topic-mandate">' + esc(tp.mandate) + '</div></div>' +
          '<div class="num ' + (w ? 'warn' : 'zero') + '">' + w + ' waiting</div>' +
          '<div class="num ' + (p ? '' : 'zero') + '">' + p + ' pub</div>' +
          '<div class="num ' + srcCls + '">' + esc(srcTxt) + '</div>' +
        '</div>';
      }).join("");

      const unassigned = orgSigs.filter((s) => !s.topic_id);
      const unassignedBlock = unassigned.length
        ? '<div class="topic-row" data-nav-org="' + esc(inst.slug) + '" data-nav-topic="_other"><div><div class="row-title">Other signals</div><div class="topic-mandate">Signals not matched to a specific watchlist topic</div></div>' +
          '<div class="num ' + (unassigned.filter((s) => s.status === "waiting").length ? 'warn' : 'zero') + '">' + unassigned.filter((s) => s.status === "waiting").length + ' waiting</div>' +
          '<div class="num">' + unassigned.filter((s) => s.status === "published").length + ' pub</div><div class="num zero">—</div></div>'
        : '';

      document.getElementById("app").innerHTML =
        '<div class="card"><div class="card-head"><h2>Topics (' + inst.topics.length + ')</h2><span class="row-sub">Click a topic to open its signals &amp; sources</span></div>' +
        (topicRows || '<div class="empty">No watchlists configured for this installation.</div>') + unassignedBlock + '</div>';
    }

    function renderTopic(inst, topic) {
      const orgSigs = DATA.signals.filter((s) => s.org === inst.slug);
      const sigs = topic.id === "_other"
        ? orgSigs.filter((s) => !s.topic_id)
        : orgSigs.filter((s) => s.topic_id === topic.id);
      const waiting = sigs.filter((s) => s.status === "waiting");
      const published = sigs.filter((s) => s.status === "published");
      const dropped = DATA.last_run_dropped.filter((d) => d.org === inst.slug);

      const mandateHtml = topic.mandate
        ? '<div class="card"><div class="card-head"><h2>Scope &amp; Mandate' + (topic.use === "publish" ? '<span class="tag-pub">publish</span>' : '') + '</h2></div><div class="mandate-box">' + esc(topic.mandate) + '</div></div>'
        : '';

      const waitingHtml = '<div class="card"><div class="card-head"><h2>Waiting Review (' + waiting.length + ')</h2></div>' +
        (waiting.length ? waiting.map(sigCard).join("") : '<div class="empty">Nothing waiting review in this topic.</div>') + '</div>';

      const pubHtml = '<div class="card"><div class="card-head"><h2>Published Signals (' + published.length + ')</h2></div>' +
        (published.length ? published.slice(0, 40).map(sigCard).join("") : '<div class="empty">No published signals in this topic yet.</div>') + '</div>';

      const sourcesHtml = topic.sources && topic.sources.length
        ? '<div class="card"><details class="fold"' + (topic.sources_failed ? ' open' : '') + '><summary><span>Sources (' + topic.sources.length + ')</span><span class="num ' + (topic.sources_failed ? 'bad' : 'ok') + '">' + (topic.sources_failed ? topic.sources_failed + ' failing' : 'Healthy') + '</span></summary>' +
          topic.sources.map((s) =>
            '<div class="src-row"><div>' + (s.url ? '<a target="_blank" rel="noreferrer" href="' + esc(s.url) + '">' + esc(s.name) + '</a>' : esc(s.name)) + '<span class="row-sub">' + esc(s.type) + '</span></div>' +
            '<div class="num ' + (s.ok === false ? 'bad' : s.ok === true ? 'ok' : 'zero') + '">' + (s.ok === false ? esc(s.error || 'fail') : s.ok === true ? ((s.fresh ?? 'ok') + (s.fresh !== undefined ? ' fresh' : '')) : '—') + '</div></div>'
          ).join("") + '</details></div>'
        : '';

      const droppedHtml = dropped.length
        ? '<div class="card"><details class="fold"><summary><span>Dropped in Last Run (' + dropped.length + ')</span><span class="row-sub">Click to inspect</span></summary>' +
          dropped.map((d) => '<div class="sig"><div class="sig-title">' + esc(d.title) + '</div><p class="sig-sum">' + esc(d.reason) + '</p></div>').join("") + '</details></div>'
        : '';

      document.getElementById("app").innerHTML = mandateHtml + waitingHtml + pubHtml + sourcesHtml + droppedHtml;
    }

    function render() {
      const inst = STATE.org ? DATA.installations.find((i) => i.slug === STATE.org) : null;
      const topic = inst && STATE.topic
        ? (STATE.topic === "_other"
            ? { id: "_other", title: "Other signals", mandate: "", use: "internal", sources: [], sources_failed: 0 }
            : inst.topics.find((t) => t.id === STATE.topic))
        : null;
      renderCrumbs(inst, topic);
      if (!inst) return renderRoot();
      if (!topic) return renderInstallation(inst);
      return renderTopic(inst, topic);
    }

    async function load() {
      DATA = await fetch("/api/signals-overview").then((r) => r.json());
      STATE = parsePath();
      render();
    }
    document.addEventListener("click", (e) => {
      if (e.target.closest("a")) return;
      const tBtn = e.target.closest("[data-triage]");
      if (tBtn) {
        triage(tBtn.dataset.org, tBtn.dataset.proposal, tBtn.dataset.item, tBtn.dataset.triage);
        return;
      }
      const navEl = e.target.closest("[data-nav-org]");
      if (navEl) {
        nav(navEl.dataset.navOrg || null, navEl.dataset.navTopic || null);
      }
    });
    window.addEventListener("popstate", () => { STATE = parsePath(); if (DATA) render(); });
    load();
  </script>
</body>
</html>`;
}

"use client";

/**
 * Orbit (RadialAtlas) — shared interactive radial visualization engine powering
 * both /vocab (time rings + lineage tree) and /research/graph (TRL rings +
 * maturity tree & domain staircase).
 */

import { Maximize2, Minimize2, X } from "lucide-react";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { INK, wordIn } from "../client/palette";
import { groundAt, inkAt, paint, useTheme } from "../client/theme";
import {
	angularSpan,
	computeLineage,
	fillFanTargetAngles,
	canvasLabel,
	hexToRgba,
} from "./math";
import { DEPENDENCY, dotGrowth, type RadialAtlasNode, type RadialAtlasProps } from "./types";

type PositionedNode<N extends RadialAtlasNode> = N & {
	x: number;
	yPos: number;
	rad: number;
};

type Camera = {
	k: number;
	tx: number;
	ty: number;
};

const MAX_ZOOM = 5;
/** How fast the camera closes in on its target, per second */
const CAMERA_RATE = 8.5;
/** A finger that rested this long before it left does not throw the disc. */
const FLICK_MS = 90;

/** Corners for the callouts. The bottom ones stay above the legend and the zoom buttons. */
const CORNERS = [
	{ x: -1, y: -1, className: "left-2 top-2 md:left-3 md:top-3" },
	{ x: 1, y: -1, className: "right-2 top-2 md:right-3 md:top-3" },
	{ x: -1, y: 1, className: "left-2 bottom-9 md:left-3 md:bottom-20" },
	{ x: 1, y: 1, className: "right-2 bottom-9 md:right-3 md:bottom-20" },
];

/** Where the link bars start and how long the longest is, as a share of the disc radius. */
const RIM_BARS = { start: 1.025, length: 0.11 };

function prefersReducedMotion(): boolean {
	return (
		typeof window !== "undefined" &&
		window.matchMedia("(prefers-reduced-motion: reduce)").matches
	);
}

/** A colour of the palette on the canvas, which cannot read a variable */
const tint = (color: string, alpha: number) => (color === INK ? inkAt(alpha) : hexToRgba(paint(color), alpha));

function defaultNodeColor(node: RadialAtlasNode, alpha: number): string {
	if (node.color) return tint(node.color, alpha);
	return inkAt(alpha * 0.75);
}

/** English is the default: only the values go in. */
const fill = (text: string, vars: Record<string, string | number> = {}) =>
	text.replace(/\{(\w+)\}/g, (all, k: string) => String(vars[k] ?? all));

export function RadialAtlas<N extends RadialAtlasNode>({
	nodes,
	rings,
	extraEdges,
	title,
	subtitle,
	searchPlaceholder,
	translate = fill,
	canvasAriaLabel,
	branches = [],
	branchesTabLabel = "Branches",
	branchesMode = "pills",
	groups = [],
	groupsTabLabel = "Groups",
	groupsMode = "pills",
	restingEdgeAlpha = 0.14,
	convergenceLensId,
	defaultPillTab,
	compassMode = "branches",
	overviewLabels = "nodes",
	subgroups = [],
	zoomOnGroupSelect = false,
	groupLinks = false,
	callouts,
	maxGroupPills = 18,
	lenses = [],
	secondaryFilter,
	getNodeColor,
	initialSlug,
	initialGroup,
	initialQueryParam,
	onPinnedChange,
	onGroupChange,
	controlledPinnedSlug,
	litSlugs,
	litFrom,
	controlledGroup,
	fullViewport = false,
	hideSidebar = false,
	paused = false,
	shortcuts = true,
	topBar = true,
	renderSidebar,
}: RadialAtlasProps<N>) {
	const rootRef = useRef<HTMLDivElement | null>(null);
	const canvasRef = useRef<HTMLCanvasElement | null>(null);
	const stageRef = useRef<HTMLDivElement | null>(null);
	const searchInputRef = useRef<HTMLInputElement | null>(null);
	const positionedRef = useRef<PositionedNode<N>[]>([]);
	const geomRef = useRef({ w: 960, h: 620, cx: 480, cy: 310, maxR: 280 });
	const camRef = useRef<Camera>({ k: 1, tx: 0, ty: 0 });
	const camTargetRef = useRef<Camera>({ k: 1, tx: 0, ty: 0 });
	// Cluster lanes of the picked industry (angle span per cluster), set by
	// fitGroupCamera and drawn as dividers and rim names.
	const lanesRef = useRef<
		{ code: string; label: string; color?: string; start: number; end: number }[]
	>([]);
	const dragRef = useRef({
		active: false,
		moved: false,
		sx: 0,
		sy: 0,
		stx: 0,
		sty: 0,
	});

	const nodeVisRef = useRef<Float32Array>(
		new Float32Array(nodes.length).fill(1),
	);
	const nodeTargetRef = useRef<Float32Array>(
		new Float32Array(nodes.length).fill(1),
	);
	const nodeAngleRef = useRef<Float32Array>(
		Float32Array.from(nodes, (n) => n.a),
	);
	const nodeTargetAngleRef = useRef<Float32Array>(
		Float32Array.from(nodes, (n) => n.a),
	);
	const nodeRadiusRef = useRef<Float32Array>(
		Float32Array.from(nodes, (n) => n.r),
	);
	const nodeTargetRadiusRef = useRef<Float32Array>(
		Float32Array.from(nodes, (n) => n.r),
	);
	const wedgeMixRef = useRef<number>(0);
	const wedgeTargetRef = useRef<number>(0);
	const rafRef = useRef<number | null>(null);
	const lastTsRef = useRef<number>(0);
	const drawRef = useRef<() => void>(() => {});
	const didInitialCameraRef = useRef(false);
	const labelHitboxesRef = useRef<
		Array<{ x: number; y: number; w: number; h: number; nodeIndex: number }>
	>([]);
	const compassHitboxesRef = useRef<
		Array<
			| {
					x: number;
					y: number;
					w: number;
					h: number;
					kind: "group";
					code: string;
			  }
			| {
					x: number;
					y: number;
					w: number;
					h: number;
					kind: "branch";
					nodeIndex: number;
			  }
			| {
					x: number;
					y: number;
					w: number;
					h: number;
					kind: "subgroup";
					code: string;
			  }
			| {
					x: number;
					y: number;
					w: number;
					h: number;
					kind: "lane";
					code: string;
			  }
		>
	>([]);
	const [pointerClickable, setPointerClickable] = useState(false);

	const nodeBySlug = useMemo(
		() => new Map(nodes.map((n) => [n.s, n])),
		[nodes],
	);

	const initialIdx = useMemo(() => {
		if (!initialSlug) return null;
		return nodeBySlug.get(initialSlug)?.i ?? null;
	}, [initialSlug, nodeBySlug]);

	const [hoverIdx, setHoverIdx] = useState<number | null>(null);
	const [pinnedIdx, setPinnedIdx] = useState<number | null>(initialIdx);
	const [query, setQuery] = useState("");
	// The percentage changes on every frame of a zoom, so it goes to its label and not through React.
	const [zoomedIn, setZoomedIn] = useState(false);
	const zoomLabelRef = useRef<HTMLSpanElement>(null);
	const showZoom = useCallback((k: number) => {
		const pct = Math.round(k * 100);
		if (zoomLabelRef.current) zoomLabelRef.current.textContent = `${pct}%`;
		setZoomedIn(pct > 100);
	}, []);
	const pausedRef = useRef(paused);
	pausedRef.current = paused;
	/** The fingers on the disc, and the last moments of a drag */
	const fingersRef = useRef(new Map<number, { x: number; y: number }>());
	const traceRef = useRef<{ x: number; y: number; at: number }[]>([]);
	const [activeLensId, setActiveLensId] = useState<string | null>(null);
	const [selectedGroup, setSelectedGroup] = useState<string | null>(
		initialGroup ?? null,
	);
	const [selectedSecondary, setSelectedSecondary] = useState<string | null>(
		null,
	);
	const [hoverGroup, setHoverGroup] = useState<string | null>(null);
	// Inside a picked industry the reader opens a cluster first, then its
	// technologies (industry > cluster > technology, mz 2026-12-16).
	const [selectedSub, setSelectedSub] = useState<string | null>(null);
	const [hoverSub, setHoverSub] = useState<string | null>(null);
	// Industry first (mz, 2026-12-16): on the overview a dot stands for its
	// industry; technologies are exposed only inside a picked industry. A search
	// pick or a permalink opens the technology's industry with it selected.
	const industryFirst =
		overviewLabels === "groups" && compassMode === "groups" && zoomOnGroupSelect;
	const [pillTab, setPillTab] = useState<"branches" | "groups">(
		defaultPillTab ?? (branches.length > 0 ? "branches" : "groups"),
	);
	const [isFullscreen, setIsFullscreen] = useState(false);
	const [cleanCapture, setCleanCapture] = useState(false);

	useEffect(() => {
		if (typeof window === "undefined") return;
		const params = new URLSearchParams(window.location.search);
		if (params.get("clean") === "1") setCleanCapture(true);
	}, []);

	const childrenMap = useMemo(() => {
		const map: number[][] = Array.from({ length: nodes.length }, () => []);
		for (const n of nodes) {
			if (n.p >= 0 && n.p < map.length) map[n.p]!.push(n.i);
		}
		for (const list of map) {
			list.sort(
				(a, b) =>
					nodes[b]!.sz - nodes[a]!.sz || nodes[b]!.weight - nodes[a]!.weight,
			);
		}
		return map;
	}, [nodes]);

	const extraAdj = useMemo(() => {
		if (!extraEdges || extraEdges.length === 0) return null;
		const map: Array<Array<{ to: number; sim: number }>> = Array.from(
			{ length: nodes.length },
			() => [],
		);
		for (const [a, b, sim] of extraEdges) {
			if (a < 0 || a >= nodes.length || b < 0 || b >= nodes.length || a === b)
				continue;
			map[a]!.push({ to: b, sim });
			map[b]!.push({ to: a, sim });
		}
		for (const list of map) list.sort((a, b) => b.sim - a.sim);
		return map;
	}, [extraEdges, nodes.length]);

	const mostLinks = useMemo(
		() => Math.max(1, ...(extraAdj ?? []).map((l) => l.length)),
		[extraAdj],
	);

	const groupColor = useMemo(
		() => new Map(groups.map((g) => [g.code, g.color ?? "#888888"])),
		[groups],
	);

	const labelCandidates = useMemo(() => {
		return [...nodes].sort(
			(a, b) => b.sz * 0.008 + b.weight - (a.sz * 0.008 + a.weight),
		);
	}, [nodes]);

	const searchMatches = useMemo(() => {
		const q = query.trim().toLowerCase();
		if (!q) return [];
		return nodes
			.filter((n) => n.t.toLowerCase().includes(q) || n.s.includes(q))
			.sort((a, b) => {
				const aS = a.t.toLowerCase().startsWith(q) ? 1 : 0;
				const bS = b.t.toLowerCase().startsWith(q) ? 1 : 0;
				return bS - aS || b.weight - a.weight;
			})
			.slice(0, 6);
	}, [nodes, query]);

	const selectedGroupNodes = useMemo(() => {
		if (!selectedGroup && !selectedSecondary) return [];
		return nodes
			.filter((n) => {
				if (selectedGroup && !n.groups?.includes(selectedGroup)) return false;
				if (
					selectedSecondary &&
					secondaryFilter &&
					!secondaryFilter.match(n, selectedSecondary)
				) {
					return false;
				}
				return true;
			})
			.sort(
				(a, b) =>
					b.metric - a.metric || b.weight - a.weight || a.t.localeCompare(b.t),
			);
	}, [nodes, selectedGroup, selectedSecondary, secondaryFilter]);

	// When locked inside a zoomed domain with a pinned technology, keep focus calm on
	// the pinned node so grazing the mouse toward the sidebar doesn't hijack the card.
	const lockedInGroup = Boolean(
		zoomOnGroupSelect && selectedGroup && pinnedIdx != null,
	);
	const focusIdx = lockedInGroup
		? pinnedIdx
		: (hoverIdx ?? pinnedIdx ?? searchMatches[0]?.i ?? null);

	const lineageOf = useCallback(
		(idx: number) => computeLineage(nodes, childrenMap, idx),
		[nodes, childrenMap],
	);

	const pinnedLineage = useMemo(() => {
		if (pinnedIdx == null) return null;
		const { anc, desc } = lineageOf(pinnedIdx);
		const set = new Set<number>([...anc, ...desc]);
		if (extraAdj) {
			for (const e of extraAdj[pinnedIdx] ?? []) set.add(e.to);
		}
		return set;
	}, [pinnedIdx, lineageOf, extraAdj]);

	const activeLens = useMemo(
		() =>
			activeLensId ? (lenses.find((l) => l.id === activeLensId) ?? null) : null,
		[activeLensId, lenses],
	);

	const effectiveGroup =
		selectedGroup ?? (pinnedIdx == null && !activeLens ? hoverGroup : null);

	const overlayNodeSet = useMemo(() => {
		if (activeLens) {
			return new Set<number>(
				nodes.filter((n) => activeLens.match(n)).map((n) => n.i),
			);
		}
		if (effectiveGroup || selectedSecondary) {
			return new Set<number>(
				nodes
					.filter((n) => {
						if (effectiveGroup && !n.groups?.includes(effectiveGroup))
							return false;
						if (
							selectedSecondary &&
							secondaryFilter &&
							!secondaryFilter.match(n, selectedSecondary)
						) {
							return false;
						}
						return true;
					})
					.map((n) => n.i),
			);
		}
		return null;
	}, [activeLens, effectiveGroup, selectedSecondary, secondaryFilter, nodes]);

	/** Nodes of other groups that the open or hovered group links to. */
	const linkedSet = useMemo(() => {
		const out = new Set<number>();
		if (!groupLinks || !effectiveGroup || !overlayNodeSet || !extraAdj) return out;
		for (const i of overlayNodeSet)
			for (const e of extraAdj[i] ?? []) if (!overlayNodeSet.has(e.to)) out.add(e.to);
		return out;
	}, [groupLinks, effectiveGroup, overlayNodeSet, extraAdj]);

	const overlayNodesSorted = useMemo(() => {
		if (!overlayNodeSet) return [];
		const list = [...overlayNodeSet]
			.map((i) => nodes[i])
			.filter((n): n is N => Boolean(n));
		if (activeLens?.tierOf) {
			return list.sort((a, b) => b.tr - a.tr || b.weight - a.weight);
		}
		return list.sort((a, b) => b.weight - a.weight);
	}, [overlayNodeSet, nodes, activeLens]);

	const activeInteractiveSet = useMemo(() => {
		if (zoomOnGroupSelect && selectedGroup && selectedSub && overlayNodeSet)
			return new Set([...overlayNodeSet].filter((i) => nodes[i]?.sub === selectedSub));
		if (zoomOnGroupSelect && (selectedGroup || selectedSecondary)) {
			// The far end of a link is in view, so it opens too.
			if (linkedSet.size === 0) return overlayNodeSet;
			return new Set([...(overlayNodeSet ?? []), ...linkedSet, ...(pinnedLineage ?? [])]);
		}
		if (pinnedLineage) return pinnedLineage;
		if (selectedGroup || selectedSecondary || activeLens) return overlayNodeSet;
		return null;
	}, [
		zoomOnGroupSelect,
		selectedSub,
		nodes,
		pinnedLineage,
		selectedGroup,
		selectedSecondary,
		activeLens,
		overlayNodeSet,
		linkedSet,
	]);

	const activeOverlayColor = useMemo(() => {
		if (activeLens) return activeLens.color;
		if (effectiveGroup) {
			return groups.find((g) => g.code === effectiveGroup)?.color ?? "#34d399";
		}
		if (selectedSecondary) {
			return secondaryFilter?.color ?? INK;
		}
		return INK;
	}, [activeLens, effectiveGroup, groups, selectedSecondary, secondaryFilter]);

	const activeOverlayLabelColor = useMemo(() => {
		if (activeLens) return activeLens.labelColor ?? activeLens.color;
		if (effectiveGroup) {
			return groups.find((g) => g.code === effectiveGroup)?.color ?? "#6ee7b7";
		}
		if (selectedSecondary) {
			return secondaryFilter?.color ?? INK;
		}
		return INK;
	}, [activeLens, effectiveGroup, groups, selectedSecondary, secondaryFilter]);

	const focusNode = focusIdx != null ? (nodes[focusIdx] ?? null) : null;
	const pinnedNode = pinnedIdx != null ? (nodes[pinnedIdx] ?? null) : null;

	const focusChain = useMemo(() => {
		if (focusIdx == null) return [];
		const chain: N[] = [];
		const seen = new Set<number>();
		let cur: N | undefined = nodes[focusIdx];
		while (cur && !seen.has(cur.i)) {
			seen.add(cur.i);
			chain.unshift(cur);
			cur = cur.p >= 0 ? nodes[cur.p] : undefined;
		}
		return chain;
	}, [focusIdx, nodes]);

	const focusChildren = useMemo(() => {
		if (focusIdx == null) return [];
		return (childrenMap[focusIdx] ?? [])
			.map((i) => nodes[i])
			.filter((n): n is N => Boolean(n));
	}, [focusIdx, childrenMap, nodes]);

	const focusNeighbors = useMemo(() => {
		if (focusIdx == null || !extraAdj) return [];
		return (extraAdj[focusIdx] ?? [])
			.map((e) => ({ node: nodes[e.to], similarity: e.sim }))
			.filter((x): x is { node: N; similarity: number } => Boolean(x.node));
	}, [focusIdx, extraAdj, nodes]);

	const syncPositionsFromAngles = useCallback(() => {
		const { cx, cy, maxR } = geomRef.current;
		const angles = nodeAngleRef.current;
		const radii = nodeRadiusRef.current;
		const list = positionedRef.current;
		for (let i = 0; i < list.length; i++) {
			const n = list[i]!;
			const r = (radii[i] ?? n.r) * maxR;
			const a = angles[i] ?? n.a;
			n.x = cx + Math.cos(a) * r;
			n.yPos = cy + Math.sin(a) * r;
		}
	}, []);

	const startAnim = useCallback(() => {
		if (pausedRef.current || prefersReducedMotion()) {
			nodeVisRef.current.set(nodeTargetRef.current);
			nodeAngleRef.current.set(nodeTargetAngleRef.current);
			nodeRadiusRef.current.set(nodeTargetRadiusRef.current);
			syncPositionsFromAngles();
			camRef.current = { ...camTargetRef.current };
			wedgeMixRef.current = wedgeTargetRef.current;
			showZoom(camRef.current.k);
			drawRef.current();
			return;
		}
		if (rafRef.current != null) return;
		lastTsRef.current = performance.now();

		const tick = (now: number) => {
			const dt = Math.min(
				0.05,
				Math.max(0.001, (now - lastTsRef.current) / 1000),
			);
			lastTsRef.current = now;

			const fadeEase = 1 - Math.exp(-dt * 10);
			const fanEase = 1 - Math.exp(-dt * 7.5);
			const camEase = 1 - Math.exp(-dt * CAMERA_RATE);
			let moving = false;
			let anglesMoved = false;

			const vis = nodeVisRef.current;
			const target = nodeTargetRef.current;
			for (let i = 0; i < vis.length; i++) {
				const diff = target[i]! - vis[i]!;
				if (Math.abs(diff) > 0.004) {
					vis[i]! += diff * fadeEase;
					moving = true;
				} else {
					vis[i] = target[i]!;
				}
			}

			const ang = nodeAngleRef.current;
			const tAng = nodeTargetAngleRef.current;
			const rads = nodeRadiusRef.current;
			const tRads = nodeTargetRadiusRef.current;
			for (let i = 0; i < ang.length; i++) {
				const diff = tAng[i]! - ang[i]!;
				if (Math.abs(diff) > 0.0008) {
					ang[i]! += diff * fanEase;
					moving = true;
					anglesMoved = true;
				} else if (ang[i] !== tAng[i]) {
					ang[i] = tAng[i]!;
					anglesMoved = true;
				}
				const rDiff = tRads[i]! - rads[i]!;
				if (Math.abs(rDiff) > 0.0005) {
					rads[i]! += rDiff * fanEase;
					moving = true;
					anglesMoved = true;
				} else if (rads[i] !== tRads[i]) {
					rads[i] = tRads[i]!;
					anglesMoved = true;
				}
			}
			if (anglesMoved) syncPositionsFromAngles();

			const wDiff = wedgeTargetRef.current - wedgeMixRef.current;
			if (Math.abs(wDiff) > 0.004) {
				wedgeMixRef.current += wDiff * fadeEase;
				moving = true;
			} else {
				wedgeMixRef.current = wedgeTargetRef.current;
			}

			const cam = camRef.current;
			const ct = camTargetRef.current;
			const dk = ct.k - cam.k;
			const dtx = ct.tx - cam.tx;
			const dty = ct.ty - cam.ty;
			if (Math.abs(dk) > 0.003 || Math.abs(dtx) > 0.3 || Math.abs(dty) > 0.3) {
				cam.k += dk * camEase;
				cam.tx += dtx * camEase;
				cam.ty += dty * camEase;
				moving = true;
			} else {
				cam.k = ct.k;
				cam.tx = ct.tx;
				cam.ty = ct.ty;
			}

			showZoom(cam.k);
			drawRef.current();

			if (moving) {
				rafRef.current = requestAnimationFrame(tick);
			} else {
				rafRef.current = null;
			}
		};

		rafRef.current = requestAnimationFrame(tick);
	}, [showZoom, syncPositionsFromAngles]);

	const resolveColor = useCallback(
		(node: N, alpha: number) =>
			getNodeColor ? getNodeColor(node, alpha) : defaultNodeColor(node, alpha),
		[getNodeColor],
	);

	const litIndices = useMemo(() => {
		if (!litSlugs || litSlugs.length === 0) return [];
		const lit = new Set(litSlugs);
		return nodes.filter((n) => lit.has(n.s)).map((n) => n.i);
	}, [litSlugs, nodes]);

	/** Each callout goes to the corner that keeps all the lines shortest. */
	const placedCallouts = useMemo(() => {
		const items = (callouts ?? []).slice(0, CORNERS.length).flatMap((c) => {
			const node = nodes.find((n) => n.s === c.slug);
			return node ? [{ ...c, node }] : [];
		});
		type Placed = ((typeof items)[number] & { corner: (typeof CORNERS)[number] })[];
		let best: { cost: number; placed: Placed } | null = null;
		const walk = (i: number, free: typeof CORNERS, cost: number, placed: Placed) => {
			if (best && cost >= best.cost) return;
			const item = items[i];
			if (!item) {
				best = { cost, placed };
				return;
			}
			for (const corner of free) {
				const d = Math.hypot(Math.cos(item.node.a) - corner.x, Math.sin(item.node.a) - corner.y);
				walk(i + 1, free.filter((c) => c !== corner), cost + d * d, [...placed, { ...item, corner }]);
			}
		};
		walk(0, CORNERS, 0, []);
		return (best as { placed: Placed } | null)?.placed ?? [];
	}, [callouts, nodes]);
	const calloutEls = useRef(new Map<string, HTMLButtonElement>());

	const theme = useTheme();
	// biome-ignore lint/correctness/useExhaustiveDependencies: `tint` and `inkAt` read the colours of the theme
	const draw = useCallback(() => {
		const canvas = canvasRef.current;
		if (!canvas) return;
		const ctx = canvas.getContext("2d");
		if (!ctx) return;

		const { w, h, cx, cy, maxR } = geomRef.current;
		const { k, tx, ty } = camRef.current;
		const list = positionedRef.current;
		const dpr = window.devicePixelRatio || 1;

		ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
		ctx.clearRect(0, 0, w, h);

		const toScreenX = (wx: number) => wx * k + tx;
		const toScreenY = (wy: number) => wy * k + ty;

		const lin = focusIdx != null ? lineageOf(focusIdx) : null;
		const directChildren =
			focusIdx != null ? new Set(childrenMap[focusIdx] ?? []) : null;
		const directNeighbors =
			focusIdx != null && extraAdj
				? new Set((extraAdj[focusIdx] ?? []).map((e) => e.to))
				: null;
		const vis = nodeVisRef.current;
		const wedgeMix = wedgeMixRef.current;
		const curAngles = nodeAngleRef.current;

		ctx.save();
		ctx.translate(tx, ty);
		ctx.scale(k, k);

		// Each group's slice as it is drawn now: an open group pushes the others aside.
		const spans = new Map<string, { start: number; end: number }>();
		if (groupLinks) {
			for (const n of list) {
				const code = n.groups?.[0];
				if (!code) continue;
				const a = curAngles[n.i] ?? n.a;
				const span = spans.get(code);
				if (!span) spans.set(code, { start: a, end: a });
				else {
					if (a < span.start) span.start = a;
					if (a > span.end) span.end = a;
				}
			}
		}

		// 0. Illuminated radial wedge spotlight for the active branch or zoomed group
		let activeWedgeSpan: { start: number; end: number } | null = null;
		if (wedgeMix > 0.01) {
			let wedgeAngles: number[] | null = null;
			let wedgeInnerR = 0;
			let wedgeAccent = INK;

			if (!zoomOnGroupSelect && lin && focusIdx != null) {
				const focusN = list[focusIdx];
				if (focusN) {
					wedgeAngles = [...lin.desc]
						.map((i) => curAngles[i] ?? list[i]?.a)
						.filter((a): a is number => a != null);
					wedgeInnerR = Math.max(0, focusN.r * maxR - 8);
				}
			} else if (zoomOnGroupSelect && selectedGroup) {
				const groupList = list.filter((n) => n.groups?.includes(selectedGroup));
				if (groupList.length > 0) {
					wedgeAngles = groupList.map((n) => curAngles[n.i] ?? n.a);
					wedgeInnerR = Math.max(
						0,
						Math.min(...groupList.map((n) => n.r)) * maxR - 10,
					);
					wedgeAccent = activeOverlayColor;
				}
			}

			if (wedgeAngles && wedgeAngles.length > 0) {
				const span = angularSpan(wedgeAngles);
				if (span) {
					activeWedgeSpan = span;
					const outerR = maxR * 1.02;
					const grad = ctx.createRadialGradient(
						cx,
						cy,
						wedgeInnerR,
						cx,
						cy,
						outerR,
					);
					grad.addColorStop(
						0,
						inkAt(0.04 * wedgeMix),
					);
					grad.addColorStop(0.55, tint(wedgeAccent, 0.05 * wedgeMix));
					grad.addColorStop(1, tint(wedgeAccent, 0.1 * wedgeMix));

					ctx.beginPath();
					ctx.arc(cx, cy, outerR, span.start, span.end, false);
					ctx.arc(cx, cy, wedgeInnerR, span.end, span.start, true);
					ctx.closePath();
					ctx.fillStyle = grad;
					ctx.fill();

					ctx.strokeStyle = tint(wedgeAccent, 0.24 * wedgeMix);
					ctx.lineWidth = 0.85 / k;
					for (const ang of [span.start, span.end]) {
						ctx.beginPath();
						ctx.moveTo(
							cx + Math.cos(ang) * wedgeInnerR,
							cy + Math.sin(ang) * wedgeInnerR,
						);
						ctx.lineTo(
							cx + Math.cos(ang) * outerR,
							cy + Math.sin(ang) * outerR,
						);
						ctx.stroke();
					}
				}
			}
		}

		// 1. Concentric reference rings + subtle outer-rim domain arcs
		for (const ring of rings) {
			const rad = ring.r * maxR;
			ctx.beginPath();
			ctx.arc(cx, cy, rad, 0, Math.PI * 2);
			ctx.strokeStyle = ring.solid
				? inkAt(0.16)
				: inkAt(0.09);
			ctx.lineWidth = (ring.solid ? 1 : 0.75) / k;
			ctx.stroke();
		}

		const lanes = selectedGroup ? lanesRef.current : [];
		const laneFocus = selectedSub ?? hoverSub;
		for (const lane of lanes) {
			if (lane.code !== laneFocus) continue;
			ctx.beginPath();
			ctx.arc(cx, cy, maxR * 1.02, lane.start - 0.012, lane.end + 0.012, false);
			ctx.arc(cx, cy, maxR * 0.06, lane.end + 0.012, lane.start - 0.012, true);
			ctx.closePath();
			ctx.fillStyle = tint(lane.color ?? INK, selectedSub ? 0.09 : 0.06);
			ctx.fill();
		}
		if (lanes.length > 1) {
			ctx.strokeStyle = inkAt(0.1);
			ctx.lineWidth = 0.8 / k;
			for (const lane of lanes.slice(1)) {
				const ang = lane.start - 0.0175;
				ctx.beginPath();
				ctx.moveTo(cx + Math.cos(ang) * maxR * 0.08, cy + Math.sin(ang) * maxR * 0.08);
				ctx.lineTo(cx + Math.cos(ang) * maxR * 1.02, cy + Math.sin(ang) * maxR * 1.02);
				ctx.stroke();
			}
		}

		if (
			compassMode === "groups" &&
			!groupLinks &&
			k < 2.2 &&
			!lin &&
			!selectedGroup &&
			!activeLens
		) {
			const rimArcR = maxR * 1.01;
			ctx.lineWidth = 2.2 / k;
			for (const g of groups) {
				if (g.compassAngle == null) continue;
				const spanHalf = Math.min(
					0.14,
					Math.max(0.035, (g.count / nodes.length) * Math.PI * 0.9),
				);
				ctx.beginPath();
				if (g.span) {
					ctx.arc(cx, cy, rimArcR, g.span.start, g.span.end);
				} else {
					ctx.arc(
						cx,
						cy,
						rimArcR,
						g.compassAngle - spanHalf,
						g.compassAngle + spanHalf,
					);
				}
				ctx.strokeStyle = tint(
					g.color ?? "#888888",
					effectiveGroup === g.code ? 0.85 : 0.35,
				);
				ctx.stroke();
			}
		}

		if (groupLinks && compassMode === "groups") {
			const rimColor = (code: string) => groupColor.get(code) ?? "#888888";
			for (const [code, span] of spans) {
				const isActive = effectiveGroup === code;
				ctx.beginPath();
				ctx.arc(cx, cy, maxR * 1.005, span.start - 0.012, span.end + 0.012);
				ctx.strokeStyle = tint(rimColor(code), isActive ? 0.95 : effectiveGroup ? 0.3 : 0.6);
				ctx.lineWidth = (isActive ? 3.4 : 2.2) / k;
				ctx.stroke();
			}
			// One bar per node, as long as its number of links.
			for (const n of list) {
				const links = extraAdj?.[n.i]?.length ?? 0;
				if (links === 0) continue;
				const a = curAngles[n.i] ?? n.a;
				const from = maxR * RIM_BARS.start;
				const to = from + Math.max(2 / k, maxR * RIM_BARS.length * (links / mostLinks));
				ctx.beginPath();
				ctx.moveTo(cx + Math.cos(a) * from, cy + Math.sin(a) * from);
				ctx.lineTo(cx + Math.cos(a) * to, cy + Math.sin(a) * to);
				ctx.strokeStyle =
					n.i === focusIdx
						? inkAt(1)
						: tint(rimColor(n.groups?.[0] ?? ""), 0.22 + 0.68 * (vis[n.i] ?? 1));
				ctx.lineWidth = (n.i === focusIdx ? 3 : 2) / k;
				ctx.stroke();
			}
		}

		/** A link through the disc, in the colour of the group at its far end. */
		const drawLink = (
			a: PositionedNode<N>,
			b: PositionedNode<N>,
			strength: number,
			alpha: number,
		) => {
			const pull = a.groups?.[0] === b.groups?.[0] ? 0.35 : 0.72;
			ctx.beginPath();
			ctx.moveTo(a.x, a.yPos);
			ctx.quadraticCurveTo(
				((a.x + b.x) / 2) * (1 - pull) + cx * pull,
				((a.yPos + b.yPos) / 2) * (1 - pull) + cy * pull,
				b.x,
				b.yPos,
			);
			const depends = strength >= DEPENDENCY;
			ctx.strokeStyle = tint(
				groupColor.get(b.groups?.[0] ?? "") ?? "#888888",
				depends ? alpha : alpha * 0.55,
			);
			ctx.lineWidth = (depends ? 1.7 : 0.7) / k;
			ctx.stroke();
		};

		// At rest: how the groups hang together, faint enough to stay behind the dots.
		if (groupLinks && extraEdges && !effectiveGroup && !overlayNodeSet && !lin) {
			const alpha = extraEdges.length > 300 ? 0.09 : 0.16;
			for (const [a, b, strength] of extraEdges) {
				const from = list[a];
				const to = list[b];
				if (from && to && from.groups?.[0] !== to.groups?.[0]) drawLink(from, to, strength, alpha);
			}
		}

		// The open or hovered group: all its links, until one node takes the focus.
		if (groupLinks && effectiveGroup && overlayNodeSet && extraEdges && !lin) {
			const shown = extraEdges.filter(([a, b]) => overlayNodeSet.has(a) || overlayNodeSet.has(b));
			const alpha = shown.length > 150 ? 0.3 : shown.length > 60 ? 0.42 : 0.6;
			for (const [a, b, strength] of shown) {
				const [near, far] = overlayNodeSet.has(a) ? [list[a], list[b]] : [list[b], list[a]];
				if (!near || !far) continue;
				const inside = overlayNodeSet.has(far.i);
				// The tree already draws a parent and child of one group.
				if (inside && (near.p === far.i || far.p === near.i)) continue;
				drawLink(near, far, strength, inside ? alpha * 0.5 : alpha);
			}
		}

		// 2. Curved radial tree branches
		for (const n of list) {
			if (n.p < 0) continue;
			const par = list[n.p];
			if (!par) continue;

			const isAncEdge = Boolean(lin?.anc.has(n.i) && lin?.anc.has(par.i));
			const isDescEdge = Boolean(lin?.desc.has(n.i) && lin?.desc.has(par.i));
			const ev = Math.min(vis[n.i] ?? 1, vis[par.i] ?? 1);

			if (isAncEdge) {
				ctx.strokeStyle = inkAt(0.25 + 0.75 * ev);
				ctx.lineWidth = (0.9 + 0.9 * ev) / k;
			} else if (isDescEdge) {
				const isDirect = par.i === focusIdx;
				ctx.strokeStyle = resolveColor(
					n,
					(isDirect ? 0.35 : 0.2) + 0.65 * ev,
				);
				ctx.lineWidth =
					((isDirect ? 0.85 : 0.55) + (0.45 + n.weight * 0.4) * ev) / k;
			} else if (selectedGroup && lanesRef.current.length > 0) {
				// Lanes reorder the industry by cluster and TRL, so resting tree
				// edges would cross the wedge at random: links show on focus only.
				continue;
			} else if (
				overlayNodeSet &&
				!lin &&
				overlayNodeSet.has(n.i) &&
				overlayNodeSet.has(par.i)
			) {
				ctx.strokeStyle = tint(activeOverlayColor, 0.2 + 0.58 * ev);
				ctx.lineWidth = (0.75 + 0.55 * ev) / k;
			} else {
				const baseAlpha = restingEdgeAlpha + n.weight * restingEdgeAlpha;
				const alpha = 0.015 + (baseAlpha - 0.015) * ev;
				ctx.strokeStyle = resolveColor(n, alpha);
				ctx.lineWidth = (0.42 + (0.05 + n.weight * 0.5) * ev) / k;
			}

			const r0 = par.r * maxR;
			const r1 = n.r * maxR;
			const rMid = (r0 + r1) / 2;
			const aNode = curAngles[n.i] ?? n.a;
			const aPar = par.p < 0 ? aNode : (curAngles[par.i] ?? par.a);
			const cx1 = cx + Math.cos(aPar) * rMid;
			const cy1 = cy + Math.sin(aPar) * rMid;
			const cx2 = cx + Math.cos(aNode) * rMid;
			const cy2 = cy + Math.sin(aNode) * rMid;

			ctx.beginPath();
			ctx.moveTo(par.x, par.yPos);
			ctx.bezierCurveTo(cx1, cy1, cx2, cy2, n.x, n.yPos);
			ctx.stroke();
		}

		// 2b. On-demand direct semantic neighbor arcs when focused (e.g. cross-hub links on /research/graph)
		if (focusIdx != null && extraAdj) {
			const focusN = list[focusIdx];
			if (focusN) {
				for (const e of extraAdj[focusIdx] ?? []) {
					const nb = list[e.to];
					if (!nb) continue;
					if (groupLinks) {
						const treeEdge = nb.i === focusN.p || focusN.i === nb.p;
						if (!treeEdge) drawLink(focusN, nb, e.sim, 0.85);
						continue;
					}
					if (nb.i === focusN.p || focusN.i === nb.p) continue;
					const crossGroup =
						focusN.groups &&
						nb.groups &&
						focusN.groups[0] &&
						nb.groups[0] &&
						focusN.groups[0] !== nb.groups[0];
					const mx = (focusN.x + nb.x) * 0.5;
					const my = (focusN.yPos + nb.yPos) * 0.5;
					const qx = mx * 0.82 + cx * 0.18;
					const qy = my * 0.82 + cy * 0.18;
					ctx.beginPath();
					ctx.moveTo(focusN.x, focusN.yPos);
					ctx.quadraticCurveTo(qx, qy, nb.x, nb.yPos);
					ctx.strokeStyle = resolveColor(focusN, crossGroup ? 0.68 : 0.42);
					ctx.lineWidth = (crossGroup ? 1.15 : 0.8) / k;
					ctx.stroke();
				}
			}
		}

		// 2c. Cross-domain convergence chord arcs when the convergence lens is active
		if (
			convergenceLensId &&
			activeLensId === convergenceLensId &&
			!lin &&
			extraEdges &&
			overlayNodeSet
		) {
			ctx.lineWidth = 0.7 / k;
			for (const [a, b] of extraEdges) {
				if (!overlayNodeSet.has(a) || !overlayNodeSet.has(b)) continue;
				const na = list[a];
				const nb = list[b];
				if (!na || !nb) continue;
				if (na.groups?.[0] && nb.groups?.[0] && na.groups[0] === nb.groups[0])
					continue;
				ctx.beginPath();
				ctx.moveTo(na.x, na.yPos);
				ctx.quadraticCurveTo(cx, cy, nb.x, nb.yPos);
				ctx.strokeStyle = tint(activeOverlayColor, 0.24);
				ctx.stroke();
			}
		}

		// 3. Nodes
		// A dot grows a little on the screen while the space between the dots grows in full.
		const grown = dotGrowth(k);
		const perPx = grown / k;
		for (const n of list) {
			const v = vis[n.i] ?? 1;
			const isFocus = n.i === focusIdx;
			const isAnc = Boolean(lin?.anc.has(n.i) && !isFocus);
			const isDirectChild = Boolean(directChildren?.has(n.i));
			const isDirectNeighbor = Boolean(
				directNeighbors?.has(n.i) && !isFocus && !isAnc && !isDirectChild,
			);
			const r =
				(isFocus ? n.rad + 2.2 : isAnc ? n.rad + 0.8 : n.rad) * perPx;

			const inOverlay = Boolean(
				overlayNodeSet && !lin && overlayNodeSet.has(n.i),
			);
			const tier = inOverlay && activeLens?.tierOf ? activeLens.tierOf(n) : 1;
			const tierIntensity = tier === 2 ? 1 : tier === 1 ? 0.68 : 0.38;

			if (isFocus) {
				// One thin ring with a gap, over the lines, so they end at it.
				ctx.beginPath();
				ctx.arc(n.x, n.yPos, r + 4 * perPx, 0, Math.PI * 2);
				ctx.fillStyle = groundAt(1);
				ctx.fill();
				ctx.strokeStyle = inkAt(1);
				ctx.lineWidth = 1.3 * perPx;
				ctx.stroke();
			} else if (inOverlay && v > 0.15) {
				ctx.beginPath();
				const haloPad = activeLens?.tierOf
						? tier === 2
							? 7
							: tier === 1
								? 4.5
								: 2.5
						: 4.5;
				ctx.arc(n.x, n.yPos, r + haloPad * perPx, 0, Math.PI * 2);
				ctx.fillStyle = tint(
							activeOverlayColor,
							(activeLens?.tierOf ? 0.42 * tierIntensity : 0.35) * v,
						);
				ctx.fill();
			}

			ctx.beginPath();
			const dotR =
				inOverlay && !isFocus && activeLens?.tierOf
					? r + (tier === 2 ? 1.4 : tier === 1 ? 0.6 : 0) * perPx
					: r;
			ctx.arc(n.x, n.yPos, dotR, 0, Math.PI * 2);
			if (isFocus) {
				ctx.fillStyle = inkAt(1);
			} else if (inOverlay) {
				ctx.fillStyle = activeLens?.tierOf
					? tier === 2
						? tint(activeOverlayColor, 1)
						: tier === 1
							? tint(activeOverlayColor, 0.88)
							: tint(activeOverlayColor, 0.65)
					: tint(activeOverlayColor, 1);
			} else if (isAnc) {
				ctx.fillStyle = inkAt(0.35 + 0.65 * v);
			} else {
				const baseAlpha = 0.45 + n.weight * 0.55;
				const alpha = 0.1 + (baseAlpha - 0.1) * v;
				ctx.fillStyle = resolveColor(n, alpha);
			}
			if (n.hollow && !isFocus) {
				ctx.strokeStyle = ctx.fillStyle;
				ctx.lineWidth = 1.5 * perPx;
				ctx.fillStyle = groundAt(1);
				ctx.fill();
				ctx.stroke();
			} else {
				ctx.fill();
			}

			// Subtle crisp hover ring around the dot under the cursor
			if (n.i === hoverIdx && !isFocus) {
				ctx.beginPath();
				ctx.arc(n.x, n.yPos, r + 3.2 * perPx, 0, Math.PI * 2);
				ctx.strokeStyle = inkAt(0.85);
				ctx.lineWidth = 1.1 * perPx;
				ctx.stroke();
			}

			if ((isAnc || isDirectChild || isDirectNeighbor) && v > 0.35) {
				ctx.beginPath();
				ctx.arc(n.x, n.yPos, r + 2.2 * perPx, 0, Math.PI * 2);
				ctx.strokeStyle = isAnc
					? inkAt(0.55 * v)
					: resolveColor(n, 0.65 * v);
				ctx.lineWidth = 0.9 * perPx;
				ctx.stroke();
			} else if (n.anchorRing && !isFocus && v > 0.25) {
				ctx.beginPath();
				ctx.arc(n.x, n.yPos, r + 2.1 * perPx, 0, Math.PI * 2);
				ctx.strokeStyle = resolveColor(n, 0.32 * v);
				ctx.lineWidth = 0.7 * perPx;
				ctx.stroke();
			}
		}
		ctx.restore();

		// 3b. Callouts: only at rest, and only where the card clears the disc.
		const cardBoxes: { x: number; y: number; w: number; h: number }[] = [];
		const atRest =
			!selectedGroup && pinnedIdx == null && !activeLens && k <= 1.01 && litIndices.length === 0;
		for (const c of placedCallouts) {
			const el = calloutEls.current.get(c.slug);
			const n = list[c.node.i];
			if (!el || !n) continue;
			const box = { x: el.offsetLeft, y: el.offsetTop, w: el.offsetWidth, h: el.offsetHeight };
			const nearX = Math.max(box.x, Math.min(box.x + box.w, cx));
			const nearY = Math.max(box.y, Math.min(box.y + box.h, cy));
			const clears =
				Math.hypot(nearX - cx, nearY - cy) > maxR * (RIM_BARS.start + RIM_BARS.length) + 4;
			const shown = atRest && clears;
			el.style.visibility = shown ? "visible" : "hidden";
			if (!shown) continue;
			cardBoxes.push(box);
			if (effectiveGroup || (focusIdx != null && focusIdx !== n.i)) continue;
			const a = curAngles[n.i] ?? n.a;
			const bar = RIM_BARS.length * ((extraAdj?.[n.i]?.length ?? 0) / mostLinks);
			const tip = maxR * (RIM_BARS.start + bar) + 5;
			const tipX = cx + Math.cos(a) * tip;
			const tipY = cy + Math.sin(a) * tip;
			const color = groupColor.get(n.groups?.[0] ?? "") ?? INK;
			ctx.save();
			ctx.strokeStyle = tint(color, 0.5);
			ctx.lineWidth = 1;
			ctx.beginPath();
			const fromX = Math.max(box.x, Math.min(box.x + box.w, tipX));
			const fromY = c.corner.y < 0 ? box.y + box.h : box.y;
			const along = Math.max(
				0,
				Math.min(
					1,
					((cx - fromX) * (tipX - fromX) + (cy - fromY) * (tipY - fromY)) /
						Math.max(1, (tipX - fromX) ** 2 + (tipY - fromY) ** 2),
				),
			);
			const closest = Math.hypot(
				fromX + along * (tipX - fromX) - cx,
				fromY + along * (tipY - fromY) - cy,
			);
			if (closest > maxR * 1.02) {
				ctx.moveTo(fromX, fromY);
			} else {
				// Straight would cut through the disc: go round it, outside the bars.
				const start = Math.atan2(nearY - cy, nearX - cx);
				const turn = Math.atan2(Math.sin(a - start), Math.cos(a - start));
				const outside = maxR * (RIM_BARS.start + RIM_BARS.length) + 4;
				ctx.moveTo(nearX, nearY);
				ctx.arc(cx, cy, outside, start, start + turn, turn < 0);
			}
			ctx.lineTo(tipX, tipY);
			ctx.stroke();
			ctx.beginPath();
			ctx.arc(tipX, tipY, 3, 0, Math.PI * 2);
			ctx.fillStyle = tint(color, 1);
			ctx.fill();
			ctx.restore();
		}

		// 4. Screen-space crisp ring labels (+ active wedge edge labels when zoomed in)
		ctx.save();
		ctx.font = "500 10px -apple-system, BlinkMacSystemFont, Inter, sans-serif";
		ctx.fillStyle = inkAt(0.45);
		ctx.textAlign = "center";
		for (const ring of rings) {
			const rad = ring.r * maxR;
			const roomy = !groupLinks || (w >= 700 && !effectiveGroup && !lin);
			const labelText = ring.zone && roomy ? `${ring.label} · ${ring.zone}` : ring.label;
			if (activeWedgeSpan && k >= 1.35) {
				const edgeAng = activeWedgeSpan.start;
				const sx = toScreenX(cx + Math.cos(edgeAng) * rad);
				const sy = toScreenY(cy + Math.sin(edgeAng) * rad);
				if (sx >= 16 && sx <= w - 16 && sy >= 12 && sy <= h - 12) {
					ctx.fillText(ring.label, sx, sy - 6);
				}
			} else {
				const sx = toScreenX(cx);
				const sy = toScreenY(cy - rad) + 11;
				if (sx < -40 || sx > w + 40 || sy < 8 || sy > h - 8) continue;
				ctx.fillText(labelText, sx, sy);
			}
		}

		const nextCompassHitboxes: typeof compassHitboxesRef.current = [];
		// In "groups" overview mode the rim names are the map's labels at overview
		// zoom: larger and in each group's colour.
		const groupsOverview =
			overviewLabels === "groups" && compassMode === "groups";
		if (k < 2.2 && lanes.length === 0) {
			const rimR =
				maxR * (groupLinks ? RIM_BARS.start + RIM_BARS.length + 0.03 : groupsOverview ? 1.06 : 1.045);
			ctx.font = groupsOverview
				? "600 12px -apple-system, BlinkMacSystemFont, Inter, sans-serif"
				: "500 10px -apple-system, BlinkMacSystemFont, Inter, sans-serif";
			ctx.textBaseline = "middle";
			if (compassMode === "groups") {
				const compassBoxes = [...cardBoxes];
				for (const g of groups) {
					if (g.compassAngle == null) continue;
					const span = spans.get(g.code);
					const angle = span ? (span.start + span.end) / 2 : g.compassAngle;
					let sx = toScreenX(cx + Math.cos(angle) * rimR);
					let sy = toScreenY(cy + Math.sin(angle) * rimR);
					if (sx < -60 || sx > w + 60 || sy < 8 || sy > h - 8) continue;
					const cosA = Math.cos(angle);
					const align: CanvasTextAlign =
						cosA > 0.25 ? "left" : cosA < -0.25 ? "right" : "center";
					const tw = ctx.measureText(g.label).width + 6;
					const th = groupsOverview ? 16 : 14;
					let bx =
						align === "left" ? sx : align === "right" ? sx - tw : sx - tw / 2;
					if (groupLinks && k <= 1.01) {
						// A narrow screen has no room beside the disc: keep the name whole.
						const inside = Math.max(6, Math.min(w - tw - 6, bx));
						sx += inside - bx;
						bx = inside;
					}
					const taken = (top: number) =>
						compassBoxes.some(
							(b) =>
								bx < b.x + b.w &&
								bx + tw > b.x &&
								top < b.y + b.h &&
								top + th > b.y,
						);
					// Every group keeps its name: one that does not fit moves up or down a line.
					const shift = (groupLinks ? [0, 1, -1, 2, -2, 3, -3].map((lines) => lines * (th + 2)) : [0]).find(
						(d) => !taken(sy + d - th / 2),
					);
					if (shift === undefined) continue;
					sy += shift;
					const by = sy - th / 2;
					compassBoxes.push({ x: bx, y: by, w: tw, h: th });
					nextCompassHitboxes.push({
						x: bx,
						y: by,
						w: tw,
						h: th,
						kind: "group",
						code: g.code,
					});
					const isActiveGroup = effectiveGroup === g.code;
					ctx.textAlign = align;
					if (isActiveGroup) {
						ctx.save();
						ctx.fillStyle = groundAt(0.92);
						ctx.strokeStyle = tint(g.color ?? INK, 0.75);
						ctx.lineWidth = 1;
						ctx.beginPath();
						ctx.roundRect(bx - 4, by - 2, tw + 8, th + 4, 4);
						ctx.fill();
						ctx.stroke();
						ctx.fillStyle = inkAt(1);
						ctx.fillText(g.label, sx, sy);
						ctx.restore();
					} else {
						ctx.strokeStyle = groundAt(0.9);
						ctx.lineWidth = 3.5;
						ctx.strokeText(g.label, sx, sy);
						ctx.fillStyle =
							pinnedIdx != null || effectiveGroup != null
								? inkAt(0.38)
								: groupsOverview
									? inkAt(0.9)
									: inkAt(0.65);
						ctx.fillText(g.label, sx, sy);
					}
				}
			} else {
				for (const b of branches) {
					const node = list[b.nodeIndex];
					if (!node) continue;
					const a = b.compassAngle ?? curAngles[node.i] ?? node.a;
					const sx = toScreenX(cx + Math.cos(a) * rimR);
					const sy = toScreenY(cy + Math.sin(a) * rimR);
					if (sx < -60 || sx > w + 60 || sy < 6 || sy > h - 6) continue;
					const isPinnedBranch = pinnedIdx === node.i;
					const cosA = Math.cos(a);
					const align: CanvasTextAlign =
						cosA > 0.25 ? "left" : cosA < -0.25 ? "right" : "center";
					const tw = ctx.measureText(b.label).width + 6;
					const th = 14;
					const bx =
						align === "left" ? sx : align === "right" ? sx - tw : sx - tw / 2;
					const by = sy - th / 2;
					nextCompassHitboxes.push({
						x: bx,
						y: by,
						w: tw,
						h: th,
						kind: "branch",
						nodeIndex: node.i,
					});
					ctx.textAlign = align;
					ctx.fillStyle = isPinnedBranch
						? inkAt(1)
						: pinnedIdx != null
							? inkAt(0.22)
							: inkAt(0.52);
					ctx.fillText(b.label, sx, sy);
				}
			}
		}
		compassHitboxesRef.current = nextCompassHitboxes;
		ctx.restore();

		// 5. Screen-space semantic LOD labels (collision-free, round stroke halo)
		// In "groups" overview mode the overview names groups only: technology
		// names appear once the reader zooms in, picks a group, a lens or a node.
		// Three levels (industry > cluster > technology): below 1.6x only the
		// industries name the map; up to 3.2x, or inside a picked industry, the
		// clusters do; past that, the technologies.
		const calm = groupsOverview && focusIdx == null && overlayNodesSorted.length === 0;
		const industryLevel = calm && !selectedGroup && k < 1.6;
		const clusterLevel =
			calm &&
			!industryLevel &&
			!selectedGroup &&
			subgroups.length > 0 &&
			k < 3.2;
		const clusterStage =
			industryFirst && lanes.length > 0 && selectedSub == null && pinnedIdx == null;
		// The pointer always previews the next level: an industry hovered on the
		// overview names its clusters, a lane hovered inside an industry names a
		// few of its technologies.
		const previewGroup =
			industryFirst && !selectedGroup && pinnedIdx == null && subgroups.length > 0
				? hoverGroup
				: null;
		const lanePreview = clusterStage && hoverSub != null;
		if (lanes.length > 0) {
			ctx.save();
			ctx.font = clusterStage
				? "600 13px -apple-system, BlinkMacSystemFont, Inter, sans-serif"
				: "600 11px -apple-system, BlinkMacSystemFont, Inter, sans-serif";
			ctx.textBaseline = "middle";
			ctx.lineJoin = "round";
			const laneBoxes: { x: number; y: number; w: number; h: number }[] = [];
			for (const lane of lanes) {
				const a = (lane.start + lane.end) / 2;
				const sx = toScreenX(cx + Math.cos(a) * maxR * 1.04);
				const sy = toScreenY(cy + Math.sin(a) * maxR * 1.04);
				if (sx < -80 || sx > w + 80 || sy < 6 || sy > h - 6) continue;
				const cosA = Math.cos(a);
				const align: CanvasTextAlign =
					cosA > 0.25 ? "left" : cosA < -0.25 ? "right" : "center";
				const tw = ctx.measureText(lane.label).width + 6;
				const bx = align === "left" ? sx : align === "right" ? sx - tw : sx - tw / 2;
				const by = sy - 8;
				if (
					laneBoxes.some(
						(b) => bx < b.x + b.w && bx + tw > b.x && by < b.y + b.h && by + 16 > b.y,
					)
				)
					continue;
				laneBoxes.push({ x: bx, y: by, w: tw, h: 16 });
				if (industryFirst)
					compassHitboxesRef.current.push({
						x: bx,
						y: by,
						w: tw,
						h: 16,
						kind: "lane",
						code: lane.code,
					});
				ctx.textAlign = align;
				const isSelectedLane = lane.code === selectedSub;
				const isHoveredLane = lane.code === hoverSub;
				if (isSelectedLane || isHoveredLane) {
					ctx.save();
					ctx.fillStyle = groundAt(0.92);
					ctx.strokeStyle = tint(lane.color ?? INK, isSelectedLane ? 0.85 : 0.55);
					ctx.lineWidth = 1;
					ctx.beginPath();
					ctx.roundRect(bx - 4, by - 2, tw + 8, 20, 4);
					ctx.fill();
					ctx.stroke();
					ctx.fillStyle = inkAt(1);
					ctx.fillText(lane.label, sx, sy);
					ctx.restore();
				} else {
					ctx.strokeStyle = groundAt(0.9);
					ctx.lineWidth = 3.5;
					ctx.strokeText(lane.label, sx, sy);
					const laneAlpha =
						selectedSub && lane.code !== selectedSub
							? 0.68
							: hoverSub && lane.code !== hoverSub
								? 0.82
								: 0.98;
					ctx.fillStyle = inkAt(laneAlpha);
					ctx.fillText(lane.label, sx, sy);
				}
			}
			ctx.restore();
		}
		const hideNodeNames =
			industryLevel || clusterLevel || (clusterStage && !lanePreview) || previewGroup != null;
		if (clusterLevel || previewGroup) {
			const clusterGroup = selectedGroup ?? previewGroup;
			const sums = new Map<string, { x: number; y: number; n: number }>();
			for (const n of list) {
				if (!n.sub) continue;
				if (clusterGroup && !n.groups?.includes(clusterGroup)) continue;
				const acc = sums.get(n.sub) ?? { x: 0, y: 0, n: 0 };
				acc.x += n.x;
				acc.y += n.yPos;
				acc.n += 1;
				sums.set(n.sub, acc);
			}
			ctx.save();
			ctx.font = "600 11px -apple-system, BlinkMacSystemFont, Inter, sans-serif";
			ctx.textAlign = "center";
			ctx.textBaseline = "middle";
			ctx.lineJoin = "round";
			const placed: { x: number; y: number; w: number; h: number }[] = [];
			const ordered = [...subgroups].sort(
				(a, b) => (sums.get(b.code)?.n ?? 0) - (sums.get(a.code)?.n ?? 0),
			);
			for (const sg of ordered) {
				const acc = sums.get(sg.code);
				if (!acc || acc.n === 0) continue;
				const sx = toScreenX(acc.x / acc.n);
				const sy = toScreenY(acc.y / acc.n);
				if (sx < 20 || sx > w - 20 || sy < 12 || sy > h - 12) continue;
				const tw = ctx.measureText(sg.label).width + 10;
				const th = 18;
				const box = { x: sx - tw / 2, y: sy - th / 2, w: tw, h: th };
				if (
					placed.some(
						(b) =>
							box.x < b.x + b.w &&
							box.x + box.w > b.x &&
							box.y < b.y + b.h &&
							box.y + box.h > b.y,
					)
				)
					continue;
				placed.push(box);
				if (!previewGroup)
					nextCompassHitboxes.push({ ...box, kind: "subgroup", code: sg.code });
				ctx.strokeStyle = groundAt(0.92);
				ctx.lineWidth = 4;
				ctx.strokeText(sg.label, sx, sy);
				ctx.fillStyle = inkAt(1);
				ctx.fillText(sg.label, sx, sy);
			}
			ctx.restore();
			compassHitboxesRef.current = nextCompassHitboxes;
		}
		const maxLabels = hideNodeNames
			? 0
			: lanePreview
				? 8
				: focusIdx != null && lin
				? Math.min(
						220,
						lin.anc.size + lin.desc.size + (directNeighbors?.size ?? 0),
					)
				: Math.min(95, Math.round((groupLinks && selectedGroup ? 34 : 14) * k));
		const minWeightForZoom =
			k >= 3.0 ? 0 : k >= 2.0 ? 0.18 : k >= 1.4 ? 0.42 : 0.65;

		let candidateList: PositionedNode<N>[];
		if (focusIdx != null && lin) {
			const prioritizedDesc = [...lin.desc]
				.filter((i) => !lin.anc.has(i))
				.sort((a, b) => {
					const ad = directChildren?.has(a) ? 1 : 0;
					const bd = directChildren?.has(b) ? 1 : 0;
					return bd - ad || (list[b]?.weight ?? 0) - (list[a]?.weight ?? 0);
				});
			const neighborIds = directNeighbors
				? [...directNeighbors].filter(
						(i) => !lin.anc.has(i) && !lin.desc.has(i),
					)
				: [];
			const ancIds = [...lin.anc].filter((i) => i !== focusIdx);
			candidateList = [focusIdx, ...ancIds, ...prioritizedDesc, ...neighborIds]
				.map((i) => list[i])
				.filter((x): x is PositionedNode<N> => Boolean(x));
		} else if (overlayNodesSorted.length > 0) {
			candidateList = overlayNodesSorted
				.map((t) => list[t.i])
				.filter((x): x is PositionedNode<N> => Boolean(x));
		} else {
			candidateList = [];
			for (const c of labelCandidates) {
				if (candidateList.length >= maxLabels * 3) break;
				const n = list[c.i];
				if (!n) continue;
				if (n.weight < minWeightForZoom && n.sz < 18) continue;
				const sx = toScreenX(n.x);
				const sy = toScreenY(n.yPos);
				if (sx < -30 || sx > w + 30 || sy < -20 || sy > h + 20) continue;
				candidateList.push(n);
			}
		}

		if (selectedSub && focusIdx == null)
			candidateList = candidateList.filter((n) => n.sub === selectedSub);
		else if (lanePreview)
			candidateList = candidateList
				.filter((n) => n.sub === hoverSub)
				.sort((a, b) => b.weight - a.weight);

		const seen = new Set<number>();
		// The rim names keep their place: an item name goes around them.
		const boxes: { x: number; y: number; w: number; h: number }[] = groupLinks
			? nextCompassHitboxes.map((b) => ({ x: b.x, y: b.y + b.h / 2, w: b.w, h: b.h }))
			: [];
		const nextLabelHitboxes: typeof labelHitboxesRef.current = [];
		ctx.save();
		ctx.textBaseline = "middle";
		for (const n of candidateList) {
			if (seen.has(n.i) || nextLabelHitboxes.length >= maxLabels) continue;
			seen.add(n.i);
			const sx = toScreenX(n.x);
			const sy = toScreenY(n.yPos);
			if (sx < -20 || sx > w + 20 || sy < 6 || sy > h - 6) continue;

			const isFocus = n.i === focusIdx;
			const isAnc = Boolean(lin?.anc.has(n.i) && !isFocus);
			const isOverlayFocus = Boolean(
				overlayNodeSet && !lin && overlayNodeSet.has(n.i),
			);
			const baseText = canvasLabel(n.t);
			const showMetric = isFocus || isAnc || (isOverlayFocus && !groupLinks);
			const metricText = showMetric && n.metricLabel ? ` ${n.metricLabel}` : "";
			ctx.font = `${isFocus || isOverlayFocus ? "600 11.5px" : isAnc ? "600 10.5px" : "500 10.5px"} -apple-system, BlinkMacSystemFont, Inter, sans-serif`;
			const baseW = ctx.measureText(baseText).width;
			const metricW = showMetric ? ctx.measureText(metricText).width : 0;
			const tw = baseW + metricW + 8;
			const th = 16;
			const dotPad = n.rad * grown + 7;

			// Try 4 clean slots around the dot (right, above, below, left) so ancestors
			// and neighbors never smear on top of each other or clip off-canvas.
			const slots: Array<{ lx: number; ly: number }> = [
				{ lx: sx + dotPad, ly: sy },
				{ lx: sx - tw / 2, ly: sy - dotPad - th / 2 },
				{ lx: sx - tw / 2, ly: sy + dotPad + th / 2 },
				{ lx: sx - dotPad - tw, ly: sy },
			];
			// Names go to the outer side of the dot, off the links.
			if (groupLinks && n.x < cx) slots.unshift(slots.pop()!);

			let chosen: { lx: number; ly: number } | null = null;
			for (const slot of slots) {
				// Keep focused/ancestor labels inside the horizontal viewport when possible.
				const clampedLx = Math.max(6, Math.min(w - tw - 6, slot.lx));
				const clampedLy = Math.max(
					th / 2 + 4,
					Math.min(h - th / 2 - 4, slot.ly),
				);
				let hits = false;
				for (const b of boxes) {
					if (
						clampedLx < b.x + b.w + 4 &&
						clampedLx + tw + 4 > b.x &&
						clampedLy - th / 2 < b.y + b.h / 2 + 2 &&
						clampedLy + th / 2 + 2 > b.y - b.h / 2
					) {
						hits = true;
						break;
					}
				}
				if (!hits) {
					chosen = { lx: clampedLx, ly: clampedLy };
					break;
				}
			}

			if (!chosen) {
				if (isFocus) {
					chosen = {
						lx: Math.max(6, Math.min(w - tw - 6, sx + dotPad)),
						ly: Math.max(th / 2 + 4, Math.min(h - th / 2 - 4, sy)),
					};
				} else {
					continue;
				}
			}

			const { lx, ly } = chosen;
			boxes.push({ x: lx, y: ly, w: tw, h: th });
			nextLabelHitboxes.push({
				x: lx - 3,
				y: ly - th / 2,
				w: tw + 4,
				h: th,
				nodeIndex: n.i,
			});
			ctx.globalAlpha =
				isFocus || isOverlayFocus ? 1 : 0.25 + 0.75 * (vis[n.i] ?? 1);

			if (isFocus) {
				// Crisp dark pill backdrop behind the active label so it stays legible over lines.
				ctx.fillStyle = groundAt(0.9);
				ctx.beginPath();
				ctx.roundRect(lx - 4, ly - th / 2, tw + 2, th, 4);
				ctx.fill();
			}

			ctx.lineWidth = 3.5;
			ctx.lineJoin = "round";
			ctx.miterLimit = 2;
			ctx.strokeStyle = groundAt(1);
			ctx.textAlign = "left";
			ctx.strokeText(baseText, lx, ly);
			ctx.fillStyle = isFocus
				? inkAt(1)
				: isOverlayFocus
					? tint(wordIn(activeOverlayLabelColor), 1)
					: inkAt(0.96);
			ctx.fillText(baseText, lx, ly);
			if (showMetric && metricText) {
				ctx.font =
					"500 10px -apple-system, BlinkMacSystemFont, Inter, sans-serif";
				ctx.strokeText(metricText, lx + baseW, ly);
				ctx.fillStyle = inkAt(0.45);
				ctx.fillText(metricText, lx + baseW, ly);
			}
		}
		ctx.globalAlpha = 1;

		// Nodes lit from outside, on top of everything. Names only while they stay readable.
		ctx.font = "600 12px -apple-system, BlinkMacSystemFont, Inter, sans-serif";
		ctx.textAlign = "left";
		ctx.textBaseline = "middle";
		const named = (text: string, sx: number, sy: number) => {
			const tw = ctx.measureText(text).width;
			const lx = sx + 14 * grown + tw > w ? sx - 14 * grown - tw : sx + 14 * grown;
			ctx.fillStyle = groundAt(0.92);
			ctx.beginPath();
			ctx.roundRect(lx - 5, sy - 10, tw + 10, 20, 5);
			ctx.fill();
			ctx.fillStyle = inkAt(1);
			ctx.fillText(text, lx, sy);
		};
		if (litFrom && litIndices.length > 0) {
			const ox = toScreenX(cx);
			const oy = toScreenY(cy);
			ctx.lineWidth = 1.6;
			for (const i of litIndices) {
				const n = list[i];
				if (!n) continue;
				ctx.beginPath();
				ctx.moveTo(ox, oy);
				ctx.lineTo(toScreenX(n.x), toScreenY(n.yPos));
				ctx.strokeStyle = resolveColor(n, 0.85);
				ctx.stroke();
			}
			ctx.fillStyle = inkAt(1);
			ctx.fillRect(ox - 6 * grown, oy - 6 * grown, 12 * grown, 12 * grown);
			named(canvasLabel(litFrom), ox, oy);
		}
		for (const i of litIndices) {
			const n = list[i];
			if (!n) continue;
			const sx = toScreenX(n.x);
			const sy = toScreenY(n.yPos);
			// The same ring as the chosen dot, which has its own already
			if (i !== focusIdx) {
				ctx.beginPath();
				const rad = n.rad * grown;
				ctx.arc(sx, sy, rad + 4 * grown, 0, Math.PI * 2);
				ctx.fillStyle = groundAt(1);
				ctx.fill();
				ctx.lineWidth = 1.3 * grown;
				ctx.strokeStyle = inkAt(1);
				ctx.stroke();
				ctx.beginPath();
				ctx.arc(sx, sy, rad, 0, Math.PI * 2);
				if (n.hollow) {
					ctx.lineWidth = 1.5 * grown;
					ctx.strokeStyle = resolveColor(n, 1);
					ctx.stroke();
				} else {
					ctx.fillStyle = resolveColor(n, 1);
					ctx.fill();
				}
			}
			if (litIndices.length > 4) continue;
			named(canvasLabel(n.t), sx, sy);
		}
		ctx.restore();
		labelHitboxesRef.current = nextLabelHitboxes;
	}, [
		litIndices,
		litFrom,
		activeLens,
		activeLensId,
		activeOverlayColor,
		activeOverlayLabelColor,
		branches,
		childrenMap,
		compassMode,
		convergenceLensId,
		effectiveGroup,
		extraAdj,
		extraEdges,
		focusIdx,
		groups,
		groupColor,
		groupLinks,
		mostLinks,
		placedCallouts,
		selectedGroup,
		hoverIdx,
		labelCandidates,
		lineageOf,
		nodes.length,
		overlayNodeSet,
		overlayNodesSorted,
		overviewLabels,
		subgroups,
		selectedSub,
		hoverSub,
		hoverGroup,
		industryFirst,
		pinnedIdx,
		resolveColor,
		restingEdgeAlpha,
		rings,
		selectedGroup,
		zoomOnGroupSelect,
		theme,
	]);

	drawRef.current = draw;

	const zoomAt = useCallback(
		(factor: number, sx: number, sy: number, immediate = false) => {
			const base = immediate ? camRef.current : camTargetRef.current;
			const nextK = Math.max(1, Math.min(MAX_ZOOM, base.k * factor));
			const wx = (sx - base.tx) / base.k;
			const wy = (sy - base.ty) / base.k;
			const next: Camera =
				nextK <= 1.01
					? { k: 1, tx: 0, ty: 0 }
					: { k: nextK, tx: sx - wx * nextK, ty: sy - wy * nextK };
			camTargetRef.current = next;
			if (immediate) {
				camRef.current = { ...next };
				showZoom(next.k);
				draw();
			} else {
				startAnim();
			}
		},
		[draw, showZoom, startAnim],
	);

	const computeFanTargets = useCallback(
		(idx: number | null) => {
			const count = nodes.length;
			if (nodeTargetAngleRef.current.length !== count) {
				nodeAngleRef.current = Float32Array.from(nodes, (n) => n.a);
				nodeTargetAngleRef.current = Float32Array.from(nodes, (n) => n.a);
			}
			if (nodeTargetRadiusRef.current.length !== count) {
				nodeRadiusRef.current = Float32Array.from(nodes, (n) => n.r);
				nodeTargetRadiusRef.current = Float32Array.from(nodes, (n) => n.r);
			}
			for (let i = 0; i < count; i++)
				nodeTargetRadiusRef.current[i] = nodes[i]!.r;
			const desc = idx != null ? lineageOf(idx).desc : null;
			fillFanTargetAngles(nodes, desc, nodeTargetAngleRef.current);
		},
		[nodes, lineageOf],
	);

	const fitBranchCamera = useCallback(
		(idx: number) => {
			computeFanTargets(idx);
			const { w, h, cx, cy, maxR } = geomRef.current;
			const { anc, desc } = lineageOf(idx);
			const tAng = nodeTargetAngleRef.current;
			const groupIds = [...desc, ...anc];

			if (groupIds.length <= 2) {
				const n = nodes[idx];
				if (!n) return;
				const r = n.r * maxR;
				const a = tAng[idx] ?? n.a;
				const nx = cx + Math.cos(a) * r;
				const ny = cy + Math.sin(a) * r;
				const k = Math.min(MAX_ZOOM, 2.6);
				camTargetRef.current = { k, tx: w / 2 - nx * k, ty: h / 2 - ny * k };
				startAnim();
				return;
			}

			let minX = Number.POSITIVE_INFINITY;
			let maxX = Number.NEGATIVE_INFINITY;
			let minY = Number.POSITIVE_INFINITY;
			let maxY = Number.NEGATIVE_INFINITY;
			for (const i of groupIds) {
				const n = nodes[i];
				if (!n) continue;
				const r = n.r * maxR;
				const a = tAng[i] ?? n.a;
				const gx = cx + Math.cos(a) * r;
				const gy = cy + Math.sin(a) * r;
				if (gx < minX) minX = gx;
				if (gx > maxX) maxX = gx;
				if (gy < minY) minY = gy;
				if (gy > maxY) maxY = gy;
			}

			const bw = Math.max(110, maxX - minX);
			const bh = Math.max(110, maxY - minY);
			const pad = 0.78;
			const fitK = Math.min((w * pad) / bw, (h * pad) / bh);
			const k = Math.max(1.25, Math.min(MAX_ZOOM, fitK));
			const midX = (minX + maxX) / 2;
			const midY = (minY + maxY) / 2;
			camTargetRef.current = { k, tx: w / 2 - midX * k, ty: h / 2 - midY * k };
			startAnim();
		},
		[computeFanTargets, lineageOf, nodes, startAnim],
	);

	const fitGroupCamera = useCallback(
		(groupCode: string, focusSub: string | null = null) => {
			const count = nodes.length;
			if (nodeTargetAngleRef.current.length !== count) {
				nodeAngleRef.current = Float32Array.from(nodes, (n) => n.a);
				nodeTargetAngleRef.current = Float32Array.from(nodes, (n) => n.a);
			}
			if (nodeTargetRadiusRef.current.length !== count) {
				nodeRadiusRef.current = Float32Array.from(nodes, (n) => n.r);
				nodeTargetRadiusRef.current = Float32Array.from(nodes, (n) => n.r);
			}
			const groupList = nodes.filter((n) => n.groups?.includes(groupCode));
			if (groupList.length === 0) {
				fillFanTargetAngles(nodes, null, nodeTargetAngleRef.current);
				for (let i = 0; i < count; i++)
					nodeTargetRadiusRef.current[i] = nodes[i]!.r;
				camTargetRef.current = { k: 1, tx: 0, ty: 0 };
				startAnim();
				return;
			}

			// Center the zoomed wedge at this group's compass angle (or circular mean).
			const groupMeta = groups.find((g) => g.code === groupCode);
			let mid = groupMeta?.compassAngle;
			if (mid == null) {
				let sumCos = 0;
				let sumSin = 0;
				for (const n of groupList) {
					sumCos += Math.cos(n.a);
					sumSin += Math.sin(n.a);
				}
				mid = Math.atan2(sumSin, sumCos);
			}

			// Wide staircase fan (~75 deg to ~155 deg) so dots have generous breathing room.
			const wedgeW = Math.min(
				Math.PI * 0.86,
				Math.max(1.25, 0.72 + Math.sqrt(groupList.length) * 0.22),
			);
			const ownHalf = groupMeta?.span ? (groupMeta.span.end - groupMeta.span.start) / 2 : 0;
			const halfW = groupLinks ? Math.max(wedgeW / 2, ownHalf) : wedgeW / 2;

			// Arrange all nodes in the selected domain into a clean, non-overlapping TRL
			// staircase: strictly ordered from TRL 9 (innermost) stepping outward clockwise
			// to TRL 2 (outer rim), spreading both angle and radial position cleanly.
			// With clusters, the wedge keeps them together: cluster order first,
			// then TRL, and each node stays at its true TRL radius.
			const subIndex = new Map(subgroups.map((sg, i) => [sg.code, i]));
			const bySub = subgroups.length > 0 && groupList.some((n) => n.sub);
			const subOf = (n: N) => (n.sub ? (subIndex.get(n.sub) ?? 1e9) : 1e9);
			const ordered = [...groupList].sort(
				(a, b) =>
					(bySub ? subOf(a) - subOf(b) : 0) ||
					b.metric - a.metric ||
					b.weight - a.weight ||
					a.t.localeCompare(b.t),
			);

			const tAng = nodeTargetAngleRef.current;
			const tRad = nodeTargetRadiusRef.current;
			for (let i = 0; i < count; i++) tRad[i] = nodes[i]!.r;

			const groupSet = new Set<number>(groupList.map((n) => n.i));
			const total = ordered.length;

			// Count per TRL level to spread nodes monotonically across each TRL band's
			// radial thickness without overlapping neighbors on the same ring.
			const bandIndices = new Map<number, number[]>();
			for (let j = 0; j < total; j++) {
				const m = ordered[j]!.metric;
				const arr = bandIndices.get(m) ?? [];
				arr.push(j);
				bandIndices.set(m, arr);
			}

			lanesRef.current = [];
			if (bySub) {
				// One lane per cluster, sized by its count; inside a lane each
				// technology sits on its own TRL ring, spread across the lane.
				const laneMeta = subgroups.filter((sg) => sg.group === groupCode);
				const byLane = new Map<string, N[]>();
				for (const n of ordered) {
					const key = n.sub && subIndex.has(n.sub) ? n.sub : "";
					const arr = byLane.get(key) ?? [];
					arr.push(n);
					byLane.set(key, arr);
				}
				const lanes = [
					...laneMeta
						.filter((sg) => byLane.has(sg.code))
						.map((sg) => ({ sg, items: byLane.get(sg.code) ?? [] })),
					...(byLane.has("") ? [{ sg: null, items: byLane.get("") ?? [] }] : []),
				];
				const GAP = 0.035;
				const usable = Math.max(0.2, wedgeW - GAP * (lanes.length - 1));
				// Radial zoom: an open cluster takes most of the wedge, the others
				// shrink to slivers at its sides.
				const focusItems =
					focusSub && lanes.length > 1
						? (lanes.find((l) => l.sg?.code === focusSub)?.items.length ?? 0)
						: 0;
				const FOCUS_SHARE = 0.8;
				let cursor = mid - halfW;
				for (const { sg, items } of lanes) {
					const laneW =
						focusItems > 0
							? sg?.code === focusSub
								? usable * FOCUS_SHARE
								: (usable * (1 - FOCUS_SHARE) * items.length) /
									Math.max(1, total - focusItems)
							: (usable * items.length) / total;
					const start = cursor;
					const end = cursor + laneW;
					cursor = end + GAP;
					if (sg)
						lanesRef.current.push({
							code: sg.code,
							label: sg.label,
							color: sg.color,
							start,
							end,
						});
					// Sort subsection items into a smooth TRL maturity curve (TRL 9 innermost -> TRL 2 outermost)
					const m = items.length;
					items.forEach((n, q) => {
						const frac = m === 1 ? 0.5 : (q + 0.5) / m;
						let delta = start + laneW * (0.08 + 0.84 * frac) - n.a;
						while (delta > Math.PI) delta -= Math.PI * 2;
						while (delta < -Math.PI) delta += Math.PI * 2;
						tAng[n.i] = n.a + delta;
						tRad[n.i] = Math.max(0.06, Math.min(0.99, n.r));
					});
				}
			}

			for (let j = 0; !bySub && j < total; j++) {
				const n = ordered[j]!;
				const frac = total === 1 ? 0.5 : (j + 0.5) / total;
				const targetA = mid - halfW + frac * halfW * 2;
				let delta = targetA - n.a;
				while (delta > Math.PI) delta -= Math.PI * 2;
				while (delta < -Math.PI) delta += Math.PI * 2;
				tAng[n.i] = n.a + delta;

				// Keep distance from center invariant on zoom — nodes only fan out along the arc, never moving in/out radially.
				tRad[n.i] = n.r;
			}

			// Smoothly push non-group nodes outside the illuminated wedge.
			for (let i = 0; i < count; i++) {
				if (groupSet.has(i)) continue;
				if (groupLinks) {
					// The whole disc stays in view: the other groups share what is left, in order.
					const full = Math.PI * 2;
					const at = (((nodes[i]!.a - mid) % full) + full) % full;
					const share = (at - ownHalf) / (full - ownHalf * 2);
					const left = halfW + 0.07;
					tAng[i] = nodes[i]!.a + left + share * (full - left * 2) - at;
					continue;
				}
				let d = nodes[i]!.a - mid;
				while (d > Math.PI) d -= Math.PI * 2;
				while (d < -Math.PI) d += Math.PI * 2;
				const absD = Math.abs(d);
				if (absD < halfW + 0.08) {
					const sign = d >= 0 ? 1 : -1;
					const pushed =
						sign *
						(halfW + 0.12 + (absD / Math.max(0.01, halfW + 0.08)) * 0.25);
					tAng[i] = nodes[i]!.a + (pushed - d);
				} else {
					tAng[i] = nodes[i]!.a;
				}
			}

			if (groupLinks) {
				camTargetRef.current = { k: 1, tx: 0, ty: 0 };
				startAnim();
				return;
			}

			const { w, h, cx, cy, maxR } = geomRef.current;
			let minX = Number.POSITIVE_INFINITY;
			let maxX = Number.NEGATIVE_INFINITY;
			let minY = Number.POSITIVE_INFINITY;
			let maxY = Number.NEGATIVE_INFINITY;
			for (const n of groupList) {
				const r = (tRad[n.i] ?? n.r) * maxR;
				const a = tAng[n.i] ?? n.a;
				const gx = cx + Math.cos(a) * r;
				const gy = cy + Math.sin(a) * r;
				if (gx < minX) minX = gx;
				if (gx > maxX) maxX = gx;
				if (gy < minY) minY = gy;
				if (gy > maxY) maxY = gy;
			}
			const bw = Math.max(90, maxX - minX);
			const bh = Math.max(90, maxY - minY);
			const pad = 0.88;
			const fitK = Math.min((w * pad) / bw, (h * pad) / bh);
			const k = Math.max(1.85, Math.min(3.2, fitK));
			const midX = (minX + maxX) / 2;
			const midY = (minY + maxY) / 2;
			camTargetRef.current = { k, tx: w / 2 - midX * k, ty: h / 2 - midY * k };
			startAnim();
		},
		[groupLinks, groups, nodes, startAnim, subgroups],
	);

	const resetCamera = useCallback(() => {
		lanesRef.current = [];
		computeFanTargets(null);
		camTargetRef.current = { k: 1, tx: 0, ty: 0 };
		startAnim();
	}, [computeFanTargets, startAnim]);

	// A click on a technology pins it (sidebar, lineage, permalink) and never
	// moves the camera or the layout (mz, 2026-12-16). Only a search jump flies.
	const selectNode = useCallback((idx: number) => {
		setHoverIdx(null);
		setPinnedIdx(idx);
	}, []);

	// Frame one cluster lane of the picked industry.
	const fitLaneCamera = useCallback(
		(code: string) => {
			const { w, h, cx, cy, maxR } = geomRef.current;
			const tAng = nodeTargetAngleRef.current;
			const tRad = nodeTargetRadiusRef.current;
			let minX = Number.POSITIVE_INFINITY;
			let maxX = Number.NEGATIVE_INFINITY;
			let minY = Number.POSITIVE_INFINITY;
			let maxY = Number.NEGATIVE_INFINITY;
			for (const n of nodes) {
				if (n.sub !== code) continue;
				const r = (tRad[n.i] ?? n.r) * maxR;
				const a = tAng[n.i] ?? n.a;
				const gx = cx + Math.cos(a) * r;
				const gy = cy + Math.sin(a) * r;
				minX = Math.min(minX, gx);
				maxX = Math.max(maxX, gx);
				minY = Math.min(minY, gy);
				maxY = Math.max(maxY, gy);
			}
			if (!Number.isFinite(minX)) return;
			// Room for the names, which run to the right of each dot.
			const bw = Math.max(120, maxX - minX + 180);
			const bh = Math.max(120, maxY - minY + 40);
			const k = Math.max(
				2.2,
				Math.min(MAX_ZOOM, Math.min((w * 0.92) / bw, (h * 0.92) / bh)),
			);
			const midX = (minX + maxX) / 2 + 60;
			const midY = (minY + maxY) / 2;
			camTargetRef.current = { k, tx: w / 2 - midX * k, ty: h / 2 - midY * k };
			startAnim();
		},
		[nodes, startAnim],
	);

	const openSub = useCallback(
		(code: string) => {
			setSelectedSub(code);
			setHoverSub(null);
			setHoverIdx(null);
			const group = subgroups.find((sg) => sg.code === code)?.group;
			if (group) fitGroupCamera(group, code);
			fitLaneCamera(code);
		},
		[fitGroupCamera, fitLaneCamera, subgroups],
	);

	const openGroup = useCallback(
		(code: string, idx: number | null = null) => {
			setHoverGroup(null);
			setSelectedGroup(code);
			setActiveLensId(null);
			setPinnedIdx(idx);
			setHoverIdx(null);
			setHoverSub(null);
			const sub = idx != null ? nodes[idx]?.sub : undefined;
			fitGroupCamera(code, sub ?? null);
			setSelectedSub(sub ?? null);
			if (sub) fitLaneCamera(sub);
		},
		[fitGroupCamera, fitLaneCamera, nodes],
	);

	// Cluster stage: a picked industry with clusters and none open yet.
	const clusterStageActive =
		industryFirst &&
		selectedGroup != null &&
		selectedSub == null &&
		pinnedIdx == null &&
		subgroups.some((sg) => sg.group === selectedGroup);

	// A cluster belongs to one industry: leaving the industry closes it.
	useEffect(() => {
		if (!selectedSub) return;
		const sg = subgroups.find((x) => x.code === selectedSub);
		if (!selectedGroup || sg?.group !== selectedGroup) {
			setSelectedSub(null);
			setHoverSub(null);
		}
	}, [selectedGroup, selectedSub, subgroups]);

	const jumpToNode = useCallback(
		(idx: number) => {
			const code = nodes[idx]?.groups?.[0];
			if (industryFirst && code) {
				openGroup(code, idx);
				return;
			}
			setActiveLensId(null);
			setSelectedGroup(null);
			setHoverGroup(null);
			setPinnedIdx(idx);
			fitBranchCamera(idx);
		},
		[fitBranchCamera, industryFirst, nodes, openGroup],
	);

	const unpinNode = useCallback(() => {
		setPinnedIdx(null);
		setHoverIdx(null);
	}, []);

	const stepInGroup = useCallback(
		(delta: -1 | 1) => {
			if (selectedGroupNodes.length === 0) return;
			const curPos =
				pinnedIdx != null
					? selectedGroupNodes.findIndex((n) => n.i === pinnedIdx)
					: -1;
			const nextPos =
				curPos < 0
					? delta > 0
						? 0
						: selectedGroupNodes.length - 1
					: (curPos + delta + selectedGroupNodes.length) %
						selectedGroupNodes.length;
			setHoverIdx(null);
			setPinnedIdx(selectedGroupNodes[nextPos]!.i);
		},
		[pinnedIdx, selectedGroupNodes],
	);

	const clearSelection = useCallback(() => {
		setPinnedIdx(null);
		setHoverIdx(null);
		setActiveLensId(null);
		setSelectedGroup(null);
		setSelectedSecondary(null);
		setHoverGroup(null);
		resetCamera();
	}, [resetCamera]);

	// Recompute world positions on resize
	useEffect(() => {
		const stage = stageRef.current;
		const canvas = canvasRef.current;
		if (!stage || !canvas) return;

		const updateLayout = () => {
			const dpr = window.devicePixelRatio || 1;
			// Not the box on screen: while the view comes in, that is still a little smaller.
			// The floors only guard a stage without a size: a larger one would stretch the drawing on a low screen.
			const w = Math.max(160, stage.clientWidth);
			const h = Math.max(160, stage.clientHeight);
			const [pw, ph] = [Math.round(w * dpr), Math.round(h * dpr)];
			// Setting a size clears the canvas and takes new memory, also when it is the same size.
			if (canvas.width !== pw) canvas.width = pw;
			if (canvas.height !== ph) canvas.height = ph;
			const cx = w / 2;
			const cy = h / 2;
			const maxR = Math.min(w, h) * 0.405;
			geomRef.current = { w, h, cx, cy, maxR };
			positionedRef.current = nodes.map((n, i) => {
				const r = (nodeRadiusRef.current[i] ?? n.r) * maxR;
				const a = nodeAngleRef.current[i] ?? n.a;
				return {
					...n,
					x: cx + Math.cos(a) * r,
					yPos: cy + Math.sin(a) * r,
					rad: groupLinks ? 1.8 + n.weight * 6.2 : 1.2 + n.weight * 3.8,
				};
			});
			drawRef.current();
		};

		updateLayout();
		const ro = new ResizeObserver(updateLayout);
		ro.observe(stage);
		return () => ro.disconnect();
	}, [nodes, groupLinks]);

	// What the drawing depends on has changed, not its size
	useEffect(() => draw(), [draw]);

	// Wheel zoom: proportional to deltaY so trackpad scrolls feel smooth and controlled
	// instead of jumping by a fixed multiplier on every event. Map convention:
	// wheel up or pinch out zooms in, wheel down or pinch in zooms out. At the
	// minimum zoom a downward scroll passes through and scrolls the page.
	useEffect(() => {
		const canvas = canvasRef.current;
		if (!canvas) return;
		const onWheel = (e: WheelEvent) => {
			if (e.deltaY > 0 && camRef.current.k <= 1.01) return;
			e.preventDefault();
			const rect = canvas.getBoundingClientRect();
			const sx = e.clientX - rect.left;
			const sy = e.clientY - rect.top;
			const dy = Math.max(-45, Math.min(45, e.deltaY));
			const sensitivity = e.ctrlKey ? 0.0065 : 0.002;
			const factor = Math.exp(-dy * sensitivity);
			zoomAt(factor, sx, sy, true);
		};
		canvas.addEventListener("wheel", onWheel, { passive: false });
		return () => canvas.removeEventListener("wheel", onWheel);
	}, [zoomAt]);

	// Update per-node fade targets & wedge spotlight
	useEffect(() => {
		const count = nodes.length;
		if (nodeVisRef.current.length !== count) {
			nodeVisRef.current = new Float32Array(count).fill(1);
			nodeTargetRef.current = new Float32Array(count).fill(1);
		}
		const target = nodeTargetRef.current;
		const lin = focusIdx != null ? lineageOf(focusIdx) : null;
		const neighbors =
			focusIdx != null && extraAdj
				? new Set((extraAdj[focusIdx] ?? []).map((e) => e.to))
				: null;
		for (let i = 0; i < count; i++) {
			if (lin) {
				target[i] =
					lin.anc.has(i) || lin.desc.has(i) || neighbors?.has(i) ? 1 : 0;
			} else if (overlayNodeSet && overlayNodeSet.size > 0) {
				target[i] = overlayNodeSet.has(i)
					? selectedSub && nodes[i]?.sub !== selectedSub
						? 0.3
						: 1
					: linkedSet.has(i)
						? 0.7
						: 0;
			} else {
				target[i] = 1;
			}
		}
		wedgeTargetRef.current =
			lin || (zoomOnGroupSelect && Boolean(selectedGroup)) ? 1 : 0;
		startAnim();
	}, [
		nodes.length,
		focusIdx,
		lineageOf,
		extraAdj,
		overlayNodeSet,
		zoomOnGroupSelect,
		selectedGroup,
		selectedSub,
		nodes,
		startAnim,
		linkedSet,
	]);

	const toggleFullscreen = useCallback(async () => {
		const el = rootRef.current;
		if (!el) return;
		if (document.fullscreenElement === el) {
			try {
				await document.exitFullscreen();
			} catch {
				setIsFullscreen(false);
			}
			return;
		}
		if (isFullscreen) {
			setIsFullscreen(false);
			return;
		}
		if (typeof el.requestFullscreen === "function") {
			try {
				await el.requestFullscreen();
				setIsFullscreen(true);
				return;
			} catch {
				// Fall back to CSS fixed overlay
			}
		}
		setIsFullscreen(true);
	}, [isFullscreen]);

	useEffect(() => {
		const onFsChange = () => {
			const el = rootRef.current;
			if (!el) return;
			if (document.fullscreenElement === el) setIsFullscreen(true);
			else if (document.fullscreenElement == null) setIsFullscreen(false);
		};
		document.addEventListener("fullscreenchange", onFsChange);
		return () => document.removeEventListener("fullscreenchange", onFsChange);
	}, []);

	// Initial slug or query param camera fit
	useEffect(() => {
		if (didInitialCameraRef.current) return;
		didInitialCameraRef.current = true;
		let targetIdx = initialIdx;
		if (
			targetIdx == null &&
			initialQueryParam &&
			typeof window !== "undefined"
		) {
			const params = new URLSearchParams(window.location.search);
			const qVal = params.get(initialQueryParam)?.trim().toLowerCase();
			if (qVal) {
				const found = nodeBySlug.get(qVal);
				if (found) {
					targetIdx = found.i;
					setPinnedIdx(found.i);
				}
			}
		}
		if (targetIdx != null) {
			jumpToNode(targetIdx);
			return;
		}
		// At once, not in a later frame: a re-render would cancel it and leave the arc closed.
		if (initialGroup && zoomOnGroupSelect) fitGroupCamera(initialGroup);
	}, [
		initialIdx,
		initialGroup,
		initialQueryParam,
		nodeBySlug,
		jumpToNode,
		fitGroupCamera,
		zoomOnGroupSelect,
	]);

	// Controlled external pinned slug sync (guarded by ref so callback churn never re-triggers)
	const prevControlledSlugRef = useRef<string | null | undefined>(controlledPinnedSlug);
	useEffect(() => {
		if (controlledPinnedSlug === prevControlledSlugRef.current) return;
		prevControlledSlugRef.current = controlledPinnedSlug;
		if (controlledPinnedSlug === undefined) return;
		if (controlledPinnedSlug === null) {
			setPinnedIdx(null);
			setHoverIdx(null);
			setActiveLensId(null);
			// The arc is the parent's to close. Stay in it when only the node closed.
			if (selectedGroup === null) resetCamera();
			return;
		}
		const found = nodeBySlug.get(controlledPinnedSlug);
		if (found) {
			setActiveLensId(null);
			setSelectedGroup(null);
			jumpToNode(found.i);
		}
	}, [controlledPinnedSlug, nodeBySlug, jumpToNode, resetCamera, selectedGroup]);

	// Notify parent when pinned node changes
	useEffect(() => {
		onPinnedChange?.(pinnedNode);
	}, [pinnedNode, onPinnedChange]);

	// Controlled external group sync (two-way sidebar <-> RadialAtlas)
	const prevControlledGroupRef = useRef<string | null | undefined>(controlledGroup);
	useEffect(() => {
		if (controlledGroup === prevControlledGroupRef.current) return;
		prevControlledGroupRef.current = controlledGroup;
		if (controlledGroup === undefined) return;
		if (controlledGroup === null) {
			// Already clear: this is our own change echoed back, so keep the pinned node.
			if (selectedGroup === null) return;
			setSelectedGroup(null);
			setPinnedIdx(null);
			resetCamera();
			return;
		}
		// Our own arc echoed back: it may have opened with a pinned node, so leave that alone.
		if (controlledGroup === selectedGroup) return;
		setActiveLensId(null);
		setPinnedIdx(null);
		setSelectedGroup(controlledGroup);
		if (zoomOnGroupSelect) {
			fitGroupCamera(controlledGroup);
		}
	}, [controlledGroup, selectedGroup, zoomOnGroupSelect, fitGroupCamera, resetCamera]);

	// Notify parent when active group/branch arc changes
	useEffect(() => {
		onGroupChange?.(selectedGroup);
	}, [selectedGroup, onGroupChange]);

	// Keyboard shortcuts: F fullscreen, Escape clear
	useEffect(() => {
		if (!shortcuts) return;
		const onKeyDown = (e: KeyboardEvent) => {
			const tag = (e.target as HTMLElement | null)?.tagName;
			const isTyping =
				tag === "INPUT" || tag === "TEXTAREA" || tag === "SELECT";
			if (topBar && !isTyping && e.key === "/" && !e.metaKey && !e.ctrlKey && !e.altKey) {
				e.preventDefault();
				searchInputRef.current?.focus();
				return;
			}
			if (
				topBar &&
				!isTyping &&
				(e.key === "f" || e.key === "F") &&
				!e.metaKey &&
				!e.ctrlKey &&
				!e.altKey
			) {
				e.preventDefault();
				void toggleFullscreen();
				return;
			}
			if (
				!isTyping &&
				selectedGroup &&
				selectedGroupNodes.length > 0 &&
				(e.key === "ArrowRight" ||
					e.key === "ArrowDown" ||
					e.key === "ArrowLeft" ||
					e.key === "ArrowUp")
			) {
				e.preventDefault();
				stepInGroup(e.key === "ArrowRight" || e.key === "ArrowDown" ? 1 : -1);
				return;
			}
			if (e.key === "Escape") {
				if (isFullscreen && !document.fullscreenElement) {
					e.preventDefault();
					setIsFullscreen(false);
					return;
				}
				if (controlledGroup !== undefined) {
					// The parent owns the selection and steps out of it. Ours is only the lens and the zoom.
					if (activeLensId != null) setActiveLensId(null);
					if (pinnedIdx == null && selectedGroup == null) resetCamera();
					return;
				}
				if (zoomOnGroupSelect && selectedGroup && pinnedIdx != null) {
					unpinNode();
					return;
				}
				if (
					pinnedIdx != null ||
					activeLensId != null ||
					selectedGroup != null ||
					camTargetRef.current.k > 1.01
				) {
					clearSelection();
				}
			}
		};
		window.addEventListener("keydown", onKeyDown);
		return () => window.removeEventListener("keydown", onKeyDown);
	}, [
		shortcuts,
		topBar,
		pinnedIdx,
		activeLensId,
		selectedGroup,
		selectedGroupNodes.length,
		zoomOnGroupSelect,
		isFullscreen,
		toggleFullscreen,
		stepInGroup,
		unpinNode,
		clearSelection,
		controlledGroup,
		resetCamera,
	]);

	useEffect(() => {
		return () => {
			if (rafRef.current != null) {
				cancelAnimationFrame(rafRef.current);
				rafRef.current = null;
			}
		};
	}, []);

	const findNearest = (
		sx: number,
		sy: number,
		restrictTo?: Set<number> | null,
	): number | null => {
		const { k, tx, ty } = camRef.current;
		const wx = (sx - tx) / k;
		const wy = (sy - ty) / k;
		let best: number | null = null;
		let bestD = (15 / k) * (15 / k);
		for (const n of positionedRef.current) {
			if (restrictTo && !restrictTo.has(n.i)) continue;
			const dx = n.x - wx;
			const dy = n.yPos - wy;
			const d2 = dx * dx + dy * dy;
			if (d2 < bestD) {
				bestD = d2;
				best = n.i;
			}
		}
		if (best != null) return best;

		// A bar on the rim is its node.
		if (groupLinks) {
			const { cx, cy, maxR } = geomRef.current;
			const r = Math.hypot(wx - cx, wy - cy);
			if (r >= maxR * 0.99 && r <= maxR * (RIM_BARS.start + RIM_BARS.length)) {
				const a = Math.atan2(wy - cy, wx - cx);
				let bestGap = 8 / k / r;
				for (const n of positionedRef.current) {
					if (restrictTo && !restrictTo.has(n.i)) continue;
					const turn = (nodeAngleRef.current[n.i] ?? n.a) - a;
					const gap = Math.abs(Math.atan2(Math.sin(turn), Math.cos(turn)));
					if (gap < bestGap) {
						bestGap = gap;
						best = n.i;
					}
				}
				if (best != null) return best;
			}
		}

		// Also allow hovering & clicking directly on rendered node title labels!
		for (const box of labelHitboxesRef.current) {
			if (restrictTo && !restrictTo.has(box.nodeIndex)) continue;
			if (
				sx >= box.x &&
				sx <= box.x + box.w &&
				sy >= box.y &&
				sy <= box.y + box.h
			) {
				return box.nodeIndex;
			}
		}
		return null;
	};

	// The cluster lane under a screen point: anywhere inside the lane's wedge,
	// not only on a dot, so a near miss never leaves the industry.
	const laneAt = (sx: number, sy: number): string | null => {
		const lanes = lanesRef.current;
		if (!selectedGroup || lanes.length === 0) return null;
		const { k, tx, ty } = camRef.current;
		const { cx, cy, maxR } = geomRef.current;
		const dx = (sx - tx) / k - cx;
		const dy = (sy - ty) / k - cy;
		const r = Math.hypot(dx, dy);
		if (r < maxR * 0.05 || r > maxR * 1.12) return null;
		const a = Math.atan2(dy, dx);
		for (const lane of lanes) {
			for (const turn of [-2, -1, 0, 1, 2]) {
				const t = a + turn * Math.PI * 2;
				if (t >= lane.start - 0.0175 && t <= lane.end + 0.0175) return lane.code;
			}
		}
		return null;
	};

	const findCompassHit = (sx: number, sy: number) => {
		for (const box of compassHitboxesRef.current) {
			if (
				sx >= box.x &&
				sx <= box.x + box.w &&
				sy >= box.y &&
				sy <= box.y + box.h
			) {
				return box;
			}
		}
		return null;
	};

	if (nodes.length === 0) return null;

	const hasAnyOverlay =
		activeLens != null || selectedGroup != null || selectedSecondary != null;
	const showPillSection =
		branches.length > 0 || groups.length > 0 || lenses.length > 0;
	// Inside an app that has its own title, search and lists, a phone gives the disc all the room.
	const embedded = fullViewport && hideSidebar && !isFullscreen;
	const hasBothTabs = branches.length > 0 && groups.length > 0;

	return (
		<div
			ref={rootRef}
			className={
				isFullscreen
					? "fixed inset-0 z-[100] flex h-dvh w-screen flex-col bg-ground p-4 text-ink | sm:p-5"
					: fullViewport
						? hideSidebar
							? "flex h-full min-h-0 min-w-0 max-w-full flex-col overflow-hidden bg-ground text-ink | md:p-4"
							: "flex min-w-0 max-w-full flex-col overflow-x-hidden rounded-xl border border-ink/15 bg-ground p-4 text-ink | sm:p-5 lg:h-[calc(100dvh-13rem)] lg:min-h-[580px]"
						: "rounded-xl border border-ink/15 bg-ground p-4 text-ink | sm:p-6"
			}
		>
			{/* Top bar */}
			{topBar && <div className={`${embedded ? "hidden md:flex short:!hidden" : "flex"} shrink-0 flex-wrap items-center justify-between gap-3 border-b border-ink/10 pb-3`}>
				<div>
					<h2 className="text-base font-medium tracking-tight text-ink">
						{title}
					</h2>
					<p className="mt-0.5 text-xs text-ink/65">{subtitle}</p>
				</div>
				<div className="flex flex-wrap items-center gap-2">
					<button
						type="button"
						onClick={() => void toggleFullscreen()}
						aria-label={translate(isFullscreen ? "Exit fullscreen" : "Enter fullscreen")}
						className="inline-flex items-center gap-1.5 rounded-full border border-ink/15 bg-ink/[0.04] px-2.5 py-1 text-xs text-ink/75 transition-colors hover:border-ink/40 hover:text-ink"
					>
						{isFullscreen ? (
							<Minimize2 className="h-3.5 w-3.5" />
						) : (
							<Maximize2 className="h-3.5 w-3.5" />
						)}
						<span className="hidden | sm:inline">
							{translate(isFullscreen ? "Exit" : "Fullscreen")}
						</span>
					</button>
					<div className="relative">
						<input
							ref={searchInputRef}
							type="search"
							value={query}
							onChange={(e) => {
								setQuery(e.target.value);
								setPinnedIdx(null);
							}}
							placeholder={searchPlaceholder}
							aria-label={searchPlaceholder}
							className="w-56 rounded-full border border-ink/15 bg-ink/[0.06] px-3.5 py-1 text-xs text-ink placeholder:text-ink/60 focus:border-ink/60 focus:outline-none"
						/>
						{query.trim() && searchMatches.length > 0 && (
							<div className="absolute right-0 top-8 z-20 w-64 rounded-lg border border-ink/15 bg-raised p-1 shadow-xl">
								{searchMatches.map((m) => (
									<button
										key={m.s}
										type="button"
										onClick={() => {
											setQuery("");
											jumpToNode(m.i);
										}}
										className="flex w-full items-baseline justify-between rounded-md px-2.5 py-1.5 text-left text-xs text-ink hover:bg-ink/10"
									>
										<span className="truncate font-medium">{m.t}</span>
										<span className="ml-2 shrink-0 tabular-nums text-ink/65">
											{m.metricLabel}
										</span>
									</button>
								))}
							</div>
						)}
					</div>
				</div>
			</div>}

			{/* Unified lens bar + pill row */}
			{showPillSection && (
				<div className={`${embedded ? "hidden md:block short:!hidden" : ""} ${topBar ? "mt-3" : ""} shrink-0 space-y-2 text-xs`}>
					<div className="flex flex-wrap items-center gap-1.5">
						<button
							type="button"
							aria-pressed={pinnedIdx == null && !hasAnyOverlay}
							onClick={clearSelection}
							className={`rounded-full border px-2.5 py-0.5 transition-colors ${
								pinnedIdx == null && !hasAnyOverlay
									? "border-ink bg-ink font-medium text-on-ink"
									: "border-ink/15 text-ink/70 hover:border-ink/40 hover:text-ink"
							}`}
						>
							{translate("All")} ({nodes.length.toLocaleString()})
						</button>
						{lenses.map((lens) => {
							if (lens.count === 0) return null;
							const active = activeLensId === lens.id;
							return (
								<button
									key={lens.id}
									type="button"
									aria-pressed={active}
									onClick={() => {
										setSelectedGroup(null);
										setHoverGroup(null);
										setActiveLensId((cur) =>
											cur === lens.id ? null : lens.id,
										);
										setPinnedIdx(null);
										setHoverIdx(null);
										resetCamera();
									}}
									style={
										active
											? {
													borderColor: lens.color,
													backgroundColor: lens.color,
													color: "#000",
												}
											: undefined
									}
									className={`inline-flex items-center gap-1.5 rounded-full border px-2.5 py-0.5 tabular-nums transition-colors ${
										active
											? "font-medium"
											: "border-ink/15 text-ink/75 hover:border-ink/40 hover:text-ink"
									}`}
								>
									<span
										className="h-1.5 w-1.5 rounded-full"
										style={{ backgroundColor: active ? "#000" : lens.color }}
									/>
									{lens.label} <span className="opacity-60">{lens.count}</span>
								</button>
							);
						})}

						{branchesMode === "select" && branches.length > 0 && (
							<>
								<span aria-hidden className="mx-0.5 h-3.5 w-px bg-ink/15" />
								<select
									aria-label={`Filter by ${branchesTabLabel.toLowerCase()}`}
									value={
										pinnedIdx != null &&
										branches.some((b) => b.nodeIndex === pinnedIdx)
											? String(pinnedIdx)
											: ""
									}
									onChange={(e) => {
										const val = e.target.value;
										if (!val) {
											clearSelection();
											return;
										}
										selectNode(Number(val));
									}}
									style={
										pinnedIdx != null &&
										branches.some((b) => b.nodeIndex === pinnedIdx)
											? { borderColor: INK, color: INK }
											: undefined
									}
									className="max-w-[14rem] cursor-pointer rounded-full border border-ink/15 bg-raised px-3 py-0.5 text-xs text-ink/80 transition-colors hover:border-ink/40 focus:border-ink/60 focus:outline-none"
								>
									<option value="">
										All {branchesTabLabel.toLowerCase()} ({branches.length})
									</option>
									{branches.map((b) => (
										<option key={b.nodeIndex} value={String(b.nodeIndex)}>
											{b.label} ({b.count ?? nodes[b.nodeIndex]?.sz ?? 0})
										</option>
									))}
								</select>
							</>
						)}

						{groupsMode === "select" && groups.length > 0 && (
							<>
								{branchesMode !== "select" && (
									<span aria-hidden className="mx-0.5 h-3.5 w-px bg-ink/15" />
								)}
								<select
									aria-label={translate("Filter by {label}", { label: groupsTabLabel.toLowerCase() })}
									value={selectedGroup ?? ""}
									onChange={(e) => {
										const code = e.target.value;
										if (!code) {
											clearSelection();
											return;
										}
										setHoverGroup(null);
										setSelectedGroup(code);
										setActiveLensId(null);
										setPinnedIdx(null);
										setHoverIdx(null);
										if (zoomOnGroupSelect) {
											fitGroupCamera(code);
										} else {
											resetCamera();
										}
									}}
									style={
										selectedGroup
											? {
													borderColor: activeOverlayColor,
													color: INK,
												}
											: undefined
									}
									className="max-w-[15rem] cursor-pointer rounded-full border border-ink/15 bg-raised px-3 py-0.5 text-xs text-ink/80 transition-colors hover:border-ink/40 focus:border-ink/60 focus:outline-none"
								>
									<option value="">
										{translate("All {label}", { label: groupsTabLabel.toLowerCase() })} ({groups.length})
									</option>
									{[...groups]
										.sort((a, b) => a.label.localeCompare(b.label))
										.map((g) => (
										<option key={g.code} value={g.code}>
											{g.label} ({g.count})
										</option>
									))}
								</select>
							</>
						)}

						{secondaryFilter && secondaryFilter.options.length > 0 && (
							<select
								aria-label={`Filter by ${secondaryFilter.label.toLowerCase()}`}
								value={selectedSecondary ?? ""}
								onChange={(e) => {
									const code = e.target.value;
									setSelectedSecondary(code || null);
									setActiveLensId(null);
									setPinnedIdx(null);
									setHoverIdx(null);
									if (!code && !selectedGroup) {
										resetCamera();
									}
								}}
								style={
									selectedSecondary
										? {
												borderColor: secondaryFilter.color ?? INK,
												color: INK,
											}
										: undefined
								}
								className="max-w-[13rem] cursor-pointer rounded-full border border-ink/15 bg-raised px-3 py-0.5 text-xs text-ink/80 transition-colors hover:border-ink/40 focus:border-ink/60 focus:outline-none"
							>
								<option value="">
									All {secondaryFilter.label.toLowerCase()} (
									{secondaryFilter.options.length})
								</option>
								{[...secondaryFilter.options]
									.sort((a, b) => a.label.localeCompare(b.label))
									.map((opt) => (
									<option key={opt.code} value={opt.code}>
										{opt.label} ({opt.count})
									</option>
								))}
							</select>
						)}

						{hasBothTabs && groupsMode === "pills" && (
							<>
								<span aria-hidden className="mx-0.5 h-3.5 w-px bg-ink/15" />
								<div
									role="tablist"
									aria-label="Filter pill group"
									className="inline-flex rounded-full border border-ink/15 bg-ink/[0.03] p-0.5"
								>
									<button
										type="button"
										role="tab"
										aria-selected={pillTab === "branches"}
										onClick={() => setPillTab("branches")}
										className={`rounded-full px-2.5 py-0.5 text-[11px] transition-colors ${
											pillTab === "branches"
												? "bg-ink/15 font-medium text-ink"
												: "text-ink/65 hover:text-ink"
										}`}
									>
										{branchesTabLabel}{" "}
										<span className="opacity-60">{branches.length}</span>
									</button>
									<button
										type="button"
										role="tab"
										aria-selected={pillTab === "groups"}
										onClick={() => setPillTab("groups")}
										className={`rounded-full px-2.5 py-0.5 text-[11px] transition-colors ${
											pillTab === "groups"
												? "bg-ink/15 font-medium text-ink"
												: "text-ink/65 hover:text-ink"
										}`}
									>
										{groupsTabLabel}{" "}
										<span className="opacity-60">{groups.length}</span>
									</button>
								</div>
							</>
						)}
					</div>

					{/* Active pill set */}
					{((branchesMode === "pills" && branches.length > 0) ||
						(groupsMode === "pills" && groups.length > 0)) && (
						<div className="flex flex-wrap items-center gap-1.5">
							{(pillTab === "branches" && branches.length > 0) ||
							groups.length === 0
								? branches.map((b) => {
										const root = nodes[b.nodeIndex];
										if (!root) return null;
										const active = pinnedIdx === root.i;
										return (
											<button
												key={`${root.s}-${b.label}`}
												type="button"
												onMouseEnter={() => {
													if (pinnedIdx == null) setHoverIdx(root.i);
												}}
												onMouseLeave={() => {
													if (pinnedIdx == null)
														setHoverIdx((cur) => (cur === root.i ? null : cur));
												}}
												onClick={() => {
													if (active) clearSelection();
													else selectNode(root.i);
												}}
												className={`inline-flex items-center gap-1.5 rounded-full border px-2.5 py-0.5 tabular-nums transition-colors ${
													active
														? "border-ink bg-ink font-medium text-on-ink"
														: "border-ink/15 text-ink/75 hover:border-ink/40 hover:text-ink"
												}`}
											>
												{b.color && (
													<span
														className="h-1.5 w-1.5 rounded-full"
														style={{
															backgroundColor: active ? "#000" : b.color,
														}}
													/>
												)}
												{b.label}{" "}
												<span className="opacity-55">{b.count ?? root.sz}</span>
											</button>
										);
									})
								: groups.slice(0, maxGroupPills).map((g) => {
										const active = selectedGroup === g.code;
										const pillColor = g.color ?? "#34d399";
										return (
											<button
												key={g.code}
												type="button"
												onMouseEnter={() => {
													if (pinnedIdx == null && !activeLens)
														setHoverGroup(g.code);
												}}
												onMouseLeave={() => {
													setHoverGroup((cur) => (cur === g.code ? null : cur));
												}}
												onClick={() => {
													if (active) {
														clearSelection();
													} else {
														setHoverGroup(null);
														setSelectedGroup(g.code);
														setActiveLensId(null);
														setPinnedIdx(null);
														setHoverIdx(null);
														if (zoomOnGroupSelect) {
															fitGroupCamera(g.code);
														} else {
															resetCamera();
														}
													}
												}}
												style={
													active
														? {
																borderColor: pillColor,
																backgroundColor: pillColor,
																color: "#000",
															}
														: undefined
												}
												className={`inline-flex items-center gap-1.5 rounded-full border px-2.5 py-0.5 tabular-nums transition-colors ${
													active
														? "font-medium"
														: "border-ink/15 text-ink/75 hover:border-ink/40 hover:text-ink"
												}`}
											>
												{g.color && (
													<span
														className="h-1.5 w-1.5 rounded-full"
														style={{
															backgroundColor: active ? "#000" : g.color,
														}}
													/>
												)}
												{g.label} <span className="opacity-55">{g.count}</span>
											</button>
										);
									})}
						</div>
					)}
				</div>
			)}

			{/* Main split: Canvas left, detail sidebar right */}
			<div
				className={`${embedded ? "md:mt-3" : "mt-3"} grid grid-cols-1 gap-4 | ${hideSidebar ? "" : "lg:grid-cols-[minmax(0,1fr)_380px]"} lg:gap-0 ${
					isFullscreen || fullViewport ? "min-h-0 flex-1" : ""
				}`}
			>
				<div
					ref={stageRef}
					className={
						embedded
							? "relative h-full min-h-0 w-full overflow-hidden rounded-lg"
							: isFullscreen || fullViewport
							? "relative h-[460px] w-full overflow-hidden rounded-lg | sm:h-[560px] lg:h-full lg:min-h-0"
							: "relative h-[460px] w-full overflow-hidden rounded-lg | sm:h-[620px]"
					}
				>
					<canvas
						ref={canvasRef}
						role="img"
						aria-label={canvasAriaLabel}
						className={`block h-full w-full ${pointerClickable ? "cursor-pointer" : "cursor-grab active:cursor-grabbing"}`}
						// In a page, a swipe at 100% scrolls it. Zoomed in, or as a screen of its own, it moves the disc.
						style={{ touchAction: zoomedIn || embedded ? "none" : "pan-y" }}
						onPointerCancel={(e) => {
							fingersRef.current.delete(e.pointerId);
							dragRef.current.active = false;
							setHoverIdx(null);
							setHoverGroup(null);
						}}
						onPointerDown={(e) => {
							e.currentTarget.setPointerCapture(e.pointerId);
							const fingers = fingersRef.current;
							fingers.set(e.pointerId, { x: e.clientX, y: e.clientY });
							traceRef.current = [];
							dragRef.current = {
								active: fingers.size === 1,
								moved: fingers.size > 1,
								sx: e.clientX,
								sy: e.clientY,
								stx: camRef.current.tx,
								sty: camRef.current.ty,
							};
						}}
						onPointerMove={(e) => {
							const rect = e.currentTarget.getBoundingClientRect();
							const fingers = fingersRef.current;
							const was = fingers.get(e.pointerId);
							if (was) {
								const is = { x: e.clientX, y: e.clientY };
								fingers.set(e.pointerId, is);
								const other = [...fingers].find(([id]) => id !== e.pointerId)?.[1];
								if (other) {
									const before = Math.hypot(was.x - other.x, was.y - other.y);
									const after = Math.hypot(is.x - other.x, is.y - other.y);
									if (before > 0 && after > 0)
										zoomAt(
											after / before,
											(is.x + other.x) / 2 - rect.left,
											(is.y + other.y) / 2 - rect.top,
											true,
										);
									return;
								}
								traceRef.current = [...traceRef.current.slice(-7), { ...is, at: performance.now() }];
							}
							if (dragRef.current.active) {
								const dx = e.clientX - dragRef.current.sx;
								const dy = e.clientY - dragRef.current.sy;
								if (!dragRef.current.moved && (Math.abs(dx) > 3 || Math.abs(dy) > 3)) {
									// It moves from here, wherever the camera was on its way to.
									Object.assign(dragRef.current, {
										moved: true,
										sx: e.clientX,
										sy: e.clientY,
										stx: camRef.current.tx,
										sty: camRef.current.ty,
									});
									return;
								}
								if (camRef.current.k > 1 && dragRef.current.moved) {
									const { w, h } = geomRef.current;
									const k = camRef.current.k;
									const maxPanX = w * (k - 0.35);
									const maxPanY = h * (k - 0.35);
									const next = {
										...camRef.current,
										tx: Math.max(
											-maxPanX,
											Math.min(w * 0.65, dragRef.current.stx + dx),
										),
										ty: Math.max(
											-maxPanY,
											Math.min(h * 0.65, dragRef.current.sty + dy),
										),
									};
									camRef.current = next;
									camTargetRef.current = { ...next };
									draw();
									return;
								}
							}
							const sx = e.clientX - rect.left;
							const sy = e.clientY - rect.top;
							const idx = findNearest(sx, sy, activeInteractiveSet);
							if (
								industryFirst &&
								!activeLens &&
								selectedGroup == null &&
								pinnedIdx == null
							) {
								// Overview: a dot points at its industry, not at itself.
								const code = idx != null ? nodes[idx]?.groups?.[0] : undefined;
								if (hoverIdx != null) setHoverIdx(null);
								if (code) {
									if (!pointerClickable) setPointerClickable(true);
									if (hoverGroup !== code) setHoverGroup(code);
									return;
								}
							} else if (clusterStageActive) {
								// Industry: a dot points at its cluster, not at itself.
								if (hoverIdx != null) setHoverIdx(null);
								const lane = findCompassHit(sx, sy);
								const sub =
									(idx != null ? nodes[idx]?.sub : undefined) ??
									(lane?.kind === "lane" ? lane.code : undefined) ??
									laneAt(sx, sy) ??
									undefined;
								setPointerClickable(Boolean(sub));
								if (hoverSub !== (sub ?? null)) setHoverSub(sub ?? null);
								return;
							} else if (idx !== hoverIdx) setHoverIdx(idx);
							if (idx != null && !(industryFirst && selectedGroup == null)) {
								if (!pointerClickable) setPointerClickable(true);
								if (hoverGroup != null) setHoverGroup(null);
								return;
							}
							// Check outer compass rim labels and cluster labels
							if ((pinnedIdx == null || groupLinks) && !activeLens) {
								const compass = findCompassHit(sx, sy);
								setPointerClickable(Boolean(compass));
								if (compass?.kind === "subgroup") return;
								if (compass?.kind === "group") {
									if (hoverGroup !== compass.code) setHoverGroup(compass.code);
									return;
								}
								if (compass?.kind === "branch") {
									if (hoverIdx !== compass.nodeIndex)
										setHoverIdx(compass.nodeIndex);
									return;
								}
								if (hoverGroup != null) setHoverGroup(null);
							} else if (pointerClickable) {
								setPointerClickable(false);
							}
						}}
						onPointerUp={(e) => {
							const wasMoved = dragRef.current.moved;
							const wasDrag = dragRef.current.active;
							dragRef.current.active = false;
							const fingers = fingersRef.current;
							fingers.delete(e.pointerId);
							const left = [...fingers.values()][0];
							if (left) {
								// One finger of a pinch is still down: it goes on as a drag.
								traceRef.current = [];
								dragRef.current = {
									active: true,
									moved: true,
									sx: left.x,
									sy: left.y,
									stx: camRef.current.tx,
									sty: camRef.current.ty,
								};
								return;
							}
							if (wasMoved) {
								const now = performance.now();
								const recent = traceRef.current.filter((p) => now - p.at < FLICK_MS);
								const first = recent[0];
								const end = recent[recent.length - 1];
								const cam = camRef.current;
								if (wasDrag && cam.k > 1 && first && end && end.at - first.at >= 8) {
									// Set this far ahead, the camera leaves with the speed the finger had.
									const reach = 1000 / (end.at - first.at) / CAMERA_RATE;
									const { w, h } = geomRef.current;
									camTargetRef.current = {
										k: cam.k,
										tx: Math.max(-w * (cam.k - 0.35), Math.min(w * 0.65, cam.tx + (end.x - first.x) * reach)),
										ty: Math.max(-h * (cam.k - 0.35), Math.min(h * 0.65, cam.ty + (end.y - first.y) * reach)),
									};
									startAnim();
								}
								return;
							}
							const rect = e.currentTarget.getBoundingClientRect();
							const sx = e.clientX - rect.left;
							const sy = e.clientY - rect.top;
							const idx = findNearest(sx, sy, activeInteractiveSet);
							if (
								industryFirst &&
								!activeLens &&
								selectedGroup == null &&
								pinnedIdx == null
							) {
								const code = idx != null ? nodes[idx]?.groups?.[0] : undefined;
								if (code) {
									openGroup(code);
									return;
								}
							}
							if (clusterStageActive) {
								const lane = findCompassHit(sx, sy);
								const sub =
									(idx != null ? nodes[idx]?.sub : undefined) ??
									(lane?.kind === "lane" ? lane.code : undefined) ??
									laneAt(sx, sy) ??
									undefined;
								if (sub) {
									openSub(sub);
									return;
								}
								// A click outside every cluster clears the selection.
								clearSelection();
								return;
							}
							if (
								idx == null &&
								selectedSub &&
								selectedGroup &&
								pinnedIdx == null
							) {
								// Back up one level: from the cluster to its industry.
								const lane = findCompassHit(sx, sy);
								const target =
									(lane?.kind === "lane" ? lane.code : null) ?? laneAt(sx, sy);
								if (target && target !== selectedSub) {
									openSub(target);
									return;
								}
								if (target === selectedSub) return;
								// Outside the industry: clear the selection.
								clearSelection();
								return;
							}
							if (idx == null) {
								if ((pinnedIdx == null || groupLinks) && !activeLens) {
									const compass = findCompassHit(sx, sy);
									if (compass?.kind === "subgroup") {
										// Zoom into the cluster until its technologies are named.
										const k = camTargetRef.current.k;
										zoomAt(Math.max(1.2, 3.4 / k), sx, sy);
										return;
									}
									if (
										compass?.kind === "group" &&
										(selectedGroup == null || groupLinks)
									) {
										setHoverGroup(null);
										setSelectedGroup(compass.code);
										setActiveLensId(null);
										setPinnedIdx(null);
										setHoverIdx(null);
										if (zoomOnGroupSelect) fitGroupCamera(compass.code);
										else resetCamera();
										return;
									}
									if (compass?.kind === "branch") {
										selectNode(compass.nodeIndex);
										return;
									}
								}
								if (pinnedIdx != null) {
									unpinNode();
									return;
								}
								if (
									pinnedIdx != null ||
									hasAnyOverlay ||
									camTargetRef.current.k > 1.01
								) {
									clearSelection();
								}
								return;
							}
							if (idx === pinnedIdx) {
								unpinNode();
							} else {
								selectNode(idx);
							}
						}}
						onPointerLeave={() => {
							// A finger that lifts also leaves. The other one of a pinch is still dragging.
							if (fingersRef.current.size > 0) return;
							dragRef.current.active = false;
							setHoverIdx(null);
							setHoverSub(null);
							setHoverGroup(null);
							setPointerClickable(false);
						}}
						onDoubleClick={(e) => {
							const rect = e.currentTarget.getBoundingClientRect();
							zoomAt(1.6, e.clientX - rect.left, e.clientY - rect.top);
						}}
					/>

					{placedCallouts.map((c) => (
						<button
							key={c.slug}
							ref={(el) => {
								if (el) calloutEls.current.set(c.slug, el);
								else calloutEls.current.delete(c.slug);
							}}
							type="button"
							onClick={() => jumpToNode(c.node.i)}
							onMouseEnter={() => setHoverIdx(c.node.i)}
							onMouseLeave={() => setHoverIdx(null)}
							onFocus={() => setHoverIdx(c.node.i)}
							onBlur={() => setHoverIdx(null)}
							className={`absolute ${c.corner.className} w-[calc(50%-12px)] max-w-[210px] rounded-lg border bg-raised px-2.5 py-1.5 text-left text-xs leading-snug transition-colors hover:bg-lift`}
							style={{
								borderColor: tint(groupColor.get(c.node.groups?.[0] ?? "") ?? INK, 0.6),
							}}
						>
							<span className="block text-[11px] text-ink/75">{c.fact}</span>
							<span className="block font-medium text-ink line-clamp-2">{c.name}</span>
						</button>
					))}

					{/* Floating clear pill + overlay context banner (hidden in ?clean=1 capture mode) */}
					{!cleanCapture && (pinnedIdx != null || hasAnyOverlay) && (
						<div className="absolute left-3 top-3 flex flex-wrap items-center gap-2 pr-3">
							<button
								type="button"
								onClick={clearSelection}
								className="inline-flex items-center gap-1.5 rounded-full border border-ink/20 bg-ground/90 px-3 py-1 text-xs text-ink/85 backdrop-blur transition-colors hover:border-ink/50 hover:text-ink"
							>
								<X className="h-3 w-3" />
								<span>{translate("Clear selection")}</span>
							</button>
							{pinnedIdx == null && hasAnyOverlay && (
								<span className="hidden rounded-full border border-ink/10 bg-ground/85 px-3 py-1 text-[11px] text-ink/70 backdrop-blur | sm:inline-block">
									{activeLens
										? activeLens.banner
										: selectedGroup || selectedSecondary
											? `${[
													selectedGroup
														? (groups.find((g) => g.code === selectedGroup)
																?.label ?? selectedGroup)
														: null,
													selectedSecondary
														? (secondaryFilter?.options.find(
																(o) => o.code === selectedSecondary,
															)?.label ?? selectedSecondary)
														: null,
												]
													.filter(Boolean)
													.join(
														" · ",
													)} (${overlayNodeSet?.size ?? 0}) · ${
														clusterStageActive
															? translate("pick a cluster")
															: selectedSub
																? `${subgroups.find((sg) => sg.code === selectedSub)?.label ?? ""} · ${translate("click any dot")}`
																: translate("click any dot")
													}`
											: null}
								</span>
							)}
						</div>
					)}

					{/* Floating zoom controls (hidden in ?clean=1 capture mode) */}
					{!cleanCapture && (
						<div className={`absolute bottom-3 right-3 items-center gap-1 ${embedded && !zoomedIn ? "hidden md:flex" : "flex"} rounded-full border border-ink/15 bg-ground/90 px-1.5 py-1 text-xs backdrop-blur`}>
							<button
								type="button"
								onClick={() =>
									zoomAt(1 / 1.35, geomRef.current.w / 2, geomRef.current.h / 2)
								}
								aria-label={translate("Zoom out")}
								className="h-8 w-8 rounded-full text-ink/80 hover:bg-ink/10 hover:text-ink"
							>
								−
							</button>
							{/* Its text comes from `showZoom` */}
							<span ref={zoomLabelRef} className="min-w-[3rem] text-center text-[11px] tabular-nums text-ink/70" />
							<button
								type="button"
								onClick={() =>
									zoomAt(1.35, geomRef.current.w / 2, geomRef.current.h / 2)
								}
								aria-label={translate("Zoom in")}
								className="h-8 w-8 rounded-full text-ink/80 hover:bg-ink/10 hover:text-ink"
							>
								+
							</button>
							{zoomedIn && (
								<button
									type="button"
									onClick={clearSelection}
									className="ml-0.5 rounded-full border border-ink/15 px-2 py-0.5 text-[11px] text-ink/75 hover:border-ink/40 hover:text-ink"
								>
									{translate("Reset")}
								</button>
							)}
						</div>
					)}

				</div>

				{/* Right detail sidebar */}
				{!hideSidebar && renderSidebar && (
					<aside
						className={`min-w-0 max-w-full break-words border-t border-ink/10 pt-4 | lg:overflow-y-auto lg:border-l lg:border-t-0 lg:pl-5 lg:pt-1 ${
							isFullscreen || fullViewport
								? "lg:h-full lg:min-h-0"
								: "lg:h-[620px]"
						}`}
					>
						{renderSidebar({
							focusNode,
							pinnedNode,
							selectedGroup,
							selectedSecondary,
							selectedGroupNodes,
							focusChain,
							focusChildren,
							focusNeighbors,
							selectNode,
							unpinNode,
							stepInGroup,
							clearSelection,
						})}
					</aside>
				)}
			</div>
		</div>
	);
}

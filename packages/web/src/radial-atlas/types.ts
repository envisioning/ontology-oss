import type { ReactNode } from "react";

/**
 * Domain-agnostic node for the shared <RadialAtlas> canvas engine.
 * Used by both /vocab (radius = origin year, 1940 -> now) and /research/graph
 * (radius = TRL 9 -> 2, proven core to frontier rim).
 */
export type RadialAtlasNode = {
	/** Compact 0..N-1 index (must match array position). */
	i: number;
	/** Unique slug identifier. */
	s: string;
	/** Display title. */
	t: string;
	/** Normalized radius in [0.06, 1.0] (distance from center). */
	r: number;
	/** Primary radial metric value (e.g. origin year or TRL 1..9) for labels & sorting. */
	metric: number;
	/** Compact label suffix shown on focused/ancestor nodes (e.g. "2017" or "TRL 7"). */
	metricLabel: string;
	/** Visual weight in [0, 1] (e.g. generality or semantic centrality) for dot size & LOD priority. */
	weight: number;
	/** Parent node index in the radial tree (-1 if root). */
	p: number;
	/** Base radial angle in radians (-PI/2 to 3PI/2). */
	a: number;
	/** Subtree size including self. */
	sz: number;
	/** Trending score (0 = not trending, 1..100 = active momentum). */
	tr: number;
	/** Optional per-node base color hex/rgba (falls back to nodeColor callback). */
	color?: string;
	/** Optional group codes this node belongs to (e.g. industry codes, hub slugs). */
	groups?: string[];
	/** Short summary for hover/focus display. */
	d: string;
	/** Whether to draw a double-ring "foundation / anchor" waypoint marker. */
	anchorRing?: boolean;
	/** Draw the dot as a ring, for an item that is not verified. */
	hollow?: boolean;
	/** Optional subgroup code (a cluster inside the node's primary group). */
	sub?: string;
};

/** A cluster inside a group: the middle zoom level (group > subgroup > node). */
export type RadialAtlasSubgroup = {
	code: string;
	group: string;
	label: string;
	color?: string;
};

/** Concentric reference ring drawn in world space with a screen-space label at 12 o'clock. */
export type RadialAtlasRing = {
	r: number;
	label: string;
	/** Optional plain-English zone hint (e.g. "Proven", "Pilot", "Frontier"). */
	zone?: string;
	solid?: boolean;
};

/** Named branch pill & optional outer compass label around the 360° rim. */
export type RadialAtlasBranch = {
	nodeIndex: number;
	label: string;
	count?: number;
	color?: string;
	/** Optional explicit compass angle (defaults to the node's live animated angle). */
	compassAngle?: number;
};

/** Filterable group pill (e.g. Industries on Vocab, Hubs/Fields on Research). */
export type RadialAtlasGroup = {
	code: string;
	label: string;
	count: number;
	color?: string;
	/** Optional representative angle for compass labels when in group mode. */
	compassAngle?: number;
	/** Optional slice of the circle the group occupies, for the rim arc. */
	span?: { start: number; end: number };
};

/** Constellation overlay lens (e.g. "Trending", "In Research", "Cross-Hub"). */
export type RadialAtlasLens = {
	id: string;
	label: string;
	count: number;
	/** Hex accent color for active pill, dots, halos, and labels (e.g. "#34d399", "#60a5fa"). */
	color: string;
	/** Lighter text tint for canvas labels (defaults to color). */
	labelColor?: string;
	title?: string;
	/** Context banner shown on canvas when this lens is active. */
	banner: string;
	/** Predicate selecting nodes in this constellation. */
	match: (node: RadialAtlasNode) => boolean;
	/** Optional tiering for dot/halo intensity (e.g. Trending heat tiers). */
	tierOf?: (node: RadialAtlasNode) => 0 | 1 | 2;
};

/** Optional extra undirected edge [nodeA, nodeB, strength] drawn on focus. */
export type RadialAtlasExtraEdge = readonly [number, number, number];

/** A card beside the disc with a line to its node. At most four: one per corner. */
export type RadialAtlasCallout = { slug: string; fact: string; name: string };

/** With `groupLinks`, an edge this strong is a dependency and drawn heavier than any other. */
export const DEPENDENCY = 0.75;

export type RadialAtlasSecondaryFilter<
	N extends RadialAtlasNode = RadialAtlasNode,
> = {
	label: string;
	options: Array<{ code: string; label: string; count: number }>;
	color?: string;
	match: (node: N, code: string) => boolean;
};

export type RadialAtlasSidebarContext<
	N extends RadialAtlasNode = RadialAtlasNode,
> = {
	focusNode: N | null;
	pinnedNode: N | null;
	selectedGroup: string | null;
	selectedSecondary: string | null;
	/** Nodes belonging to the active selectedGroup / selectedSecondary, sorted by metric descending (e.g. TRL 9 -> 2). */
	selectedGroupNodes: N[];
	focusChain: N[];
	focusChildren: N[];
	/** Direct semantic neighbors from extraEdges sorted by similarity descending. */
	focusNeighbors: Array<{ node: N; similarity: number }>;
	selectNode: (idx: number) => void;
	/** Unpin the current node while staying locked inside the active group/domain. */
	unpinNode: () => void;
	/** Step forward (+1) or backward (-1) through the locked group's ordered nodes. */
	stepInGroup: (delta: -1 | 1) => void;
	clearSelection: () => void;
};

export type RadialAtlasProps<N extends RadialAtlasNode = RadialAtlasNode> = {
	nodes: N[];
	rings: RadialAtlasRing[];
	/** Optional undirected semantic edges drawn as arcs when a node is focused. */
	extraEdges?: RadialAtlasExtraEdge[];
	/** Top bar title & subtitle. */
	title: string;
	subtitle: string;
	searchPlaceholder: string;
	/** Gives the words of the atlas itself in the language of the app; `{name}` takes a value */
	translate?: (text: string, vars?: Record<string, string | number>) => string;
	canvasAriaLabel: string;
	/** Named branch pills (and outer compass labels). */
	branches?: RadialAtlasBranch[];
	branchesTabLabel?: string;
	/** Render branches as a pill row (default) or a compact native <select> in the top lens bar. */
	branchesMode?: "pills" | "select";
	/** Filterable group pills (e.g. Industries or Hubs). */
	groups?: RadialAtlasGroup[];
	groupsTabLabel?: string;
	/** Render groups as a pill row (default) or a compact native <select> in the top lens bar. */
	groupsMode?: "pills" | "select";
	/** Base opacity for resting tree edges at 100% overview (default 0.14). */
	restingEdgeAlpha?: number;
	/** Lens ID that should also draw cross-group convergence chords from extraEdges. */
	convergenceLensId?: string;
	/** Default active pill tab when both branches and groups are provided. */
	defaultPillTab?: "branches" | "groups";
	/** Whether to draw group compass labels around the rim instead of branch labels. */
	compassMode?: "branches" | "groups";
	/**
	 * What the overview (100% zoom, nothing selected) names: the heaviest nodes
	 * (default) or only the groups on the rim, larger and in their colours.
	 * "groups" needs compassMode "groups".
	 */
	overviewLabels?: "nodes" | "groups";
	/**
	 * Clusters inside groups. With overviewLabels "groups", zooming in from the
	 * group level names these before any node, at the centre of their nodes.
	 */
	subgroups?: RadialAtlasSubgroup[];
	/** Fan open and zoom the camera into a group's wedge when a group pill is clicked. */
	zoomOnGroupSelect?: boolean;
	/**
	 * Show how groups link: the open or hovered group draws all its extraEdges through the disc, a
	 * bar on the rim shows each node's number of links, and an open group fans out with the whole
	 * disc still in view.
	 */
	groupLinks?: boolean;
	/** Facts shown at rest in the corners, where they clear the disc. */
	callouts?: RadialAtlasCallout[];
	/** Max number of group pills rendered in the pill row. */
	maxGroupPills?: number;
	/** Constellation lenses (Trending, In Research, Cross-Hub, etc.). */
	lenses?: RadialAtlasLens[];
	/** Optional second compact <select> filter in the top lens bar (e.g. Regions). */
	secondaryFilter?: RadialAtlasSecondaryFilter<N>;
	/** Custom base color function for nodes/edges when not in an overlay or focus state. */
	getNodeColor?: (node: N, alpha: number) => string;
	/** Pre-select and focus this slug on mount. */
	initialSlug?: string;
	/** Pre-select and zoom to this group/domain code on mount (e.g. from /research/[slug]). */
	initialGroup?: string;
	/** Also check URL query param on mount (e.g. "term" or "tech"). */
	initialQueryParam?: string;
	/** Optional callback when pinned node changes (for URL syncing, analytics, etc.). */
	onPinnedChange?: (node: N | null) => void;
	/** Optional callback when active group/branch arc changes. */
	onGroupChange?: (groupCode: string | null) => void;
	/** Optional external pinned slug (for browser popstate handling). */
	controlledPinnedSlug?: string | null;
	/** Nodes to mark on the canvas from outside (hover in a list), without moving focus. */
	litSlugs?: readonly string[];
	/** Something with no dot of its own, such as an open signal: it stands in the centre, with a line to each lit node. Its name. */
	litFrom?: string | null;
	/** Optional external group code to zoom into (two-way sidebar sync). */
	controlledGroup?: string | null;
	/** Fill the viewport height below the site nav. */
	fullViewport?: boolean;
	/** Hide the built-in right detail sidebar so the radial canvas fills 100% of its container. */
	hideSidebar?: boolean;
	/** Its own title, search and fullscreen button, with their keys. Off when the app has them. */
	topBar?: boolean;
	/** Window-level keyboard shortcuts. Turn off while the atlas is mounted but hidden. */
	shortcuts?: boolean;
	/** Nothing moves while the atlas is mounted but hidden: it is where it has to be when it shows again. */
	paused?: boolean;
	/** Render the right-hand detail sidebar. */
	renderSidebar?: (ctx: RadialAtlasSidebarContext<N>) => ReactNode;
};

/** How much larger a dot is on the screen at a zoom: a little, while the space between dots grows in full. */
export const dotGrowth = (zoom: number) => Math.max(1, zoom) ** 0.25;

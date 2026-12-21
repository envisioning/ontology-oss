import type { RadialAtlasNode } from "./types";

/** Strip parenthetical acronyms/clarifiers for cleaner canvas labels and pills. */
export function shortTitle(title: string): string {
	return title.replace(/\s*\([^)]+\)/, "");
}

/** One-line label beside a dot. A question or an implication is a whole sentence. */
export function canvasLabel(title: string): string {
	const text = shortTitle(title);
	return text.length > 44 ? `${text.slice(0, 43).trimEnd()}…` : text;
}

/** Smooth angular arc span for a set of angles in [-PI/2, 3PI/2], avoiding wrap-around artifacts. */
export function angularSpan(
	angles: number[],
): { start: number; end: number } | null {
	if (angles.length === 0) return null;
	if (angles.length === 1)
		return { start: angles[0]! - 0.04, end: angles[0]! + 0.04 };
	const sorted = [...angles].sort((a, b) => a - b);
	let maxGap = -1;
	let gapIdx = 0;
	for (let i = 0; i < sorted.length; i++) {
		const a = sorted[i]!;
		const b = i === sorted.length - 1 ? sorted[0]! + Math.PI * 2 : sorted[i + 1]!;
		const gap = b - a;
		if (gap > maxGap) {
			maxGap = gap;
			gapIdx = i;
		}
	}
	const start = sorted[(gapIdx + 1) % sorted.length]!;
	let end = sorted[gapIdx]!;
	if (end < start) end += Math.PI * 2;
	const pad = Math.min(0.06, Math.max(0.02, (end - start) * 0.08));
	return { start: start - pad, end: end + pad };
}

/** Walk ancestors up to root and descendants down the subtree for a node index. */
export function computeLineage(
	nodes: readonly Pick<RadialAtlasNode, "i" | "p">[],
	childrenMap: readonly number[][],
	idx: number,
): { anc: Set<number>; desc: Set<number> } {
	const anc = new Set<number>([idx]);
	let cur = nodes[idx];
	const guard = nodes.length;
	let steps = 0;
	while (cur && cur.p >= 0 && steps++ < guard) {
		if (anc.has(cur.p)) break;
		anc.add(cur.p);
		cur = nodes[cur.p];
	}
	const desc = new Set<number>([idx]);
	const walk = (u: number) => {
		for (const c of childrenMap[u] ?? []) {
			if (desc.has(c)) continue;
			desc.add(c);
			walk(c);
		}
	};
	walk(idx);
	return { anc, desc };
}

/**
 * Compute proportional angular fan-out targets when a branch is pinned,
 * smoothly compressing the rest of the 360° circle aside without 2*PI wraps.
 */
export function fillFanTargetAngles(
	nodes: readonly Pick<RadialAtlasNode, "a">[],
	desc: Set<number> | null,
	out: Float32Array,
): void {
	const count = nodes.length;
	if (!desc || desc.size === 0) {
		for (let i = 0; i < count; i++) out[i] = nodes[i]!.a;
		return;
	}
	const descAngles: number[] = [];
	for (const i of desc) {
		if (nodes[i]) descAngles.push(nodes[i]!.a);
	}
	const span = angularSpan(descAngles);
	if (!span) {
		for (let i = 0; i < count; i++) out[i] = nodes[i]!.a;
		return;
	}
	const rawW = Math.max(0.06, span.end - span.start);
	const mid = (span.start + span.end) / 2;
	const proportionalW = 0.22 + Math.sqrt(desc.size) * 0.21;
	const targetW = Math.min(
		Math.PI * 1.12,
		Math.max(rawW * 1.35, proportionalW),
	);
	const halfRaw = rawW / 2;
	const halfExp = targetW / 2;

	for (let i = 0; i < count; i++) {
		let d = nodes[i]!.a - mid;
		while (d > Math.PI) d -= Math.PI * 2;
		while (d < -Math.PI) d += Math.PI * 2;
		const absD = Math.abs(d);
		let dNew: number;
		if (absD <= halfRaw) {
			dNew = d * (halfExp / halfRaw);
		} else {
			const sign = d >= 0 ? 1 : -1;
			const frac = (absD - halfRaw) / Math.max(0.001, Math.PI - halfRaw);
			dNew = sign * (halfExp + frac * (Math.PI - halfExp));
		}
		out[i] = nodes[i]!.a + (dNew - d);
	}
}

/** Convert a hex color like "#60a5fa" into "rgba(r,g,b,a)". */
export function hexToRgba(hex: string, alpha: number): string {
	const clean = hex.replace("#", "").trim();
	if (clean.length === 3) {
		const r = Number.parseInt(clean[0]! + clean[0]!, 16);
		const g = Number.parseInt(clean[1]! + clean[1]!, 16);
		const b = Number.parseInt(clean[2]! + clean[2]!, 16);
		return `rgba(${r},${g},${b},${alpha.toFixed(3)})`;
	}
	if (clean.length === 6) {
		const r = Number.parseInt(clean.slice(0, 2), 16);
		const g = Number.parseInt(clean.slice(2, 4), 16);
		const b = Number.parseInt(clean.slice(4, 6), 16);
		if (!Number.isNaN(r) && !Number.isNaN(g) && !Number.isNaN(b)) {
			return `rgba(${r},${g},${b},${alpha.toFixed(3)})`;
		}
	}
	return `rgba(180,190,210,${alpha.toFixed(3)})`;
}

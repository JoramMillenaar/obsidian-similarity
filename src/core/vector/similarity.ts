import { Embedding, IndexedNote, RelatedNote } from "../../types";
import { QUANT_SCALE } from "./codec";

export function normalizeEmbedding(embedding: Float32Array): Float32Array {
	const v = embedding;

	let sumSq = 0;
	for (let i = 0; i < v.length; i++) {
		const x = v[i];
		sumSq += x * x;
	}

	if (sumSq === 0) return v.slice();

	const invNorm = 1 / Math.sqrt(sumSq);
	const out = new Float32Array(v.length);
	for (let i = 0; i < v.length; i++) {
		out[i] = v[i] * invNorm;
	}
	return out;
}

export function quantizeEmbedding(v: Float32Array): Embedding {
	const out = new Int8Array(v.length);
	for (let i = 0; i < v.length; i++) {
		const q = Math.round(v[i] * QUANT_SCALE);
		// Manual clamp: Int8Array assignment wraps (128 -> -128) instead of saturating.
		out[i] = q > 127 ? 127 : q < -127 ? -127 : q;
	}
	return out;
}

export function maxPairwiseSimilarity(a: Embedding[], b: Embedding[]): number {
	let best = -Infinity;

	for (const left of a) {
		for (const right of b) {
			const score = dotProductSimilarity(left, right);
			if (score > best) best = score;
		}
	}

	return Number.isFinite(best) ? best : 0;
}

export type NoteScore = Pick<RelatedNote, "id" | "score">;

/** Every note's score against the query chunks, in index order; `excludeId` and non-finite scores are left out. */
export function scoreNotes(
	queryChunks: Embedding[],
	notes: Iterable<IndexedNote>,
	excludeId?: string,
): NoteScore[] {
	const out: NoteScore[] = [];
	for (const note of notes) {
		if (note.id === excludeId) continue;
		const score = maxPairwiseSimilarity(queryChunks, note.chunks.map((chunk) => chunk.embedding));
		if (Number.isFinite(score)) out.push({id: note.id, score});
	}
	return out;
}

/** The best `limit` scores at or above `minScore`, best first. Does not mutate `scores`. */
export function topScores(
	scores: readonly NoteScore[],
	options: {limit?: number; minScore?: number} = {},
): NoteScore[] {
	const {limit = 10, minScore = 0.25} = options;
	return scores
		.filter((r) => r.score >= minScore)
		.sort((a, b) => b.score - a.score)
		.slice(0, limit);
}

export function rankSimilarNotes(
	queryChunks: Embedding[],
	notes: IndexedNote[],
	options: {excludeId?: string; limit?: number; minScore?: number} = {},
): NoteScore[] {
	return topScores(scoreNotes(queryChunks, notes, options.excludeId), options);
}

export function dotProductSimilarity(a: Embedding, b: Embedding): number {
	if (a.length !== b.length) {
		throw new Error(`dotProductSimilarity: length mismatch (${a.length} vs ${b.length})`);
	}

	let dot = 0;
	for (let i = 0; i < a.length; i++) {
		dot += a[i] * b[i];
	}

	const raw = dot / (QUANT_SCALE * QUANT_SCALE);
	// Int8 quantization rounding can push near-duplicate vectors slightly past 1 (e.g. 1.01); clamp back to the valid similarity domain.
	return raw > 1 ? 1 : raw < 0 ? 0 : raw;
}

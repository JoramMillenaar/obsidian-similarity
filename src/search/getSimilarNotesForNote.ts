import { RelatedNote } from "../types";
import { IndexHandle } from "../indexing/store/indexHandle";
import { topScores } from "../core/vector/similarity";
import { withTier } from "../core/vector/similarityTier";
import { EMBEDDING_MODEL } from "../constants";

export type SimilarNotesForNote = {
	items: RelatedNote[];
	truncated: boolean;
};

export type GetSimilarNotesForNoteUseCase = (args: {
	noteId: string;
	limit?: number;
	minScore?: number;
}) => Promise<SimilarNotesForNote>;

export function makeGetSimilarNotesForNote(deps: {
	index: IndexHandle;
}): GetSimilarNotesForNoteUseCase {
	return async function getSimilarNotesForNote({noteId, limit, minScore}): Promise<SimilarNotesForNote> {
		// Shares its scan with the folder ranking for the same note (see IndexHandle.scoresFor).
		const existing = deps.index.get(noteId);
		if (!existing) return {items: [], truncated: false};

		const scores = deps.index.scoresFor(noteId) ?? [];
		return {
			items: topScores(scores, {limit, minScore}).map((r) => withTier(r, EMBEDDING_MODEL.tierThresholds)),
			truncated: existing.truncated === true,
		};
	};
}

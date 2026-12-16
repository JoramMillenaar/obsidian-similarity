import { RelatedNote, SimilarityTier } from "../types";
import { IndexHandle } from "../indexing/store/indexHandle";
import { FolderScore, parentFolder, rankFolders } from "../core/vector/folderRanking";
import { withTier } from "../core/vector/similarityTier";
import { IsIgnoredPath } from "../app/isIgnoredPath";
import { EMBEDDING_MODEL } from "../constants";

export type SimilarFolder = {
	/** Vault-relative folder path. Never "" (root) in `folders`; can be in `current`. */
	folder: string;
	score: number;
	tier: SimilarityTier;
	scaledScore: number;
	/** Indexed notes in the folder, not counting the note itself. */
	size: number;
	/** The folder's best-matching notes, best first: what its score is the mean of. */
	evidence: RelatedNote[];
};

export type CurrentFolderStanding = {
	/** The note's own folder; "" when it sits at the vault root. */
	folder: string;
	/**
	 * Position of the current folder among all destinations (1 = best). Null when it isn't a
	 * destination: the root, or a folder with no other indexed notes.
	 */
	rank: number | null;
	/** The current folder scored like any other, from its other notes; null when it has none. */
	entry: SimilarFolder | null;
};

export type SimilarFolders = {
	/** Best first, at most `limit`. The current folder is included when it ranks there. */
	folders: SimilarFolder[];
	current: CurrentFolderStanding;
	/** Destination folders considered: folders holding at least one other indexed note. */
	candidates: number;
	/** The note was indexed from a truncated text, so only its start was compared. */
	truncated: boolean;
};

export type GetSimilarFoldersUseCase = (args: {
	noteId: string;
	limit?: number;
}) => Promise<SimilarFolders | null>;

const DEFAULT_LIMIT = 5;

/**
 * Ranks the folders the note could live in by how similar their notes are to it.
 *
 * Reads stored vectors only, so it works while the model is loading or disabled. Null when the note
 * has no index entry (not indexed yet, or nothing to embed). Folders come from the index's own
 * note paths, so moves, renames and deletions show up as soon as the index has them.
 *
 * Only direct parents count: a note in `A/B/` is evidence for `A/B`, not for `A`. The vault root is
 * never suggested (it's where unsorted notes land), nor is an ignored folder.
 */
export function makeGetSimilarFolders(deps: {
	index: IndexHandle;
	isIgnoredPath: IsIgnoredPath;
}): GetSimilarFoldersUseCase {
	return async function getSimilarFolders({noteId, limit = DEFAULT_LIMIT}): Promise<SimilarFolders | null> {
		// Leaves the note itself out, so its own folder is judged on its other notes only.
		const scores = deps.index.scoresFor(noteId);
		if (!scores) return null;

		const ranked = rankFolders(scores);
		const currentFolder = parentFolder(noteId);
		const isDestination = (folder: string) => folder !== "" && !deps.isIgnoredPath(folder);

		const destinations = ranked.filter((f) => isDestination(f.folder));
		const currentIndex = destinations.findIndex((f) => f.folder === currentFolder);
		const currentScore = ranked.find((f) => f.folder === currentFolder) ?? null;

		return {
			folders: destinations.slice(0, Math.max(0, limit)).map(toSimilarFolder),
			current: {
				folder: currentFolder,
				rank: currentIndex < 0 ? null : currentIndex + 1,
				entry: currentScore ? toSimilarFolder(currentScore) : null,
			},
			candidates: destinations.length,
			truncated: deps.index.get(noteId)?.truncated === true,
		};
	};
}

function toSimilarFolder(folder: FolderScore): SimilarFolder {
	const {tierThresholds} = EMBEDDING_MODEL;
	const {tier, scaledScore} = withTier(folder, tierThresholds);
	return {
		folder: folder.folder,
		score: folder.score,
		tier,
		scaledScore,
		size: folder.size,
		evidence: folder.evidence.map((e) => withTier(e, tierThresholds)),
	};
}

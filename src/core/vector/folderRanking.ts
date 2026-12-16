import { NoteScore } from "./similarity";

/** How many of a folder's best-matching notes its score averages. */
export const FOLDER_TOP_K = 3;

export type FolderScore = {
	/** Vault-relative folder path; "" is the vault root. */
	folder: string;
	score: number;
	/** Scored notes in the folder. */
	size: number;
	/** The folder's best-matching notes (at most `topK`), best first: what its score averages. */
	evidence: NoteScore[];
};

/** The direct parent folder of a vault path; "" for a note at the vault root. */
export function parentFolder(path: string): string {
	const slash = path.lastIndexOf("/");
	return slash < 0 ? "" : path.slice(0, slash);
}

/**
 * Ranks the folders the scored notes live in (each note counts for its direct parent only).
 *
 * A folder scores the mean of its `topK` best-matching notes. A folder with fewer notes than that
 * has its empty slots filled with the median score of all notes, i.e. with what an unrelated note
 * typically scores. One lucky match in a one-note folder therefore can't outrank a folder with
 * several good matches, while a small folder of strong matches still can.
 *
 * Compared on a leave-one-out bench (does each note's own folder come out on top?) against max,
 * plain top-k, kNN voting, a folder-size null correction and folder centroids. So far that bench has
 * only run on a small demo vault. Centroids tied there but were set aside: a mixed folder (journal,
 * archive) averages into a vector that matches nothing well. The size correction cost a third of the
 * accuracy by handing wins to tiny folders.
 *
 * Callers leave the query note out of `scores`, so its own folder is judged on its other notes.
 * Ties break on folder path so the order is stable.
 */
export function rankFolders(scores: readonly NoteScore[], options: {topK?: number} = {}): FolderScore[] {
	const topK = Math.max(1, Math.floor(options.topK ?? FOLDER_TOP_K));
	if (scores.length === 0) return [];

	const sorted = [...scores].sort((a, b) => b.score - a.score);
	const median = medianOfSortedDesc(sorted);

	const byFolder = new Map<string, {size: number; evidence: NoteScore[]}>();
	for (const entry of sorted) {
		const folder = parentFolder(entry.id);
		let group = byFolder.get(folder);
		if (!group) {
			group = {size: 0, evidence: []};
			byFolder.set(folder, group);
		}
		group.size++;
		if (group.evidence.length < topK) group.evidence.push(entry);
	}

	const out: FolderScore[] = [];
	for (const [folder, {size, evidence}] of byFolder) {
		let sum = 0;
		for (const e of evidence) sum += e.score;
		sum += (topK - evidence.length) * median;
		out.push({folder, score: sum / topK, size, evidence});
	}
	return out.sort((a, b) => b.score - a.score || (a.folder < b.folder ? -1 : a.folder > b.folder ? 1 : 0));
}

function medianOfSortedDesc(sorted: readonly NoteScore[]): number {
	const n = sorted.length;
	const mid = n >> 1;
	return n % 2 === 1 ? sorted[mid].score : (sorted[mid - 1].score + sorted[mid].score) / 2;
}

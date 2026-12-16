import { GetSimilarFoldersUseCase, SimilarFolders } from "./getSimilarFolders";
import { IsIgnoredPath } from "../app/isIgnoredPath";
import { isMarkdownPath } from "../core/rules/markdownPath";
import { backendNoticeFor, engineNoticeFor, SimilarNotesNotice } from "../status/notices";
import { StatusHub } from "../status/statusHub";

/**
 * Why folder suggestions are (or aren't) available. Shares the similar notes notices, plus
 * "not-indexed": the note is eligible but has no index entry yet (new, queued, or empty).
 *
 * `indexing` alongside a result means folders are still filling in, so the ranking can shift.
 */
export type SimilarFoldersNotice = SimilarNotesNotice | { kind: "not-indexed" };

export type ResolveSimilarFoldersResult = {
	result: SimilarFolders | null;
	notice?: SimilarFoldersNotice;
};

export type ResolveSimilarFoldersDeps = {
	statusHub: StatusHub;
	getSimilarFolders: GetSimilarFoldersUseCase;
	isIndexEmpty: () => Promise<boolean>;
	isIgnoredPath: IsIgnoredPath;
};

export async function resolveSimilarFoldersForNote(
	deps: ResolveSimilarFoldersDeps,
	noteId: string | null,
	options: {limit?: number} = {},
): Promise<ResolveSimilarFoldersResult> {
	if (noteId === null) return {result: null, notice: {kind: "no-active-note"}};
	if (!isMarkdownPath(noteId)) return {result: null, notice: {kind: "unsupported-file"}};
	if (deps.isIgnoredPath(noteId)) return {result: null, notice: {kind: "ignored-path"}};

	// Like similar notes: ranking reads stored vectors only, so fetch before consulting the engine.
	const result = await deps.getSimilarFolders({noteId, limit: options.limit}).catch((error) => {
		console.error("[Similarity] Ranking folders failed:", error);
		return null;
	});

	const engineNotice = engineNoticeFor(deps.statusHub.getEngineState());
	if (engineNotice) return {result, notice: engineNotice};

	const indexEmpty = await deps.isIndexEmpty().catch(() => false);
	const backendNotice = backendNoticeFor(indexEmpty, deps.statusHub.getIndexingState());
	if (backendNotice) return {result, notice: backendNotice};
	return result ? {result} : {result, notice: {kind: "not-indexed"}};
}

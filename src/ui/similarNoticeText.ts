import { SimilarNotesNotice } from "../status/notices";
import { t } from "../lang/helpers";

export function textForNotice(notice: SimilarNotesNotice): string {
	switch (notice.kind) {
		case "no-active-note":
			return t("notice.noActiveNote");
		case "unsupported-file":
			return t("notice.unsupportedFile");
		case "ignored-path":
			return t("notice.ignoredPath");
		case "model-error":
			return notice.offline
				? t("notice.modelErrorOffline", {message: notice.message})
				: notice.message;
		case "model-disabled":
			return t("notice.modelDisabled");
		case "warming-up":
			return t("notice.warmingUp");
		case "empty-index":
			return t("notice.emptyIndex");
		case "fatal-error":
			return notice.indexEmpty
				? t("notice.fatalErrorEmpty")
				: t("notice.fatalErrorStale");
		case "indexing":
			return notice.indexEmpty
				? t("notice.indexingEmpty")
				: t("notice.indexingNoMatches");
	}
}

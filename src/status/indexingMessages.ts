import { t, TranslationKey } from "../lang/helpers";

export type IndexingMessageContext = {
	recentTitles: string[];
};

export const indexingWelcomeMessage = () => t("indexing.welcome");

export const indexingFinishingMessage = () => t("indexing.finishing");

export const indexingDoneMessage = () => t("indexing.done");

const FINISHING_RATIO = 0.9;
const FINISHING_REMAINING = 3;

export function isNearlyDone(processed: number, total: number): boolean {
	if (total <= 0) return false;
	return processed / total >= FINISHING_RATIO || total - processed <= FINISHING_REMAINING;
}

const GENERAL_MESSAGES: TranslationKey[] = [
	"indexing.tip.private",
	"indexing.tip.sidebar",
	"indexing.tip.meaningSpace",
	"indexing.tip.offline",
	"indexing.tip.onDevice",
	"indexing.tip.olderNotes",
	"indexing.tip.settling",
	"indexing.tip.insertLink",
];

const PERSONAL_MESSAGES: TranslationKey[] = [
	"indexing.personal.justRead",
	"indexing.personal.reading",
	"indexing.personal.isIn",
];

const MAX_TITLE_CHARS = 40;
const PERSONAL_EVERY = 3;

export class IndexingMessages {
	private step = 0;
	private general = 0;
	private personal = 0;

	next(ctx: IndexingMessageContext): string {
		const step = this.step++;
		if (step === 0) return indexingWelcomeMessage();

		const title = ctx.recentTitles[ctx.recentTitles.length - 1];
		if (title && step % PERSONAL_EVERY === 0) {
			return t(PERSONAL_MESSAGES[this.personal++ % PERSONAL_MESSAGES.length], {title: shortenTitle(title)});
		}

		return t(GENERAL_MESSAGES[this.general++ % GENERAL_MESSAGES.length]);
	}
}

/** "Journal/2024/Trip to Lisbon.md" -> "Trip to Lisbon"; undefined for titles not worth showing. */
export function titleFromNoteId(noteId: string | undefined): string | undefined {
	if (!noteId) return undefined;
	const base = noteId.slice(noteId.lastIndexOf("/") + 1).replace(/\.md$/i, "").trim();
	if (!base || /^untitled/i.test(base)) return undefined;
	return base;
}

function shortenTitle(title: string): string {
	return title.length <= MAX_TITLE_CHARS ? title : `${title.slice(0, MAX_TITLE_CHARS - 1).trimEnd()}…`;
}

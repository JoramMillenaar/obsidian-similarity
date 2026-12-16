import { App, Notice, Platform, SuggestModal, TFile } from "obsidian";
import { InsertWikilinkAtCursorUseCase } from "../app/insertWikilinkAtCursor";
import { SimilarSearchFeed, SimilarSearchResult } from "../search/similarSearchFeed";
import { StatusHub } from "../status/statusHub";
import { computeBanner } from "./banner";
import { mountBanner } from "./bannerView";
import { textForNotice } from "./similarNoticeText";
import { KeyedDebouncer } from "../core/util/debounce";
import { RelatedNote, SimilarityTier } from "../types";
import { renderSimilarityBar } from "./similarityBar";
import { noteAgeText } from "./noteAge";
import { groupByTier } from "./tierSections";
import { similarityTierLabel } from "../core/vector/similarityTier";
import { t } from "../lang/helpers";

export type SearchModalDeps = {
	similarSearchFeed: SimilarSearchFeed;
	statusHub: StatusHub;
	insertWikilinkAtCursor: InsertWikilinkAtCursorUseCase;
}

export class SearchModal extends SuggestModal<RelatedNote> {
	private readonly deps: SearchModalDeps;
	private readonly debouncer: KeyedDebouncer<string>;
	private chooseMode: "open" | "open-new-tab" | "open-right" | "insert-link" = "open";
	private isAutoRefreshing = false;
	private unsubscribeBanner?: () => void;
	private unsubscribeRefreshSignal?: () => void;
	private tierHeadings = new Map<string, SimilarityTier>();


	constructor(app: App, deps: SearchModalDeps) {
		super(app);
		this.deps = deps;
		this.debouncer = new KeyedDebouncer(300);
		this.emptyStateText = t("search.prompt");
		this.setInstructions([
			{command: "↑↓", purpose: t("search.hintNavigate")},
			{command: "↵", purpose: t("search.hintSelect")},
			{command: Platform.isMacOS ? "⌘ ↵" : "Ctrl ↵", purpose: t("search.hintNewTab")},
			{command: Platform.isMacOS ? "⌘ ⌥ ↵" : "Ctrl Alt ↵", purpose: t("search.hintRight")},
			{command: Platform.isMacOS ? "⌘ ⇧ ↵" : "Ctrl Shift ↵", purpose: t("search.hintInsertLink")},
			{command: "esc", purpose: t("search.hintClose")},
		]);
		this.scope.register(["Mod"], "Enter", (evt) => {
			this.chooseMode = "open-new-tab";
			this.selectActiveSuggestion(evt);
			return false;
		});
		this.scope.register(["Mod", "Alt"], "Enter", (evt) => {
			this.chooseMode = "open-right";
			this.selectActiveSuggestion(evt);
			return false;
		});
		this.scope.register(["Mod", "Shift"], "Enter", (evt) => {
			this.chooseMode = "insert-link";
			this.selectActiveSuggestion(evt);
			return false;
		});
	}

	onOpen(): void {
		void super.onOpen();
		const resultsParent = this.resultContainerEl.parentElement;
		if (resultsParent) {
			this.unsubscribeBanner = mountBanner(resultsParent, this.deps.statusHub, {before: this.resultContainerEl});
		}
		this.unsubscribeRefreshSignal = this.deps.similarSearchFeed.subscribeRefreshSignal(() => {
			this.isAutoRefreshing = true;
			this.inputEl.dispatchEvent(new Event("input"));
		});
		window.setTimeout(() => this.inputEl.dispatchEvent(new Event("input")), 0);
	}

	onClose(): void {
		this.unsubscribeBanner?.();
		this.unsubscribeRefreshSignal?.();
		super.onClose();
	}

	async getSuggestions(query: string): Promise<RelatedNote[]> {
		const isAutoRefresh = this.isAutoRefreshing;
		this.isAutoRefreshing = false;

		if (!query) {
			return this.getInitialSuggestions(isAutoRefresh);
		}

		if (!isAutoRefresh) {
			this.emptyStateText = t("search.searching");
			this.onNoSuggestion();
		}

		return new Promise((resolve) => {
			this.debouncer.schedule("search", async () => {
				try {
					const result = await this.deps.similarSearchFeed.resolveForQuery(query);
					this.emptyStateText = this.textFor(result);
					resolve(this.sortIntoTiers(result.items));
				} catch (e) {
					console.error("[Similarity] Failed to get related notes:", e);
					this.emptyStateText = this.getNoResultsText();
					resolve([]);
				}
			});
		});
	}

	onChooseSuggestion(item: RelatedNote, evt: MouseEvent | KeyboardEvent): void {
		const chooseMode = this.chooseMode;
		this.chooseMode = "open";

		if (chooseMode === "insert-link" && evt instanceof KeyboardEvent) {
			this.handleInsertLink(item);
			return;
		}

		const file = this.app.vault.getAbstractFileByPath(item.id);
		if (file instanceof TFile) {
			if (chooseMode === "open-new-tab") {
				void this.app.workspace.getLeaf(true).openFile(file);
				return;
			}
			if (chooseMode === "open-right") {
				void this.app.workspace.getLeaf("split", "vertical").openFile(file);
				return;
			}
			void this.app.workspace.getLeaf(false).openFile(file);
		}
	}

	private handleInsertLink(item: RelatedNote): void {
		const result = this.deps.insertWikilinkAtCursor(item.id);
		if (result === "inserted") {
			this.close();
			return;
		}

		new Notice(t("search.insertLinkFailed"));
	}

	private sortIntoTiers(items: RelatedNote[]): RelatedNote[] {
		this.tierHeadings.clear();
		const sorted: RelatedNote[] = [];
		for (const section of groupByTier(items)) {
			this.tierHeadings.set(section.items[0].id, section.tier);
			sorted.push(...section.items);
		}
		return sorted;
	}

	renderSuggestion(value: RelatedNote, el: HTMLElement): void {
		const headingTier = this.tierHeadings.get(value.id);
		if (headingTier !== undefined) {
			const heading = createDiv({cls: "suggestion-item mod-group similarity-suggestion-group", text: similarityTierLabel(headingTier)});
			el.before(heading);
		}
		let fileName = value.id;
		if (fileName.endsWith(".md")) fileName = fileName.slice(0, -3);
		el.addClass("similarity-suggestion");
		const titleEl = el.createDiv({text: fileName, cls: "similarity-suggestion-title"});
		titleEl.addClass("internal-link");

		const age = noteAgeText(this.app, value.id);
		if (age) el.createEl("small", {text: age, cls: "similarity-suggestion-age"});

		renderSimilarityBar(el, value);
	}

	private async getInitialSuggestions(isAutoRefresh = false): Promise<RelatedNote[]> {
		if (!isAutoRefresh) {
			this.emptyStateText = t("search.searching");
			this.onNoSuggestion();
		}

		try {
			const active = this.app.workspace.getActiveFile();
			const result = await this.deps.similarSearchFeed.resolveForNote(active?.path ?? null);
			this.emptyStateText = this.textFor(result);
			return this.sortIntoTiers(result.items);
		} catch (e) {
			console.error("[Similarity] Failed to get initial suggestions:", e);
			this.emptyStateText = this.getNoResultsText();
			return [];
		}
	}

	private textFor(result: SimilarSearchResult): string {
		const notice = result.notice;
		if (!notice) {
			return result.items.length > 0 ? t("search.prompt") : this.getNoResultsText();
		}

		switch (notice.kind) {
			case "unsupported-file":
				return t("search.prompt");
			case "fatal-error":
				return notice.indexEmpty
					? textForNotice(notice)
					: (result.items.length > 0 ? t("search.prompt") : textForNotice(notice));
			case "indexing":
				if (notice.indexEmpty) return textForNotice(notice);
				return result.items.length > 0 ? t("search.prompt") : textForNotice(notice);
			default:
				return textForNotice(notice);
		}
	}

	private getNoResultsText(): string {
		return this.isIndexingBusy()
			? t("search.noResultsWhileIndexing")
			: t("search.noResults");
	}

	private isIndexingBusy(): boolean {
		const indexingState = this.deps.statusHub.getIndexingState();
		if (!indexingState) return false;
		const banner = computeBanner(this.deps.statusHub.getEngineState(), indexingState);
		return banner.visible && banner.tone === "info";
	}
}

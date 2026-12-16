import { App, Modal, Notice, Platform, Setting } from "obsidian";
import { REPO_URL, SUPPORT_CONTACT } from "../constants";
import {
	EnvironmentInfo,
	FeedbackKind,
	FeedbackReport,
	formatReport,
	issueUrl,
	mailtoUrl,
} from "../core/feedback";
import { t, TranslationKey } from "../lang/helpers";

export type FeedbackRequest =
	| { kind: "bug" }
	| { kind: "feedback" };

export type OpenFeedback = (request: FeedbackRequest) => void;

export type FeedbackModalDeps = {
	collectEnvironment: () => EnvironmentInfo;
};

export const FEEDBACK_ACTIONS: {label: TranslationKey; icon: string; run: (openFeedback: OpenFeedback) => void}[] = [
	{label: "feedback.reportBug", icon: "bug", run: (openFeedback) => openFeedback({kind: "bug"})},
	{label: "feedback.send", icon: "message-square", run: (openFeedback) => openFeedback({kind: "feedback"})},
	{label: "feedback.star", icon: "star", run: () => window.open(REPO_URL)},
];

const COPY: Record<FeedbackKind, {title: TranslationKey; prompt: TranslationKey; placeholder: TranslationKey}> = {
	bug: {
		title: "feedback.reportBug",
		prompt: "feedback.bugPrompt",
		placeholder: "feedback.bugPlaceholder",
	},
	feedback: {
		title: "feedback.send",
		prompt: "feedback.feedbackPrompt",
		placeholder: "feedback.feedbackPlaceholder",
	},
};

export class FeedbackModal extends Modal {
	private description = "";
	private includeEnvironment: boolean;

	constructor(
		app: App,
		private readonly request: FeedbackRequest,
		private readonly deps: FeedbackModalDeps,
	) {
		super(app);
		this.includeEnvironment = request.kind !== "feedback";
	}

	onOpen(): void {
		const copy = COPY[this.request.kind];
		this.setTitle(t(copy.title));

		this.contentEl.createDiv({cls: "setting-item-name", text: t(copy.prompt)});
		const textarea = this.contentEl.createEl("textarea", {
			cls: "similarity-feedback-text",
			attr: {placeholder: t(copy.placeholder), rows: "5"},
		});
		textarea.addEventListener("input", () => {
			this.description = textarea.value;
		});

		if (this.request.kind !== "feedback") {
			new Setting(this.contentEl)
				.setName(t("feedback.includeEnvironment"))
				.setDesc(t("feedback.environmentDesc"))
				.addToggle((toggle) => {
					toggle.setValue(this.includeEnvironment).onChange((value) => {
						this.includeEnvironment = value;
					});
				});
		}

		new Setting(this.contentEl)
			.setClass("similarity-feedback-actions")
			.addButton((button) => {
				button.setButtonText(t("feedback.openIssue")).setCta().onClick(() => this.send(issueUrl(this.report(), REPO_URL)));
			})
			.addButton((button) => {
				button.setButtonText(t("feedback.email")).onClick(() => this.send(mailtoUrl(this.report(), SUPPORT_CONTACT)));
			})
			.addButton((button) => {
				button.setButtonText(t("feedback.copy")).onClick(() => void this.copy());
			});

		if (Platform.isMobile) {
			this.contentEl.addEventListener("pointerdown", (event) => {
				const target = event.target;
				if (target instanceof Element && target.closest("textarea, input, button, .checkbox-container")) return;
				textarea.blur();
			});
		} else {
			textarea.focus();
		}
	}

	onClose(): void {
		this.contentEl.empty();
	}

	private report(): FeedbackReport {
		return {
			kind: this.request.kind,
			description: this.description,
			environment: this.includeEnvironment ? this.deps.collectEnvironment() : undefined,
		};
	}

	private send(url: string): void {
		window.open(url);
		this.close();
	}

	private async copy(): Promise<void> {
		try {
			await navigator.clipboard.writeText(formatReport(this.report()));
			new Notice(t("feedback.copied"));
			this.close();
		} catch (error) {
			console.error("[Similarity] Could not copy the report:", error);
			new Notice(t("feedback.copyFailed"));
		}
	}
}

import { App, Notice, PluginSettingTab, Setting, setIcon, SettingDefinitionItem, TFolder, ToggleComponent } from "obsidian";
import SimilarNotes from "../main";
import { SettingsRepository } from "../ports";
import { UpdateSettingsUseCase } from "../app/updateSettings";
import { EngineStateReader, EngineStatus, ModelRequestSupersededError } from "../embedding/engine";
import { FEEDBACK_ACTIONS, OpenFeedback } from "./FeedbackModal";
import { createWarningIcon } from "./warning";
import { IgnorePathSuggest } from "./IgnorePathSuggest";
import { t } from "../lang/helpers";

export type SettingsViewDeps = {
	settingsRepo: SettingsRepository,
	updateSettings: UpdateSettingsUseCase,
	setModelDisabled: (disabled: boolean) => Promise<void>,
	engine: EngineStateReader,
	openFeedback: OpenFeedback,
}

type NumericSettingKey = "maxRawMarkdownChars";

export class SettingView extends PluginSettingTab {
	private modelDisabledToggle?: ToggleComponent;
	private modelDisabledSettingEl?: HTMLElement;

	constructor(
		app: App,
		plugin: SimilarNotes,
		private readonly deps: SettingsViewDeps,
	) {
		super(app, plugin);
		this.deps.engine.subscribe((status) => {
			this.reflectModelDisabled(status);
		});
	}

	private isModelDisabled(status = this.deps.engine.status()): boolean {
		return status.kind === "disabled";
	}

	/**
	 * The disabled state can change from outside this tab (it may be tripped for the user, not
	 * by them), so everything that depends on it is synced from engine status, not from the
	 * toggle's own onChange.
	 */
	private reflectModelDisabled(status: EngineStatus): void {
		const disabled = this.isModelDisabled(status);
		// ToggleComponent.setValue fires onChange, so only touch it when it actually differs.
		if (this.modelDisabledToggle && this.modelDisabledToggle.getValue() !== disabled) {
			this.modelDisabledToggle.setValue(disabled);
		}
		this.modelDisabledSettingEl?.toggleClass("similarity-setting-warning", disabled);
		if (this.containerEl?.isConnected) this.refreshDomState();
	}

	getSettingDefinitions(): SettingDefinitionItem[] {
		const {ignoredPaths} = this.deps.settingsRepo.get();

		return [
			{
				type: "page",
				name: t("settings.ignored.name"),
				desc: t("settings.ignored.desc"),
				displayValue: () => ignoredPaths.length ? String(ignoredPaths.length) : t("settings.ignored.none"),
				items: [
					{
						name: t("settings.ignored.add"),
						render: (setting) => {
							setting.settingEl.addClass("similarity-path-search-setting");
							setting.addSearch((search) => {
								search.setPlaceholder(t("settings.ignored.placeholder"));
								new IgnorePathSuggest(this.app, search.inputEl, this.deps.settingsRepo.get().ignoredPaths, (path) => {
									void this.addIgnoredPath(path);
								});
							});
						},
					},
					{
						type: "list",
						emptyState: t("settings.ignored.empty"),
						onDelete: (index) => {
							void this.removeIgnoredPath(ignoredPaths[index]);
						},
						items: ignoredPaths.map((path) => ({
							name: path,
							render: (setting: Setting) => {
								const icon = this.ignoredPathIcon(path);
								setting.setName(path);
								setIcon(setting.nameEl.createSpan({cls: "similarity-ignored-path-icon"}), icon.name);
								setting.nameEl.prepend(setting.nameEl.lastElementChild!);
								setting.nameEl.setAttr("aria-label", icon.label);
							},
						})),
					},
				],
			},
			{
				name: t("settings.feedback.name"),
				desc: t("settings.feedback.desc"),
				render: (setting) => {
					setting.settingEl.addClass("similarity-feedback-setting");
					for (const action of FEEDBACK_ACTIONS) {
						setting.addButton((button) => {
							button.setButtonText(t(action.label)).onClick(() => action.run(this.deps.openFeedback));
						});
					}
				},
			},
			{
				name: t("settings.showAdvanced"),
				control: {type: "toggle", key: "advancedOpen", disabled: () => this.isModelDisabled()},
			},
			{
				type: "group",
				heading: t("settings.advanced"),
				// Forced open while the model is disabled so the warning below can't be missed.
				visible: () => this.deps.settingsRepo.get().advancedOpen || this.isModelDisabled(),
				items: [
					{
						name: t("settings.disableModel.name"),
						desc: t("settings.disableModel.desc"),
						render: (setting) => {
							setting.addToggle((toggle) => {
								toggle.setValue(this.isModelDisabled());
								toggle.onChange((value) => {
									void this.setModelDisabled(value);
								});
								this.modelDisabledToggle = toggle;
							});
							setting.nameEl.prepend(createWarningIcon(setting.nameEl));
							this.modelDisabledSettingEl = setting.settingEl;
							setting.settingEl.toggleClass("similarity-setting-warning", this.isModelDisabled());
							return () => {
								this.modelDisabledToggle = undefined;
								this.modelDisabledSettingEl = undefined;
							};
						},
					},
					{
						name: t("settings.maxChars.name"),
						desc: t("settings.maxChars.desc"),
						control: {
							type: "number",
							key: "maxRawMarkdownChars",
							min: 1,
							validate: (value) =>
								value <= 0 ? t("settings.maxChars.invalid") : undefined,
						},
					},
				],
			},
		];
	}

	getControlValue(key: string): unknown {
		const settings = this.deps.settingsRepo.get();

		if (key === "advancedOpen") {
			return settings.advancedOpen || this.isModelDisabled();
		}
		return settings[key as NumericSettingKey];
	}

	async setControlValue(key: string, value: unknown): Promise<void> {
		if (key === "advancedOpen") {
			await this.deps.settingsRepo.updatePartial({advancedOpen: value as boolean});
			this.refreshDomState();
			return;
		}
		await this.deps.updateSettings({[key]: value as number});
	}

	private ignoredPathIcon(path: string): {name: string, label: string} {
		const file = this.app.vault.getAbstractFileByPath(path);
		if (!file) return {name: "file-question", label: t("settings.ignored.notFound")};
		return file instanceof TFolder ? {name: "folder", label: t("settings.ignored.folder")} : {name: "file-text", label: t("settings.ignored.note")};
	}

	private async addIgnoredPath(path: string): Promise<void> {
		const {ignoredPaths} = this.deps.settingsRepo.get();
		if (ignoredPaths.includes(path)) return;
		await this.commitIgnoredPaths([...ignoredPaths, path], t("settings.ignored.added", {path}));
	}

	private async removeIgnoredPath(path: string): Promise<void> {
		const {ignoredPaths} = this.deps.settingsRepo.get();
		if (!ignoredPaths.includes(path)) return;
		await this.commitIgnoredPaths(ignoredPaths.filter((ignored) => ignored !== path), t("settings.ignored.removed", {path}));
	}

	private async commitIgnoredPaths(ignoredPaths: string[], summary: string): Promise<void> {
		try {
			await this.deps.updateSettings({ignoredPaths});
			new Notice(summary);
		} catch (error) {
			const message = error instanceof Error ? error.message : String(error);
			new Notice(t("settings.ignored.updateFailed", {error: message}));
		}
		// Adding or removing entries changes the definitions themselves, so re-render rather than refreshDomState().
		this.update();
	}

	private async setModelDisabled(disabled: boolean): Promise<void> {
		try {
			await this.deps.setModelDisabled(disabled);
		} catch (error) {
			if (error instanceof ModelRequestSupersededError) return;
			const message = error instanceof Error ? error.message : String(error);
			new Notice(t(disabled ? "settings.disableModel.disableFailed" : "settings.disableModel.enableFailed", {error: message}));
		}
	}
}

import { Plugin, TFile, TFolder } from "obsidian";
import { StatusReporter } from "../ports";
import { EmbeddingEngine } from "../embedding/engine";
import { Indexer } from "./indexer";
import { t } from "../lang/helpers";

export type VaultEventDeps = {
	indexer: Indexer;
	engine: EmbeddingEngine;
	status: StatusReporter;
	onActiveNoteChanged: () => void;
};

export function registerVaultEvents(plugin: Plugin, deps: VaultEventDeps): void {
	plugin.registerDomEvent(window, "online", () => {
		if (deps.engine.status().kind !== "error") return;

		deps.status.update(t("status.backOnline"));
		void deps.engine.retry().catch((error) => {
			console.error("[Similarity] Retrying the model load after reconnecting failed:", error);
		});
	});

	plugin.registerEvent(
		plugin.app.workspace.on("editor-change", (_editor, info) => {
			const file = info.file;
			if (!(file instanceof TFile)) return;
			deps.indexer.edited(file.path);
		}),
	);

	plugin.registerEvent(
		plugin.app.vault.on("delete", (file) => {
			if (file instanceof TFile) {
				if (deps.indexer.remove(file.path)) deps.status.update(t("status.noteRemoved"), 1500);
			} else if (file instanceof TFolder) {
				if (deps.indexer.removeFolder(file.path)) deps.status.update(t("status.folderRemoved"), 1500);
			}
		}),
	);

	plugin.registerEvent(
		plugin.app.vault.on("rename", (file, oldPath) => {
			let changed = false;
			if (file instanceof TFile) {
				changed = deps.indexer.rename(oldPath, file.path);
			} else if (file instanceof TFolder) {
				changed = deps.indexer.renameFolder(oldPath, file.path);
			}

			if (changed) deps.status.update(t("status.renamed"), 1500);
		}),
	);

	plugin.registerEvent(
		plugin.app.workspace.on("file-open", (file) => {
			if (file instanceof TFile) deps.indexer.view(file.path);
			deps.onActiveNoteChanged();
		}),
	);
}

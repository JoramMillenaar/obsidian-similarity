import { EmbeddingModelConfig } from "../types";
import { EmbedLane, EmbeddingPort, EmbeddingResult, LoadEmbeddingPort, StatusReporter } from "../ports";
import { MIN_DOWNLOAD_PROGRESS_BYTES } from "../constants";
import { ModelNotReadyError, ModelRequestSupersededError } from "./errors";
import { EngineState, EngineStatus, LoadPhase, PendingModelRequest, Unsubscribe } from "./types";
import { t } from "../lang/helpers";

export type { EngineStatus, LoadPhase, Unsubscribe, EngineStateReader } from "./types";
export { ModelNotReadyError, ModelRequestSupersededError } from "./errors";

export type EmbeddingEngineDeps = {
	loadEmbedder: LoadEmbeddingPort;
	status: StatusReporter;
};

export type EmbedRequestOptions = {
	lane: EmbedLane;
};

/**
 * Owns the lifecycle of the active embedding model (loading, switching, recovering from
 * failure) and hands embed requests to it. Requests are not queued here: the embedder orders
 * them per chunk by lane, and unloading it settles whatever it was still working on.
 *
 * The model can be switched off (see {@link disable}): an override that outranks model requests
 * until {@link enable} lifts it. Whether that is remembered, and where, is the caller's business.
 */
export class EmbeddingEngine {
	private state: EngineState = {status: "idle"};
	private epoch = 0;
	private abortController: AbortController | null = null;
	private pending: PendingModelRequest | null = null;
	private disposed = false;

	private loadGate: Promise<void> = Promise.resolve();

	private readonly listeners = new Set<(status: EngineStatus) => void>();

	constructor(private readonly deps: EmbeddingEngineDeps) {
	}

	/** Current model/loading state, for callers that just need a snapshot. */
	status(): EngineStatus {
		const state = this.state;
		if (state.status === "ready") {
			return state.embedder.device !== undefined
				? {kind: "ready", modelId: state.model.id, device: state.embedder.device}
				: {kind: "ready", modelId: state.model.id};
		}
		if (state.status === "loading") {
			return {
				kind: "loading",
				modelId: state.model.id,
				progress: state.progress?.progress ?? null,
				phase: state.phase,
			};
		}
		if (state.status === "error") {
			return {kind: "error", modelId: state.model.id, message: state.message, offline: state.offline};
		}
		if (state.status === "disabled") return {kind: "disabled"};
		return {kind: "idle"};
	}

	/** Registers a listener for status changes; it is invoked immediately with the current status. */
	subscribe(listener: (status: EngineStatus) => void): Unsubscribe {
		this.listeners.add(listener);
		listener(this.status());
		return () => {
			this.listeners.delete(listener);
		};
	}

	/** Embeds `text` with the ready model, resolving with `null` if it produced no chunks. */
	async embed(text: string, options: EmbedRequestOptions): Promise<EmbeddingResult | null> {
		if (this.disposed) throw new Error("The embedding engine has been disposed.");
		if (this.state.status !== "ready") throw new ModelNotReadyError(this.state.status);

		const result = await this.state.embedder.embed(text, {lane: options.lane});
		return result && result.chunks.length > 0 ? result : null;
	}

	requestModel(model: EmbeddingModelConfig): Promise<void> {
		if (this.state.status === "disabled") return Promise.resolve();
		if (this.state.status === "ready" && this.state.model.id === model.id) return Promise.resolve();
		if (this.pending?.modelId === model.id) return this.pending.promise;

		const pending: PendingModelRequest = {modelId: model.id, promise: Promise.resolve()};
		pending.promise = this.runRequest(model).finally(() => {
			if (this.pending === pending) this.pending = null;
		});
		this.pending = pending;
		return pending.promise;
	}

	retry(): Promise<void> {
		if (this.state.status !== "error") return Promise.resolve();
		return this.requestModel(this.state.model);
	}

	async disable(): Promise<void> {
		if (this.disposed || this.state.status === "disabled") return;

		this.epoch++;
		this.abortController?.abort();
		this.abortController = null;
		this.pending = null;

		const outgoing = this.state.status === "ready" ? this.state.embedder : null;
		this.state = {status: "disabled"};
		this.notify();
		this.deps.status.update(t("status.modelDisabled"), 4000);

		await outgoing?.unload();
	}

	enable(model: EmbeddingModelConfig): Promise<void> {
		if (this.disposed || this.state.status !== "disabled") return Promise.resolve();

		this.state = {status: "idle"};
		this.notify();
		return this.requestModel(model);
	}

	dispose(): void {
		this.disposed = true;
		this.epoch++;
		this.abortController?.abort();
		this.abortController = null;
		this.pending = null;
		if (this.state.status === "ready") void this.state.embedder.unload();
		this.state = {status: "idle"};
		this.listeners.clear();
	}

	private notify(): void {
		const status = this.status();
		for (const listener of this.listeners) {
			try {
				listener(status);
			} catch (error) {
				console.error("[Similarity] Engine status listener failed:", error);
			}
		}
	}

	private async runRequest(config: EmbeddingModelConfig): Promise<void> {
		const modelId = config.id;
		this.abortController?.abort();
		const controller = new AbortController();
		this.abortController = controller;
		const epoch = ++this.epoch;

		const outgoing = this.state.status === "ready" ? this.state.embedder : null;
		const previousModel = this.state.status === "ready" ? this.state.model : null;

		this.state = {status: "loading", model: config, epoch, progress: null, phase: "downloading"};
		this.notify();

		await outgoing?.unload();

		const previousGate = this.loadGate;
		let releaseGate!: () => void;
		this.loadGate = new Promise<void>((resolve) => {
			releaseGate = resolve;
		});
		let gateOwnedByRecovery = false;

		try {
			await previousGate;

			if (epoch !== this.epoch) throw new ModelRequestSupersededError(modelId);

			this.deps.status.update(t("status.loadingModel", {model: config.label}));

			let embedder: EmbeddingPort;
			try {
				embedder = await this.load(config, epoch, controller.signal);
			} catch (error) {
				if (epoch !== this.epoch) throw new ModelRequestSupersededError(modelId);

				gateOwnedByRecovery = true;
				void this.recoverFromFailedLoad(config, previousModel, error, epoch, controller.signal)
					.catch((recoveryError) => {
						if (recoveryError instanceof ModelRequestSupersededError) return;
						console.error("[Similarity] Recovering from a failed model load failed:", recoveryError);
					})
					.finally(releaseGate);
				throw error;
			}

			if (epoch !== this.epoch) {
				await embedder.unload();
				throw new ModelRequestSupersededError(modelId);
			}

			this.state = {status: "ready", model: config, embedder, epoch};
			this.notify();

			this.deps.status.update(t(outgoing ? "status.switchedModel" : "status.loadedModel", {model: config.label}), 4000);
		} finally {
			if (!gateOwnedByRecovery) releaseGate();
		}
	}

	private load(
		config: EmbeddingModelConfig,
		epoch: number,
		signal: AbortSignal,
	): Promise<EmbeddingPort> {
		let largestFileTotal = 0;

		return this.deps.loadEmbedder(config, (progress) => {
			if (progress.total < MIN_DOWNLOAD_PROGRESS_BYTES) return;

			if (progress.total < largestFileTotal) return;
			largestFileTotal = progress.total;

			const phase: LoadPhase = progress.progress >= 100 ? "finalizing" : "downloading";
			if (epoch === this.epoch && this.state.status === "loading") {
				this.state = {...this.state, progress, phase};
				this.notify();
			}
			this.deps.status.update(
				t(phase === "finalizing" ? "status.finalizingModel" : "status.downloadingModel", {model: config.label}),
			);
		}, signal);
	}

	private async recoverFromFailedLoad(
		config: EmbeddingModelConfig,
		previousConfig: EmbeddingModelConfig | null,
		error: unknown,
		epoch: number,
		signal: AbortSignal,
	): Promise<void> {
		const modelId = config.id;
		const message = error instanceof Error ? error.message : String(error);

		if (previousConfig !== null && previousConfig.id !== modelId) {
			this.state = {status: "loading", model: previousConfig, epoch, progress: null, phase: "downloading"};
			this.notify();
			this.deps.status.update(t("status.restoringModel", {model: previousConfig.label}));

			try {
				const restored = await this.load(previousConfig, epoch, signal);
				if (epoch !== this.epoch) {
					await restored.unload();
					throw new ModelRequestSupersededError(modelId);
				}

				this.state = {status: "ready", model: previousConfig, embedder: restored, epoch};
				this.notify();
				this.deps.status.update(t("status.keptPreviousModel", {model: config.label, previous: previousConfig.label}), 6000);
				return;
			} catch (restoreError) {
				if (restoreError instanceof ModelRequestSupersededError) throw restoreError;
				if (epoch !== this.epoch) throw new ModelRequestSupersededError(modelId);
				console.error(`[Similarity] Could not restore ${previousConfig.label} after a failed switch:`, restoreError);
			}
		}

		this.failWith(config, message, epoch);
	}

	private failWith(config: EmbeddingModelConfig, message: string, epoch: number): void {
		this.state = {
			status: "error",
			model: config,
			message,
			offline: typeof navigator !== "undefined" && !navigator.onLine,
			epoch,
		};
		this.notify();
		this.deps.status.update(t("status.failedToLoadModel", {model: config.label}), 4000);
	}
}

const test = require("node:test");
const assert = require("node:assert");

global.window = {
	setTimeout: (fn, ms) => setTimeout(fn, ms),
	clearTimeout: (id) => clearTimeout(id),
};

const {openIndex} = require("../dist/indexing/store/indexHandle.js");
const {parentFolder, rankFolders} = require("../dist/core/vector/folderRanking.js");
const {makeGetSimilarFolders} = require("../dist/search/getSimilarFolders.js");
const {makeGetSimilarNotesForNote} = require("../dist/search/getSimilarNotesForNote.js");
const {resolveSimilarFoldersForNote} = require("../dist/search/resolveSimilarFolders.js");
const {EMBEDDING_MODEL} = require("../dist/constants.js");

const DIM = 384;

/** A unit vector at `deg` degrees in the first two dimensions: cos(Δdeg) is the pair's score. */
function dir(deg) {
	const v = new Int8Array(DIM);
	v[0] = Math.round(127 * Math.cos((deg * Math.PI) / 180));
	v[1] = Math.round(127 * Math.sin((deg * Math.PI) / 180));
	return v;
}

function note(id, ...degs) {
	return {
		id,
		chunks: degs.map((deg, i) => ({embedding: dir(deg), start: i, end: i + 1, hash: `${id}-${i}`})),
		contentHash: `hash-${id}`,
		updatedAt: new Date(0).toISOString(),
	};
}

function memoryFiles() {
	return {
		metaStore: {read: async () => null, write: async () => {}},
		binaryStore: {read: async () => null, write: async () => {}},
	};
}

async function indexOf(notes) {
	const index = await openIndex(memoryFiles(), EMBEDDING_MODEL.id, {throttleMs: 10});
	for (const n of notes) index.upsert(n);
	return index;
}

const s = (id, score) => ({id, score});

// ---------- core ----------

test("parentFolder gives the direct parent, and '' for the vault root", () => {
	assert.strictEqual(parentFolder("a.md"), "");
	assert.strictEqual(parentFolder("A/a.md"), "A");
	assert.strictEqual(parentFolder("A/B/a.md"), "A/B");
});

test("rankFolders: one lucky match in a one-note folder can't beat a folder of several good matches", () => {
	const scores = [
		s("Lucky/x.md", 0.9),
		s("Good/1.md", 0.8), s("Good/2.md", 0.78), s("Good/3.md", 0.76),
		...Array.from({length: 9}, (_, i) => s(`Other/${i}.md`, 0.1)),
	];
	const ranked = rankFolders(scores);
	assert.deepStrictEqual(ranked.map((f) => f.folder), ["Good", "Lucky", "Other"]);
	assert.ok(Math.abs(ranked[0].score - 0.78) < 1e-9);
	// Lucky's two empty slots are filled with the median score (0.1).
	assert.ok(Math.abs(ranked[1].score - (0.9 + 2 * 0.1) / 3) < 1e-9);

	// With k = 1 (plain max) the lucky note would have won: the padding is what prevents it.
	assert.strictEqual(rankFolders(scores, {topK: 1})[0].folder, "Lucky");
});

test("rankFolders: a small folder of strong matches still beats a big folder of middling ones", () => {
	const scores = [
		s("Small/a.md", 0.95), s("Small/b.md", 0.93),
		...Array.from({length: 20}, (_, i) => s(`Big/${i}.md`, 0.6)),
		...Array.from({length: 30}, (_, i) => s(`Rest/${i}.md`, 0.05)),
	];
	assert.strictEqual(rankFolders(scores)[0].folder, "Small");
});

test("rankFolders reports size and best-first evidence, groups root as '', and breaks ties on path", () => {
	const ranked = rankFolders([s("B/1.md", 0.5), s("A/1.md", 0.5), s("A/2.md", 0.2), s("A/3.md", 0.9), s("A/4.md", 0.1), s("root.md", 0.3)]);
	const a = ranked.find((f) => f.folder === "A");
	assert.strictEqual(a.size, 4);
	assert.deepStrictEqual(a.evidence.map((e) => e.id), ["A/3.md", "A/1.md", "A/2.md"]);
	assert.ok(ranked.some((f) => f.folder === ""));
	assert.deepStrictEqual(rankFolders([s("B/x.md", 0.5), s("A/x.md", 0.5)]).map((f) => f.folder), ["A", "B"]);
	assert.deepStrictEqual(rankFolders([]), []);
});

// ---------- shared scan ----------

test("scoresFor scans once per index state and leaves the note itself out", async () => {
	const index = await indexOf([note("A/q.md", 0), note("A/n.md", 10), note("B/m.md", 80)]);

	const first = index.scoresFor("A/q.md");
	assert.deepStrictEqual(first.map((r) => r.id).sort(), ["A/n.md", "B/m.md"]);
	assert.strictEqual(index.scoresFor("A/q.md"), first, "a second caller gets the remembered scan");

	index.upsert(note("C/new.md", 5));
	const afterUpsert = index.scoresFor("A/q.md");
	assert.notStrictEqual(afterUpsert, first, "any change to the index invalidates the scan");
	assert.ok(afterUpsert.some((r) => r.id === "C/new.md"));

	index.rename("A/q.md", "C/q.md");
	assert.strictEqual(index.scoresFor("A/q.md"), null);
	assert.ok(index.scoresFor("C/q.md"));
	assert.strictEqual(index.scoresFor("missing.md"), null);
});

test("similar notes read the shared scan and keep their tiers", async () => {
	const index = await indexOf([note("q.md", 0), note("same.md", 0), note("far.md", 90)]);
	const {items} = await makeGetSimilarNotesForNote({index})({noteId: "q.md"});
	assert.deepStrictEqual(items.map((r) => r.id), ["same.md"], "far.md falls under the default minScore");
	assert.strictEqual(items[0].tier, 3);
});

// ---------- use case ----------

async function foldersFor(notes, noteId, {ignored = [], limit} = {}) {
	const index = await indexOf(notes);
	const isIgnoredPath = (p) => ignored.some((i) => p === i || p.startsWith(`${i}/`));
	return makeGetSimilarFolders({index, isIgnoredPath})({noteId, limit});
}

const garden = ["Garden/a.md", "Garden/b.md", "Garden/c.md"].map((id, i) => note(id, i * 3));
const code = ["Code/a.md", "Code/b.md", "Code/c.md"].map((id, i) => note(id, 90 - i * 3));

test("a note already in its best folder: the current folder ranks first, judged on its other notes", async () => {
	const result = await foldersFor([...garden, ...code, note("Garden/q.md", 2)], "Garden/q.md");
	assert.strictEqual(result.folders[0].folder, "Garden");
	assert.strictEqual(result.current.folder, "Garden");
	assert.strictEqual(result.current.rank, 1);
	assert.strictEqual(result.current.entry.size, 3, "the note itself doesn't count toward its folder");
	assert.ok(!result.current.entry.evidence.some((e) => e.id === "Garden/q.md"));
});

test("a note in the wrong folder: the better folder ranks above its current one", async () => {
	const result = await foldersFor([...garden, ...code, note("Code/q.md", 1)], "Code/q.md");
	assert.strictEqual(result.folders[0].folder, "Garden");
	assert.strictEqual(result.current.rank, 2);
	assert.ok(result.folders[0].score > result.current.entry.score);
	assert.ok(result.folders[0].evidence.length > 0 && result.folders[0].evidence[0].tier !== undefined);
});

test("the root is never a destination, but a note at the root still gets suggestions", async () => {
	const result = await foldersFor([...garden, ...code, note("other.md", 1), note("q.md", 1)], "q.md");
	assert.ok(!result.folders.some((f) => f.folder === ""));
	assert.strictEqual(result.folders[0].folder, "Garden");
	assert.strictEqual(result.current.folder, "");
	assert.strictEqual(result.current.rank, null);
	assert.strictEqual(result.candidates, 2);
});

test("a note alone in its folder has no standing to compare, and ignored folders are never suggested", async () => {
	const result = await foldersFor([...garden, ...code, note("Solo/q.md", 1)], "Solo/q.md", {ignored: ["Garden"]});
	assert.deepStrictEqual(result.current, {folder: "Solo", rank: null, entry: null});
	assert.deepStrictEqual(result.folders.map((f) => f.folder), ["Code"]);
});

test("limit caps the list without changing the current folder's rank; unindexed notes give null", async () => {
	const result = await foldersFor([...garden, ...code, note("Code/q.md", 1)], "Code/q.md", {limit: 1});
	assert.deepStrictEqual(result.folders.map((f) => f.folder), ["Garden"]);
	assert.strictEqual(result.current.rank, 2);
	assert.strictEqual(result.candidates, 2);
	assert.strictEqual(await foldersFor(garden, "Garden/new.md"), null);
});

// ---------- resolver ----------

const IDLE = {isRunning: false, pending: 0, processed: 0, total: 0, failed: 0, failedIds: []};

function resolverDeps({engine = {kind: "ready"}, indexing = IDLE, result = null} = {}) {
	return {
		statusHub: {getEngineState: () => engine, getIndexingState: () => indexing},
		getSimilarFolders: async () => result,
		isIndexEmpty: async () => false,
		isIgnoredPath: (p) => p.startsWith("Private/"),
	};
}

test("resolver guards: no note, non-markdown, ignored, not indexed yet", async () => {
	assert.strictEqual((await resolveSimilarFoldersForNote(resolverDeps(), null)).notice.kind, "no-active-note");
	assert.strictEqual((await resolveSimilarFoldersForNote(resolverDeps(), "a.pdf")).notice.kind, "unsupported-file");
	assert.strictEqual((await resolveSimilarFoldersForNote(resolverDeps(), "Private/a.md")).notice.kind, "ignored-path");
	assert.strictEqual((await resolveSimilarFoldersForNote(resolverDeps(), "a.md")).notice.kind, "not-indexed");
});

test("resolver serves results while indexing or with the model down, and says so", async () => {
	const result = {folders: [], current: {folder: "", rank: null, entry: null}, candidates: 0, truncated: false};
	const indexing = {...IDLE, isRunning: true, processed: 3, total: 10};
	const busy = await resolveSimilarFoldersForNote(resolverDeps({indexing, result}), "a.md");
	assert.strictEqual(busy.result, result);
	assert.strictEqual(busy.notice.kind, "indexing");

	const down = await resolveSimilarFoldersForNote(resolverDeps({engine: {kind: "disabled"}, result}), "a.md");
	assert.strictEqual(down.result, result);
	assert.strictEqual(down.notice.kind, "model-disabled");

	const ok = await resolveSimilarFoldersForNote(resolverDeps({result}), "a.md");
	assert.deepStrictEqual(ok, {result});
});

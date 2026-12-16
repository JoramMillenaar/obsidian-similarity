const test = require("node:test");
const assert = require("node:assert");
const {LOCALES, resolveLocale, setLocale, getLocale, t} = require("../dist/lang/helpers.js");
const {default: en} = require("../dist/lang/locale/en.js");
const {textForNotice} = require("../dist/ui/similarNoticeText.js");
const {IndexingMessages} = require("../dist/status/indexingMessages.js");

const placeholders = (text) => [...text.matchAll(/\{(\w+)\}/g)].map((m) => m[1]).sort();

test.afterEach(() => setLocale("en"));

test("every translation key exists in English and keeps its placeholders", () => {
	for (const [code, strings] of Object.entries(LOCALES)) {
		for (const [key, value] of Object.entries(strings)) {
			assert.ok(key in en, `${code}: unknown key ${key}`);
			assert.ok(value.trim(), `${code}: empty translation for ${key}`);
			assert.deepStrictEqual(placeholders(value), placeholders(en[key]), `${code}: placeholders differ for ${key}`);
		}
	}
});

test("bundled translations are complete", () => {
	for (const [code, strings] of Object.entries(LOCALES)) {
		const missing = Object.keys(en).filter((key) => !(key in strings));
		assert.deepStrictEqual(missing, [], `${code} is missing keys`);
	}
});

test("Obsidian language codes resolve case-insensitively, falling back to the base language, then English", () => {
	assert.strictEqual(resolveLocale("de"), "de");
	assert.strictEqual(resolveLocale("DE"), "de");
	assert.strictEqual(resolveLocale("de-AT"), "de");
	assert.strictEqual(resolveLocale("pt-BR"), "en");
	assert.strictEqual(resolveLocale("zh"), "zh");
	assert.strictEqual(resolveLocale("zh-TW"), "zh");
	assert.strictEqual(resolveLocale("nl"), "nl");
	assert.strictEqual(resolveLocale(""), "en");
	assert.strictEqual(resolveLocale(undefined), "en");
});

test("t() fills placeholders and follows the active locale", () => {
	assert.strictEqual(t("status.loadedModel", {model: "X"}), "Loaded X.");
	setLocale("de");
	assert.strictEqual(getLocale(), "de");
	assert.strictEqual(t("status.loadedModel", {model: "X"}), "X geladen.");
	assert.strictEqual(textForNotice({kind: "no-active-note"}), "Öffne eine Notiz, um ähnliche Notizen zu sehen.");
	assert.match(new IndexingMessages().next({recentTitles: []}), /deinem Gerät/);
});

test("t() leaves unknown placeholders untouched", () => {
	assert.strictEqual(t("status.loadedModel"), "Loaded {model}.");
});

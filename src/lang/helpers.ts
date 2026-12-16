import en from "./locale/en";
import de from "./locale/de";
import es from "./locale/es";
import fr from "./locale/fr";
import nl from "./locale/nl";
import zh from "./locale/zh";

export type TranslationKey = keyof typeof en;
export type Translations = Partial<Record<TranslationKey, string>>;

/**
 * Keyed by the codes Obsidian's getLanguage() returns (see
 * https://github.com/obsidianmd/obsidian-translations#existing-languages), lowercased.
 * A regional code ("pt-br") falls back to its base language ("pt") when only that is present.
 */
export const LOCALES: Record<string, Translations> = {
	en,
	de,
	es,
	fr,
	nl,
	// Simplified Chinese; Obsidian's Traditional "zh-TW" also falls back to it, until a zh-tw file exists.
	zh,
};

let active: Translations = en;
let activeCode = "en";

/**
 * Selects the UI language. Called once on plugin load with Obsidian's getLanguage();
 * Obsidian restarts when its language changes, so there is nothing to react to later.
 * Kept free of any `obsidian` import so plain-Node tests can load modules that use t().
 */
export function setLocale(code: string | null | undefined): void {
	const resolved = resolveLocale(code);
	activeCode = resolved;
	active = LOCALES[resolved];
}

export function getLocale(): string {
	return activeCode;
}

export function resolveLocale(code: string | null | undefined): string {
	const normalized = (code ?? "").toLowerCase();
	if (normalized in LOCALES) return normalized;
	const base = normalized.split("-")[0];
	return base in LOCALES ? base : "en";
}

/** The string for `key` in the active language (English when untranslated), with `{name}` placeholders filled in. */
export function t(key: TranslationKey, vars?: Record<string, string | number>): string {
	const template = active[key] ?? en[key];
	if (!vars) return template;
	return template.replace(/\{(\w+)\}/g, (match, name: string) => (name in vars ? String(vars[name]) : match));
}

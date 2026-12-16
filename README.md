<p align="center">
  <img src="docs/banner.svg" alt="Similarity: AI-powered related notes that never leave your device" width="880">
</p>

<p align="center"><strong>Semantic search and related notes for Obsidian. A tiny AI model that runs on your device.</strong></p>

<p align="center">
  <a href="https://obsidian.md/plugins?id=similarity"><img src="https://img.shields.io/badge/Install_in_Obsidian-7C3AED?style=for-the-badge&logo=obsidian&logoColor=white" alt="Install in Obsidian"></a>
</p>

<p align="center">
  <a href="https://obsidian.md/plugins?id=similarity"><img src="https://img.shields.io/badge/dynamic/json?logo=obsidian&color=%23483699&label=downloads&query=%24%5B%22similarity%22%5D.downloads&url=https%3A%2F%2Fraw.githubusercontent.com%2Fobsidianmd%2Fobsidian-releases%2Fmaster%2Fcommunity-plugin-stats.json&style=for-the-badge" alt="Obsidian downloads"></a>
  <a href="https://github.com/JoramMillenaar/obsidian-similarity/releases/latest"><img src="https://img.shields.io/github/v/release/JoramMillenaar/obsidian-similarity?sort=semver&style=for-the-badge" alt="Latest release"></a>
  <a href="https://github.com/JoramMillenaar/obsidian-similarity/stargazers"><img src="https://img.shields.io/github/stars/JoramMillenaar/obsidian-similarity?style=for-the-badge" alt="GitHub stars"></a>
  <a href="LICENCE"><img src="https://img.shields.io/github/license/JoramMillenaar/obsidian-similarity?style=for-the-badge" alt="MIT licence"></a>
</p>

<p align="center">
  <a href="#how-it-helps-me">Why use it</a> ·
  <a href="#privacy">Privacy</a> ·
  <a href="#support">Support</a>
</p>

<p align="center">
  <img src="docs/demo-main.gif" alt="A journal entry about procrastinating, with the sidebar listing related notes: a quick note from the same morning, a thesis journal entry from two years ago, a Dutch note on the same idea, and linked notes. Hovering the old entry previews it; clicking opens it." width="880">
</p>

<p align="center"><em>Open a note and the sidebar shows what it's related to, linked or not.</em></p>

<p align="center">
  <img src="docs/demo-search.gif" alt="Semantic search: clicking the search button at the top of the sidebar lists notes related to the current one; typing 'tricks to start a task I dread' finds notes about procrastination, the two-minute rule and a Dutch note, then ⌘⇧↵ inserts the top result as a link." width="880">
</p>

<p align="center"><em>Click 🔍 at the top of the sidebar to search in your own words, in any language. <kbd>⌘</kbd><kbd>⇧</kbd><kbd>↵</kbd> inserts the result as a link.</em></p>

## Features
![Similarity main view](docs/main.png)

## How it helps me
- Notes are never truly orphaned. If they don't have deep links, they still surface when I write something similar.
- I sometimes forgot that I already wrote about a topic, just using a different title. Now I can notes that talk about the same thing.
- When journaling, I see notes of times when I faced something similar. Looking back a few years to see how I dealt with the same topic has been insightful!
- It allows me to write with even less friction as I don't _need_ to do the chore of linking my note.

## Privacy

This plugin is built around one principle: your notes stay yours.

- All processing happens locally  
- No internet connection required after install  
- No tracking, no telemetry, no external services
- If you want, you can send bug reports and feedback through your own browser or mail client. You see the full content first.

## Similarity's Priorities

There are some other plugins in this space, each with their own strengths and approaches.

This plugin is built around the following set of priorities:

- **Fully local, by design**: your notes _never_ leave your device. I don't add features that violates that, even if it's opt-in.
- **Lightweight and fast**: fast and responsive software makes me happy :).
- **For everyone**: it's free forever and I make sure that Similarity works on every device.
- **Easy to use**: the plugin should help focus on writing, which is why the plugin is made to be as easy to understand and use as possible.
- **Feature Quality over Quantity**: it's tempting with agentic coding to add a billion features. But I try to not release any feature unless I think it's ironclad and genuinely useful.

## Translations

Similarity follows Obsidian's language setting (Settings → General → Language). It is currently available in English, German, Dutch, French, Spanish and Simplified Chinese. Missing a language, or spotted a clumsy phrase? Translations live in [`src/lang/locale`](src/lang/locale): copy `en.ts`, translate the values (keep `{placeholders}` as they are), register it in [`src/lang/helpers.ts`](src/lang/helpers.ts) and open a pull request. Anything left untranslated falls back to English.

## Support

Giving the repo a star helps ⭐️! It'll help visibility with the Obsidian team :).

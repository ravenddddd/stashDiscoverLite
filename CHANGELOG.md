# Changelog

All notable changes to this project are documented here. The format is based
on [Keep a Changelog](https://keepachangelog.com/en/1.1.0/), and this project
adheres to [Semantic Versioning](https://semver.org/spec/v2.0.0.html).

## [Unreleased]

### Added

- The initial public release: a **Discover tab** on performer, studio and tag
  pages, and a **Discover page** with Overview, Scenes (subscribed, newest,
  trending, cached and search), Performers and Downloads views.
- Follow performers, studios and tags; ignore or want individual scenes.
- A scene dialog with want/ignore, open-in-Stash, indexer search and hand-off
  to a downloader or Whisparr.
- Import a performer, studio or tag into Stash from its Discover page.
- A download ledger with manual import, re-import and removal.
- Four interface languages: English, Simplified Chinese, Traditional Chinese
  and Japanese.
- A Python backend with its own SQLite store, so decisions, the catalog and
  crawl state persist on the Stash host.
- Media caches for covers, shots and preview trailers, each with its own
  budget.
- Automatic Sync and Scan tasks, with per-source capability checks and rate
  limiting.

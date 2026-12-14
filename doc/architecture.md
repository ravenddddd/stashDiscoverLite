# Architecture

This document covers the plugin's core design: its participants, the channels
between them, and the browser and Python halves of the plugin. The remaining
pages in `doc/` elaborate on individual decisions.

## 1. Basic architecture

The participants and their jobs:

| Participant | Job |
|---|---|
| **Stash** | Owns the library, the source configuration, the JobManager (queue, progress, cancel) and the process that runs a plugin operation. |
| **Stash Database** | Stash's own SQLite file. The plugin process reads it directly, read-only, to mirror the library's state into its store for performance. Other writes go through Stash's GraphQL. |
| **Plugin Process (Python)** | Started by Stash for one operation or one task. Anything that must outlive a call lives in the store. |
| **Daemons (Python)** | Two detached processes that outlive calls: the sync daemon asks Stash to refresh the subscribed entities' recent releases; the media daemon polls the downloader and runs imports. |
| **SQLite Store** | The plugin's own database: the catalog and the state between calls. |
| **Plugin UI** | A JavaScript bundle built from TypeScript and React, injected into Stash's own pages. It shows the catalog data the plugin process returns and asks for work. |
| **stash-box** | The metadata source: the scene, performer, studio and tag records the catalog is built from. |
| **External Services** | Everything else a call may reach: indexers (Jackett, Prowlarr), downloaders (qBittorrent, Transmission), Whisparr, and the media hosts whose images, shots and trailers are scraped and cached. |

Allowed channels:

```mermaid
flowchart LR
    UI[Plugin UI] -->|"GraphQL"| S[Stash]
    S -->|"exec + JSON"| P["Plugin Process (with its Daemons)"]
    P -->|"GraphQL"| S
    SB@{ shape: cloud, label: "stash-box" }
    P -->|"GraphQL"| SB
    P <-->|"SQLite"| DB[(SQLite Store)]
    P -->|"SQLite (read-only)"| SDB[(Stash Database)]
    S -.->|"owns"| SDB
    P -->|"HTTP"| EXT[External Services]
```

The diagram groups the plugin-side processes into one node: the daemons use a
subset of the same channels. The Plugin UI has one route to them — a GraphQL
call to Stash, which either runs a process immediately (`runPluginOperation`)
or queues a task in the JobManager (`runPluginTask`), then passes the fragment
and returns the process's one JSON line. The plugin processes call Stash's
GraphQL themselves, and the one-shot process also reads Stash's database
read-only to keep the store's mirrors fresh.

## 2. Plugin architecture

### Plugin process

One call is one short-lived process; the two daemons from §5 are the
exception.

Inside it, the chain is the same for every call:

- `stashDiscoverLite.py` is the entry the manifest names; it pins stdin and
  stdout to UTF-8 and hands over to `backend/entry/main.py`.
- `main` dispatches on `mode`. `MODES` and `OPS` name a module and an
  attribute, so a call imports only its own handler: the process lives for
  that call, and importing everything would make every read pay for the
  downloader's and the indexer's HTTP stacks.
- `Ctx` wraps the fragment: the input arguments, a Stash client built from the
  session cookie, and the plugin directory. Handlers take it instead of the
  raw arguments.
- A handler returns a value or raises `PluginError`. `main` is the only module
  that writes the stdout line, `{"output": ...}`, and the error channel,
  `{"error": "<code and params as JSON>"}`; the page resolves the code
  through its catalogs, so the plugin process carries no human text.
- Store-backed ops go through `store.run`, which opens the database, ensures
  the schema and prepares the services the op's `needs` name (the Stash client,
  the scraper rules). The check is additive: missing tables and indexes are
  created in an existing file without dropping a row, so growing the DDL keeps
  `SCHEMA_VERSION`; a change that reshapes an existing table needs an explicit
  upgrade path in its release.

A task is the same process with a different driver: Stash starts it from the
JobManager (`runPluginTask`), `mode: "task"` dispatches through `TASKS`, and
progress is written to stderr as `\x01p\x02…` markers that Stash parses;
cancellation is `stopJob`, which kills the process.

### Plugin UI Architecture

| Directory | Contents |
|---|---|
| `src/lib/` | Small, dependency-free helpers |
| `src/api/` | Wrappers for the plugin's operations and tasks, sent to the plugin process through Stash's GraphQL |
| `src/data/` | Data shaping for lists, links and paging |
| `src/config/` | Preference definitions and shared constants |
| `src/stores/` | Client-side stores for shared UI state |
| `src/native/` | Copies of Stash components preserving upstream structure and behaviour, apart from documented adaptations |
| `src/ui/` | Components and runtime shims written by the plugin, shared across surfaces |
| `src/features/` | The plugin's functional units: the surfaces it adds to Stash |
| `src/messages/` | Message catalogs for i18n |
| `src/styles/` | Stylesheets |
| `src/types/` | Ambient type declarations |

### Features

| Feature | Surface |
|---|---|
| `discover` | The standalone Discover page: the shell, the address and the view switching |
| `discover-tab` | The Discover tab injected into Stash's performer, studio and tag pages |
| `scenes`, `performers`, `overview`, `downloads` | The page's views: scene list, performer list, the configurable overview and the download ledger |
| `entities` | The plugin's entity pages: a performer, studio or tag with its works |
| `entity` | The plugin's additions to Stash's own entity pages |
| `dialog` | The scene dialog |
| `settings` | The plugin's settings page |
| `core`, `filter` | The runtime every view reads and the filter stack every list uses |

### Requests

`src/api/` is the page's client for the plugin. `runPluginOperation` sends one
operation and returns the plugin process's answer; `runPluginTask` queues a job
in Stash's JobManager and returns its id, and `findJob` polls the job's status.
Progress and cancellation remain Stash's. Each call is a POST to Stash's
`/graphql` with the page's own session. A failed request becomes an exception; a
plugin error carries a code and parameters, which the page resolves into a
message through its catalogs.

### Settings

Plugin settings are stored by Stash in `configuration.plugins[<id>]`, a flat
map, not by the plugin in its SQLite store. The keys, types and defaults live
in `src/config/settings.json`; the build copies it beside `backend/` so that
the page and the plugin process read the same registry.

The page keeps one cached copy that panels subscribe to. A write uses
`configurePlugin`, which replaces the whole map; it therefore sends every key,
and writes from the page are serialized. The plugin process reads the same map through its
Stash client, and an unset key falls back to the registry default.

The map holds indexer, downloader and Whisparr credentials in plaintext, and
Stash has no separate secret store for plugin settings. For that reason, and to
keep the map to the registry's keys and types, the plugin has no settings
import or export; settings change only through its own UI.

### Internationalization

The plugin's text lives in the message catalogs under `src/messages/`, keyed by
dotted paths; the plugin's own code refers to a key rather than carrying the
text. Each locale file in the folder adds a supported language, with `en-GB` as
the complete catalog and the fallback for the others.

By default the plugin follows Stash's interface language: messages are ICU text
formatted by Stash's own react-intl. The plugin's language setting can override
that language for everything the plugin draws, including the Stash vocabulary
it borrows. The ids live in the hand-maintained list `src/messages/native/
keys.jsonc`; `pnpm i18n:native` copies their text from a Stash checkout (en-GB
filling a missing translation) into `src/messages/native/<locale>.jsonc`, and
the registry merges that layer over the hand-written catalog. The generated
files are committed; the script never runs in the test chain, which has no
Stash checkout. The test chain checks the deterministic facts instead: every
`t("key")` literal has an entry, and the generated layer's keys are exactly
the list's.

### Native copies

The plugin's UI is meant to look and behave like Stash's own pages; where it
reuses a Stash component, the repository copies the source into `src/native/`
instead of re-drawing it. Each copied file records its provenance in its
header; the only differences from upstream are documented adaptations. A copy
never imports a feature; reaching into the plugin's logic would stop it being a
copy.

Stash exposes libraries and some components, but the components assume Stash's
providers (such as the router, Apollo and the filter contexts), which not every
plugin surface provides. The copies therefore use the host's router where
present and plain anchors otherwise, keep Stash's class names so the host's
stylesheets style them, and are fed catalog data.

The copies are built from Stash's exposed libraries (such as Bootstrap,
FontAwesome, Intl, react-select, slick and Mousetrap) through the plugin's
seam, and use the host's React and ReactDOM rather than a second bundled
instance. A library the host does not expose (such as react-datepicker) is
bundled with the plugin, together with its stylesheet.

## Unfinished

This document is not finished. It covers the basic architecture and the
plugin's own architecture so far.


# How stashDiscover-ravend works

This is the core of the plugin: where data comes from, how a film is
identified, what is stored, and what is allowed to run when. Everything else
in `doc/` is a detail of one of these decisions.

## 1. The shape of the thing

Four participants, and each has exactly one job:

| Participant | Job |
|---|---|
| **Stash** | Owns the library, the source configuration, and the process that runs a plugin operation. It has no scheduler. |
| **Plugin process (Python)** | Started by Stash for one operation, prints one JSON line, exits. Anything that must outlive a call lives in the store. |
| **SQLite store** (`data/sdr.sqlite3`) | The catalog, the decisions, the sync queue and its clock. |
| **Browser** | Reads the store and asks for work. **It never talks to a source.** |

The browser's last direct contact with a source was the sync crawl; that now
runs on the server (`backend/services/box.py`), so source keys never reach the
page and rate limiting lives in one place.

## 2. One operation, end to end

```
browser  fetch POST /graphql
         mutation { runPluginOperation(plugin_id, args:{mode:"store", op, payload}) }
Stash    spawn python {pluginDir}/stashDiscoverRavend.py {fragment}
python   protocol.read_fragment()        -> args.mode / op / payload
         Ctx(fragment).stash             -> Stash GraphQL client (session cookie)
         store.run(op, payload, dir, stash)
           db.connect + schema.ensure_schema
           handler(conn, payload, plugin_dir)
         emit_result({"output": ...})    -> one stdout line
Stash    returns that line to the browser
```

A handler is `(conn, payload, plugin_dir)`; `sync.run`, `sync.tick`,
`sync.refresh` and `sync.daemon` also receive the Stash client, because they
read Stash's own configuration and library.

## 3. Identity: a film is its pages

A film is **not** a row. The same release is one row per source, and a
performer may carry one, two or three source ids. What the sources share is
the pages a release points at.

- Each row contributes a set of **URL keys** (`scene_urls`): its listed URLs
  plus its own source page (`<web base>/scenes/<id>`).
- A key is a normalized URL: scheme dropped, host and path lower-cased, `www.`
  and default ports removed, query, fragment and trailing slash dropped.
- Two rows are the same film when their key sets intersect. The relation is
  transitive, so a film is the connected component those keys form.
- **Hub keys** — a key carried by more than five rows — are landing pages, not
  identities; they are excluded, or one series page would merge half a library.

Grouping happens at query time (`backend/services/films.py`); keys are stored,
group ids are not. A decision is therefore written on every key the film
carries, and survives any regrouping.

Measured on the author's library: 1842 rows became 1837 films, two of them
multi-row. One hub key, left unexcluded, once claimed 191 unrelated films.

## 4. The four states

| State | Meaning | Stored as |
|---|---|---|
| **owned** | The library has the film | `owned_urls`, derived from the library scan |
| **wanted** | The reader wants it | `decisions(kind='wanted')` |
| **ignored** | The reader never wants it | `decisions(kind='ignored')` |
| **none** | No opinion | absence |

Precedence is `owned > ignored > wanted > none`: owned is a fact, the other two
are answers to the same question and never coexist on one key. A row that has
never been synced has no pages, so a decision made early is held by row key
and expanded by the next upsert.

`owned_urls` is **derived, not uploaded**: the browser sends the library's
`endpoint:stash_id` and `code:` keys, and the store joins them to the catalog
rows those keys name. Two short strings per scene instead of every URL.

A subscription is **not** stored here. It is the custom field
`plugin.stashDiscoverLite.subscribed` on the performer or studio — Stash's
own record, read by the sync and written by the page through Stash's
GraphQL. One source of truth, visible in Stash's UI, and nothing to
reconcile (see doc/schema.md, v17).

## 5. What is stored

```
scenes                 one row per (source, box scene), with the card's fields
scene_urls             the identity keys (v11)
scene_performers       co-performers; box_performers carries their profile
owned_keys / owned_urls / owned_meta   the library mirror (v12)
decisions              wanted / ignored per key (v13)
sync_targets           the queue rows the walks report on
sync_jobs              the job queue (v16)
sync_heartbeat / sync_schedule          liveness and "did today run?"
rank_snapshots / rank_rows              trending observations (v15)
image_files            the local image cache ledger (v8)
```

## 6. Sync: jobs, not pages

A crawl used to happen because a page was open. It now happens because a job
was asked for, and **one job runs at a time**.

- `sync_jobs` holds `entity` (one performer or studio), `entities` (all
  subscriptions) and `recent` / `trending` jobs. Manual jobs sort first.
- A claimed job holds a **lease** the worker refreshes between pages, and a
  lease older than ten minutes is failed, not honoured, so a crashed process
  cannot block the queue for long. (The worker never used to renew it, and
  thirty minutes of "busy" was how a wedged queue felt.)
- **No cursors.** Every entity walk starts at page 1: "the newest N" is what
  an entity means, and a scene inserted in the middle must not be skipped. A
  walk that runs out of budget stops without remembering where it was.
- A walk ends on a short page, a page whose rows are all known, its scene
  limit (default 100), or the page budget.

### Who triggers what

| Trigger | What runs | Cooldown |
|---|---|---|
| Resident worker, every 5 minutes | One due subscribed entity | `freshnessMinutes` (default 1 day) |
| Discover page opens | `recent` feed, then `trending` for the shown source | 12 hours / 30 minutes |
| Manual buttons | The same jobs, ignoring cooldowns | — |

The page-open refresh is deliberate: a ranking is one request and the feed is
a few, and waiting for a schedule would show stale data for no saving. It
still runs through the job queue, so it can never run beside the background
job — a busy queue means the page shows what the store already holds.

The feed is **subscription-scoped**: one `recent` target per (source,
subscription kind), an OR query over that group's ids. A source-wide feed was
33k scenes over 180 days on the two measured sources, and every one of those
films was already being fetched for a subscribed entity. The one source-wide
stream is `trending`, and its rows are marked `origin = trending` so the feed
can leave them out (doc/schema.md, v19).

### The resident worker

Stash has no scheduler (its GraphQL exposes `pluginTasks` and nothing
time-based), so the worker is a detached process, the shape Watchtower uses:

- started with `DETACHED_PROCESS` on Windows and `start_new_session` on POSIX;
  a runtime file carries the connection and, when the instance has one, its
  API key (the session cookie dies with Stash);
- a pid file, a control file that means "stop", and a log the status op reads;
- `sync.tick` is its only action: heartbeat, enqueue what is due, run at most
  one job;
- it exits on the control file or when the installed version changed
  underneath it, and it checks both every few seconds rather than once per
  interval.

A dead worker leaves the queue untouched; the next `ensure` (any page load, or
the settings button) starts a new one.

## 7. Reading

The pages read the catalog **across sources**. The store holds every configured
source's rows, and `catalog.films` is asked for them together, so a film carried
by two sources is one card and the feed is one list. Which source a card came
from is a property of the row — its `sources[0].endpoint` — and follows the
item into its box wrapper, its ignore key and its deep link.

The source selector therefore means one thing: **trending**. A ranking is per
source (it is that site's order, not a fact about the film), so the trending
lists still ask for the picked source, and the page says "all sources" where the
feed is mixed.

| Surface | Call |
|---|---|
| A list of films | `catalog.films` — grouped, with `state` and `sources` |
| One scene for the modal | `catalog.scene` (the catalog carries what the modal shows) |
| A performer's profile | `catalog.performer` (from `box_performers`) |
| The trending ranking | `ranks.films` (snapshot joined to the catalog) |
| Queue and liveness | `sync.status`, `sync.jobs`, `sync.daemon` |

The scene modal opens from the catalog alone; only its explicit refresh button
asks the server for a new fetch (`box.refresh_scene`).

## 8. Invariants

1. The browser makes no request to a source. Every source call is Python.
2. One job at a time, claimed by a lease; manual work sorts first.
3. `url_key` is an edge, never a group id; grouping is computed, decisions are
   stored on edges.
4. Owned is derived from the library, never uploaded as URLs.
5. Nothing is deleted when a source drops a scene; `owned` outranks decisions.
6. A page open may refresh what it is about to show; it may not start a
   background obligation.
7. No native Stash tasks: a long crawl would occupy the task queue a person
   actually uses.

## 9. Known limits

- The `ThePornDB` exclusion lives in the frontend's `getStashBoxes` only; the
  server-side `stash_boxes()` does not apply it yet.
- `catalog.films` caps its candidate set at 5000 rows and its page at 200
  films; `truncated` says when the first was hit.
- Rank snapshots are never pruned; the plan is to keep the newest per list.
- An unsubscribed entity can only be fetched by hand; there is no automatic
  discovery of entities outside the subscriptions.
- The resident worker needs Python on the Stash host, the same requirement as
  every other plugin operation.

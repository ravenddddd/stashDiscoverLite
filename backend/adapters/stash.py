"""The Stash instance this process was started by.

Stash authenticates a plugin process with a signed session cookie, not with an
API key, and reports its own bind address; both quirks are handled here so the
rest of the backend just calls `graphql`.
"""

import json

from .. import PLUGIN_ID


class StashApi:
    def __init__(self, fragment):
        fragment = fragment if isinstance(fragment, dict) else {}
        conn = fragment.get("server_connection", {}) or {}
        # Go marshals StashServerConnection without json tags (capitalized keys)
        self._scheme = conn.get("scheme") or conn.get("Scheme") or "http"
        self._host = conn.get("host") or conn.get("Host") or "localhost"
        # Stash may report its bind address (0.0.0.0 / ::) which is not
        # connectable on Windows (WinError 10049) — normalize to loopback.
        if self._host in ("0.0.0.0", "::", "[::]", ""):
            self._host = "127.0.0.1"
        self._port = conn.get("port") or conn.get("Port") or 9999
        self._apikey = conn.get("apikey") or conn.get("ApiKey") or ""
        cookie = conn.get("SessionCookie") or conn.get("sessionCookie") or {}
        cname = cookie.get("name") or cookie.get("Name") or ""
        cvalue = cookie.get("value") or cookie.get("Value") or ""
        self._cookie = f"{cname}={cvalue}" if cname and cvalue else ""

    def graphql(self, query, variables=None):
        # urllib (and the http/email stack it drags in) costs more to import
        # than most plugin calls take to run; only a real request pays for it.
        import urllib.error
        import urllib.request

        url = f"{self._scheme}://{self._host}:{self._port}/graphql"
        payload = {"query": query}
        if variables:
            payload["variables"] = variables
        data = json.dumps(payload).encode("utf-8")
        headers = {"Content-Type": "application/json"}
        if self._cookie:
            headers["Cookie"] = self._cookie
        if self._apikey:
            headers["ApiKey"] = self._apikey
        req = urllib.request.Request(
            url, data=data, headers=headers, method="POST"
        )
        try:
            with urllib.request.urlopen(req, timeout=30) as resp:
                body = json.loads(resp.read().decode("utf-8"))
        except urllib.error.HTTPError as e:
            detail = ""
            try:
                detail = e.read().decode("utf-8", errors="replace")[:300]
            except Exception:  # noqa: BLE001 - the status alone still helps
                detail = ""
            raise RuntimeError(
                "Stash GraphQL request failed (HTTP {}): {}".format(
                    e.code, detail
                )
            ) from e
        if body.get("errors"):
            raise RuntimeError(f"GQL error: {body['errors']}")
        return body.get("data", {})

    # Stash's per-source request cap (0 means its default, 240) arrived in
    # 2026-10; an older host rejects the field, and the list still matters.
    BOX_QUERY = (
        "query{configuration{general{stashBoxes{name endpoint api_key"
        " max_requests_per_minute}}}}"
    )
    BOX_QUERY_LEGACY = (
        "query{configuration{general{stashBoxes{name endpoint api_key}}}}"
    )

    def stash_boxes(self):
        """The stash-box sources Stash is configured with.

        The same list the page reads for its own panels; the crawl needs it for
        the endpoint, the API key and the source's request cap, and reading it
        here means the page never has to hand a key over.
        """
        try:
            data = self.graphql(self.BOX_QUERY)
        except RuntimeError as error:
            if "max_requests_per_minute" not in str(error):
                raise
            data = self.graphql(self.BOX_QUERY_LEGACY)
        boxes = (
            ((data.get("configuration") or {}).get("general") or {}).get(
                "stashBoxes"
            )
            or []
        )
        out = []
        for box in boxes:
            if not box.get("endpoint"):
                continue
            try:
                limit = int(box.get("max_requests_per_minute") or 0)
            except (TypeError, ValueError):
                limit = 0
            out.append(
                {
                    "name": box.get("name") or "",
                    "endpoint": str(box.get("endpoint") or "").strip(),
                    "api_key": str(box.get("api_key") or "").strip(),
                    "max_requests_per_minute": limit if limit > 0 else 0,
                }
            )
        return out

    def database_path(self):
        """The SQLite file this Stash is using, as Stash sees it.

        The plugin process is a child of Stash on the same host, so the path is
        readable here. It is asked for rather than assumed: the database can be
        moved with the `database` setting, and the default (`<config dir>/
        stash-go.sqlite`) is only a default.
        """
        data = self.graphql("query{configuration{general{databasePath}}}")
        general = ((data.get("configuration") or {}).get("general")) or {}
        return str(general.get("databasePath") or "").strip()

    def run_plugin_task(self, task, args=None, description=None):
        """Queue a job in Stash's own JobManager and return its id."""
        data = self.graphql(
            "mutation($id:ID!,$t:String,$d:String,$m:Map)"
            "{runPluginTask(plugin_id:$id,task_name:$t,description:$d,"
            "args_map:$m)}",
            {
                "id": PLUGIN_ID,
                "t": task,
                "d": description,
                "m": args or {},
            },
        )
        return data.get("runPluginTask")

    def job_queue(self):
        """The jobs Stash is running or waiting to run."""
        data = self.graphql("query{jobQueue{id description status}}")
        return data.get("jobQueue") or []

    def find_job(self, job_id):
        """One job's status and error, or None when Stash no longer knows it."""
        data = self.graphql(
            "query($id:ID!){findJob(input:{id:$id}){status error}}",
            {"id": str(job_id or "")},
        ) or {}
        return data.get("findJob") or None

    def config(self):
        # configuration.plugins is a PluginConfigMap (a JSON object keyed by
        # plugin id), not a typed object with subfields.
        data = self.graphql("query{configuration{plugins}}")
        plugins = ((data.get("configuration") or {}).get("plugins")) or {}
        return plugins.get(PLUGIN_ID, {}) or {}

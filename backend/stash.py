"""The Stash instance this process was started by.

Stash authenticates a plugin process with a signed session cookie, not with an
API key, and reports its own bind address; both quirks are handled here so the
rest of the backend just calls `graphql`.
"""

import json
import urllib.error
import urllib.request

from . import PLUGIN_ID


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
            raise RuntimeError(
                f"Stash GraphQL request failed (HTTP {e.code})"
            ) from e
        if body.get("errors"):
            raise RuntimeError(f"GQL error: {body['errors']}")
        return body.get("data", {})

    def stash_boxes(self):
        """The stash-box sources Stash is configured with.

        The same list the page reads for its own panels; the crawl needs it for
        the endpoint and the API key, and reading it here means the page never
        has to hand a key over.
        """
        data = self.graphql(
            "query{configuration{general{stashBoxes{name endpoint api_key}}}}"
        )
        boxes = (
            ((data.get("configuration") or {}).get("general") or {}).get(
                "stashBoxes"
            )
            or []
        )
        return [
            {
                "name": box.get("name") or "",
                "endpoint": str(box.get("endpoint") or "").strip(),
                "api_key": str(box.get("api_key") or "").strip(),
            }
            for box in boxes
            if box.get("endpoint")
        ]

    def library_keys(self, page_size=1000):
        """Every `<endpoint>:<stash_id>` the library carries.

        v20: owned means "this source's link is in the library". Codes no
        longer participate, and no URL ever leaves Stash.
        """
        keys = set()
        page = 1
        while True:
            data = self.graphql(
                "query($f:FindFilterType!){findScenes(filter:$f){count"
                " scenes{stash_ids{endpoint stash_id}}}}",
                {"f": {"page": page, "per_page": page_size}},
            )
            block = data.get("findScenes") or {}
            scenes = block.get("scenes") or []
            for scene in scenes:
                for link in scene.get("stash_ids") or []:
                    endpoint = str(link.get("endpoint") or "").lower()
                    stash_id = str(link.get("stash_id") or "").lower()
                    if endpoint and stash_id:
                        keys.add("{}:{}".format(endpoint, stash_id))
            total = block.get("count") or 0
            if not scenes or page * page_size >= total:
                break
            page += 1
        return sorted(keys)

    def run_plugin_task(self, task, args=None):
        """Queue a job in Stash's own JobManager and return its id."""
        data = self.graphql(
            "mutation($id:ID!,$t:String,$m:Map)"
            "{runPluginTask(plugin_id:$id,task_name:$t,args_map:$m)}",
            {"id": PLUGIN_ID, "t": task, "m": args or {}},
        )
        return data.get("runPluginTask")

    def job_queue(self):
        """The jobs Stash is running or waiting to run."""
        data = self.graphql("query{jobQueue{id description status}}")
        return data.get("jobQueue") or []

    def config(self):
        # configuration.plugins is a PluginConfigMap (a JSON object keyed by
        # plugin id), not a typed object with subfields.
        data = self.graphql("query{configuration{plugins}}")
        plugins = ((data.get("configuration") or {}).get("plugins")) or {}
        return plugins.get(PLUGIN_ID, {}) or {}

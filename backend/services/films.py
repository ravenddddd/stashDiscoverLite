"""Grouping catalog rows into films by shared URL keys.

A row's identity is the set of normalized URLs it carries (see
`backend/services/urls.py`). Two rows are the same film when their sets
intersect, and that relation is transitive: A{a,b} ~ B{b,c} ~ C{c,d} is one
film even though A and C share nothing. The groups a list of rows forms are
therefore the connected components of the URL graph — this module computes
them, and nothing else.

Pure on purpose: no SQL, so the grouping rules can be tested on their own.

Hub keys are the exception to "any shared URL joins": a series page or a
studio landing page is linked from hundreds of unrelated releases, and one
such key would merge half a library into a single film. A hub key is skipped
when building the graph; a row that carries only hub keys matches nothing and
stays its own film, which is the honest answer for a row that says nothing
distinctive about where it came from.
"""


def group_rows(keys_by_row, hub_keys=()):
    """The films formed by `keys_by_row`, as groups of row indexes.

    `keys_by_row` is one iterable of URL keys per row. Groups list their row
    indexes in ascending order and are ordered by their first member, so the
    result is deterministic for the same input. A row with no usable key is a
    film of its own.
    """
    hubs = set(hub_keys or ())
    parent = list(range(len(keys_by_row)))

    def find(index):
        root = index
        while parent[root] != root:
            root = parent[root]
        while parent[index] != root:
            parent[index], index = root, parent[index]
        return root

    def union(left, right):
        left_root, right_root = find(left), find(right)
        if left_root != right_root:
            parent[right_root] = left_root

    # Key -> the first row that carried it. Every later row with the same key
    # joins that row, which is what makes the relation transitive.
    owner = {}
    for index, keys in enumerate(keys_by_row):
        for key in keys:
            if not key or key in hubs:
                continue
            first = owner.get(key)
            if first is None:
                owner[key] = index
            else:
                union(first, index)

    groups = {}
    for index in range(len(keys_by_row)):
        groups.setdefault(find(index), []).append(index)
    return sorted(groups.values(), key=lambda group: group[0])

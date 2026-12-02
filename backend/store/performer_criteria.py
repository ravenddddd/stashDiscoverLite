"""The performer filter dialog's criteria, evaluated over aggregated rows.

The scene list applies its criteria as SQL over the catalog
(`backend/store/criteria.py`); a performer list is assembled in Python first
(it aggregates, links and names the rows), so its criteria are evaluated here,
on the same row dicts. The request is still Stash's shape — one entry per
criterion, keyed by type, with a `modifier` and a `value` (plus `value2` for a
range) — so the dialog's codec has one contract on both surfaces.

Only the criteria a performer row actually holds are here: name, country,
birth date and the catalog's work count. The gender bucket and the library
switch travel beside the request (the toolbar and the dialog share their
state), not in this payload.
"""

import re


def _text(value, entry):
    modifier = str(entry.get("modifier") or "EQUALS").upper()
    target = "" if entry.get("value") is None else str(entry.get("value"))
    text = str(value or "")

    if modifier == "IS_NULL":
        return text == ""
    if modifier == "NOT_NULL":
        return text != ""

    if modifier == "EQUALS":
        return text == target
    if modifier == "NOT_EQUALS":
        return text != target
    if modifier == "INCLUDES":
        return target.casefold() in text.casefold()
    if modifier == "EXCLUDES":
        return target.casefold() not in text.casefold()
    if modifier in ("MATCHES_REGEX", "NOT_MATCHES_REGEX"):
        try:
            matched = re.search(target, text) is not None
        except re.error:
            # An unusable pattern is not a filter; let the row through rather
            # than emptying the list on a typo.
            return True
        return matched if modifier == "MATCHES_REGEX" else not matched
    return True


def _date(value, entry):
    modifier = str(entry.get("modifier") or "EQUALS").upper()
    text = str(value or "")
    target = str(entry.get("value") or "").strip()
    target2 = str(entry.get("value2") or "").strip()

    if modifier == "IS_NULL":
        return text == ""
    if modifier == "NOT_NULL":
        return text != ""

    if modifier in ("EQUALS", "NOT_EQUALS", "GREATER_THAN", "LESS_THAN"):
        # `YYYY-MM-DD` sorts as text, which is the comparison Stash's own
        # date criterion makes too.
        if not text or not target:
            # A row with no date is not "equal" to a date; NOT_EQUALS keeps it,
            # the way SQL's NULL rules do.
            return modifier == "NOT_EQUALS"
        if modifier == "EQUALS":
            return text == target
        if modifier == "NOT_EQUALS":
            return text != target
        if modifier == "GREATER_THAN":
            return text > target
        return text < target
    if modifier in ("BETWEEN", "NOT_BETWEEN"):
        if not text or not target or not target2:
            return modifier == "NOT_BETWEEN"
        inside = target <= text <= target2
        return inside if modifier == "BETWEEN" else not inside
    return True


def _number(value, entry):
    modifier = str(entry.get("modifier") or "EQUALS").upper()
    number = float(value or 0)
    try:
        target = float(entry.get("value") or 0)
    except (TypeError, ValueError):
        return True
    try:
        target2 = float(entry.get("value2") or 0)
    except (TypeError, ValueError):
        target2 = 0.0

    if modifier == "EQUALS":
        return number == target
    if modifier == "NOT_EQUALS":
        return number != target
    if modifier == "GREATER_THAN":
        return number > target
    if modifier == "LESS_THAN":
        return number < target
    if modifier in ("BETWEEN", "NOT_BETWEEN"):
        inside = target <= number <= target2
        return inside if modifier == "BETWEEN" else not inside
    return True


def filter_rows(rows, criteria, works=None):
    """The rows that satisfy every criterion, in their existing order.

    `works` maps a performer id to the number of catalog scenes carrying it;
    it is only consulted when a `scene_count` criterion is present.
    """
    if not isinstance(criteria, dict):
        return rows
    works = works or {}

    checks = []
    for name, entry in criteria.items():
        if not isinstance(entry, dict):
            continue
        if name in ("name", "country"):
            checks.append(
                lambda row, n=name, e=entry: _text(row.get(n), e)
            )
        elif name == "birthdate":
            checks.append(lambda row, e=entry: _date(row.get("birth_date"), e))
        elif name == "scene_count":
            checks.append(
                lambda row, e=entry: _number(works.get(row.get("id"), 0), e)
            )
        elif name == "gender":
            checks.append(lambda row, e=entry: _choice(row.get("gender"), e))
        elif name == "library":
            checks.append(lambda row, e=entry: _library(row, e))
        # An unknown criterion is one this version cannot answer; ignoring it
        # matches how the scene side treats one written by another version.

    if not checks:
        return rows
    return [row for row in rows if all(check(row) for check in checks)]


def _choice(value, entry):
    """A multi-value criterion: the Stash gender criterion's own shape.

    Stash's filter stores the display strings ("Transgender Female",
    "Non-Binary"), while the catalog stores enum spellings; both normalize to
    the same key here.
    """
    modifier = str(entry.get("modifier") or "INCLUDES").upper()

    def key(item):
        return re.sub(r"[\s-]+", "_", str(item or "").strip().upper())

    text = key(value)
    values = {key(item) for item in (entry.get("value") or []) if str(item).strip()}

    if modifier == "IS_NULL":
        return text == ""
    if modifier == "NOT_NULL":
        return text != ""
    if modifier == "EXCLUDES":
        # "Not these" keeps a row whose value is empty, as Stash's SQL does.
        return not text or text not in values
    return text in values


def _library(row, entry):
    """Whether the library holds the performer (the dialog's library option)."""
    value = str(entry.get("value") or "")
    in_library = row.get("in_library") is True
    if value == "owned":
        return in_library
    if value == "missing":
        return not in_library
    return True

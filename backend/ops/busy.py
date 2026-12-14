"""Stash jobs that write this database, for the operations that need it idle."""

from ..core.errors import PluginError

# Jobs that write this database. `Request` tasks write their answer row too,
# but each is one short turn; blocking on them would make a search and an
# import mutually exclusive.
BLOCKING_TASKS = ("Sync", "Scan", "Trailer")
TASK_DESCRIPTION = "Running plugin task: "


def _blocking_task(stash):
    """The running plugin task that writes the database, or ""."""
    if stash is None:
        return ""
    try:
        jobs = stash.job_queue()
    except Exception as error:  # noqa: BLE001 - the queue is the guard
        raise PluginError("common.queueUnreadable") from error
    for job in jobs or []:
        if str(job.get("status") or "").upper() != "RUNNING":
            continue
        description = str(job.get("description") or "")
        if not description.startswith(TASK_DESCRIPTION):
            continue
        task = description[len(TASK_DESCRIPTION) :].strip()
        if task in BLOCKING_TASKS:
            return task
    return ""


def require_idle(stash):
    """Refuse when a job that writes the database is running."""
    task = _blocking_task(stash)
    if task:
        raise PluginError("common.taskRunning", task=task)

"""The restore marker, read by every plugin call before it runs.

A restore replaces the whole database through the live connection, so a call
that starts while it runs would write into a database about to be replaced.
The marker is a file rather than a row: the database is the thing being
copied over, and a row would be lost by the copy. `lockfile` owns the
exclusive-file primitive and the dead-owner takeover.
"""

import os
from contextlib import contextmanager

from . import lockfile
from .errors import PluginError

NAME = "restore.lock"


def _path(plugin_dir):
    return os.path.join(plugin_dir, "data", NAME)


def active(plugin_dir):
    """Whether a live restore holds the marker."""
    return bool(plugin_dir) and lockfile.held(_path(plugin_dir))


def acquire(plugin_dir):
    if not plugin_dir:
        return True
    os.makedirs(os.path.join(plugin_dir, "data"), exist_ok=True)
    return lockfile.claim(_path(plugin_dir))


def release(plugin_dir):
    if plugin_dir:
        lockfile.drop(_path(plugin_dir))


@contextmanager
def held(plugin_dir):
    """Hold the marker for the block; refuse when another restore owns it."""
    if not acquire(plugin_dir):
        raise PluginError("backup.restoring")
    try:
        yield
    finally:
        release(plugin_dir)

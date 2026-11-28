"""Helpers that keep realtime broadcasts small.

The server used to send every tornado's full public dict 10x a second, even
though most fields (class, size, spin, appearance...) never change. These
helpers let the broadcast loops send only what changed, with a periodic full
snapshot as a safety net so a client can never drift for long.
"""

from typing import Any, Dict, Optional

FULL_RESYNC_SECONDS = 2.0

# The browser reads these once, when it first creates the tornado, and animates
# them itself afterwards, so per-tick changes are never worth sending. They are
# still included in every full snapshot.
FULL_SNAPSHOT_ONLY_KEYS = frozenset({"subVortices"})


def rnd(value: Any, digits: int) -> Any:
    """Round numbers for the wire; leave None/str/bool/list values alone."""
    if isinstance(value, bool) or not isinstance(value, (int, float)):
        return value
    return round(value, digits)


class TornadoBroadcaster:
    """Decides, each tick, whether to send a full snapshot, a delta, or nothing."""

    def __init__(self) -> None:
        self._last: Dict[str, dict] = {}
        self._last_full_at = float("-inf")

    def reset(self) -> None:
        self._last = {}
        self._last_full_at = float("-inf")

    def next_message(self, snapshot: Dict[str, dict], now: float) -> Optional[tuple]:
        """Returns ("tornadoes", full_snapshot), ("tornado_delta", deltas) or None."""
        last = self._last

        if not snapshot and not last:
            return None  # nothing existed, nothing exists: stay quiet

        id_set_changed = snapshot.keys() != last.keys()
        resync_due = now - self._last_full_at >= FULL_RESYNC_SECONDS

        if id_set_changed or resync_due:
            self._last = snapshot
            self._last_full_at = now
            return ("tornadoes", snapshot)

        deltas = {}
        for tid, current in snapshot.items():
            previous = last[tid]
            changed = {
                k: v for k, v in current.items()
                if k not in FULL_SNAPSHOT_ONLY_KEYS and previous.get(k) != v
            }
            if changed:
                deltas[tid] = changed
        self._last = snapshot
        return ("tornado_delta", deltas) if deltas else None


class ChangeGate:
    """Emit a value only when it differs from the last one that was emitted."""

    _UNSET = object()

    def __init__(self) -> None:
        self._last: Any = self._UNSET

    def changed(self, value: Any) -> bool:
        if self._last is self._UNSET or value != self._last:
            self._last = value
            return True
        return False

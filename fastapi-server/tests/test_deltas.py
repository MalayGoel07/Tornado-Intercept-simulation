"""Run with: python -m pytest fastapi-server/tests  (or: python fastapi-server/tests/test_deltas.py)"""
import copy
import os
import random
import sys

sys.path.insert(0, os.path.join(os.path.dirname(__file__), ".."))

from app.realtime.deltas import ChangeGate, TornadoBroadcaster  # noqa: E402
from app.realtime.tornado_state import TORNADO_APPEARANCE_TYPES, TORNADO_CLASSES, TornadoRoom, build_tornado  # noqa: E402


def apply(client, message):
    kind, payload = message
    if kind == "tornadoes":
        client.clear()
        client.update(copy.deepcopy(payload))
    else:
        for tid, changes in payload.items():
            if tid in client:
                client[tid].update(changes)


def comparable(snapshot):
    # subVortices is only read when the browser first creates a tornado
    return {t: {k: v for k, v in d.items() if k != "subVortices"} for t, d in snapshot.items()}


def test_client_never_drifts_from_server():
    for seed in range(1, 5):
        random.seed(seed)
        room = TornadoRoom()
        room.set_active_players(1)
        broadcaster = TornadoBroadcaster()
        client, now = {}, 0.0
        for _ in range(6000):
            now += 0.1
            room.tick(0.1)
            snapshot = room.snapshot()
            message = broadcaster.next_message(snapshot, now)
            if message:
                apply(client, message)
            assert comparable(client) == comparable(snapshot)


def test_public_dict_does_not_alias_live_state():
    random.seed(4)
    room = TornadoRoom()
    room.set_active_players(1)
    for _ in range(6000):
        room.tick(0.1)
        for t in room.tornadoes.values():
            if t.sub_vortices:
                assert t.to_public_dict()["subVortices"] is not t.sub_vortices
                return


def test_quiet_when_nothing_exists_or_changes():
    assert TornadoBroadcaster().next_message({}, 0.0) is None
    gate = ChangeGate()
    assert gate.changed({"state": "idle"}) is True
    assert gate.changed({"state": "idle"}) is False
    assert gate.changed({"state": "countdown"}) is True


def test_tornado_lifetime_scales_with_ef_class():
    random.seed(7)
    for level, tornado_class in enumerate(TORNADO_CLASSES, start=1):
        tornado = build_tornado(tornado_class, 0, 0)
        total_lifetime = sum((
            tornado.form_duration,
            tornado.touchdown_duration,
            tornado.mature_duration,
            tornado.weaken_duration,
            tornado.lift_duration,
            tornado.dissipate_duration,
        ))
        assert 60 * (level + 1) <= total_lifetime <= 60 * (level + 2)


def test_hp_tornado_appearance_is_removed():
    assert TORNADO_APPEARANCE_TYPES == ("cone", "wedge", "multiple-vortex")
    tornado = build_tornado(TORNADO_CLASSES[0], 0, 0, appearance_type="hp")
    assert tornado.appearance_type in TORNADO_APPEARANCE_TYPES


def test_tornado_room_caps_manual_and_automatic_spawns_at_three():
    room = TornadoRoom()
    cell = room._spawn_cell()
    assert cell is not None
    assert room.spawn_manual_dev_tornado("EF1", -1000, 0)
    assert room.spawn_manual_dev_tornado("EF2", 1000, 0)
    assert room.spawn_manual_dev_tornado("EF3", 0, 1000)
    assert not room.spawn_manual_dev_tornado("EF4", 1500, 1000)

    assert room._spawn_tornado_from_cell(cell, []) is None
    assert len(room.tornadoes) == 3


if __name__ == "__main__":
    test_client_never_drifts_from_server()
    test_public_dict_does_not_alias_live_state()
    test_quiet_when_nothing_exists_or_changes()
    test_tornado_lifetime_scales_with_ef_class()
    test_hp_tornado_appearance_is_removed()
    test_tornado_room_caps_manual_and_automatic_spawns_at_three()
    print("all delta tests passed")

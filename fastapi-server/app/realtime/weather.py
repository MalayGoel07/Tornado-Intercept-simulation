import asyncio, math, random, time

state = {"raining": False, "started": 0.0, "duration": 0}

def payload():
    return {"raining": state["raining"], "duration": state["duration"],
            "elapsed": (time.time() - state["started"]) if state["raining"] else 0}

def start_rain(duration=None):
    state.update(raining=True, started=time.time(), duration=duration or random.randint(180, 240))

def stop_rain():
    state.update(raining=False, started=0.0, duration=0)


async def weather_loop(sio, get_positions=lambda: [], drain_lightning=None):
    """
    New mode: pass drain_lightning=tornado_room.drain_lightning. Strikes are then produced by the
    storm cells themselves (right where the storms are), and the old global rain timer is unused.
    Old mode (drain_lightning=None) behaves exactly as before.
    """
    if drain_lightning is not None:
        while True:
            await asyncio.sleep(0.5)
            for strike in drain_lightning():
                await sio.emit("thunder", strike)
        return

    next_thunder = 0.0
    while True:
        await asyncio.sleep(1)
        now = time.time()
        if state["raining"] and now - state["started"] >= state["duration"]:
            stop_rain(); await sio.emit("weather", payload())
        if state["raining"] and now - state["started"] > 20 and now >= next_thunder:
            pts = get_positions()
            if pts:
                px, pz = random.choice(pts); a = random.random() * math.tau; d = random.uniform(25, 350)
                x, z = px + math.cos(a) * d, pz + math.sin(a) * d
            else:
                x, z = random.uniform(-900, 900), random.uniform(-900, 3100)
            await sio.emit("thunder", {"x": max(-1100, min(1100, x)), "z": max(-1100, min(3300, z)), "size": random.uniform(5, 9)})
            next_thunder = now + random.uniform(8, 30)
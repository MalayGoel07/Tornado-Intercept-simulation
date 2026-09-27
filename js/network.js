import { io } from 'socket.io-client';

const SOCKET_URL = 'https://vortex-horizon.onrender.com';
const SEND_HZ = 15;
const SEND_INTERVAL = 1 / SEND_HZ;
const INTERP_SMOOTHING = 10;

function parseTier(val) {
  const t = parseInt(val, 10);
  return isNaN(t) ? 0 : t;
}

export function createNetworkSystem({
  userId,
  authToken,
  vehicle,
  getVehicleTier,
  getVehicleHealth,
  getDeploymentState,
  getDevColorTime,
  onProbeCorrection,
}) {
  const remotePlayers = new Map();
  const remoteTornadoes = new Map();
  let remoteDevEvent = {
  state: 'idle',
  countdown: 0,
  tornadoId: null,
};
  const remoteProbes = new Map();

  // probeId -> locally claimed reward.
  // Kept until the server confirms the validated reward.
  const pendingProbeClaims = new Map();

  let socket = null;
  let sendAccumulator = 0;
  let connected = false;

  function connect() {
    socket = io(SOCKET_URL, {
      auth: {
        token: authToken,
        userId,
      },
      transports: ['websocket'],
    });

    socket.on('connect', () => {
      connected = true;
    });

    socket.on('disconnect', () => {
      connected = false;
    });

    socket.on('connect_error', (err) => {
      console.warn(
        'Multiplayer connect failed:',
        err.message
      );
    });

    // ------------------------------------------------------------
    // PLAYERS
    // ------------------------------------------------------------

    socket.on('players', (snapshot) => {
      const seenIds = new Set();

      for (const id in snapshot) {
        const p = snapshot[id];

        // Never render ourselves as a remote player.
        if (id === userId) {
          continue;
        }

        seenIds.add(id);

        const safeTier = parseTier(
          p.vehicleTier ?? p.currentTierIndex
        );

        let entry = remotePlayers.get(id);

        if (!entry) {
          entry = {
            display: {
              x: p.x,
              y: p.y,
              z: p.z,
              heading: p.heading,
            },

            target: {
              x: p.x,
              y: p.y,
              z: p.z,
              heading: p.heading,
            },

            vehicleTier: safeTier,
            vehicleHealth: p.vehicleHealth,
            deploymentState: p.deploymentState,
            devColorTime: p.devColorTime ?? 0,
          };

          remotePlayers.set(id, entry);
        }

        entry.target.x = p.x;
        entry.target.y = p.y;
        entry.target.z = p.z;
        entry.target.heading = p.heading;

        entry.vehicleTier = safeTier;
        entry.vehicleHealth = p.vehicleHealth;
        entry.deploymentState = p.deploymentState;
        entry.devColorTime = p.devColorTime ?? 0;
      }

      // Remove players no longer present in the server snapshot.
      for (const knownId of remotePlayers.keys()) {
        if (!seenIds.has(knownId)) {
          remotePlayers.delete(knownId);
        }
      }
    });

    socket.on('player-left', ({ userId: leftId }) => {
      remotePlayers.delete(leftId);
    });

    // ------------------------------------------------------------
    // TORNADOES
    // ------------------------------------------------------------

    socket.on('tornadoes', (snapshot) => {
      const seenIds = new Set();

      for (const id in snapshot) {
        seenIds.add(id);
        remoteTornadoes.set(
          id,
          snapshot[id]
        );
      }

      // Remove tornadoes no longer present on the server.
      for (const knownId of remoteTornadoes.keys()) {
        if (!seenIds.has(knownId)) {
          remoteTornadoes.delete(knownId);
        }
      }
    });

    socket.on('dev_event', (event) => {
      remoteDevEvent = {
        state: event?.state ?? 'idle',
        countdown: Number(event?.countdown) || 0,
        tornadoId: event?.tornadoId ?? null,
      };
    });

    socket.on('dev_event_result', (result) => {
      if (!result?.ok) {
        console.warn(
          'DEV event:',
          result?.message
        );
      }
    });

    // ------------------------------------------------------------
    // PROBES
    // ------------------------------------------------------------

    socket.on('probes', (snapshot) => {
      const seenIds = new Set();

      for (const id in snapshot) {
        const p = snapshot[id];

        // Local probes are already handled by the local game state.
        if (p.owner === userId) {
          continue;
        }

        seenIds.add(id);

        remoteProbes.set(
          id,
          p
        );
      }

      // Remove probes no longer present on the server.
      for (const knownId of remoteProbes.keys()) {
        if (!seenIds.has(knownId)) {
          remoteProbes.delete(knownId);
        }
      }
    });

    // ------------------------------------------------------------
    // SERVER-VALIDATED PROBE REWARD
    // ------------------------------------------------------------

    socket.on(
      'probe_credited',
      ({ id, awarded }) => {
        const claimed =
          pendingProbeClaims.get(id) ?? 0;

        pendingProbeClaims.delete(id);

        // The client may have optimistically credited `claimed`.
        // The server is authoritative, so correct the difference.
        const delta = awarded - claimed;

        if (delta !== 0) {
          onProbeCorrection?.(delta);
        }
      }
    );
  }

  function triggerDevEvent(code) {
  if (!connected || !socket) {
    return false;
  }

  socket.emit(
    'dev_event_trigger',
    { code }
  );

  return true;
}
function triggerDevTornado(tornadoClass) {
  if (!connected || !socket) return false;

  socket.emit('dev_tornado_spawn', {
    tornadoClass
  });

  return true;
}

  // --------------------------------------------------------------
  // GAME STATE UPDATE
  // --------------------------------------------------------------

  function update(dt) {
    if (connected && socket) {
      sendAccumulator += dt;

      if (sendAccumulator >= SEND_INTERVAL) {
        sendAccumulator = 0;

        socket.emit('state', {
  x: vehicle.position.x,
  y: vehicle.position.y,
  z: vehicle.position.z,
  heading: vehicle.heading,
  velocity: vehicle.velocity,

  vehicleTier: parseTier(
    typeof getVehicleTier === 'function'
      ? getVehicleTier()
      : 0
  ),

  vehicleHealth:
    typeof getVehicleHealth === 'function'
      ? getVehicleHealth()
      : 100,

  deploymentState:
    typeof getDeploymentState === 'function'
      ? getDeploymentState()
      : null,

  devColorTime:
    typeof getDevColorTime === 'function'
      ? getDevColorTime()
      : 0,
});
      }
    }

    // ------------------------------------------------------------
    // REMOTE PLAYER INTERPOLATION
    // ------------------------------------------------------------

    const smoothing =
      1 - Math.exp(
        -INTERP_SMOOTHING * dt
      );

    for (const entry of remotePlayers.values()) {
      entry.display.x +=
        (entry.target.x - entry.display.x) *
        smoothing;

      entry.display.y +=
        (entry.target.y - entry.display.y) *
        smoothing;

      entry.display.z +=
        (entry.target.z - entry.display.z) *
        smoothing;

      let dh =
        entry.target.heading -
        entry.display.heading;

      // Normalize heading difference to [-PI, PI].
      while (dh > Math.PI) {
        dh -= Math.PI * 2;
      }

      while (dh < -Math.PI) {
        dh += Math.PI * 2;
      }

      entry.display.heading +=
        dh * smoothing;
    }
  }

  // --------------------------------------------------------------
  // PROBE DEPLOYMENT
  // --------------------------------------------------------------

  function deployProbe(
    id,
    probeType,
    x,
    z
  ) {
    if (!connected || !socket) {
      return;
    }

    socket.emit(
      'probe_deploy',
      {
        id,
        probeType,
        x,
        z,
      }
    );
  }

  // --------------------------------------------------------------
  // PROBE REMOVAL
  // --------------------------------------------------------------

  function removeProbe(id) {
    if (!connected || !socket || !id) {
      return;
    }

    socket.emit(
      'probe_remove',
      { id }
    );
  }

  // --------------------------------------------------------------
  // PROBE FINISH / REWARD VALIDATION
  // --------------------------------------------------------------

  function finishProbe(
    id,
    claimedReward
  ) {
    if (!id) {
      return;
    }

    // Preserve the previous single-player/offline behavior.
    // If there is no server connection, the local optimistic
    // reward remains unchanged and cannot be server-corrected.
    if (!connected || !socket) {
      return;
    }

    const safeClaim =
      Number.isFinite(claimedReward)
        ? claimedReward
        : 0;

    // Remember what the client optimistically credited.
    // The server will later tell us the authoritative amount.
    pendingProbeClaims.set(
      id,
      safeClaim
    );

    socket.emit(
      'probe_finish',
      {
        id,
        claimedReward: safeClaim,
      }
    );
  }

  // --------------------------------------------------------------
  // CONNECTION STATE
  // --------------------------------------------------------------

  function isConnected() {
    return connected;
  }

  function disconnect() {
    if (socket) {
      socket.disconnect();
    }
  }

  return {
    connect,
    disconnect,
    update,
    isConnected,
    remotePlayers,
    remoteTornadoes,
    remoteProbes,
    getRemoteDevEvent: () => remoteDevEvent,
    triggerDevEvent,
    triggerDevTornado,
    deployProbe,
    removeProbe,
    finishProbe,
  };
}
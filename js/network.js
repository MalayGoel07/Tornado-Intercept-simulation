// network.js — Phase 1 multiplayer: player position/rotation/vehicle-state sync only.
// No tornado/probe/economy data crosses the wire yet (Phase 2/3).
//
// This module is deliberately kept free of three.js — main.js owns rendering
// remote players from the `remotePlayers` map this exposes. See the
// integration notes for where to hook createNetworkSystem(...) into main.js.

import { io } from 'socket.io-client';

const SOCKET_URL = 'http://127.0.0.1:8000'; // same origin as api.js's API_BASE_URL
const SEND_HZ = 15;
const SEND_INTERVAL = 1 / SEND_HZ;
const INTERP_SMOOTHING = 10; // higher = snappier, lower = smoother but laggier

export function createNetworkSystem({ userId, vehicle, getVehicleTier, getVehicleHealth, getDeploymentState }) {
  const remotePlayers = new Map(); // userId -> { display:{x,y,z,heading}, target:{...}, vehicleTier, vehicleHealth, deploymentState }
  let socket = null;
  let sendAccumulator = 0;
  let connected = false;

  function connect() {
    socket = io(SOCKET_URL, {
      auth: { userId },
      transports: ['websocket'],
    });

    socket.on('connect', () => { connected = true; });
    socket.on('disconnect', () => { connected = false; });
    socket.on('connect_error', (err) => { console.warn('Multiplayer connect failed:', err.message); });

    socket.on('players', (snapshot) => {
      const seenUserIds = new Set();
      for (const sid in snapshot) {
        const p = snapshot[sid];
        if (p.userId === userId) continue; // that's our own echoed state — ignore
        seenUserIds.add(p.userId);
        let entry = remotePlayers.get(p.userId);
        if (!entry) {
          entry = {
            display: { x: p.x, y: p.y, z: p.z, heading: p.heading },
            target: { x: p.x, y: p.y, z: p.z, heading: p.heading },
            vehicleTier: p.vehicleTier,
            vehicleHealth: p.vehicleHealth,
            deploymentState: p.deploymentState,
          };
          remotePlayers.set(p.userId, entry);
        }
        entry.target.x = p.x;
        entry.target.y = p.y;
        entry.target.z = p.z;
        entry.target.heading = p.heading;
        entry.vehicleTier = p.vehicleTier;
        entry.vehicleHealth = p.vehicleHealth;
        entry.deploymentState = p.deploymentState;
      }
      for (const knownId of remotePlayers.keys()) {
        if (!seenUserIds.has(knownId)) remotePlayers.delete(knownId);
      }
    });

    socket.on('player-left', ({ userId: leftId }) => {
      remotePlayers.delete(leftId);
    });
  }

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
          vehicleTier: getVehicleTier(),
          vehicleHealth: getVehicleHealth(),
          deploymentState: getDeploymentState(),
        });
      }
    }

    const smoothing = 1 - Math.exp(-INTERP_SMOOTHING * dt);
    for (const entry of remotePlayers.values()) {
      entry.display.x += (entry.target.x - entry.display.x) * smoothing;
      entry.display.y += (entry.target.y - entry.display.y) * smoothing;
      entry.display.z += (entry.target.z - entry.display.z) * smoothing;
      let dh = entry.target.heading - entry.display.heading;
      while (dh > Math.PI) dh -= Math.PI * 2;
      while (dh < -Math.PI) dh += Math.PI * 2;
      entry.display.heading += dh * smoothing;
    }
  }

  function isConnected() { return connected; }

  function disconnect() {
    if (socket) socket.disconnect();
  }

  return { connect, disconnect, update, remotePlayers, isConnected };
}

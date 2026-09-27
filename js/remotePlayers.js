// remotePlayers.js — draws other connected players as simple ghost vehicles.
//
// Deliberately NOT reusing buildTwistexStyleCar/buildHeavyDutyChaser/etc. from
// main.js for Phase 1: those builders are written against module-scoped
// materials/batchers in main.js and aren't exported. A simple colored box +
// nameplate gets multiplayer visually working now; swapping in the real
// vehicle models later is a rendering-only change that doesn't touch
// networking at all.

import * as THREE from 'three';

const TIER_COLORS = {
  0: 0x996633, // Sedan
  1: 0x3377cc, // Dow-6
  2: 0x555555, // AIV
  3: 0x222222, // TIV
};

function makeNameplate(text) {
  const canvas = document.createElement('canvas');
  canvas.width = 256;
  canvas.height = 64;
  const ctx = canvas.getContext('2d');
  ctx.fillStyle = 'rgba(0,0,0,0.55)';
  ctx.fillRect(0, 0, canvas.width, canvas.height);
  ctx.font = 'bold 32px sans-serif';
  ctx.fillStyle = '#ffffff';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText(text, canvas.width / 2, canvas.height / 2);
  const texture = new THREE.CanvasTexture(canvas);
  const material = new THREE.SpriteMaterial({ map: texture, depthTest: false });
  const sprite = new THREE.Sprite(material);
  sprite.scale.set(4, 1, 1);
  sprite.position.y = 3.2;
  return sprite;
}

export function createRemotePlayerRenderer(scene) {
  const ghosts = new Map(); // userId -> { group, box, nameplate, lastTier }

  function ensureGhost(userId, tier) {
    let ghost = ghosts.get(userId);
    if (ghost) return ghost;
    const group = new THREE.Group();
    const box = new THREE.Mesh(
      new THREE.BoxGeometry(2, 1.4, 4),
      new THREE.MeshStandardMaterial({ color: TIER_COLORS[tier] ?? 0x999999, roughness: 0.5, metalness: 0.2 })
    );
    box.position.y = 0.9;
    group.add(box);
    const nameplate = makeNameplate(userId);
    group.add(nameplate);
    scene.add(group);
    ghost = { group, box, nameplate, lastTier: tier };
    ghosts.set(userId, ghost);
    return ghost;
  }

  function update(remotePlayers) {
    for (const [userId, entry] of remotePlayers) {
      const ghost = ensureGhost(userId, entry.vehicleTier);
      if (ghost.lastTier !== entry.vehicleTier) {
        ghost.box.material.color.setHex(TIER_COLORS[entry.vehicleTier] ?? 0x999999);
        ghost.lastTier = entry.vehicleTier;
      }
      ghost.group.position.set(entry.display.x, entry.display.y, entry.display.z);
      ghost.group.rotation.y = Math.PI + entry.display.heading;
      // dim a ghost whose vehicle is badly damaged, mirroring the local HUD's health bar
      const healthFrac = THREE.MathUtils.clamp((entry.vehicleHealth ?? 100) / 100, 0.15, 1);
      ghost.box.material.opacity = healthFrac;
      ghost.box.material.transparent = healthFrac < 1;
    }
    for (const [userId, ghost] of ghosts) {
      if (!remotePlayers.has(userId)) {
        scene.remove(ghost.group);
        ghost.box.geometry.dispose();
        ghost.box.material.dispose();
        ghosts.delete(userId);
      }
    }
  }

  return { update };
}

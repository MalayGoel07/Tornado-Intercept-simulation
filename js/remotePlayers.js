// remotePlayers.js — renders other connected players using the SAME detailed
// vehicle builders used by the local player.
//
// The builders are injected by main.js. This avoids importing main.js back
// into this module (which would create a circular dependency), while still
// keeping one source of truth for every vehicle model.

import * as THREE from 'three';
import { buildMIV } from './vehicles/MIV3.js';
import { buildTIV, createTIVDeploymentArmor } from './vehicles/TIV2.js';
import { applyDevInterceptorRainbow } from './DevEvent.js';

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
  const sprite = new THREE.Sprite(new THREE.SpriteMaterial({ map: texture, depthTest: false }));
  sprite.scale.set(4, 1, 1);
  sprite.position.y = 3.4;
  return sprite;
}

// Remote vehicles must own their materials. Several of the real vehicle
// builders intentionally reuse materials from main.js; mutating opacity on a
// remote player must never make the local player's vehicle transparent too.
function isolateMaterials(root) {
  root.traverse((obj) => {
    if (!obj.material) return;
    if (Array.isArray(obj.material)) {
      obj.material = obj.material.map((mat) => mat ? mat.clone() : mat);
    } else {
      obj.material = obj.material.clone();
    }
  });
}

function buildRemoteBody(tier, builders) {
  const group = new THREE.Group();
  group.userData.remoteVehicle = true;

  const builder = builders[tier] || builders[0];
  if (!builder) return group;

  // The injected Sedan/Chaser builders add their complete detailed model to
  // the supplied group. MIV/TIV/Dev builders use the same convention.
  builder(group);

  // TIV's deployable armor is a separate part of the real vehicle system.
  // Remote state currently does not transmit deployment progress, so remote
  // TIVs are shown in the normal/retracted configuration rather than inventing
  // a deployment state.
  if (tier === 3) {
    createTIVDeploymentArmor(group);
  }

  isolateMaterials(group);
  return group;
}

export function createRemotePlayerRenderer(scene, injectedBuilders = {}) {
  // AIV/MIV and TIV are already modular. Sedan/Chaser/Dev are supplied by
  // main.js so they can reuse the exact detailed local builders.
  const builders = {
    0: injectedBuilders[0],
    1: injectedBuilders[1],
    2: injectedBuilders[2] || buildMIV,
    3: injectedBuilders[3] || buildTIV,
    4: injectedBuilders[4]
  };

  const ghosts = new Map(); // userId -> { group, body, nameplate, lastTier }

  function ensureGhost(playerId,tier){
    let ghost=ghosts.get(playerId);
    if(ghost)return ghost;
    const group=new THREE.Group();
    const body=buildRemoteBody(tier,builders);
    group.add(body);
    const nameplate=makeNameplate(playerId);
    group.add(nameplate);
    scene.add(group);
    ghost={group,body,nameplate,lastTier:tier};
    ghosts.set(playerId,ghost);
    return ghost;
  }

  function rebuildBody(ghost, tier) {
    ghost.group.remove(ghost.body);

    // Do not dispose geometry/materials here. The detailed vehicle builders
    // intentionally share some resources with the local vehicle and/or their
    // vehicle modules. Disposing those shared resources would break existing
    // vehicles. The old body is simply detached and garbage-collectable.
    ghost.body = buildRemoteBody(tier, builders);
    ghost.group.add(ghost.body);
    ghost.lastTier = tier;
  }

  function update(remotePlayers){
    for(const [playerId,entry] of remotePlayers){
      const tier=Number(entry.vehicleTier)||0;
      const ghost=ensureGhost(playerId,tier);
      if(ghost.lastTier!==tier)rebuildBody(ghost,tier);
      if (tier === 4) {
  applyDevInterceptorRainbow(
    ghost.body,
    Number(entry.devColorTime) || 0
  );
}
      ghost.group.position.set(Number(entry.display?.x)||0,Number(entry.display?.y)||0,Number(entry.display?.z)||0);
      ghost.group.rotation.y=Math.PI+(Number(entry.display?.heading)||0);
      const healthFrac=THREE.MathUtils.clamp((Number(entry.vehicleHealth)||100)/100,0.2,1);
      ghost.body.traverse(obj=>{
        if(!obj.material)return;
        if(Array.isArray(obj.material)){
          obj.material.forEach(mat=>{
            if(!mat)return;
            mat.transparent=healthFrac<1;
            mat.opacity=healthFrac;
          });
        }else{
          obj.material.transparent=healthFrac<1;
          obj.material.opacity=healthFrac;
        }
      });
    }
    for(const [playerId,ghost] of ghosts){
      if(!remotePlayers.has(playerId)){
        scene.remove(ghost.group);
        ghosts.delete(playerId);
      }
    }
  }

  return { update };
}

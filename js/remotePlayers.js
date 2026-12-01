import * as THREE from 'three';
import { buildTIV, createTIVDeploymentArmor, deployTIVArmor } from './vehicles/TIV2.js';
import { applyDevInterceptorRainbow, deployDevArmor,addDevTag  } from './DevEvent.js';
import { deployDom3Armor } from './vehicles/DOM3.js';
import { buildMIV, deployAIVArms } from './vehicles/MIV3.js';
import { buildDominator2, deployDom2Armor } from './vehicles/DOM2.js';
import { deployDom1Armor } from './vehicles/DOM1.js';
import { deployTitusArmor, removeTitusRig } from './vehicles/titus.js';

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

  // Injected vehicle builders add their complete model to the supplied group.
  builder(group, { remote: true, tier });
  if (tier === 2) {
    group.userData.dom2Armor = group.userData.devDeploymentArmor;
    group.userData.dom2Body = group.userData.devDeploymentBody;
  }
  if (tier === 3) {
    group.userData.aivProgress = 0;
    group.userData.aivApplied = -1;
    group.traverse((o) => {
      if (o.userData && o.userData.aivDeploymentArms) group.userData.aivArms = o.userData.aivDeploymentArms;
    });
    group.userData.aivArms?.forEach((arm) => { arm.visible = true; });
  }

  // TIV's deployable armor is a separate part of the real vehicle system.
  // Keep deployable vehicle parts attached to the remote body so their
  // synchronized progress can be applied during rendering.
  if (tier === 4) {
    group.userData.tivArmor = createTIVDeploymentArmor(group);
  }
  if (tier === 7) {
    group.userData.devArmor = group.userData.devDeploymentArmor;
  }
  if (tier === 11) {
    group.userData.titusArmor = group.userData.titusDeploymentArmor;
  }
  if (tier === 5) {
    group.userData.dom3Armor = group.userData.devDeploymentArmor;
    group.userData.dom3Body = group.userData.devDeploymentBody;
  }
  if ((tier === 6 || tier === 9 || tier === 10) && group.userData.applyDeploymentProgress === undefined) {
    const stabilizers = group.children.find((child) => child.userData?.applyDeploymentProgress);
    if (stabilizers) group.userData.applyDeploymentProgress = stabilizers.userData.applyDeploymentProgress;
  }

  if (tier !== 11) isolateMaterials(group);
  return group;
}

export function createRemotePlayerRenderer(scene, injectedBuilders = {}) {
  // AIV/MIV and TIV are already modular. Sedan/Chaser/RaXPol/Dev are supplied by
  // main.js so they can reuse the exact detailed local builders.
  const builders = {
    0: injectedBuilders[0],
    1: injectedBuilders[1] || injectedBuilders[0],
    2: injectedBuilders[2] || buildDominator2,
    3: injectedBuilders[3] || buildMIV,
    4: injectedBuilders[4] || buildTIV,
    5: injectedBuilders[5],
    6: injectedBuilders[6],
    7: injectedBuilders[7],
    8: injectedBuilders[8],
    9: injectedBuilders[9],
    10: injectedBuilders[10],
    11: injectedBuilders[11],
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
    const wheels=[];
    body.traverse((obj)=>{if(obj.userData?.isVehicleWheel&&obj.userData.spin)wheels.push(obj.userData);});
    ghost={group,body,nameplate,lastTier:tier,lastHealth:null,wheels};
    ghosts.set(playerId,ghost);
    return ghost;
  }

  function rebuildBody(ghost, tier) {
    removeTitusRig(ghost.body);
    ghost.group.remove(ghost.body);
    const existingDevTag = ghost.group.getObjectByName('devTag');
    if (existingDevTag) existingDevTag.parent.remove(existingDevTag);

    // Do not dispose geometry/materials here. The detailed vehicle builders
    // intentionally share some resources with the local vehicle and/or their
    // vehicle modules. Disposing those shared resources would break existing
    // vehicles. The old body is simply detached and garbage-collectable.
    ghost.body = buildRemoteBody(tier, builders);
    ghost.group.add(ghost.body);
    ghost.lastTier = tier;
    ghost.lastHealth = null;
    ghost.wheels=[];
    ghost.body.traverse((obj)=>{if(obj.userData?.isVehicleWheel&&obj.userData.spin)ghost.wheels.push(obj.userData);});
  }
  let lastTime = performance.now();
  function update(remotePlayers){
    const now = performance.now();
    const dt = Math.min(0.1, (now - lastTime) / 1000);
    lastTime = now;
    for(const [playerId,entry] of remotePlayers){
      const tier=Number(entry.vehicleTier)||0;
      const ghost=ensureGhost(playerId,tier);
      if(ghost.lastTier!==tier)rebuildBody(ghost,tier);
      if (tier === 2 && ghost.body.userData.dom2Armor) {
        const ud = ghost.body.userData;
        const progress = THREE.MathUtils.clamp(Number(entry.deploymentProgress) || 0, 0, 1);
        const lower = THREE.MathUtils.smoothstep(progress, 0, 0.2);
        const armorP = THREE.MathUtils.clamp((progress - 0.2) / 0.8, 0, 1);
        ud.dom2Armor.visible = true;
        if (ud.dom2Body) ud.dom2Body.position.y = 0.08 - 0.15 * lower;
        deployDom2Armor(ud.dom2Armor, armorP);
      }
      if (tier === 3 && ghost.body.userData.aivArms) {
        const ud = ghost.body.userData;
        const target = THREE.MathUtils.clamp(Number(entry.deploymentProgress) || 0, 0, 1);
        const step = dt / 3.5;
        ud.aivProgress = Math.abs(target - ud.aivProgress) <= step ? target : ud.aivProgress + Math.sign(target - ud.aivProgress) * step;
        if (ud.aivProgress !== ud.aivApplied) {
          deployAIVArms(ud.aivArms, ud.aivProgress);
          ud.aivApplied = ud.aivProgress;
        }
      }
      if (tier === 4 && ghost.body.userData.tivArmor) {
        const progress = THREE.MathUtils.clamp(Number(entry.deploymentProgress) || 0, 0, 1);
        ghost.body.userData.tivArmor.visible = true;
        deployTIVArmor(ghost.body.userData.tivArmor, progress);
      }
      if (tier === 7 && ghost.body.userData.devArmor) {
        const progress = THREE.MathUtils.clamp(Number(entry.deploymentProgress) || 0, 0, 1);
        ghost.body.userData.devArmor.visible = true;
        deployDevArmor(ghost.body.userData.devArmor, progress);
      }
      if (tier === 5 && ghost.body.userData.dom3Armor) {
        const ud = ghost.body.userData;
        const progress = THREE.MathUtils.clamp(Number(entry.deploymentProgress) || 0, 0, 1);
        const lower = THREE.MathUtils.smoothstep(progress, 0, 0.2);          // DEV_DEPLOY_LOWERING
        const armorP = THREE.MathUtils.clamp((progress - 0.2) / 0.8, 0, 1);
        ud.dom3Armor.visible = true;
        if (ud.dom3Body) ud.dom3Body.position.y = 0.08 - 0.15 * lower;       // ROAD_SURFACE_Y - LOWER_DISTANCE*lower
        deployDom3Armor(ud.dom3Armor, armorP);
      }
      if ((tier === 6 || tier === 9 || tier === 10) && ghost.body.userData.applyDeploymentProgress) {
        ghost.body.userData.applyDeploymentProgress(Number(entry.deploymentProgress) || 0);
      }
      if (tier === 8 && ghost.body.userData.devDeploymentArmor) {
        const ud = ghost.body.userData;
        const progress = THREE.MathUtils.clamp(Number(entry.deploymentProgress) || 0, 0, 1);
        const lower = THREE.MathUtils.smoothstep(progress, 0, 0.2);
        if (ud.devDeploymentBody) ud.devDeploymentBody.position.y = 0.08 - 0.15 * lower;
        ud.devDeploymentArmor.position.y = 0.08;
        ud.devDeploymentArmor.visible = true;
        deployDom1Armor(ud.devDeploymentArmor, progress);
      }
      if (tier === 11 && ghost.body.userData.titusArmor) {
        const progress = THREE.MathUtils.clamp(Number(entry.deploymentProgress) || 0, 0, 1);
        deployTitusArmor(ghost.body.userData.titusArmor, progress);
      }
      if (
        (tier === 6 || tier === 9)
        && ghost.body.userData.radarGroup
        && (entry.deploymentState === 'deployed' || Number(entry.deploymentProgress) >= 1)
      ) {
        ghost.body.userData.radarGroup.rotation.y += dt * 1.8;
      }
      const velocity = Number(entry.display.velocity) || 0;
      for (const wheel of ghost.wheels) {
        const radius = Number(wheel.spinRadius);
        if (radius > 0) wheel.spin.rotation.x = (wheel.spin.rotation.x - velocity * dt / radius) % (Math.PI * 2);
      }
      if (tier === 7) {
  applyDevInterceptorRainbow(
    ghost.body,
    Number(entry.devColorTime) || 0
  );
}
      const shouldShowDevTag = entry.devTagVisible === true;
      const devTag = ghost.group.getObjectByName('devTag');
      if (shouldShowDevTag && !devTag) {
        addDevTag(ghost.group);
      } else if (!shouldShowDevTag && devTag) {
        devTag.parent.remove(devTag);
      }
      ghost.group.position.set(Number(entry.display?.x)||0,Number(entry.display?.y)||0,Number(entry.display?.z)||0);
      ghost.group.rotation.y=Math.PI+(Number(entry.display?.heading)||0);
      const healthFrac=THREE.MathUtils.clamp((Number(entry.vehicleHealth)||100)/100,0.2,1);
      // DOM1 has many separate detail meshes; only walk its materials when health changes.
      if (ghost.lastHealth !== healthFrac) {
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
        ghost.lastHealth = healthFrac;
      }
    }
    for(const [playerId,ghost] of ghosts){
      if(!remotePlayers.has(playerId)){
        scene.remove(ghost.group);
        removeTitusRig(ghost.body);
        ghosts.delete(playerId);
      }
    }
  }

  return { update };
}

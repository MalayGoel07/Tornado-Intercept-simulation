import * as THREE from 'three';

export const REPAIR_SHOP_DEFAULTS = {
  shopCount: 3,
  interactionRadius: 12,
  markerFloatHeight: 8,
  baseRepairCost: 6,
  weightMultiplierScale: 0.35,
  valueMultiplierDivisor: 40000,
  footprintHalfWidth: 11.05,
  footprintHalfDepth: 10.4,
};

export const CORE_DAMAGE_PER_SECOND_BY_CLASS = {
  EF1: [1, 1, 0, 0],
  EF2: [2, 2, 1, 0],
  EF3: [4, 3, 1, 1],
  EF4: [7, 5, 2, 1],
  EF5: [11, 8, 4, 2],
};

export const LIGHTNING_DAMAGE = {
  directRadius: 4,
  nearRadius: 11,
  directDamage: 14,
  nearDamage: 4,
};

export const SEVERE_WEATHER_DAMAGE_PER_SECOND = 1.5;

export const COLLISION_DAMAGE = {
  speedThreshold: 6,
  scale: 0.85,
  max: 20,
};

function resistanceMitigation(tier) {
  const resistance = tier?.resistance || 0;
  return 60 / (60 + resistance);
}

function deploymentMitigation(getDeploymentFactor) {
  if (typeof getDeploymentFactor !== 'function') return 1;
  const factor = getDeploymentFactor();
  return typeof factor === 'number' && factor > 0 ? factor : 1;
}

function makeTextTexture(lines, { width = 256, height = 128, bg = '#c0392b', fg = '#ffffff', fontSize = 34 } = {}) {
  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext('2d');
  ctx.fillStyle = bg;
  ctx.fillRect(0, 0, width, height);
  ctx.strokeStyle = 'rgba(255,255,255,0.85)';
  ctx.lineWidth = 6;
  ctx.strokeRect(6, 6, width - 12, height - 12);
  ctx.fillStyle = fg;
  ctx.font = `bold ${fontSize}px sans-serif`;
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  const lineHeight = fontSize * 1.15;
  const startY = height / 2 - ((lines.length - 1) * lineHeight) / 2;
  lines.forEach((line, i) => ctx.fillText(line, width / 2, startY + i * lineHeight));
  const texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = THREE.SRGBColorSpace;
  return texture;
}

function makeWrenchTexture() {
  const canvas = document.createElement('canvas');
  canvas.width = canvas.height = 128;
  const ctx = canvas.getContext('2d');
  ctx.clearRect(0, 0, 128, 128);
  ctx.translate(64, 64);
  ctx.rotate(-Math.PI / 4);
  ctx.fillStyle = '#f2c744';
  ctx.strokeStyle = '#7a5c00';
  ctx.lineWidth = 3;
  ctx.beginPath();
  ctx.moveTo(-38, -8);
  ctx.lineTo(20, -8);
  ctx.lineTo(20, -18);
  ctx.arc(34, -8, 20, Math.PI, Math.PI * 1.9);
  ctx.lineTo(20, 18);
  ctx.lineTo(20, 8);
  ctx.lineTo(-38, 8);
  ctx.arc(-38, 0, 8, -Math.PI / 2, Math.PI / 2);
  ctx.closePath();
  ctx.fill();
  ctx.stroke();
  const texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = THREE.SRGBColorSpace;
  return texture;
}

function buildRepairShopMesh(id) {
  const group = new THREE.Group();
  group.name = `repairShop_${id}`;

  const WIDTH = 14;
  const DEPTH = 10;
  const WALL_H = 4.3;

  const wallMat = new THREE.MeshStandardMaterial({ color: 0x4a5260, roughness: 0.82, metalness: 0.08 });
  const wallAccentMat = new THREE.MeshStandardMaterial({ color: 0xb22222, roughness: 0.7 });
  const roofMat = new THREE.MeshStandardMaterial({ color: 0x2b2f35, roughness: 0.85 });
  const doorMat = new THREE.MeshStandardMaterial({ color: 0x1a1d21, roughness: 0.5, metalness: 0.35 });
  const doorPanelMat = new THREE.MeshStandardMaterial({ color: 0x23262b, roughness: 0.45, metalness: 0.4 });
  const trimMat = new THREE.MeshStandardMaterial({ color: 0xe6e6e2, roughness: 0.5, metalness: 0.15 });
  const glassMat = new THREE.MeshStandardMaterial({ color: 0x9dc8e8, emissive: 0x18334a, emissiveIntensity: 0.4, roughness: 0.25, metalness: 0.1 });
  const concreteMat = new THREE.MeshStandardMaterial({ color: 0x8f8a80, roughness: 0.92 });
  const rubberMat = new THREE.MeshStandardMaterial({ color: 0x111214, roughness: 0.95 });
  const metalMat = new THREE.MeshStandardMaterial({ color: 0x8d939a, metalness: 0.7, roughness: 0.4 });

  const apron = new THREE.Mesh(new THREE.BoxGeometry(WIDTH + 2, 0.06, 6), concreteMat);
  apron.position.set(0, 0.03, DEPTH / 2 + 3);
  group.add(apron);

  const building = new THREE.Mesh(new THREE.BoxGeometry(WIDTH, WALL_H, DEPTH), wallMat);
  building.position.y = WALL_H / 2;
  building.castShadow = true;
  building.receiveShadow = true;
  group.add(building);

  const accentBand = new THREE.Mesh(new THREE.BoxGeometry(WIDTH + 0.05, 0.9, DEPTH + 0.05), wallAccentMat);
  accentBand.position.y = 0.5;
  group.add(accentBand);

  const roofSlab = new THREE.Mesh(new THREE.BoxGeometry(WIDTH + 0.4, 0.35, DEPTH + 0.4), roofMat);
  roofSlab.position.y = WALL_H + 0.2;
  group.add(roofSlab);

  const parapetFront = new THREE.Mesh(new THREE.BoxGeometry(WIDTH + 0.4, 0.5, 0.2), trimMat);
  parapetFront.position.set(0, WALL_H + 0.55, DEPTH / 2 + 0.1);
  group.add(parapetFront);

  const parapetBack = parapetFront.clone();
  parapetBack.position.z = -DEPTH / 2 - 0.1;
  group.add(parapetBack);

  const bayWidth = 4.6;
  const bayHeight = 3.3;

  [-1, 1].forEach((side) => {
    const bayX = side * (bayWidth / 2 + 0.5);
    const doorFrame = new THREE.Mesh(new THREE.BoxGeometry(bayWidth + 0.3, bayHeight + 0.3, 0.15), doorMat);
    doorFrame.position.set(bayX, bayHeight / 2 + 0.1, DEPTH / 2 + 0.02);
    group.add(doorFrame);

    const door = new THREE.Mesh(new THREE.BoxGeometry(bayWidth, bayHeight, 0.12), doorPanelMat);
    door.position.set(bayX, bayHeight / 2 + 0.1, DEPTH / 2 + 0.1);
    group.add(door);

    for (let i = 0; i < 5; i++) {
      const slat = new THREE.Mesh(new THREE.BoxGeometry(bayWidth - 0.15, 0.05, 0.03), trimMat);
      slat.position.set(bayX, 0.35 + i * (bayHeight / 5), DEPTH / 2 + 0.17);
      group.add(slat);
    }

    const bayGlass = new THREE.Mesh(new THREE.BoxGeometry(bayWidth - 0.6, 0.4, 0.04), glassMat);
    bayGlass.position.set(bayX, bayHeight - 0.3, DEPTH / 2 + 0.18);
    group.add(bayGlass);
  });

  const officeGlass = new THREE.Mesh(new THREE.BoxGeometry(1.6, 1.3, 0.06), glassMat);
  officeGlass.position.set(0, 2.3, -DEPTH / 2 - 0.03);
  group.add(officeGlass);

  const officeFrame = new THREE.Mesh(new THREE.BoxGeometry(1.8, 1.5, 0.1), trimMat);
  officeFrame.position.set(0, 2.3, -DEPTH / 2 - 0.06);
  group.add(officeFrame);

  const lampMat = new THREE.MeshStandardMaterial({ color: 0xf5f0dc, emissive: 0xffdca0, emissiveIntensity: 1.4 });

  [-1, 1].forEach((side) => {
    const lamp = new THREE.Mesh(new THREE.BoxGeometry(0.5, 0.18, 0.18), lampMat);
    lamp.position.set(side * (bayWidth / 2 + 0.5), WALL_H - 0.3, DEPTH / 2 + 0.2);
    group.add(lamp);
  });

  const tireGeo = new THREE.TorusGeometry(0.42, 0.16, 8, 16);

  for (let i = 0; i < 3; i++) {
    const tire = new THREE.Mesh(tireGeo, rubberMat);
    tire.rotation.x = Math.PI / 2;
    tire.position.set(WIDTH / 2 + 1.1, 0.16 + i * 0.32, DEPTH / 2 - 1);
    group.add(tire);
  }

  const drumMat = new THREE.MeshStandardMaterial({ color: 0x2e5f3b, metalness: 0.3, roughness: 0.6});

  for (let i = 0; i < 2; i++) {
    const drum = new THREE.Mesh(new THREE.CylinderGeometry(0.35, 0.35, 0.9, 12), drumMat);
    drum.position.set(-WIDTH / 2 - 0.9, 0.45, DEPTH / 2 - 1.5 + i * 1.0);
    group.add(drum);
  }

  [-1, 1].forEach((side) => {
    const spout = new THREE.Mesh(new THREE.CylinderGeometry(0.06, 0.06, WALL_H, 6), metalMat);
    spout.position.set(side * (WIDTH / 2 + 0.05), WALL_H / 2, -DEPTH / 2 + 0.3);
    group.add(spout);
  });

  const signTexture = makeTextTexture(['REPAIR', 'SHOP'], { bg: '#b22222', fontSize: 40 });
  const sign = new THREE.Mesh(new THREE.PlaneGeometry(5.6, 1.7), new THREE.MeshBasicMaterial({ map: signTexture, transparent: true }));
  sign.position.set(0, WALL_H + 1.3, DEPTH / 2 + 0.05);
  group.add(sign);

  const signLight = new THREE.PointLight(0xff5555, 1.4, 12, 2);
  signLight.position.set(0, WALL_H + 1.3, DEPTH / 2 + 1.5);
  group.add(signLight);

  const wrenchTexture = makeWrenchTexture();
  const wrenchSprite = new THREE.Sprite(new THREE.SpriteMaterial({ map: wrenchTexture, transparent: true, depthTest: true }));
  wrenchSprite.scale.set(6.6, 6.6, 6.6);
  wrenchSprite.position.set(0, REPAIR_SHOP_DEFAULTS.markerFloatHeight + WALL_H, 0);
  group.add(wrenchSprite);

  const ring = new THREE.Mesh(
    new THREE.RingGeometry(REPAIR_SHOP_DEFAULTS.interactionRadius - 0.3, REPAIR_SHOP_DEFAULTS.interactionRadius, 48),
    new THREE.MeshBasicMaterial({ color: 0xff5555, transparent: true, opacity: 0.35, side: THREE.DoubleSide })
  );
  ring.rotation.x = -Math.PI / 2;
  ring.position.set(0, 0.05, DEPTH / 2 + 2);
  group.add(ring);

  return { group, wrenchSprite, ring, signLight, halfWidth: WIDTH / 2, halfDepth: DEPTH / 2 + 6 };
}

function generateShopPositions({
  groundSize,
  roadLayout,
  worldBounds,
  cityRegions = [{ centerX: 0, centerZ: 0 }],
  structures = [],
  count,
}) {
  /*
   * IMPORTANT:
   * The shop is rotated depending on which side of the road it sits on.
   * Therefore we calculate the WORLD-SPACE footprint after rotation instead
   * of assuming footprintHalfWidth/footprintHalfDepth are always X/Z.
   */

  const spacing = roadLayout?.spacing || 75;
  const roadCount = roadLayout?.count || 3;
  const roadHalfLength = (roadLayout?.length || 700) / 2;
  const roadHalfWidth = roadLayout?.halfWidth || 5;

  const SHOP_SCALE = 1.3;

  // Local shop footprint from the actual building + visual apron.
  const localHalfWidth =
    Math.max(REPAIR_SHOP_DEFAULTS.footprintHalfWidth, 7.2) * SHOP_SCALE;

  const localHalfDepth =
    Math.max(REPAIR_SHOP_DEFAULTS.footprintHalfDepth, 8.0) * SHOP_SCALE;

  /*
   * This is the minimum empty space between the actual shop footprint
   * and the edge of the road.
   *
   * Increase this if you want shops farther away from roads.
   */
  const ROAD_BUFFER = 5;

  const BUILDING_CLEARANCE = 7;
  const SHOP_CLEARANCE = 22;

  const mapBound = groundSize / 2 - 35;
  const bounds = worldBounds || { minX: -mapBound, maxX: mapBound, minZ: -mapBound, maxZ: mapBound };

  const lineCoords = Array.from(
    { length: roadCount },
    (_, i) => (i - (roadCount - 1) / 2) * spacing
  );

  const candidates = [];

  function getWorldHalfExtents(halfX, halfZ, rotation) {
    const c = Math.abs(Math.cos(rotation));
    const s = Math.abs(Math.sin(rotation));

    return {
      x: halfX * c + halfZ * s,
      z: halfX * s + halfZ * c,
    };
  }

  function overlapsBuilding(x, z, halfX, halfZ) {
    for (const structure of structures) {
      if (
        !structure ||
        structure.type !== 'building' ||
        structure.destroyed ||
        !structure.object
      ) {
        continue;
      }

      const building = structure.object;

      const buildingHalfX =
        Number(building.userData?.collisionHalfWidth) || 0;

      const buildingHalfZ =
        Number(building.userData?.collisionHalfDepth) || 0;

      if (buildingHalfX <= 0 || buildingHalfZ <= 0) {
        continue;
      }

      const dx = Math.abs(x - building.position.x);
      const dz = Math.abs(z - building.position.z);

      if (
        dx <= buildingHalfX + halfX + BUILDING_CLEARANCE &&
        dz <= buildingHalfZ + halfZ + BUILDING_CLEARANCE
      ) {
        return true;
      }
    }

    return false;
  }

  /*
   * Check the actual WORLD-SPACE shop rectangle against every road.
   *
   * This is the important fix.
   *
   * Previously the code compared the unrotated footprint against the road.
   * After group.rotation.y was applied, the real footprint could extend
   * into the road.
   */
  function overlapsRoad(x, z, halfX, halfZ) {
    for (const region of cityRegions) for (const roadX of lineCoords) {
      if (
        Math.abs(x - (region.centerX + roadX)) <=
        roadHalfWidth + halfX + ROAD_BUFFER
      ) {
        return true;
      }
    }

    for (const region of cityRegions) for (const roadZ of lineCoords) {
      if (
        Math.abs(z - (region.centerZ + roadZ)) <=
        roadHalfWidth + halfZ + ROAD_BUFFER
      ) {
        return true;
      }
    }

    return false;
  }

  function insideMap(x, z, halfX, halfZ) {
    return (
      x - halfX >= bounds.minX &&
      x + halfX <= bounds.maxX &&
      z - halfZ >= bounds.minZ &&
      z + halfZ <= bounds.maxZ
    );
  }

  function tooCloseToShop(x, z, chosen) {
    return chosen.some(
      (p) =>
        Math.hypot(p.x - x, p.z - z) <
        Math.max(spacing * 0.65, SHOP_CLEARANCE)
    );
  }

  /*
   * Check that the candidate doesn't accidentally sit in the center
   * area of the map where roads from both directions can overlap.
   */
  function sitsOnAnyRoad(x, z, halfX, halfZ) {
    for (const region of cityRegions) for (const roadX of lineCoords) {
      if (
        Math.abs(x - (region.centerX + roadX)) <=
        roadHalfWidth + halfX + ROAD_BUFFER
      ) {
        return true;
      }
    }

    for (const region of cityRegions) for (const roadZ of lineCoords) {
      if (
        Math.abs(z - (region.centerZ + roadZ)) <=
        roadHalfWidth + halfZ + ROAD_BUFFER
      ) {
        return true;
      }
    }

    return false;
  }

  /*
   * VERTICAL ROADS
   *
   * The shop is rotated 90 degrees so its front/driveway faces the road.
   *
   * Because of that rotation:
   *
   *   world X half extent = local DEPTH
   *   world Z half extent = local WIDTH
   */
  for (const region of cityRegions) for (let roadIndex = 0; roadIndex < lineCoords.length; roadIndex++) {
    const roadX = region.centerX + lineCoords[roadIndex];

    const zSamples = [
      -roadHalfLength * 0.68,
      -roadHalfLength * 0.28,
      roadHalfLength * 0.12,
      roadHalfLength * 0.52,
    ];

    for (let i = 0; i < zSamples.length; i++) {
      const z = region.centerZ + zSamples[i];

      const side = (roadIndex + i) % 2 === 0 ? 1 : -1;

      const rotation = side > 0 ? -Math.PI / 2 : Math.PI / 2;

      const worldHalf = getWorldHalfExtents(
        localHalfWidth,
        localHalfDepth,
        rotation
      );

      /*
       * Push the CENTER of the shop far enough away that the
       * entire rotated footprint + safety buffer is outside the road.
       */
      const shopX =
        roadX +
        side *
          (roadHalfWidth +
            worldHalf.x +
            ROAD_BUFFER);

      const drivewayDirection = new THREE.Vector3(
        -side,
        0,
        0
      );

      candidates.push({
        x: shopX,
        z,
        rotation,
        drivewayDirection,
        roadType: 'vertical',
        roadCoordinate: roadX,

        halfX: worldHalf.x,
        halfZ: worldHalf.z,

        // Keep the original local values for future use.
        localHalfWidth,
        localHalfDepth,
      });
    }
  }

  /*
   * HORIZONTAL ROADS
   *
   * No 90-degree rotation is necessary because the shop's front
   * already faces +Z.
   */
  for (const region of cityRegions) for (let roadIndex = 0; roadIndex < lineCoords.length; roadIndex++) {
    const roadZ = region.centerZ + lineCoords[roadIndex];

    const xSamples = [
      -roadHalfLength * 0.48,
      roadHalfLength * 0.42,
    ];

    for (let i = 0; i < xSamples.length; i++) {
      const x = region.centerX + xSamples[i];

      const side = (roadIndex + i) % 2 === 0 ? 1 : -1;

      const rotation = side > 0 ? 0 : Math.PI;

      const worldHalf = getWorldHalfExtents(
        localHalfWidth,
        localHalfDepth,
        rotation
      );

      const shopZ =
        roadZ +
        side *
          (roadHalfWidth +
            worldHalf.z +
            ROAD_BUFFER);

      const drivewayDirection = new THREE.Vector3(
        0,
        0,
        -side
      );

      candidates.push({
        x,
        z: shopZ,
        rotation,
        drivewayDirection,
        roadType: 'horizontal',
        roadCoordinate: roadZ,

        halfX: worldHalf.x,
        halfZ: worldHalf.z,

        localHalfWidth,
        localHalfDepth,
      });
    }
  }

  /*
   * Randomize candidate order so shops don't always appear
   * at exactly the same locations.
   */
  for (let i = candidates.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));

    [candidates[i], candidates[j]] = [
      candidates[j],
      candidates[i],
    ];
  }

  function validCandidate(candidate, chosen) {
    const {
      x,
      z,
      halfX,
      halfZ,
    } = candidate;

    // Must remain completely inside the map.
    if (!insideMap(x, z, halfX, halfZ)) {
      return false;
    }

    /*
     * Don't place service buildings in the immediate center area.
     * This avoids ugly intersections where multiple roads meet.
     */
    if (cityRegions.some((region) =>
      Math.abs(x - region.centerX) < roadHalfWidth + halfX + ROAD_BUFFER &&
      Math.abs(z - region.centerZ) < roadHalfWidth + halfZ + ROAD_BUFFER
    )) {
      return false;
    }

    // Absolute road exclusion.
    if (sitsOnAnyRoad(x, z, halfX, halfZ)) {
      return false;
    }

    // Extra road check retained for clarity/future changes.
    if (overlapsRoad(x, z, halfX, halfZ)) {
      return false;
    }

    // Buildings / structures.
    if (overlapsBuilding(x, z, halfX, halfZ)) {
      return false;
    }

    // Other repair shops.
    if (tooCloseToShop(x, z, chosen)) {
      return false;
    }

    return true;
  }

  const chosen = [];

  /*
   * First pass: only use carefully generated roadside positions.
   */
  for (const candidate of candidates) {
    if (validCandidate(candidate, chosen)) {
      chosen.push(candidate);

      if (chosen.length >= count) {
        break;
      }
    }
  }

  /*
   * If the normal candidates weren't enough, don't force a bad
   * roadside position. Generate additional safe candidates between
   * roads and validate them using the same strict footprint rules.
   */
  if (chosen.length < count) {
    const fallbackCandidates = [];

    const step = 35;

    for (const region of cityRegions) for (
      let localX = -mapBound + step;
      localX <= mapBound - step;
      localX += step
    ) {
      for (
        let localZ = -mapBound + step;
        localZ <= mapBound - step;
        localZ += step
      ) {
        const x = region.centerX + localX;
        const z = region.centerZ + localZ;
        const nearestVerticalRoad = lineCoords.reduce(
          (best, roadX) =>
            Math.abs(localX - roadX) < Math.abs(localX - best)
              ? roadX
              : best,
          lineCoords[0] ?? 0
        );

        const nearestHorizontalRoad = lineCoords.reduce(
          (best, roadZ) =>
            Math.abs(localZ - roadZ) < Math.abs(localZ - best)
              ? roadZ
              : best,
          lineCoords[0] ?? 0
        );

        const verticalDistance = Math.abs(
          localX - nearestVerticalRoad
        );

        const horizontalDistance = Math.abs(
          localZ - nearestHorizontalRoad
        );

        /*
         * Only consider points that are genuinely roadside,
         * not road-center points.
         */
        if (
          verticalDistance < 25 &&
          horizontalDistance < 25
        ) {
          continue;
        }

        const rotation =
          verticalDistance < horizontalDistance
            ? localX > nearestVerticalRoad
              ? -Math.PI / 2
              : Math.PI / 2
            : localZ > nearestHorizontalRoad
              ? 0
              : Math.PI;

        const worldHalf = getWorldHalfExtents(
          localHalfWidth,
          localHalfDepth,
          rotation
        );

        fallbackCandidates.push({
          x,
          z,
          rotation,
          drivewayDirection:
            verticalDistance < horizontalDistance
              ? new THREE.Vector3(
                  localX > nearestVerticalRoad ? -1 : 1,
                  0,
                  0
                )
              : new THREE.Vector3(
                  0,
                  0,
                  localZ > nearestHorizontalRoad ? -1 : 1
                ),
          roadType:
            verticalDistance < horizontalDistance
              ? 'vertical'
              : 'horizontal',
          roadCoordinate:
            verticalDistance < horizontalDistance
              ? region.centerX + nearestVerticalRoad
              : region.centerZ + nearestHorizontalRoad,
          halfX: worldHalf.x,
          halfZ: worldHalf.z,
          localHalfWidth,
          localHalfDepth,
        });
      }
    }

    for (let i = fallbackCandidates.length - 1; i > 0; i--) {
      const j = Math.floor(Math.random() * (i + 1));

      [
        fallbackCandidates[i],
        fallbackCandidates[j],
      ] = [
        fallbackCandidates[j],
        fallbackCandidates[i],
      ];
    }

    for (const candidate of fallbackCandidates) {
      if (chosen.length >= count) {
        break;
      }

      if (validCandidate(candidate, chosen)) {
        chosen.push(candidate);
      }
    }
  }

  return chosen.slice(0, count);
}

let stylesInjected = false;

function injectStyles(){
  if (stylesInjected) return;
  stylesInjected = true;
  const style = document.createElement('style');

  style.textContent = `
    #repairShopPanel { position: fixed; left: 50%; bottom: 110px; transform: translateX(-50%); background: rgba(15,17,22,0.92); border: 2px solid #b22222; border-radius: 10px; padding: 14px 20px; color: #f2f2f2; font-family: sans-serif; z-index: 40; min-width: 240px; text-align: center; box-shadow: 0 6px 24px rgba(0,0,0,0.5); display: none; }
    #repairShopPanel.visible { display: block; }
    #repairShopPanel h3 { margin: 0 0 8px; letter-spacing: 1px; color: #ff6b6b; font-size: 16px; }
    #repairShopPanel .rsRow { display: flex; justify-content: space-between; font-size: 13px; margin: 3px 0; color: #cfd3da; }
    #repairShopPanel .rsRow b { color: #fff; }
    #repairShopHealthBar { width: 100%; height: 8px; background: #2a2d33; border-radius: 4px; overflow: hidden; margin: 8px 0; }
    #repairShopHealthFill { height: 100%; background: linear-gradient(90deg,#e74c3c,#f1c40f,#2ecc71); }
    #repairShopButton { margin-top: 8px; width: 100%; padding: 9px 0; border: none; border-radius: 6px; background: #c0392b; color: #fff; font-weight: bold; letter-spacing: 0.5px; cursor: pointer; font-size: 13px; }
    #repairShopButton:disabled { background: #555; cursor: not-allowed; opacity: 0.7; }
    #repairShopButton:not(:disabled):hover { background: #e74c3c; }
    #repairShopHint { font-size: 11px; color: #9aa0aa; margin-top: 6px; }
    #vehicleDestroyedOverlay { position: fixed; inset: 0; background: rgba(10,8,8,0.82); z-index: 60; display: none; align-items: center; justify-content: center; flex-direction: column; font-family: sans-serif; color: #fff; text-align: center; }
    #vehicleDestroyedOverlay.visible { display: flex; }
    #vehicleDestroyedOverlay h1 { color: #ff4d4d; font-size: 32px; letter-spacing: 2px; margin: 0 0 10px; }
    #vehicleDestroyedOverlay p { color: #d5d5d5; font-size: 14px; margin: 4px 0 18px; }
    #vehicleRecoverButton { padding: 12px 28px; font-size: 15px; font-weight: bold; border: none; border-radius: 8px; background: #2e7d32; color: #fff; cursor: pointer; letter-spacing: 0.5px; }
    #vehicleRecoverButton:hover { background: #388e3c; }
    #repairShopToast { position: fixed; top: 18px; left: 50%; transform: translateX(-50%); background: rgba(20,22,26,0.95); color: #fff; padding: 10px 18px; border-radius: 8px; font-family: sans-serif; font-size: 13px; z-index: 70; border: 1px solid rgba(255,255,255,0.15); opacity: 0; transition: opacity 0.25s ease; pointer-events: none; }
    #repairShopToast.visible { opacity: 1; }
  `;

  document.head.appendChild(style);
}

function buildUI() {
  injectStyles();

  const panel = document.createElement('div');
  panel.id = 'repairShopPanel';
  panel.innerHTML = `
    <h3>REPAIR SHOP</h3>
    <div class="rsRow"><span>Current Health</span><b id="repairShopHealthText">100/100</b></div>
    <div id="repairShopHealthBar"><div id="repairShopHealthFill" style="width:100%"></div></div>
    <div class="rsRow"><span>Damage</span><b id="repairShopDamageText">0%</b></div>
    <div class="rsRow"><span>Repair Cost</span><b id="repairShopCostText">0 coins</b></div>
    <button id="repairShopButton">REPAIR VEHICLE</button>
    <div id="repairShopHint"></div>
  `;

  document.body.appendChild(panel);

  const overlay = document.createElement('div');
  overlay.id = 'vehicleDestroyedOverlay';
  overlay.innerHTML = `
    <h1>VEHICLE DESTROYED</h1>
    <p>Your vehicle took critical damage and can't continue the chase.</p>
    <button id="vehicleRecoverButton">RECOVER VEHICLE</button>
  `;

  document.body.appendChild(overlay);

  const toast = document.createElement('div');
  toast.id = 'repairShopToast';
  document.body.appendChild(toast);

  return {
    panel,
    healthText: panel.querySelector('#repairShopHealthText'),
    healthFill: panel.querySelector('#repairShopHealthFill'),
    damageText: panel.querySelector('#repairShopDamageText'),
    costText: panel.querySelector('#repairShopCostText'),
    button: panel.querySelector('#repairShopButton'),
    hint: panel.querySelector('#repairShopHint'),
    overlay,
    recoverButton: overlay.querySelector('#vehicleRecoverButton'),
    toast,
  };
}

let toastTimer = null;

function showToast(el, message, duration = 2200) {
  el.textContent = message;
  el.classList.add('visible');
  if (toastTimer) clearTimeout(toastTimer);
  toastTimer = setTimeout(() => el.classList.remove('visible'), duration);
}

function createRepairShopDriveway({ scene, shopPosition, direction, roadHalfWidth, roadCoordinate, roadType }) {
  const concreteMaterial = new THREE.MeshStandardMaterial({ color: 0x8f8a80, roughness: 0.92 });
  const drivewayWidth = 9;
  let roadDistance = roadType === 'vertical' ? Math.abs(shopPosition.x - roadCoordinate) - roadHalfWidth : Math.abs(shopPosition.z - roadCoordinate) - roadHalfWidth;
  roadDistance = Math.max(4, roadDistance);
  const drivewayLength = THREE.MathUtils.clamp(roadDistance, 4, 30);
  const geometry = new THREE.BoxGeometry(drivewayWidth, 0.08, drivewayLength);
  const driveway = new THREE.Mesh(geometry, concreteMaterial);
  const center = shopPosition.clone().add(direction.clone().multiplyScalar(drivewayLength / 2));
  driveway.position.set(center.x, 0.04, center.z);
  driveway.rotation.y = Math.atan2(direction.x, direction.z);
  driveway.receiveShadow = true;
  scene.add(driveway);
  return driveway;
}

export function createRepairSystem(options) {
  const {
    scene,
    vehicle,
    vehicleGroup,
    groundSize,
    roadLayout,
    worldBounds,
    cityRegions,
    structures,
    vehicleTiers,
    getTierIndex,
    getCoins,
    spendCoins,
    respawnVehicle,
    getDeploymentFactor,
    onVehicleDestroyed,
    onVehicleRecovered,
    shopCount = REPAIR_SHOP_DEFAULTS.shopCount,
  } = options;

  const interactionRadius = REPAIR_SHOP_DEFAULTS.interactionRadius;

  const positions = generateShopPositions({ groundSize, roadLayout, worldBounds, cityRegions, structures, count: shopCount });

  const shops = positions.map((pos, i) => {
    const { group, wrenchSprite, ring, signLight } = buildRepairShopMesh(i);

    group.position.set(pos.x, 0, pos.z);
    group.scale.set(1.3, 1.3, 1.3);
    group.updateMatrixWorld(true);
    group.rotation.y = pos.rotation;

    const driveway = createRepairShopDriveway({
      scene,
      shopPosition: new THREE.Vector3(pos.x, 0, pos.z),
      direction: pos.drivewayDirection,
      roadHalfWidth: roadLayout?.halfWidth || 5,
      roadCoordinate: pos.roadCoordinate,
      roadType: pos.roadType,
    });

    scene.add(group);

    return {
      id: i,
      position: new THREE.Vector3(pos.x, 0, pos.z),
      group,
      wrenchSprite,
      ring,
      signLight,
      driveway,
    };
  });

  const ui = buildUI();
  let activeShop = null;
  let destroyed = false;
  let elapsed = 0;
  let vehicleTiltGroup = null;

  function currentTier() {
    const idx = typeof getTierIndex === 'function' ? getTierIndex() : 0;
    return vehicleTiers?.[idx] || { weight: 1, resistance: 0, cost: 0, name: 'Vehicle' };
  }

  function vehicleMultiplier(tier) {
    const weightFactor = 1 + (Math.max(1, tier.weight) - 1) * REPAIR_SHOP_DEFAULTS.weightMultiplierScale;
    const valueFactor = 1 + (tier.cost || 0) / REPAIR_SHOP_DEFAULTS.valueMultiplierDivisor;
    return weightFactor * valueFactor;
  }

  function getMissingHealthPercent() {
    const missing = vehicle.maxHealth - vehicle.health;
    return THREE.MathUtils.clamp((missing / vehicle.maxHealth) * 100, 0, 100);
  }

  function getShopRepairCost() {
    const missingPct = getMissingHealthPercent();
    if (missingPct <= 0) return 0;
    const tier = currentTier();
    return Math.ceil(REPAIR_SHOP_DEFAULTS.baseRepairCost * missingPct * vehicleMultiplier(tier));
  }

  function computeHazardDamage({ hazardType, efClass, dt = 1 / 60, distance = 0 }) {
    const tier = currentTier();
    const mitigation = resistanceMitigation(tier) * deploymentMitigation(getDeploymentFactor);
    let raw = 0;

    switch (hazardType) {
      case 'core': {
        const tierIdx = typeof getTierIndex === 'function' ? getTierIndex() : 0;
        const perSecond = CORE_DAMAGE_PER_SECOND_BY_CLASS[efClass]?.[tierIdx] ?? 0;
        raw = perSecond * dt;
        break;
      }
      case 'lightning': {
        if (distance <= LIGHTNING_DAMAGE.directRadius) raw = LIGHTNING_DAMAGE.directDamage;
        else if (distance <= LIGHTNING_DAMAGE.nearRadius) raw = LIGHTNING_DAMAGE.nearDamage;
        break;
      }
      case 'severeWeather':
        raw = SEVERE_WEATHER_DAMAGE_PER_SECOND * dt;
        break;
      case 'collision': {
        const speed = Math.max(0, distance - COLLISION_DAMAGE.speedThreshold);
        raw = Math.min(COLLISION_DAMAGE.max, speed * COLLISION_DAMAGE.scale);
        break;
      }
      default:
        raw = 0;
    }

    return raw * mitigation;
  }

  function applyDamage(amount, meta = {}) {
    if (!amount || amount <= 0 || destroyed) return;
    vehicle.health = Math.max(0, vehicle.health - amount);
    if (vehicle.health <= 0 && !destroyed) destroyVehicle(meta.source);
  }

  function ensureTiltRig() {
    if (vehicleTiltGroup || !vehicleGroup) return;
    vehicleTiltGroup = { baseRotationZ: vehicleGroup.rotation.z };
  }

  function setBrokenVisual(on) {
    if (!vehicleGroup) return;
    ensureTiltRig();

    if (on) {
      vehicleGroup.rotation.z = (vehicleTiltGroup.baseRotationZ || 0) + 0.09;
    } else {
      vehicleGroup.rotation.z = vehicleTiltGroup ? vehicleTiltGroup.baseRotationZ : 0;
    }
  }

  function destroyVehicle(reason = 'damage') {
    if (destroyed) return;
    destroyed = true;
    vehicle.health = 0;
    vehicle.velocity = 0;
    vehicle.externalVelocity.set(0, 0, 0);
    setBrokenVisual(true);
    ui.overlay.classList.add('visible');
    ui.panel.classList.remove('visible');
    activeShop = null;
    if (typeof onVehicleDestroyed === 'function') onVehicleDestroyed(reason);
  }

  function recoverVehicle() {
    if (!destroyed) return;
    if (typeof respawnVehicle === 'function') respawnVehicle();
    else vehicle.health = vehicle.maxHealth;
    destroyed = false;
    setBrokenVisual(false);
    ui.overlay.classList.remove('visible');
    if (typeof onVehicleRecovered === 'function') onVehicleRecovered();
  }

  ui.recoverButton.addEventListener('click', recoverVehicle);

  function tryRepair() {
    if (destroyed || !activeShop) return;
    const cost = getShopRepairCost();
    if (cost <= 0) return;
    const coins = typeof getCoins === 'function' ? getCoins() : 0;

    if (coins < cost) {
      showToast(ui.toast, 'Not enough coins.');
      return;
    }

    const success = typeof spendCoins === 'function' ? spendCoins(cost) : false;

    if (!success) {
      showToast(ui.toast, 'Not enough coins.');
      return;
    }

    vehicle.health = vehicle.maxHealth;
    ui.panel.classList.remove('visible');
    activeShop = null;
    showToast(ui.toast, 'Vehicle fully repaired!');
  }

  ui.button.addEventListener('click', tryRepair);

  function refreshPanel() {
    const health = Math.round(vehicle.health);
    const pct = THREE.MathUtils.clamp(vehicle.health / vehicle.maxHealth, 0, 1) * 100;
    const damagePct = Math.round(100 - pct);
    const cost = getShopRepairCost();

    ui.healthText.textContent = `${health}/${Math.round(vehicle.maxHealth)}`;
    ui.healthFill.style.width = `${pct}%`;
    ui.damageText.textContent = `${damagePct}%`;
    ui.costText.textContent = cost > 0 ? `${cost} coins` : '—';

    if (cost <= 0) {
      ui.button.textContent = 'VEHICLE OK';
      ui.button.disabled = true;
      ui.hint.textContent = '';
    } else {
      ui.button.textContent = 'REPAIR VEHICLE';
      const coins = typeof getCoins === 'function' ? getCoins() : 0;
      ui.button.disabled = coins < cost;
      ui.hint.textContent = coins < cost ? 'Not enough coins.' : '';
    }
  }

  function update(dt) {
    elapsed += dt;

    shops.forEach((shop) => {
      shop.wrenchSprite.position.y = REPAIR_SHOP_DEFAULTS.markerFloatHeight + Math.sin(elapsed * 1.6 + shop.id) * 0.35;
      shop.ring.material.opacity = 0.25 + Math.sin(elapsed * 2.2 + shop.id) * 0.1;
      shop.signLight.intensity = 1.2 + Math.sin(elapsed * 6 + shop.id) * 0.2;
    });

    if (destroyed) return;

    let nearest = null;
    let nearestDist = Infinity;

    for (const shop of shops) {
      const d = vehicle.position.distanceTo(shop.position);

      if (d < nearestDist) {
        nearestDist = d;
        nearest = shop;
      }
    }

    if (nearest && nearestDist <= interactionRadius) {
      activeShop = nearest;
      ui.panel.classList.add('visible');
      refreshPanel();
    } else if (activeShop) {
      activeShop = null;
      ui.panel.classList.remove('visible');
    }
  }

  function drawMinimapMarkers(ctx, worldToLocal) {
    if (!ctx || typeof worldToLocal !== 'function') return;

    shops.forEach((shop) => {
      const p = worldToLocal(shop.position.x, shop.position.z);

      ctx.save();
      ctx.beginPath();
      ctx.arc(p.x, p.y, 3.2, 0, Math.PI * 2);
      ctx.fillStyle = '#ff5555';
      ctx.fill();
      ctx.strokeStyle = '#ffffff';
      ctx.lineWidth = 0.6;
      ctx.stroke();
      ctx.restore();
    });
  }

  function dispose() {
    shops.forEach((shop) => {
      scene.remove(shop.group);
      if (shop.driveway) scene.remove(shop.driveway);
    });

    ui.panel.remove();
    ui.overlay.remove();
    ui.toast.remove();
  }

  return {
    shops,
    update,
    tryRepair,
    applyDamage,
    computeHazardDamage,
    destroyVehicle,
    recoverVehicle,
    getShopPositions: () => shops.map(shop => ({
        x: shop.group.position.x,
        z: shop.group.position.z
    })),
    isDestroyed: () => destroyed,
    getRepairCost: getShopRepairCost,
    getActiveShop: () => activeShop,
    drawMinimapMarkers,
    dispose,
  };
}
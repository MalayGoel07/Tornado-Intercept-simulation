import * as THREE from 'three';

const FALLBACK_BOUNDS = Object.freeze({ minX: -1.1, maxX: 1.1, minZ: -2.5, maxZ: 2.5 });
const FRAME = {};

export function measureVehicleFootprint(vehicleRoot, vehicleStyle) {
  vehicleRoot.updateMatrixWorld(true);
  const inverseRoot = vehicleRoot.matrixWorld.clone().invert();
  const relative = new THREE.Matrix4();
  const localBounds = new THREE.Box3().makeEmpty();

  vehicleStyle.traverse((object) => {
    if (!object.isMesh || !object.geometry) return;
    let objectBounds;
    if (object.isInstancedMesh) {
      if (!object.boundingBox) object.computeBoundingBox();
      objectBounds = object.boundingBox;
    } else {
      if (!object.geometry.boundingBox) object.geometry.computeBoundingBox();
      objectBounds = object.geometry.boundingBox;
    }
    if (!objectBounds) return;
    relative.multiplyMatrices(inverseRoot, object.matrixWorld);
    localBounds.union(objectBounds.clone().applyMatrix4(relative));
  });

  if (localBounds.isEmpty()) return { ...FALLBACK_BOUNDS };
  const padding = 0.12;
  return {
    minX: localBounds.min.x - padding,
    maxX: localBounds.max.x + padding,
    minZ: localBounds.min.z - padding,
    maxZ: localBounds.max.z + padding
  };
}

function getFootprint(vehicle) {
  return vehicle.collisionBounds || FALLBACK_BOUNDS;
}

function getVehicleFrame(vehicle) {
  const yaw = Math.PI + vehicle.heading;
  const cos = Math.cos(yaw), sin = Math.sin(yaw);
  const bounds = getFootprint(vehicle);
  const halfWidth = (bounds.maxX - bounds.minX) * 0.5;
  const halfDepth = (bounds.maxZ - bounds.minZ) * 0.5;
  const localCenterX = (bounds.minX + bounds.maxX) * 0.5;
  const localCenterZ = (bounds.minZ + bounds.maxZ) * 0.5;
  FRAME.bounds = bounds;
  FRAME.cos = cos;
  FRAME.sin = sin;
  FRAME.halfWidth = halfWidth;
  FRAME.halfDepth = halfDepth;
  FRAME.centerX = vehicle.position.x + localCenterX * cos + localCenterZ * sin;
  FRAME.centerZ = vehicle.position.z - localCenterX * sin + localCenterZ * cos;
  return FRAME;
}

function moveVehicle(vehicle, nx, nz, depth, onCollision) {
  vehicle.position.x += nx * depth;
  vehicle.position.z += nz * depth;
  if (onCollision) onCollision(nx, nz);
  return true;
}

export function resolveVehicleCircle(vehicle, x, z, radius, onCollision = null) {
  const frame = getVehicleFrame(vehicle);
  const dx = x - vehicle.position.x, dz = z - vehicle.position.z;
  const localX = dx * frame.cos - dz * frame.sin;
  const localZ = dx * frame.sin + dz * frame.cos;
  const closestX = THREE.MathUtils.clamp(localX, frame.bounds.minX, frame.bounds.maxX);
  const closestZ = THREE.MathUtils.clamp(localZ, frame.bounds.minZ, frame.bounds.maxZ);
  let nxLocal = closestX - localX, nzLocal = closestZ - localZ;
  const distance = Math.hypot(nxLocal, nzLocal);

  if (distance > radius) return false;
  if (distance > 1e-4) {
    nxLocal /= distance;
    nzLocal /= distance;
    const nx = nxLocal * frame.cos + nzLocal * frame.sin;
    const nz = -nxLocal * frame.sin + nzLocal * frame.cos;
    return moveVehicle(vehicle, nx, nz, radius - distance, onCollision);
  }

  const faces = [
    { gap: localX - frame.bounds.minX, nx: 1, nz: 0 },
    { gap: frame.bounds.maxX - localX, nx: -1, nz: 0 },
    { gap: localZ - frame.bounds.minZ, nx: 0, nz: 1 },
    { gap: frame.bounds.maxZ - localZ, nx: 0, nz: -1 }
  ];
  faces.sort((a, b) => a.gap - b.gap);
  const face = faces[0];
  const nx = face.nx * frame.cos + face.nz * frame.sin;
  const nz = -face.nx * frame.sin + face.nz * frame.cos;
  return moveVehicle(vehicle, nx, nz, face.gap + radius, onCollision);
}

export function getVehicleSupport(vehicle, nx, nz) {
  const yaw = Math.PI + vehicle.heading;
  const cos = Math.cos(yaw), sin = Math.sin(yaw);
  const localX = nx * cos - nz * sin;
  const localZ = nx * sin + nz * cos;
  const bounds = getFootprint(vehicle);
  const x = localX >= 0 ? bounds.maxX : bounds.minX;
  const z = localZ >= 0 ? bounds.maxZ : bounds.minZ;
  return localX * x + localZ * z;
}

export function resolveVehicleBox(vehicle, x, z, halfWidth, halfDepth, rotationY = 0, onCollision = null) {
  const frame = getVehicleFrame(vehicle);
  const boxCos = Math.cos(rotationY), boxSin = Math.sin(rotationY);
  const deltaX = frame.centerX - x, deltaZ = frame.centerZ - z;
  let smallestOverlap = Infinity, bestX = 0, bestZ = 0;

  for (let i = 0; i < 4; i++) {
    const axisX = i === 0 ? frame.cos : i === 1 ? frame.sin : i === 2 ? boxCos : boxSin;
    const axisZ = i === 0 ? -frame.sin : i === 1 ? frame.cos : i === 2 ? -boxSin : boxCos;
    const vehicleXDot = frame.cos * axisX - frame.sin * axisZ;
    const vehicleZDot = frame.sin * axisX + frame.cos * axisZ;
    const boxXDot = boxCos * axisX - boxSin * axisZ;
    const boxZDot = boxSin * axisX + boxCos * axisZ;
    const vehicleRadius = frame.halfWidth * Math.abs(vehicleXDot) + frame.halfDepth * Math.abs(vehicleZDot);
    const boxRadius = halfWidth * Math.abs(boxXDot) + halfDepth * Math.abs(boxZDot);
    const projection = deltaX * axisX + deltaZ * axisZ;
    const overlap = vehicleRadius + boxRadius - Math.abs(projection);
    if (overlap <= 0) return false;
    if (overlap < smallestOverlap) {
      const sign = Math.sign(projection) || 1;
      smallestOverlap = overlap;
      bestX = axisX * sign;
      bestZ = axisZ * sign;
    }
  }
  return moveVehicle(vehicle, bestX, bestZ, smallestOverlap, onCollision);
}

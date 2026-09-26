const API_BASE_URL = 'http://127.0.0.1:8000';

async function parseResponse(res) {
  const body = await res.json().catch(() => ({}));
  if (!res.ok) {
    const err = new Error(body.detail || `Request failed: ${res.status}`);
    err.status = res.status;
    throw err;
  }
  return body;
}

export async function claimUsername(username) {
  const res = await fetch(`${API_BASE_URL}/api/player/claim/${encodeURIComponent(username)}`, {method: 'POST'});
  return parseResponse(res);
}

export async function loadPlayer(userId) {
  const res = await fetch(`${API_BASE_URL}/api/player/${encodeURIComponent(userId)}`);
  return parseResponse(res);
}

export async function getOrCreatePlayer(username) {
  try {
    return await loadPlayer(username);
  } catch (err) {
    if (err.status !== 404) throw err;
    return claimUsername(username);
  }
}

export async function savePlayer(userId, data) {
  const res = await fetch(`${API_BASE_URL}/api/player/${encodeURIComponent(userId)}`, {method: 'PUT',headers: {'Content-Type': 'application/json'},body: JSON.stringify(data)});
  return parseResponse(res);
}

export async function setDevVehicleAccess(userId, enabled) {
  const res = await fetch(`${API_BASE_URL}/api/player/${encodeURIComponent(userId)}/dev-access`, { method: 'PATCH',headers: {'Content-Type': 'application/json'},body: JSON.stringify({ enabled })});
  return parseResponse(res);
}
export async function grantDevFriendToPlayer(userId) {
  const res = await fetch(`${API_BASE_URL}/api/player/${encodeURIComponent(userId)}/dev-friend`, {
    method:'PATCH',
    headers:{'Content-Type':'application/json'}
  });
  return parseResponse(res);
}
let saveTimer = null;

export function queueSave(userId, getSnapshotFn, delayMs = 3000) {
  clearTimeout(saveTimer);
  saveTimer = setTimeout(() => {
    savePlayer(userId, getSnapshotFn()).catch((err) => {
      console.warn('Save failed:', err);
    });
  }, delayMs);
}
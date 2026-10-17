export const API_BASE_URL = ['localhost', '127.0.0.1'].includes(window.location.hostname)
  ? 'http://127.0.0.1:8000'
  : 'https://vortex-horizon.onrender.com';

async function parseResponse(res) {
  const body = await res.json().catch(() => ({}));
  if (!res.ok) {
    let message = `Request failed: ${res.status}`;
    if (typeof body.detail === 'string') message = body.detail;
    else if (Array.isArray(body.detail)) message = body.detail.map(d => `${(d.loc || []).join('.')}: ${d.msg}`).join('; ');
    const err = new Error(message);
    err.status = res.status;
    err.detail = body.detail;
    throw err;
  }
  return body;
}

function authHeaders(token, includeJson = false) {
  const headers = {};

  if (includeJson) {
    headers['Content-Type'] = 'application/json';
  }

  if (token) {
    headers['Authorization'] = `Bearer ${token}`;
  }

  return headers;
}

export async function claimUsername(username, password) {
  const res = await fetch(
    `${API_BASE_URL}/api/player/claim`,
    {
      method: 'POST',
      headers: authHeaders(null, true),
      body: JSON.stringify({
        username,
        password
      })
    }
  );

  return parseResponse(res);
}

export async function loginPlayer(username, password) {
  const res = await fetch(
    `${API_BASE_URL}/api/player/login`,
    {
      method: 'POST',
      headers: authHeaders(null, true),
      body: JSON.stringify({
        username,
        password
      })
    }
  );

  return parseResponse(res);
}

export async function loadPlayer(userId, token) {
  const res = await fetch(
    `${API_BASE_URL}/api/player/${encodeURIComponent(userId)}`,
    {
      headers: authHeaders(token)
    }
  );

  return parseResponse(res);
}

export async function getOrCreatePlayer(username, password) {
  try {
    const token = sessionStorage.getItem('authToken');

    return await loadPlayer(
      username,
      token
    );
  } catch (err) {
    if (err.status !== 404) {
      throw err;
    }

    return claimUsername(
      username,
      password
    );
  }
}

export async function savePlayer(userId, data) {
  const token = sessionStorage.getItem('authToken');

  const res = await fetch(
    `${API_BASE_URL}/api/player/${encodeURIComponent(userId)}`,
    {
      method: 'PUT',
      headers: authHeaders(token, true),
      body: JSON.stringify(data)
    }
  );

  return parseResponse(res);
}

export async function deletePlayer(userId) {
  const res = await fetch(`${API_BASE_URL}/api/player/${encodeURIComponent(userId)}`, {
    method: 'DELETE',
    headers: authHeaders(sessionStorage.getItem('authToken'))
  });
  return parseResponse(res);
}

export async function setDevVehicleAccess(userId, enabled) {
  const token = sessionStorage.getItem('authToken');

  const res = await fetch(
    `${API_BASE_URL}/api/player/${encodeURIComponent(userId)}/dev-access`,
    {
      method: 'PATCH',
      headers: authHeaders(token, true),
      body: JSON.stringify({ enabled })
    }
  );

  return parseResponse(res);
}

export async function grantDevFriendToPlayer(userId) {
  const token = sessionStorage.getItem('authToken');

  const res = await fetch(
    `${API_BASE_URL}/api/player/${encodeURIComponent(userId)}/dev-friend`,
    {
      method: 'PATCH',
      headers: authHeaders(token, true)
    }
  );

  return parseResponse(res);
}

let saveTimer = null;
let pendingSave = null;

export function queueSave(
  userId,
  getSnapshotFn,
  delayMs = 3000
) {
  // Fixed-window batching prevents frequent updates from postponing saves forever.
  pendingSave = { userId, getSnapshotFn };
  if (saveTimer !== null) return;

  saveTimer = setTimeout(() => {
    saveTimer = null;
    const save = pendingSave;
    pendingSave = null;
    if (!save) return;

    savePlayer(save.userId, save.getSnapshotFn()).catch((err) => {
      console.warn(
        'Save failed:',
        err
      );
    });
  }, delayMs);
}

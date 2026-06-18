/* =========================================================
   Dashboard configuration & shared utilities
   ========================================================= */

// Dashboard config — these can be edited by the user in the Settings modal,
// or hardcoded here for a custom deployment.
const DASHBOARD_CONFIG = {
  // Discord OAuth client ID (REQUIRED for login)
  // Same as DISCORD_CLIENT_ID in your bot's .env
  discordClientId: localStorage.getItem('discord_client_id') || '1513638261090685128',

  // Bot public URL (where the bot's HTTP API is reachable)
  // If empty, dashboard runs in "command-builder" mode only.
  botUrl: localStorage.getItem('bot_url') || '',

  // Discord OAuth redirect URI — defaults to current page
  get redirectUri() {
    return window.location.origin + window.location.pathname;
  },

  // Discord OAuth scopes
  scopes: ['identify', 'guilds'],
};

// Discord API base URL
const DISCORD_API = 'https://discord.com/api/v10';

// =========================================================
// Utility functions
// =========================================================

/** Escape HTML to prevent XSS */
function escapeHtml(s) {
  if (s == null) return '';
  return String(s)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

/** Format a number with commas */
function fmt(n) {
  return Number(n || 0).toLocaleString('en-US');
}

/** Format a timestamp as "x minutes ago" */
function timeAgo(ts) {
  const sec = Math.floor((Date.now() - ts) / 1000);
  if (sec < 60) return `${sec}s ago`;
  const min = Math.floor(sec / 60);
  if (min < 60) return `${min}m ago`;
  const hr = Math.floor(min / 60);
  if (hr < 24) return `${hr}h ago`;
  return `${Math.floor(hr / 24)}d ago`;
}

/** Show a toast notification */
function showToast(msg, type = 'success') {
  const toast = document.getElementById('toast');
  toast.textContent = msg;
  toast.className = `toast ${type}`;
  toast.classList.remove('hidden');
  setTimeout(() => toast.classList.add('hidden'), 3000);
}

/** Generate a random OAuth state string */
function randomState() {
  const arr = new Uint8Array(16);
  crypto.getRandomValues(arr);
  return Array.from(arr).map(b => b.toString(16).padStart(2, '0')).join('');
}

/** Build the Discord OAuth URL */
function getOAuthUrl() {
  const params = new URLSearchParams({
    client_id: DASHBOARD_CONFIG.discordClientId,
    redirect_uri: DASHBOARD_CONFIG.redirectUri,
    response_type: 'token',
    scope: DASHBOARD_CONFIG.scopes.join(' '),
    state: randomState(),
  });
  return `https://discord.com/api/oauth2/authorize?${params}`;
}

/** Make a request to the Discord API with the user's OAuth token */
async function discordFetch(path, token) {
  const res = await fetch(`${DISCORD_API}${path}`, {
    headers: { Authorization: `Bearer ${token}` },
  });
  if (!res.ok) {
    if (res.status === 401) {
      // Token expired — log out
      Auth.logout();
      throw new Error('Session expired. Please log in again.');
    }
    throw new Error(`Discord API ${res.status}: ${await res.text()}`);
  }
  return res.json();
}

/** Make a request to the bot's config API */
async function botFetch(path) {
  if (!DASHBOARD_CONFIG.botUrl) return null;
  const url = DASHBOARD_CONFIG.botUrl.replace(/\/$/, '') + path;
  try {
    const res = await fetch(url, { headers: { 'Accept': 'application/json' } });
    if (!res.ok) return null;
    return await res.json();
  } catch {
    return null;
  }
}

// Export to window
window.DASHBOARD_CONFIG = DASHBOARD_CONFIG;
window.escapeHtml = escapeHtml;
window.fmt = fmt;
window.timeAgo = timeAgo;
window.showToast = showToast;
window.getOAuthUrl = getOAuthUrl;
window.discordFetch = discordFetch;
window.botFetch = botFetch;

/* =========================================================
   Discord OAuth authentication
   =========================================================
   Uses the OAuth2 Implicit Grant flow — perfect for static
   sites (no client secret needed, no backend needed).
   The token is stored in localStorage.
*/

const Auth = {
  /** Get the access token from URL fragment (after redirect) or localStorage */
  getToken() {
    // First check URL fragment (just-redirected from Discord)
    if (window.location.hash) {
      const params = new URLSearchParams(window.location.hash.slice(1));
      const token = params.get('access_token');
      const state = params.get('state');
      const expiresIn = params.get('expires_in');

      if (token) {
        const expiresAt = Date.now() + (parseInt(expiresIn, 10) * 1000);
        localStorage.setItem('discord_token', token);
        localStorage.setItem('discord_token_expires', String(expiresAt));
        if (state) localStorage.setItem('discord_oauth_state', state);

        // Clear the URL fragment
        history.replaceState(null, '', window.location.pathname);
        return token;
      }
    }

    // Otherwise check localStorage
    const token = localStorage.getItem('discord_token');
    const expires = parseInt(localStorage.getItem('discord_token_expires') || '0', 10);
    if (token && Date.now() < expires) {
      return token;
    }
    if (token) {
      // Token expired
      Auth.logout();
    }
    return null;
  },

  /** Login — redirect to Discord OAuth */
  login() {
    window.location.href = getOAuthUrl();
  },

  /** Logout — clear localStorage */
  logout() {
    localStorage.removeItem('discord_token');
    localStorage.removeItem('discord_token_expires');
    localStorage.removeItem('discord_user');
    window.location.reload();
  },

  /** Get the current user (cached if available) */
  async getUser() {
    if (!Auth.getToken()) return null;

    // Try cache first
    const cached = localStorage.getItem('discord_user');
    if (cached) {
      try {
        return JSON.parse(cached);
      } catch {
        // ignore
      }
    }

    // Fetch from Discord
    try {
      const user = await discordFetch('/users/@me', Auth.getToken());
      localStorage.setItem('discord_user', JSON.stringify(user));
      return user;
    } catch (err) {
      console.error('Failed to fetch user:', err);
      Auth.logout();
      return null;
    }
  },

  /** Get the user's guilds */
  async getGuilds() {
    if (!Auth.getToken()) return [];
    try {
      return await discordFetch('/users/@me/guilds', Auth.getToken());
    } catch (err) {
      console.error('Failed to fetch guilds:', err);
      return [];
    }
  },
};

window.Auth = Auth;

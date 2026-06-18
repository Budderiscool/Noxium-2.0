# Web Dashboard Setup Guide

This guide shows you how to deploy the bot's web configuration dashboard to **GitHub Pages** (free, static hosting).

---

## How it works

```
┌─────────────────┐         ┌──────────────────┐         ┌─────────────────┐
│  GitHub Pages   │         │   Discord API    │         │   Your Bot      │
│  (dashboard)    │         │   (OAuth + data) │         │   (running)     │
│                 │         │                  │         │                 │
│  - HTML/CSS/JS  │ ──────► │  User login      │         │  - SQLite DB    │
│  - Reads config │         │  Guild list      │         │  - HTTP API     │
│  - Builds       │         │                  │         │  :8799          │
│    commands     │         │                  │         │                 │
└─────────────────┘         └──────────────────┘         └────────┬────────┘
                                                                  │
                                                                  ▼
                                                          ┌──────────────────┐
                                                          │  data/public/    │
                                                          │  config/<id>.json│
                                                          └──────────────────┘
```

The dashboard is **fully static** — just HTML, CSS, and JavaScript. No backend code runs on GitHub Pages.

- **GitHub Pages** hosts the dashboard files (free)
- **Discord OAuth** (Implicit Grant flow) authenticates users — no server needed
- **Your bot** runs a tiny HTTP server on port 8799 that exposes per-guild config as JSON
- The dashboard fetches config from your bot, OR runs in "command-builder" mode if the bot isn't reachable

---

## Step 1: Push the bot code to GitHub

1. Create a new GitHub repository (e.g. `multipurpose-discord-bot`)
2. Push the contents of the `discord-bot/` folder to it:

   ```bash
   cd discord-bot
   git init
   git add .
   git commit -m "Initial commit"
   git branch -M main
   git remote add origin https://github.com/YOUR_USERNAME/multipurpose-discord-bot.git
   git push -u origin main
   ```

⚠️ **Make sure `.env` is in `.gitignore`** (it already is) — never commit your bot token!

---

## Step 2: Configure Discord OAuth redirect

1. Go to <https://discord.com/developers/applications>
2. Click your application
3. Click **OAuth2** in the sidebar
4. Under **Redirects**, click **Add Redirect** and add your GitHub Pages URL:
   ```
   https://YOUR_USERNAME.github.io/multipurpose-discord-bot/
   ```
   (Replace `YOUR_USERNAME` and `multipurpose-discord-bot` with your actual username and repo name.)
5. Save changes

---

## Step 3: Enable GitHub Pages

1. Go to your repo on GitHub
2. Click **Settings** → **Pages** (in the left sidebar)
3. Under **Build and deployment**:
   - **Source**: GitHub Actions
4. The workflow at `.github/workflows/deploy-dashboard.yml` will automatically deploy the `dashboard/` folder whenever you push to `main`.

The first deploy takes ~1-2 minutes. You can watch progress under the **Actions** tab.

---

## Step 4: Configure the dashboard

Once deployed, open your dashboard URL:
```
https://YOUR_USERNAME.github.io/multipurpose-discord-bot/
```

1. Click **Login with Discord**
2. Authorize the OAuth (it asks for `identify` and `guilds` scopes — read-only)
3. After login, click the **Settings** link at the bottom of the page
4. Set:
   - **Discord Client ID**: `1513638261090685128` (your app's client ID)
   - **Bot Public URL**: leave empty for now (we'll come back to this)
5. Click **Save**

You should now see your list of servers. Click one to view its config.

---

## Step 5 (Optional): Connect the dashboard to your running bot

By default, the dashboard runs in **command-builder mode** — it shows you the right `/config ...` slash command to run in Discord, but doesn't show your live settings.

To enable **live config viewing**, your bot needs to be reachable from the public internet. Two options:

### Option A: Run the bot on a VPS (recommended)

If you're running the bot on a Hetzner/DigitalOcean/etc VPS:
1. SSH into your VPS
2. Edit the bot's `.env` and add:
   ```
   BOT_PUBLIC_URL=http://YOUR_VPS_IP:8799
   ```
3. Restart the bot
4. In the dashboard Settings, set **Bot Public URL** to `http://YOUR_VPS_IP:8799`
5. Save — the dashboard will now fetch live config

⚠️ For production, put the bot behind a reverse proxy (nginx/Caddy) with HTTPS. See the [systemd guide](README.md#option-a-local-with-systemd-linux-vps) in the main README.

### Option B: Run the bot on your PC with a tunnel

If you want to run the bot on your PC but still have the dashboard reach it:

1. Install [ngrok](https://ngrok.com/) (free):
   ```bash
   # Mac (Homebrew)
   brew install ngrok

   # Windows (Scoop)
   scoop install ngrok

   # Or download from https://ngrok.com/download
   ```

2. Start ngrok to tunnel port 8799:
   ```bash
   ngrok http 8799
   ```

3. ngrok will give you a URL like `https://abc123.ngrok.app`

4. Add to the bot's `.env`:
   ```
   BOT_PUBLIC_URL=https://abc123.ngrok.app
   ```

5. Restart the bot

6. In the dashboard Settings, set **Bot Public URL** to the ngrok URL

7. Save — the dashboard will now fetch live config from your PC

⚠️ ngrok URLs change every time you restart ngrok (unless you pay for a fixed domain). For long-term use, a VPS is better.

---

## Step 6: Test it

1. Open your dashboard URL
2. Login with Discord
3. Pick your server
4. You should see your live config in the Overview tab
5. Click any toggle or "Set" button → a modal pops up with the exact `/config ...` command to run in Discord
6. Click "Copy to clipboard", paste in your Discord server, hit Enter

That's it! 🎉

---

## Troubleshooting

### "Bot not reachable" in the dashboard

- Make sure the bot is running (check `npm start` output for `Config API server listening on http://0.0.0.0:8799`)
- Make sure your firewall allows inbound connections on port 8799 (for VPS) or ngrok is running (for PC)
- Check the bot's `.env` has `BOT_PUBLIC_URL` set correctly
- Check the dashboard Settings has the right Bot Public URL
- Browser console (F12) will show fetch errors

### "Invalid redirect_uri" when logging in

- The redirect URL in Discord Developer Portal must EXACTLY match your GitHub Pages URL
- Make sure there's a trailing slash: `https://user.github.io/repo/` (with `/` at end)

### "You don't manage any servers"

- You need the **Manage Server** permission in the Discord servers you want to configure
- Ask the server owner to give you that permission, or have them log in instead

### Dashboard shows old config

- The bot only republishes config when you change it via `/config ...` in Discord
- To force a refresh, run `/config reload` in Discord
- Or restart the bot (it republishes all guilds on startup)

---

## Security notes

- The dashboard uses Discord's **Implicit Grant** OAuth flow — your password is NEVER shared with the dashboard
- The bot's HTTP API is **read-only** (only serves config JSON, doesn't accept changes)
- All config changes happen via Discord slash commands (which require Manage Server permission)
- Anyone who can see the dashboard can see your config (no secrets in it), but can't change anything without Manage Server perms in Discord
- For production, you may want to add HTTP Basic Auth to the bot's API endpoint, or restrict it to specific IPs

---

## Files

```
dashboard/
├── index.html          # Main HTML page
├── css/
│   └── style.css       # All styles (dark theme, Discord-inspired)
├── js/
│   ├── config.js       # Shared utilities + dashboard config
│   ├── auth.js         # Discord OAuth logic (Implicit Grant)
│   └── dashboard.js    # Main dashboard logic (guild picker, tab renderers)
└── assets/
    └── favicon.svg     # Discord logo favicon
```

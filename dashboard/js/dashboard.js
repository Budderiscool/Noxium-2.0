/* =========================================================
   Dashboard main logic — guild picker, config viewer,
   and command builder.
   ========================================================= */

// State
let currentUser = null;
let userGuilds = [];
let botGuilds = []; // guilds the bot is in (from /api/guilds)
let selectedGuild = null;
let guildConfig = null;
let guildStats = null;

// =========================================================
// Init — runs on page load
// =========================================================
document.addEventListener('DOMContentLoaded', async () => {
  // Wire up login button
  const loginBtn = document.getElementById('login-btn');
  if (loginBtn) loginBtn.href = getOAuthUrl();

  // Wire up settings modal
  document.getElementById('open-settings')?.addEventListener('click', openSettings);
  document.getElementById('footer-settings')?.addEventListener('click', openSettings);
  document.getElementById('close-settings')?.addEventListener('click', closeSettings);
  document.getElementById('save-settings')?.addEventListener('click', saveSettings);

  // Pre-fill settings inputs
  document.getElementById('bot-url-input').value = DASHBOARD_CONFIG.botUrl || '';
  document.getElementById('client-id-input').value = DASHBOARD_CONFIG.discordClientId || '';

  // Wire up command modal
  document.getElementById('close-command')?.addEventListener('click', closeCommandModal);
  document.getElementById('copy-command')?.addEventListener('click', copyCommand);
  document.querySelectorAll('.modal-backdrop').forEach(b => {
    b.addEventListener('click', () => {
      closeSettings();
      closeCommandModal();
    });
  });

  // Wire up logout
  document.getElementById('logout-link')?.addEventListener('click', (e) => {
    e.preventDefault();
    Auth.logout();
  });

  // Wire up tabs
  document.querySelectorAll('.tab-btn').forEach(btn => {
    btn.addEventListener('click', () => switchTab(btn.dataset.tab));
  });

  // Wire up back button
  document.getElementById('back-to-guilds')?.addEventListener('click', () => {
    document.getElementById('guild-config').classList.add('hidden');
    document.getElementById('guild-picker').classList.remove('hidden');
    selectedGuild = null;
    guildConfig = null;
  });

  // Check if user is logged in
  const token = Auth.getToken();
  if (!token) {
    showLoginScreen();
    return;
  }

  // Try to load the user
  currentUser = await Auth.getUser();
  if (!currentUser) {
    showLoginScreen();
    return;
  }

  showDashboard(currentUser);
});

// =========================================================
// Screen transitions
// =========================================================
function showLoginScreen() {
  document.getElementById('login-screen').classList.remove('hidden');
  document.getElementById('dashboard').classList.add('hidden');
  document.getElementById('user-info').classList.add('hidden');
}

async function showDashboard(user) {
  document.getElementById('login-screen').classList.add('hidden');
  document.getElementById('dashboard').classList.remove('hidden');
  document.getElementById('user-info').classList.remove('hidden');

  // Show user info
  document.getElementById('user-name').textContent = `${user.username}#${user.discriminator}`;
  document.getElementById('user-avatar').src = user.avatar
    ? `https://cdn.discordapp.com/avatars/${user.id}/${user.avatar}.png?size=64`
    : `https://cdn.discordapp.com/embed/avatars/${user.discriminator % 5}.png`;

  // Load guilds
  await loadGuilds();
}

// =========================================================
// Guild picker
// =========================================================
async function loadGuilds() {
  const list = document.getElementById('guild-list');
  list.innerHTML = '<div class="loader">Loading your servers...</div>';

  try {
    userGuilds = await Auth.getGuilds();
    // Filter to guilds where user has Manage Guild permission
    const MANAGE_GUILD = 0x20;
    const manageable = userGuilds.filter(g => (g.permissions & MANAGE_GUILD) === MANAGE_GUILD);

    // Fetch bot's guild list (from /api/guilds)
    botGuilds = (await botFetch('/api/guilds'))?.guilds || [];
    const botGuildIds = new Set(botGuilds.map(g => g.id));

    if (manageable.length === 0) {
      list.innerHTML = '<p class="muted">You don\'t manage any servers. You need the "Manage Server" permission to configure the bot.</p>';
      return;
    }

    list.innerHTML = manageable.map(g => {
      const hasBot = botGuildIds.has(g.id);
      const initial = g.name.charAt(0).toUpperCase();
      const iconHtml = g.icon
        ? `<img src="https://cdn.discordapp.com/icons/${g.id}/${g.icon}.png?size=64" alt="">`
        : `<div class="guild-placeholder">${escapeHtml(initial)}</div>`;
      const badge = hasBot
        ? '<span class="badge badge-success">Bot installed</span>'
        : '<span class="badge badge-warning">Bot not installed</span>';
      return `
        <div class="guild-item" data-guild-id="${g.id}">
          ${iconHtml}
          <div>
            <div class="guild-item-name">${escapeHtml(g.name)}</div>
            <div class="guild-item-meta">${fmt(g.approximate_member_count || '?')} members</div>
          </div>
          ${badge}
        </div>
      `;
    }).join('');

    // Wire up click handlers
    document.querySelectorAll('.guild-item').forEach(el => {
      el.addEventListener('click', () => selectGuild(el.dataset.guildId));
    });
  } catch (err) {
    list.innerHTML = `<p class="muted">Failed to load servers: ${escapeHtml(err.message)}</p>`;
  }
}

async function selectGuild(guildId) {
  const guild = userGuilds.find(g => g.id === guildId);
  if (!guild) return;

  selectedGuild = guild;

  // Hide picker, show config
  document.getElementById('guild-picker').classList.add('hidden');
  document.getElementById('guild-config').classList.remove('hidden');

  // Render guild header
  const initial = guild.name.charAt(0).toUpperCase();
  const iconUrl = guild.icon
    ? `https://cdn.discordapp.com/icons/${guild.id}/${guild.icon}.png?size=128`
    : '';
  document.getElementById('selected-guild-icon').src = iconUrl;
  if (!iconUrl) {
    document.getElementById('selected-guild-icon').style.background = 'var(--primary)';
    document.getElementById('selected-guild-icon').alt = initial;
  }
  document.getElementById('selected-guild-name').textContent = guild.name;
  document.getElementById('selected-guild-meta').textContent = `${fmt(guild.approximate_member_count || '?')} members · ID: ${guild.id}`;

  // Fetch live config from bot
  await fetchGuildConfig(guildId);

  // Render all tabs
  renderOverview();
  renderModules();
  renderModeration();
  renderLeveling();
  renderEconomy();
  renderWelcome();
  renderLogging();
  renderStarboard();
  renderAutoVoice();
}

async function fetchGuildConfig(guildId) {
  const indicator = document.getElementById('connection-indicator');
  const text = document.getElementById('connection-text');
  const help = document.getElementById('connection-help');

  indicator.className = 'indicator indicator-unknown';
  text.textContent = 'Checking bot connection...';
  help.classList.add('hidden');

  const data = await botFetch(`/api/guilds/${guildId}`);
  if (data && data.config) {
    guildConfig = data.config;
    guildStats = data.stats;
    indicator.className = 'indicator indicator-online';
    text.innerHTML = `<strong>Connected</strong> · Last updated ${timeAgo(data.updatedAt)}`;
  } else {
    guildConfig = null;
    guildStats = null;
    indicator.className = 'indicator indicator-offline';
    text.innerHTML = '<strong>Bot not reachable</strong> · Showing command-builder mode only';
    help.classList.remove('hidden');
  }
}

// =========================================================
// Tab switching
// =========================================================
function switchTab(tabName) {
  document.querySelectorAll('.tab-btn').forEach(b => {
    b.classList.toggle('active', b.dataset.tab === tabName);
  });
  document.querySelectorAll('.tab-panel').forEach(p => {
    p.classList.toggle('active', p.id === `tab-${tabName}`);
  });
}

// =========================================================
// Helpers for rendering
// =========================================================

/** Build a setting row with label, description, and control */
function settingRow(label, description, controlHtml) {
  return `
    <div class="setting-row">
      <div class="setting-info">
        <label>${escapeHtml(label)}</label>
        <p>${description ? escapeHtml(description) : ''}</p>
      </div>
      <div class="setting-control">${controlHtml}</div>
    </div>
  `;
}

/** Build a toggle switch */
function toggle(id, on, commandBuilder) {
  const checked = on ? 'on' : '';
  return `<div class="toggle ${checked}" id="${id}" data-command='${JSON.stringify(commandBuilder)}'></div>`;
}

/** Build a command button — clicking it shows the command to copy */
function commandButton(label, commandBuilder) {
  return `<button class="btn btn-sm btn-primary" data-command='${JSON.stringify(commandBuilder)}'>${escapeHtml(label)}</button>`;
}

/** Wire up all command buttons and toggles in a panel */
function wireCommands(panelId) {
  const panel = document.getElementById(panelId);

  // Command buttons
  panel.querySelectorAll('button[data-command]').forEach(btn => {
    btn.addEventListener('click', () => {
      const builder = JSON.parse(btn.dataset.command);
      showCommandModal(buildCommand(builder));
    });
  });

  // Toggles — click generates the appropriate command
  panel.querySelectorAll('.toggle[data-command]').forEach(toggle => {
    toggle.addEventListener('click', () => {
      const builder = JSON.parse(toggle.dataset.command);
      // Flip the value to the opposite of current state
      builder.value = !toggle.classList.contains('on');
      // If the builder has both on/off commands, pick the right one
      if (builder.onCommand && builder.offCommand) {
        const cmd = builder.value ? builder.onCommand : builder.offCommand;
        showCommandModal(buildCommand(cmd));
      } else {
        showCommandModal(buildCommand(builder));
      }
    });
  });

  // Forms with submit buttons
  panel.querySelectorAll('form[data-command]').forEach(form => {
    form.addEventListener('submit', (e) => {
      e.preventDefault();
      const builder = JSON.parse(form.dataset.command);
      // Collect form values
      const formData = new FormData(form);
      const values = {};
      for (const [k, v] of formData.entries()) values[k] = v;
      const cmd = buildFormCommand(builder, values);
      showCommandModal(cmd);
    });
  });
}

// =========================================================
// Command builder — generates the slash command string
// =========================================================
function buildCommand(builder) {
  // builder: { group, sub, options: { key: value, ... } }
  if (!builder) return '';
  let cmd = `/config`;
  if (builder.group) cmd += ` ${builder.group}`;
  if (builder.sub) cmd += ` ${builder.sub}`;
  if (builder.options) {
    for (const [k, v] of Object.entries(builder.options)) {
      cmd += ` ${k}:${formatCommandValue(v)}`;
    }
  }
  return cmd;
}

function buildFormCommand(builder, values) {
  // Replace placeholders in builder.options with form values
  const opts = {};
  for (const [k, v] of Object.entries(builder.options || {})) {
    if (typeof v === 'string' && v.startsWith('$')) {
      const fieldName = v.slice(1);
      opts[k] = values[fieldName];
    } else {
      opts[k] = v;
    }
  }
  return buildCommand({ group: builder.group, sub: builder.sub, options: opts });
}

function formatCommandValue(v) {
  if (v === true) return 'true';
  if (v === false) return 'false';
  if (v == null) return '';
  const s = String(v);
  // If it has spaces, wrap in quotes
  if (s.includes(' ')) return `"${s}"`;
  return s;
}

// =========================================================
// Command modal
// =========================================================
function showCommandModal(command) {
  document.getElementById('command-text').textContent = command;
  document.getElementById('open-discord').href = `https://discord.com/channels/${selectedGuild?.id || ''}`;
  document.getElementById('command-modal').classList.remove('hidden');
}

function closeCommandModal() {
  document.getElementById('command-modal').classList.add('hidden');
}

function copyCommand() {
  const text = document.getElementById('command-text').textContent;
  navigator.clipboard.writeText(text).then(() => {
    showToast('Copied to clipboard!');
  }).catch(() => {
    showToast('Failed to copy. Please copy manually.', 'error');
  });
}

// =========================================================
// Settings modal
// =========================================================
function openSettings(e) {
  if (e) e.preventDefault();
  document.getElementById('bot-url-input').value = DASHBOARD_CONFIG.botUrl || '';
  document.getElementById('client-id-input').value = DASHBOARD_CONFIG.discordClientId || '';
  document.getElementById('settings-modal').classList.remove('hidden');
}

function closeSettings() {
  document.getElementById('settings-modal').classList.add('hidden');
}

function saveSettings() {
  const url = document.getElementById('bot-url-input').value.trim();
  const clientId = document.getElementById('client-id-input').value.trim();
  localStorage.setItem('bot_url', url);
  localStorage.setItem('discord_client_id', clientId);
  DASHBOARD_CONFIG.botUrl = url;
  DASHBOARD_CONFIG.discordClientId = clientId;
  closeSettings();
  showToast('Settings saved! Reloading...');
  setTimeout(() => window.location.reload(), 1000);
}

// =========================================================
// Renderers for each tab
// =========================================================

function renderOverview() {
  const panel = document.getElementById('tab-overview');

  if (!guildConfig) {
    panel.innerHTML = `
      <div class="card">
        <h2>Overview</h2>
        <p class="muted">Live config is not available because the bot is not reachable from this URL.</p>
        <p>Run slash commands like <code>/config overview</code> directly in Discord to see your settings.</p>
      </div>
    `;
    return;
  }

  const moduleList = Object.entries(guildConfig.modules).map(([id, enabled]) => {
    return `<div class="setting-row">
      <div class="setting-info">
        <label>${escapeHtml(id)}</label>
        <p>Module ${enabled ? 'is enabled' : 'is disabled'}</p>
      </div>
      <div class="setting-control">
        <span class="${enabled ? 'status-on' : 'status-off'}">${enabled ? '🟢 ON' : '🔴 OFF'}</span>
      </div>
    </div>`;
  }).join('');

  panel.innerHTML = `
    <div class="card">
      <h2>Server Overview</h2>
      <div class="stat-grid">
        <div class="stat-card"><div class="stat-label">Members</div><div class="stat-value">${fmt(guildStats?.memberCount || selectedGuild?.approximate_member_count || 0)}</div></div>
        <div class="stat-card"><div class="stat-label">Channels</div><div class="stat-value">${fmt(guildStats?.channels || 0)}</div></div>
        <div class="stat-card"><div class="stat-label">Roles</div><div class="stat-value">${fmt(guildStats?.roles || 0)}</div></div>
        <div class="stat-card"><div class="stat-label">Shop Items</div><div class="stat-value">${fmt(guildConfig.economy.shop.length)}</div></div>
        <div class="stat-card"><div class="stat-label">Word Filter</div><div class="stat-value">${fmt(guildConfig.moderation.automod.wordFilter.length)}</div></div>
        <div class="stat-card"><div class="stat-label">Level Roles</div><div class="stat-value">${fmt(Object.keys(guildConfig.leveling.levelRoles).length)}</div></div>
      </div>
    </div>
    <div class="card">
      <h3>Modules</h3>
      ${moduleList}
    </div>
  `;
}

function renderModules() {
  const panel = document.getElementById('tab-modules');

  if (!guildConfig) {
    panel.innerHTML = `<div class="card"><p class="muted">Bot not reachable. Use <code>/config module list</code> in Discord.</p></div>`;
    return;
  }

  const rows = Object.entries(guildConfig.modules).map(([id, enabled]) => {
    const cmd = enabled
      ? { group: 'module', sub: 'disable', options: { module: id } }
      : { group: 'module', sub: 'enable', options: { module: id } };
    return settingRow(
      id,
      enabled ? 'Currently enabled — click to disable' : 'Currently disabled — click to enable',
      toggle(`toggle-mod-${id}`, enabled, cmd),
    );
  }).join('');

  panel.innerHTML = `<div class="card"><h2>Modules</h2><p class="muted small">Click a toggle to generate the slash command that toggles that module.</p>${rows}</div>`;
  wireCommands('tab-modules');
}

function renderModeration() {
  const panel = document.getElementById('tab-moderation');
  if (!guildConfig) {
    panel.innerHTML = `<div class="card"><p class="muted">Bot not reachable. Use <code>/config moderation ...</code> in Discord.</p></div>`;
    return;
  }

  const m = guildConfig.moderation;
  const words = m.automod.wordFilter;
  const bypassRoles = m.automod.bypassRoles;

  panel.innerHTML = `
    <div class="card">
      <h2>Moderation</h2>
      ${settingRow('Mod Log Channel', 'Where moderation actions are logged', commandButton('Set channel', { group: 'moderation', sub: 'log-channel' }))}
      ${settingRow('Mute Role', 'Role used for mutes (if not using timeouts)', commandButton('Set role', { group: 'moderation', sub: 'mute-role' }))}
      ${settingRow('DM on Action', 'DM users when they receive a mod action', toggle('toggle-dm', m.dmOnAction, { group: 'moderation', sub: 'dm-on-action', options: { enabled: !m.dmOnAction } }))}
    </div>

    <div class="card">
      <h3>AutoMod</h3>
      ${settingRow('Automod Enabled', 'Master switch for automod', toggle('toggle-automod', m.automod.enabled, { group: 'automod', sub: 'enable', options: { enabled: !m.automod.enabled } }))}
      ${settingRow('Action', `Currently: ${m.automod.action}`, commandButton('Change action', { group: 'automod', sub: 'action' }))}
      ${settingRow('Spam Threshold', `Currently: ${m.automod.spamThreshold} messages`, commandButton('Set threshold', { group: 'automod', sub: 'spam-threshold' }))}
      ${settingRow('Spam Window', `Currently: ${m.automod.spamWindowSeconds}s`, commandButton('Set window', { group: 'automod', sub: 'spam-window' }))}
    </div>

    <div class="card">
      <h3>Word Filter (${words.length} words)</h3>
      <p class="muted small">Add or remove filtered words. Messages containing these words are deleted and the user is auto-actioned.</p>
      ${words.length > 0 ? `<div class="chip-list">${words.map(w => `<span class="chip">${escapeHtml(w)} <span class="chip-remove" data-word="${escapeHtml(w)}">×</span></span>`).join('')}</div>` : '<p class="muted">(empty)</p>'}
      <form data-command='${JSON.stringify({ group: 'word-filter', sub: 'add', options: { word: '$newword' } })}'>
        <div class="setting-control" style="margin-top: 12px;">
          <input type="text" name="newword" placeholder="word to add" required>
          <button type="submit" class="btn btn-primary btn-sm">Add word</button>
        </div>
      </form>
    </div>

    <div class="card">
      <h3>Bypass Roles (${bypassRoles.length})</h3>
      <p class="muted small">Users with these roles bypass automod.</p>
      ${bypassRoles.length > 0 ? `<p>${bypassRoles.map(r => `<code>${r}</code>`).join(', ')}</p>` : '<p class="muted">(none)</p>'}
      <div style="margin-top: 12px;">
        ${commandButton('Add bypass role', { group: 'bypass-role', sub: 'add' })}
      </div>
    </div>

    <div class="card">
      <h3>Raid Protection</h3>
      ${settingRow('Enabled', 'Detects rapid joins and takes action', toggle('toggle-raid', m.raidProtection.enabled, { group: 'raid-protection', sub: 'enable', options: { enabled: !m.raidProtection.enabled } }))}
      ${settingRow('Action', `Currently: ${m.raidProtection.action}`, commandButton('Change action', { group: 'raid-protection', sub: 'action' }))}
      ${settingRow('Threshold', `Currently: ${m.raidProtection.joinThreshold} joins`, commandButton('Set threshold', { group: 'raid-protection', sub: 'threshold' }))}
      ${settingRow('Window', `Currently: ${m.raidProtection.joinWindowSeconds}s`, commandButton('Set window', { group: 'raid-protection', sub: 'window' }))}
    </div>
  `;

  // Wire chip removal
  panel.querySelectorAll('.chip-remove').forEach(el => {
    el.addEventListener('click', () => {
      const word = el.dataset.word;
      showCommandModal(buildCommand({ group: 'word-filter', sub: 'remove', options: { word } }));
    });
  });

  wireCommands('tab-moderation');
}

function renderLeveling() {
  const panel = document.getElementById('tab-leveling');
  if (!guildConfig) {
    panel.innerHTML = `<div class="card"><p class="muted">Bot not reachable. Use <code>/config leveling ...</code> in Discord.</p></div>`;
    return;
  }

  const l = guildConfig.leveling;
  const levelRoles = Object.entries(l.levelRoles).sort((a, b) => Number(a[0]) - Number(b[0]));

  panel.innerHTML = `
    <div class="card">
      <h2>Leveling</h2>
      ${settingRow('Announce Level-Ups', 'Post level-up messages', toggle('toggle-announce', l.announceLevelUp, { group: 'leveling', sub: 'announce', options: { enabled: !l.announceLevelUp } }))}
      ${settingRow('Stack Level Roles', 'Keep all level roles vs. only highest', toggle('toggle-stack', l.stackRoles, { group: 'leveling', sub: 'stack', options: { enabled: !l.stackRoles } }))}
      ${settingRow('Level-Up Channel', 'Where to post level-up messages', commandButton('Set channel', { group: 'leveling', sub: 'channel' }))}
      ${settingRow('XP Per Message', `Currently: ${l.xpPerMessageMin}-${l.xpPerMessageMax}`, commandButton('Set range', { group: 'leveling', sub: 'xp-range' }))}
      ${settingRow('XP Cooldown', `Currently: ${l.xpCooldownSeconds}s`, commandButton('Set cooldown', { group: 'leveling', sub: 'cooldown' }))}
    </div>

    <div class="card">
      <h3>Level-Up Message</h3>
      <p class="muted small">Variables: <code>{user}</code>, <code>{username}</code>, <code>{level}</code>, <code>{server}</code></p>
      <p style="margin: 12px 0; padding: 12px; background: var(--bg-input); border-radius: 6px;">${escapeHtml(l.levelUpMessage)}</p>
      <form data-command='${JSON.stringify({ group: 'leveling', sub: 'message', options: { message: '$msg' } })}'>
        <textarea name="msg" placeholder="GG {user}, you reached level {level}!" required></textarea>
        <button type="submit" class="btn btn-primary btn-sm" style="margin-top: 8px;">Update message</button>
      </form>
    </div>

    <div class="card">
      <h3>Level Roles (${levelRoles.length})</h3>
      <p class="muted small">Roles granted when a member reaches a level.</p>
      ${levelRoles.length > 0 ? levelRoles.map(([lvl, rid]) => `
        <div class="level-role-item">
          <span>Level <strong>${escapeHtml(lvl)}</strong> → <code>${escapeHtml(rid)}</code></span>
          <button class="btn btn-sm btn-danger" data-command='${JSON.stringify({ group: 'level-role', sub: 'remove', options: { level: Number(lvl) } })}'>Remove</button>
        </div>
      `).join('') : '<p class="muted">(none)</p>'}
      <div style="margin-top: 12px;">
        ${commandButton('Add level role', { group: 'level-role', sub: 'add' })}
      </div>
    </div>
  `;
  wireCommands('tab-leveling');
}

function renderEconomy() {
  const panel = document.getElementById('tab-economy');
  if (!guildConfig) {
    panel.innerHTML = `<div class="card"><p class="muted">Bot not reachable. Use <code>/config economy ...</code> in Discord.</p></div>`;
    return;
  }

  const e = guildConfig.economy;
  const shop = e.shop || [];

  panel.innerHTML = `
    <div class="card">
      <h2>Economy</h2>
      ${settingRow('Currency Name', `Currently: ${escapeHtml(e.currencyName)}`, commandButton('Set name', { group: 'economy', sub: 'currency' }))}
      ${settingRow('Currency Symbol', `Currently: ${e.currencySymbol}`, commandButton('Set symbol', { group: 'economy', sub: 'currency' }))}
      ${settingRow('Daily Reward', `Currently: ${fmt(e.dailyAmount)} every ${e.dailyCooldownHours}h`, commandButton('Set daily', { group: 'economy', sub: 'daily' }))}
      ${settingRow('Starting Balance', `Currently: ${fmt(e.startingBalance)}`, commandButton('Set starting balance', { group: 'economy', sub: 'starting-balance' }))}
      ${settingRow('Message Reward', `Currently: ${e.messageRewardMin}-${e.messageRewardMax} every ${e.messageRewardCooldownSeconds}s`, commandButton('Set message reward', { group: 'economy', sub: 'message-reward' }))}
    </div>

    <div class="card">
      <h3>Shop (${shop.length} items)</h3>
      ${shop.length > 0 ? shop.map(i => `
        <div class="shop-item">
          <div>
            <strong>${escapeHtml(i.name)}</strong> — ${fmt(i.price)} ${e.currencySymbol}
            ${i.roleId ? `<br><span class="small muted">Grants role <code>${escapeHtml(i.roleId)}</code></span>` : ''}
            <br><span class="small muted">${escapeHtml(i.description)}</span>
          </div>
          <button class="btn btn-sm btn-danger" data-command='${JSON.stringify({ group: 'shop', sub: 'remove', options: { item: i.name } })}'>Remove</button>
        </div>
      `).join('') : '<p class="muted">(empty)</p>'}
      <h3>Add Shop Item</h3>
      <form data-command='${JSON.stringify({ group: 'shop', sub: 'add', options: { name: '$name', price: '$price', description: '$desc' } })}'>
        <div class="setting-row">
          <div class="setting-info"><label>Name</label></div>
          <div class="setting-control"><input type="text" name="name" required></div>
        </div>
        <div class="setting-row">
          <div class="setting-info"><label>Price</label></div>
          <div class="setting-control"><input type="number" name="price" min="1" required></div>
        </div>
        <div class="setting-row">
          <div class="setting-info"><label>Description</label></div>
          <div class="setting-control"><input type="text" name="desc" required></div>
        </div>
        <button type="submit" class="btn btn-primary btn-sm">Generate add command</button>
      </form>
    </div>
  `;
  wireCommands('tab-economy');
}

function renderWelcome() {
  const panel = document.getElementById('tab-welcome');
  if (!guildConfig) {
    panel.innerHTML = `<div class="card"><p class="muted">Bot not reachable. Use <code>/config welcome ...</code> in Discord.</p></div>`;
    return;
  }

  const w = guildConfig.welcome;

  panel.innerHTML = `
    <div class="card">
      <h2>Welcome & Leave</h2>
      ${settingRow('Welcome Channel', 'Where to post welcome messages', commandButton('Set channel', { group: 'welcome', sub: 'channel' }))}
      ${settingRow('Leave Channel', 'Where to post leave messages', commandButton('Set channel', { group: 'welcome', sub: 'leave-channel' }))}
      ${settingRow('Use Embed', 'Send welcome as an embed (vs. plain text)', toggle('toggle-embed', w.welcomeEmbed, { group: 'welcome', sub: 'embed', options: { enabled: !w.welcomeEmbed } }))}
    </div>

    <div class="card">
      <h3>Welcome Message</h3>
      <p class="muted small">Variables: <code>{user}</code>, <code>{username}</code>, <code>{server}</code>, <code>{count}</code></p>
      <p style="margin: 12px 0; padding: 12px; background: var(--bg-input); border-radius: 6px;">${escapeHtml(w.welcomeMessage)}</p>
      <form data-command='${JSON.stringify({ group: 'welcome', sub: 'message', options: { message: '$msg' } })}'>
        <textarea name="msg" placeholder="Welcome to {server}, {user}! You are member #{count}." required></textarea>
        <button type="submit" class="btn btn-primary btn-sm" style="margin-top: 8px;">Update message</button>
      </form>
    </div>

    <div class="card">
      <h3>Leave Message</h3>
      <p style="margin: 12px 0; padding: 12px; background: var(--bg-input); border-radius: 6px;">${escapeHtml(w.leaveMessage)}</p>
      <form data-command='${JSON.stringify({ group: 'welcome', sub: 'leave-message', options: { message: '$msg' } })}'>
        <textarea name="msg" placeholder="{user} has left the server." required></textarea>
        <button type="submit" class="btn btn-primary btn-sm" style="margin-top: 8px;">Update message</button>
      </form>
    </div>
  `;
  wireCommands('tab-welcome');
}

function renderLogging() {
  const panel = document.getElementById('tab-logging');
  if (!guildConfig) {
    panel.innerHTML = `<div class="card"><p class="muted">Bot not reachable. Use <code>/config logging ...</code> in Discord.</p></div>`;
    return;
  }

  const l = guildConfig.logging;
  const logTypes = [
    ['logMemberJoin', 'Member Join'],
    ['logMemberLeave', 'Member Leave'],
    ['logMessageDelete', 'Message Delete'],
    ['logMessageEdit', 'Message Edit'],
    ['logVoice', 'Voice Activity'],
    ['logRoleChanges', 'Role Changes'],
    ['logChannelChanges', 'Channel Changes'],
  ];

  const toggles = logTypes.map(([key, label]) =>
    settingRow(label, `Currently: ${l[key] ? 'ON' : 'OFF'}`, toggle(`toggle-log-${key}`, l[key], { group: 'logging', sub: 'toggle', options: { type: key, enabled: !l[key] } })),
  ).join('');

  panel.innerHTML = `
    <div class="card">
      <h2>Logging</h2>
      ${settingRow('Log Channel', 'Where to post log events', commandButton('Set channel', { group: 'logging', sub: 'channel' }))}
    </div>
    <div class="card">
      <h3>Log Types</h3>
      <p class="muted small">Click any toggle to generate the command to flip it.</p>
      ${toggles}
    </div>
  `;
  wireCommands('tab-logging');
}

function renderStarboard() {
  const panel = document.getElementById('tab-starboard');
  if (!guildConfig) {
    panel.innerHTML = `<div class="card"><p class="muted">Bot not reachable. Use <code>/config starboard ...</code> in Discord.</p></div>`;
    return;
  }

  const s = guildConfig.starboard;
  panel.innerHTML = `
    <div class="card">
      <h2>Starboard</h2>
      ${settingRow('Enabled', 'Master switch for the starboard', toggle('toggle-sb-enabled', s.enabled, { group: 'starboard', sub: 'enable', options: { enabled: !s.enabled } }))}
      ${settingRow('Channel', 'Where to post starred messages', commandButton('Set channel', { group: 'starboard', sub: 'channel' }))}
      ${settingRow('Threshold', `Currently: ${s.threshold} stars`, commandButton('Set threshold', { group: 'starboard', sub: 'threshold' }))}
      ${settingRow('Emoji', `Currently: ${s.emoji}`, commandButton('Set emoji', { group: 'starboard', sub: 'emoji' }))}
    </div>
  `;
  wireCommands('tab-starboard');
}

function renderAutoVoice() {
  const panel = document.getElementById('tab-autovoice');
  if (!guildConfig) {
    panel.innerHTML = `<div class="card"><p class="muted">Bot not reachable. Use <code>/config autovoice ...</code> in Discord.</p></div>`;
    return;
  }

  const a = guildConfig.autovoice;
  panel.innerHTML = `
    <div class="card">
      <h2>Auto Voice Channels</h2>
      <p class="muted small">When a user joins the "creator" voice channel, a new temporary channel is created just for them. The channel is deleted when empty.</p>
      ${settingRow('Enabled', 'Master switch', toggle('toggle-av-enabled', a.enabled, { group: 'autovoice', sub: 'enable', options: { enabled: !a.enabled } }))}
      ${settingRow('Creator Channel', 'The voice channel users join to spawn their own', commandButton('Set creator', { group: 'autovoice', sub: 'creator' }))}
      ${settingRow('Category', 'Category new channels are created in', commandButton('Set category', { group: 'autovoice', sub: 'category' }))}
      ${settingRow('Name Template', `Currently: ${escapeHtml(a.nameTemplate)}`, `
        <form data-command='${JSON.stringify({ group: 'autovoice', sub: 'template', options: { template: '$tpl' } })}'>
          <input type="text" name="tpl" value="${escapeHtml(a.nameTemplate)}" placeholder="{user}'s channel">
          <button type="submit" class="btn btn-primary btn-sm">Set</button>
        </form>
      `)}
    </div>
  `;
  wireCommands('tab-autovoice');
}

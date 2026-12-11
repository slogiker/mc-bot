export function renderDashboard(nonce: string): string {
  return `<!doctype html>
<html lang="en">
<head>
  <meta charset="utf-8">
  <meta name="viewport" content="width=device-width, initial-scale=1">
  <title>Minecraft server dashboard</title>
  <style nonce="${nonce}">
    :root {
      color-scheme: dark; font-family: system-ui, sans-serif;
      background: #0c1513; color: #eef4f0; line-height: 1.5;
      --panel: #15241f; --border: #365044; --muted: #b7c8be; --accent: #bbf47c;
    }
    * { box-sizing: border-box; }
    body { margin: 0; min-height: 100vh; }
    button, input { font: inherit; }
    button {
      background: #212b26; color: inherit; border: 1px solid #495a50;
      border-radius: .5rem; padding: .55rem .85rem; cursor: pointer;
    }
    button:hover:enabled { background: #2d3d34; }
    button:disabled { opacity: .48; cursor: default; }
    :focus-visible { outline: 2px solid var(--accent); outline-offset: 3px; }
    input, select { font: inherit; width: 100%; background: #111713; border: 1px solid #53675b; color: inherit; border-radius: .5rem; padding: .55rem .75rem; }
    label { display: grid; gap: .3rem; }
    h1, h2, p { margin: 0; }
    h1 { font-size: clamp(1.7rem, 3.8vw, 2.45rem); letter-spacing: -.035em; }
    h2 { font-size: 1.12rem; margin-bottom: .85rem; }
    .muted, dt { color: var(--muted); }
    .bar { border-bottom: 1px solid var(--border); background: #141a17; }
    .bar-content { max-width: 77rem; margin: auto; padding: .8rem 1.5rem; display: flex; justify-content: space-between; align-items: center; gap: .75rem; }
    .brand { display: inline-flex; gap: .65rem; align-items: center; font-weight: 720; }
    .brand-mark { display: grid; place-items: center; width: 2rem; height: 2rem; border-radius: .25rem; background: var(--accent); color: #182b16; }
    .brand small { display: block; font-size: .68rem; letter-spacing: .15em; color: var(--muted); }
    .actions { display: flex; align-items: center; flex-wrap: wrap; gap: .65rem; }
    #notice { max-width: 77rem; min-height: 2.5rem; margin: auto; padding: .6rem 1.5rem 0; color: #d3efda; }
    .layout { max-width: 77rem; margin: auto; padding: .75rem 1.5rem 3rem; display: grid; grid-template-columns: 12rem minmax(0, 1fr); gap: 1.6rem; }
    nav { display: grid; align-content: start; gap: .3rem; }
    nav button { text-align: left; background: transparent; border-color: transparent; }
    nav button[aria-current] { border-color: #507b58; background: #25392b; color: #d7fadc; }
    .heading { display: flex; justify-content: space-between; align-items: baseline; gap: .5rem; flex-wrap: wrap; margin-bottom: 1.15rem; }
    .metrics { display: grid; grid-template-columns: repeat(auto-fit, minmax(min(100%, 12rem), 1fr)); gap: .8rem; margin-bottom: .8rem; }
    .panel, .metric, #unlock { background: var(--panel); border: 1px solid var(--border); border-radius: .75rem; padding: 1.15rem; }
    .metric { min-width: 0; }
    main, .panel, fieldset { min-width: 0; }
    .masthead { border-radius: .9rem; border: 1px solid var(--border); margin-bottom: .85rem; padding: clamp(1.25rem, 4vw, 2.5rem); background: linear-gradient(110deg, #1d3828 12%, #132320 72%); }
    .masthead h1 { font-size: clamp(2rem, 5vw, 3.6rem); line-height: 1.1; margin: .35rem 0 .65rem; }
    .eyebrow { color: var(--accent); letter-spacing: .15em; font-weight: 750; font-size: .72rem; text-transform: uppercase; }
    .masthead .heading { margin-bottom: 0; }
    .console { background: #09120f; border: 1px solid var(--border); border-radius: .65rem; overflow: auto; height: clamp(12rem, 42vh, 30rem); padding: 1rem; margin-block: 1rem; list-style: none; }
    .console pre { margin: .25rem 0 0; white-space: pre-wrap; overflow-wrap: anywhere; }
    .console time { color: var(--muted); font-size: .8rem; }
    .console li[data-error] pre { color: #ffc0a3; }
    .command-form { display: grid; grid-template-columns: minmax(0, 1fr) auto; gap: .6rem; align-items: end; }
    #console-command { font-family: ui-monospace, monospace; }
    #version-list, #mod-results { max-height: 25rem; overflow: auto; margin-top: .6rem; }
    .backup-actions { display: flex; gap: .4rem; flex-wrap: wrap; margin-top: .5rem; }
    .backup-actions button { padding: .3rem .6rem; font-size: .82rem; }
    .backup-report { font-size: .82rem; margin-top: .35rem; }
    .backup-report[data-ok="true"] { color: #c9f7b4; }
    .backup-report[data-ok="false"] { color: #ffc0a3; }
    #update-state[data-update="true"] { color: var(--accent); font-weight: 650; }
    a { color: var(--accent); }
    .metric strong { display: block; font-size: 1.08rem; margin: .45rem 0 .1rem; overflow-wrap: anywhere; }
    .metric span, .metric p { font-size: .88rem; }
    .columns { display: grid; grid-template-columns: repeat(auto-fit, minmax(min(100%, 18rem), 1fr)); gap: .8rem; }
    .pill { font-size: .85rem; font-weight: 700; border-radius: 2rem; background: #392d27; color: #f3d9bd; padding: .3rem .7rem; }
    .pill[data-state="online"] { background: #284534; color: #b8f5c5; }
    dl { display: grid; grid-template-columns: minmax(6rem, 1fr) 1fr; gap: .5rem 1rem; margin: 0; }
    dd { margin: 0; overflow-wrap: anywhere; }
    ul { list-style: none; padding: 0; margin: 0; }
    li { padding: .65rem 0; border-top: 1px solid var(--border); overflow-wrap: anywhere; }
    li:first-child { border-top: 0; }
    li span { display: block; font-size: .85rem; }
    .empty { color: var(--muted); }
    .player-button { text-align: left; width: 100%; }
    .primary { background: var(--accent); border-color: var(--accent); color: #11291b; font-weight: 700; }
    .primary:hover:enabled { background: #c1f7cc; }
    #unlock { max-width: min(calc(100% - 2rem), 29rem); margin: clamp(1.5rem, 12vh, 7rem) auto 0; display: grid; gap: 1rem; }
    #stats { display: grid; gap: .7rem; align-items: end; grid-template-columns: minmax(8rem, 1fr) auto; }
    #stats-result:not(:empty) { margin-top: 1rem; }
    .inventory { margin-top: .8rem; }
    .inventory pre { max-height: 16rem; overflow: auto; font-size: .82rem; }
    .inventory summary { cursor: pointer; color: var(--accent); }
    #region-form, #settings-form { display: grid; grid-template-columns: repeat(auto-fit, minmax(min(100%, 8rem), 1fr)); gap: .75rem; align-items: end; }
    #settings-form fieldset { grid-column: 1 / -1; display: grid; grid-template-columns: repeat(auto-fit, minmax(min(100%, 12rem), 1fr)); gap: .75rem; border: 1px solid var(--border); border-radius: .5rem; }
    #settings-form button { justify-self: start; }
    #chunk-grid { display: block; width: min(100%, 32rem); margin-block: 1rem; border: 1px solid var(--border); }
    [hidden] { display: none !important; }
    @media (max-width: 720px) {
      .layout { grid-template-columns: 1fr; gap: .8rem; padding-inline: 1rem; }
      nav { display: flex; flex-wrap: wrap; }
      .bar-content, #notice { padding-inline: 1rem; }
    }
    @media (max-width: 400px) { #stats, .command-form { grid-template-columns: 1fr; } }
  </style>
</head>
<body>
  <header class="bar">
    <div class="bar-content">
      <div class="brand"><span class="brand-mark" aria-hidden="true">▦</span><span>MC-Bot<small>OWNER CONTROL ROOM</small></span></div>
      <div id="toolbar" class="actions" hidden>
        <button id="refresh" type="button">Refresh</button>
        <button id="lock" type="button">Lock</button>
      </div>
    </div>
  </header>

  <form id="unlock">
    <h1>Minecraft server dashboard</h1>
    <p class="muted">Enter the operator key configured on this host.</p>
    <label>Operator key <input id="key" type="password" required autocomplete="off"></label>
    <button id="unlock-button" class="primary">Unlock dashboard</button>
  </form>
  <p id="notice" role="status" aria-live="polite"></p>

  <div id="dashboard" class="layout" hidden>
    <nav aria-label="Dashboard">
      <button id="view-overview" type="button" aria-current="page" data-view="overview">Overview</button>
      <button id="view-console" type="button" data-view="console">Console</button>
      <button id="view-players" type="button" data-view="players">Players</button>
      <button id="view-world" type="button" data-view="world">World</button>
      <button id="view-backups" type="button" data-view="backups">Backups</button>
      <button id="view-software" type="button" data-view="software">Software</button>
      <button id="view-settings" type="button" data-view="settings">Settings</button>
    </nav>
    <main>
      <section data-panel="overview">
        <div class="masthead">
          <p class="eyebrow">Operations / Overview</p>
          <h1>Server control room</h1>
          <div class="heading"><span id="status-pill" class="pill"></span><p id="last-refresh" class="muted"></p></div>
        </div>
        <div class="metrics">
          <div class="metric"><span class="muted">Minecraft</span><strong id="software"></strong></div>
          <div class="metric"><span class="muted">Players online</span><strong id="player-count"></strong></div>
          <div class="metric"><span class="muted">Join address</span><strong id="join-address"></strong></div>
        </div>
        <div class="columns">
          <section class="panel">
            <h2>Server controls</h2>
            <div class="actions">
              <button type="button" class="primary" data-action="start">Start</button>
              <button type="button" data-action="stop">Stop</button>
              <button type="button" data-action="restart">Restart</button>
            </div>
          </section>
          <section class="panel"><h2>Server details</h2><dl id="server"></dl></section>
        </div>
      </section>

      <section data-panel="console" hidden>
        <div class="heading"><h1>Minecraft console</h1><span class="eyebrow">Game commands only</span></div>
        <section class="panel" aria-label="Command console">
          <div class="heading"><p id="console-state" class="muted"></p><button id="console-clear" type="button">Clear output</button></div>
          <div class="actions" aria-label="Common commands">
            <button type="button" data-command="list">List players</button>
            <button type="button" data-command="seed">World seed</button>
          </div>
          <ol id="console-output" class="console" role="log" aria-label="Command output" aria-relevant="additions" tabindex="0"></ol>
          <form id="console-form">
            <div class="command-form">
              <label>Server command <input id="console-command" required maxlength="512" autocomplete="off" spellcheck="false" placeholder="list" aria-describedby="console-help"></label>
              <button id="console-submit" class="primary">Run command</button>
            </div>
          </form>
          <p id="console-help" class="muted">This sends a Minecraft command, not a system shell command. Output and command history stay in this tab until locked.</p>
        </section>
      </section>

      <section data-panel="players" hidden>
        <div class="heading"><h1>Players</h1></div>
        <div class="columns">
          <section class="panel"><h2>Online players</h2><ul id="players"></ul></section>
          <section class="panel">
            <h2>Inspect a player</h2>
            <form id="stats">
              <label>Minecraft username <input id="username" required pattern="[A-Za-z0-9_]{1,16}" maxlength="16"></label>
              <button id="stats-submit">View player</button>
            </form>
            <dl id="stats-result"></dl>
          </section>
        </div>
        <section class="panel">
          <h2>Player moderation</h2>
          <p class="muted">Actions require a running server. History records Minecraft’s response, not a guarantee of success.</p>
          <form id="moderation-form">
            <label>Minecraft username <input id="moderation-player" required pattern="[A-Za-z0-9_]{1,16}" maxlength="16"></label>
            <label>Action <select id="moderation-action"><option value="kick">Kick</option><option value="whitelist-add">Add to whitelist</option><option value="whitelist-remove">Remove from whitelist</option><option value="ban">Ban</option><option value="pardon">Pardon</option><option value="op">Grant OP</option><option value="deop">Revoke OP</option></select></label>
            <div class="actions"><button id="moderation-submit">Apply action</button><button id="moderation-history" type="button">Load action history</button></div>
          </form>
          <p id="moderation-state" role="status"></p>
          <ul id="moderation-records" aria-label="Moderation history"></ul>
        </section>
        <section class="panel inventory">
          <div class="heading"><h2>Saved inventory</h2><p id="inventory-status" class="muted" role="status"></p></div>
          <p class="muted">Read-only snapshot from disk. It may differ from what a connected player has right now.</p>
          <div class="columns">
            <section><h2>Player items</h2><ul id="inventory-list"></ul></section>
            <section><h2>Ender Chest</h2><ul id="ender-chest"></ul></section>
          </div>
        </section>
      </section>

      <section data-panel="world" hidden>
        <div class="heading"><h1>World map</h1></div>
        <section class="panel">
          <h2>Saved chunks</h2>
          <form id="region-form">
            <label>Dimension <select id="dimension">
              <option value="overworld">Overworld</option>
              <option value="nether">Nether</option>
              <option value="end">The End</option>
            </select></label>
            <label>Region X <input id="region-x" type="number" min="-99999" max="99999" value="0" required></label>
            <label>Region Z <input id="region-z" type="number" min="-99999" max="99999" value="0" required></label>
            <button id="region-submit">Load region</button>
          </form>
          <canvas id="chunk-grid" width="512" height="512" aria-describedby="region-details">Saved chunk grid</canvas>
          <p id="region-details" role="status"></p>
          <p id="chunk-coordinates" class="muted"></p>
        </section>
      </section>

      <section data-panel="backups" hidden>
        <div class="heading"><h1>Backups</h1></div>
        <section class="panel">
          <div class="heading"><h2>Backup history</h2><button id="backup-create" type="button">Create backup</button></div>
          <ul id="backups"></ul>
        </section>
      </section>
      <section data-panel="software" hidden>
        <div class="heading"><h1>Software</h1><span class="eyebrow">Planning only</span></div>
        <div class="columns">
          <section class="panel">
            <h2>Minecraft releases</h2>
            <p id="version-current" class="muted" role="status"></p>
            <p id="update-state" role="status"></p>
            <div class="actions">
              <button id="update-preview" type="button" hidden>Preview add-on compatibility</button>
              <button id="update-install" class="primary" type="button" hidden>Replace server JAR only</button>
            </div>
            <p id="update-preview-state" role="status"></p>
            <ul id="update-preview-results" aria-label="Installed add-on compatibility"></ul>
            <ul id="version-list" aria-label="Available versions"></ul>
          </section>
          <section class="panel">
            <h2>Find mods or plugins</h2>
            <form id="mod-search" class="command-form">
              <label>Search Modrinth <input id="mod-query" type="search" required maxlength="80" placeholder="e.g. Lithium"></label>
              <button id="mod-submit" class="primary">Find projects</button>
            </form>
            <p id="mod-state" class="muted" role="status"></p>
            <ul id="mod-results" aria-label="Modrinth results"></ul>
          </section>
        </div>
        <p class="muted">Nothing is installed or updated here. Check dependencies and back up your world before changing software.</p>
      </section>
      <section data-panel="settings" hidden>
        <div class="heading"><h1>Settings</h1></div>
        <section class="panel">
          <h2>Minecraft and schedules</h2>
          <form id="settings-form">
            <label>Minimum Java heap <input id="java_ram_min" placeholder="2G" required></label>
            <label>Maximum Java heap <input id="java_ram_max" placeholder="4G" required></label>
            <label>Daily backup <input id="backup_time" type="time" required></label>
            <label>Daily restart <input id="restart_time" type="time" required></label>
            <label>Backup retention in days <input id="backup_keep_days" type="number" min="1" max="365" required></label>
            <label>Join address override <input id="custom_ip" maxlength="255" placeholder="Automatic"></label>
            <fieldset>
              <legend>Optional scoreboard overrides</legend>
              <label>Deaths objective <input id="telemetry-deaths" maxlength="16" placeholder="mcbot_deaths"></label>
              <label>Total kills objective <input id="telemetry-kills" maxlength="16" placeholder="mcbot_kills"></label>
              <label>Playtime in ticks objective <input id="telemetry-playtime" maxlength="16" placeholder="mcbot_playtime"></label>
            </fieldset>
            <button id="settings-submit" class="primary">Save settings</button>
          </form>
        </section>
      </section>
    </main>
  </div>
  <script nonce="${nonce}" src="/dashboard.js" defer></script>
</body>
</html>`;
}

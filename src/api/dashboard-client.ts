/// <reference lib="dom" />

((): void => {
  interface ServerStatus {
    status: "online" | "offline";
    ip: string | null;
    installed_version: string;
    installed_platform: string;
    ram_allocated: string;
    active_players: string[];
    player_count: number;
  }

  interface BackupHistory {
    backups: Array<{ filename: string; createdAt?: string; sizeBytes?: number; type: string }>;
  }

  interface PlayerStats {
    username: string;
    rawStatsFound: boolean;
    playTimeHours: number;
    deaths: number;
    mobKills: number;
    playerKills: number;
    blocksMined: number;
    jumps: number;
    live?: {
      sampledAt: string;
      deaths: number | null;
      totalKills: number | null;
      playTimeTicks: number | null;
    } | null;
  }

  interface SavedItem {
    id: string;
    slot: number;
    count: number;
    data?: unknown;
  }

  interface SavedInventory {
    savedAt: string;
    inventory: SavedItem[];
    enderChest: SavedItem[];
  }

  interface DashboardSettings {
    java_ram_min: string;
    java_ram_max: string;
    backup_time: string;
    restart_time: string;
    backup_keep_days: number;
    custom_ip: string | null;
    telemetry_objectives: {
      deaths?: string;
      totalKills?: string;
      playTimeTicks?: string;
    };
  }

  const settingIds = ["java_ram_min", "java_ram_max", "backup_time", "restart_time", "backup_keep_days", "custom_ip"] as const;

  interface WorldRegion {
    dimension: string;
    regionX: number;
    regionZ: number;
    saved: number[];
  }

  const element = <T extends HTMLElement = HTMLElement>(id: string): T => document.getElementById(id) as T;
  const notice = element("notice");
  const controls = Array.from(document.querySelectorAll<HTMLButtonElement>("[data-action]"));
  const navigation = Array.from(document.querySelectorAll<HTMLButtonElement>("[data-view]"));
  const views = Array.from(document.querySelectorAll<HTMLElement>("[data-panel]"));
  let key = "";
  let status: ServerStatus | undefined;
  let unlocked = false;
  let working = false;
  let generation = 0;
  let currentRegion: WorldRegion | undefined;
  const commandInput = element<HTMLInputElement>("console-command");
  const commandForm = element<HTMLFormElement>("console-form");
  const consoleOutput = element("console-output");
  const shortcuts = Array.from(document.querySelectorAll<HTMLButtonElement>("[data-command]"));
  const history: string[] = [];
  let historyIndex = 0;
  let historyDraft = "";

  async function request<T>(pathname: string, method = "GET", body?: unknown): Promise<T> {
    const currentGeneration = generation;
    const response = await fetch(pathname, {
      method,
      headers: {
        Authorization: "Bearer " + key,
        ...(body === undefined ? {} : { "Content-Type": "application/json" })
      },
      body: body === undefined ? undefined : JSON.stringify(body),
      cache: "no-store",
      signal: AbortSignal.timeout(method === "GET" ? 20_000 : 90_000)
    });
    if (currentGeneration !== generation) throw new Error("Session closed.");
    if (response.status === 401) {
      lock();
      notice.textContent = "Enter a valid operator key.";
      throw new Error(notice.textContent);
    }
    const data = await response.json() as { message?: string; error?: string };
    if (!response.ok) throw new Error(data.message || data.error || "Request failed.");
    return data as T;
  }

  function showView(name: string): void {
    for (const button of navigation) {
      if (button.dataset.view === name) button.setAttribute("aria-current", "page");
      else button.removeAttribute("aria-current");
    }
    for (const view of views) view.hidden = view.dataset.panel !== name;
  }

  function lock(): void {
    generation++;
    key = "";
    unlocked = false;
    status = undefined;
    currentRegion = undefined;
    clearConsole();
    element<HTMLFormElement>("moderation-form").reset();
    for (const id of ["moderation-state", "moderation-records", "update-preview-state", "update-preview-results"]) element(id).replaceChildren();
    element<HTMLButtonElement>("update-preview").hidden = true;
    element<HTMLFormElement>("mod-search").reset();
    for (const id of ["version-current", "version-list", "mod-state", "mod-results"]) element(id).replaceChildren();
    const canvas = element<HTMLCanvasElement>("chunk-grid");
    canvas.getContext("2d")?.clearRect(0, 0, canvas.width, canvas.height);
    element("region-details").textContent = "";
    element<HTMLFormElement>("settings-form").reset();
    element("unlock").hidden = false;
    element("dashboard").hidden = true;
    element("toolbar").hidden = true;
    for (const id of ["server", "players", "backups", "stats-result", "inventory-list", "ender-chest", "inventory-status", "chunk-coordinates"]) element(id).replaceChildren();
    for (const id of ["status-pill", "player-count", "join-address", "software", "last-refresh"]) {
      element(id).textContent = "";
    }
    element<HTMLInputElement>("key").value = "";
    element<HTMLInputElement>("username").value = "";
    notice.textContent = "";
    showView("overview");
    element<HTMLInputElement>("key").focus();
  }

  function setControls(): void {
    for (const button of controls) {
      const action = button.dataset.action;
      button.disabled = working || !status || (action === "start" ? status.status === "online" : status.status === "offline");
    }
    for (const button of navigation) button.disabled = working;
    for (const id of ["refresh", "unlock-button", "stats-submit", "region-submit", "settings-submit", "backup-create", "mod-submit", "console-clear", "update-install", "update-preview", "moderation-history"]) {
      element<HTMLButtonElement>(id).disabled = working;
    }
    const online = status?.status === "online";
    element<HTMLButtonElement>("moderation-submit").disabled = working || !online;
    const updateButton = element<HTMLButtonElement>("update-install");
    if (!updateButton.hidden) updateButton.disabled = working || online;
    commandInput.readOnly = working;
    for (const button of [element<HTMLButtonElement>("console-submit"), ...shortcuts]) button.disabled = working || !online;
    element("console-state").textContent = online ? "Server online · ready for commands" : "Minecraft is offline. Start it to run commands.";
  }

  function clearConsole(): void {
    commandForm.reset();
    consoleOutput.replaceChildren();
    history.length = 0;
    historyIndex = 0;
    historyDraft = "";
  }

  function list(target: string, items: HTMLElement[], empty: string): void {
    if (!items.length) {
      const row = document.createElement("li");
      row.className = "empty";
      row.textContent = empty;
      items.push(row);
    }
    element(target).replaceChildren(...items);
  }

  function details(target: string, fields: Array<[string, string | number]>): void {
    element(target).replaceChildren(...fields.flatMap(([label, value]) => {
      const term = document.createElement("dt");
      const detail = document.createElement("dd");
      term.textContent = label;
      detail.textContent = String(value);
      return [term, detail];
    }));
  }

  function showStatus(next: ServerStatus): void {
    status = next;
    const online = next.status === "online";
    const version = next.installed_version === "not_installed" ? "Version unavailable" : next.installed_version;
    const pill = element("status-pill");
    pill.textContent = online ? "Online" : "Offline";
    pill.dataset.state = next.status;
    element("player-count").textContent = String(next.player_count);
    element("join-address").textContent = next.ip || "Unavailable";
    element("software").textContent = next.installed_platform + " · " + version;
    details("server", [
      ["Platform", next.installed_platform],
      ["Minecraft version", version],
      ["Java heap", next.ram_allocated]
    ]);

    list("players", next.active_players.map((name) => {
      const row = document.createElement("li");
      const button = document.createElement("button");
      button.type = "button";
      button.className = "player-button";
      button.textContent = name;
      button.addEventListener("click", () => {
        element<HTMLInputElement>("username").value = name;
        element<HTMLFormElement>("stats").requestSubmit();
      });
      row.append(button);
      return row;
    }), online ? "No players reported." : "Minecraft is offline.");
    element("last-refresh").textContent = "Updated " + new Date().toLocaleTimeString();
    setControls();
  }

  async function refreshBackups(): Promise<void> {
    const { backups } = await request<BackupHistory>("/api/backups");
    list("backups", backups.map((backup) => {
      const row = document.createElement("li");
      const name = document.createElement("strong");
      const metadata = document.createElement("span");
      name.textContent = backup.filename;
      metadata.className = "muted";
      const size = backup.sizeBytes == null ? "" : (backup.sizeBytes / 1024 / 1024).toFixed(1) + " MiB";
      const date = backup.createdAt ? new Date(backup.createdAt).toLocaleString() : "";
      metadata.textContent = [backup.type === "auto" ? "Scheduled" : "Manual", size, date].filter(Boolean).join(" · ");

      const actions = document.createElement("div");
      actions.className = "backup-actions";
      const verify = document.createElement("button");
      verify.type = "button";
      verify.textContent = "Verify";
      const download = document.createElement("button");
      download.type = "button";
      download.textContent = "Download";
      const restore = document.createElement("button");
      restore.type = "button";
      restore.textContent = "Restore";
      const report = document.createElement("p");
      report.className = "backup-report";
      report.setAttribute("role", "status");

      const runBackup = (task: () => Promise<void>) => () => void run(task, false);
      verify.addEventListener("click", runBackup(async () => {
        report.textContent = "Verifying…";
        const result = await request<{ ok: boolean; errors: string[]; regionFiles: number; levelDatBytes: number; entryCount: number }>(
          "/api/backups/verify?" + new URLSearchParams({ filename: backup.filename })
        );
        report.dataset.ok = String(result.ok);
        report.textContent = result.ok
          ? "Verified: " + result.entryCount + " entries, " + result.regionFiles + " region files, level.dat " + result.levelDatBytes + " bytes."
          : "Not restorable: " + result.errors.join(" ");
      }));
      download.addEventListener("click", runBackup(async () => {
        const response = await fetch("/api/backups/download?" + new URLSearchParams({ filename: backup.filename }), {
          headers: { Authorization: "Bearer " + key }
        });
        if (!response.ok) throw new Error(response.status === 401 ? "Enter a valid operator key." : "Download failed.");
        const blob = await response.blob();
        const url = URL.createObjectURL(blob);
        const anchor = document.createElement("a");
        anchor.href = url;
        anchor.download = backup.filename;
        anchor.click();
        window.setTimeout(() => URL.revokeObjectURL(url), 10_000);
        report.dataset.ok = "true";
        report.textContent = "Downloaded " + backup.filename;
      }));
      restore.addEventListener("click", runBackup(async () => {
        if (!window.confirm("Restore " + backup.filename + " over the current world?\n\nMinecraft must be stopped. The current world is kept next to it with a .pre-restore name.")) return;
        report.textContent = "Restoring…";
        const result = await request<{ success: boolean; message: string }>("/api/backups/restore", "POST", { filename: backup.filename });
        report.dataset.ok = String(result.success);
        report.textContent = result.message;
      }));

      actions.append(verify, download, restore);
      row.append(name, metadata, actions, report);
      return row;
    }), "No backups have been recorded.");
  }

  async function refreshRegion(): Promise<void> {
    const dimension = element<HTMLSelectElement>("dimension").value;
    const x = element<HTMLInputElement>("region-x").value;
    const z = element<HTMLInputElement>("region-z").value;
    const params = new URLSearchParams({ dimension, x, z });
    const region = await request<WorldRegion>("/api/world/region?" + params);
    const canvas = element<HTMLCanvasElement>("chunk-grid");
    const context = canvas.getContext("2d");
    if (!context) throw new Error("The browser could not draw the chunk grid.");
    currentRegion = region;
    const size = canvas.width / 32;

    context.fillStyle = "#0e1511";
    context.fillRect(0, 0, canvas.width, canvas.height);
    context.fillStyle = "#74b589";
    for (const slot of region.saved) {
      context.fillRect((slot % 32) * size, Math.floor(slot / 32) * size, size - 1, size - 1);
    }
    context.strokeStyle = "#273a2e";
    context.beginPath();
    for (let i = 0; i <= 32; i++) {
      const line = i * size - 0.5;
      context.moveTo(line, 0);
      context.lineTo(line, canvas.height);
      context.moveTo(0, line);
      context.lineTo(canvas.width, line);
    }
    context.stroke();
    element("region-details").textContent = region.saved.length + " of 1,024 chunks saved";
  }

  function showSettings(settings: DashboardSettings): void {
    for (const id of settingIds) {
      element<HTMLInputElement>(id).value = String(settings[id] ?? "");
    }
    element<HTMLInputElement>("telemetry-deaths").value = settings.telemetry_objectives.deaths ?? "";
    element<HTMLInputElement>("telemetry-kills").value = settings.telemetry_objectives.totalKills ?? "";
    element<HTMLInputElement>("telemetry-playtime").value = settings.telemetry_objectives.playTimeTicks ?? "";
  }

  async function refreshSettings(): Promise<void> {
    showSettings(await request<DashboardSettings>("/api/settings"));
  }

  async function refresh(): Promise<void> {
    showStatus(await request<ServerStatus>("/api/status"));
    if (!unlocked) {
      unlocked = true;
      element("unlock").hidden = true;
      element("dashboard").hidden = false;
      element("toolbar").hidden = false;
      element("view-overview").focus();
    }
    if (element("view-backups").getAttribute("aria-current")) await refreshBackups();
    if (element("view-world").getAttribute("aria-current")) await refreshRegion();
    if (element("view-settings").getAttribute("aria-current")) await refreshSettings();
    if (element("view-software").getAttribute("aria-current")) await refreshVersions();
  }

  async function run(task: () => Promise<string | void>, showProgress = true): Promise<void> {
    if (working) return;
    working = true;
    const currentGeneration = generation;
    setControls();
    if (showProgress) notice.textContent = "Working…";
    try {
      const message = await task();
      if (generation === currentGeneration && (showProgress || message)) notice.textContent = message || "";
    } catch (error) {
      if (generation === currentGeneration) notice.textContent = error instanceof Error ? error.message : "Request failed.";
    } finally {
      working = false;
      setControls();
    }
  }

  element<HTMLFormElement>("unlock").addEventListener("submit", (event) => {
    event.preventDefault();
    key = element<HTMLInputElement>("key").value.trim();
    element<HTMLInputElement>("key").value = "";
    void run(refresh);
  });
  element("refresh").addEventListener("click", () => void run(refresh));
  element("lock").addEventListener("click", lock);

  for (const button of navigation) {
    button.addEventListener("click", () => {
      notice.textContent = "";
      showView(button.dataset.view || "overview");
      if (button.dataset.view === "backups") void run(refreshBackups);
      if (button.dataset.view === "world") void run(refreshRegion);
      if (button.dataset.view === "settings") void run(refreshSettings);
      if (button.dataset.view === "software") void run(refreshVersions, false);
      if (button.dataset.view === "console") commandInput.focus();
    });
  }

  for (const button of controls) {
    button.addEventListener("click", () => {
      const action = button.dataset.action;
      if (!action || (action !== "start" && !window.confirm(action === "stop"
        ? "Stop the Minecraft server?"
        : "Restart the Minecraft server?"))) return;
      void run(async () => {
        const result = await request<{ message: string }>("/api/server/" + action, "POST");
        await refresh();
        return result.message;
      });
    });
  }

  function addConsoleResult(command: string, response: string, failed = false): void {
    const row = document.createElement("li");
    const time = document.createElement("time");
    const now = new Date();
    time.dateTime = now.toISOString();
    time.textContent = now.toLocaleTimeString();
    const prompt = document.createElement("pre");
    prompt.textContent = "> " + command;
    const output = document.createElement("pre");
    output.textContent = response.length > 12_000 ? response.slice(0, 12_000) + "\n[Output truncated]" : response || "No text returned by Minecraft.";
    row.toggleAttribute("data-error", failed);
    row.append(time, prompt, output);
    consoleOutput.append(row);
    if (consoleOutput.childElementCount > 40) consoleOutput.firstElementChild?.remove();
    consoleOutput.scrollTop = consoleOutput.scrollHeight;
  }

  for (const button of shortcuts) button.addEventListener("click", () => {
    commandInput.value = button.dataset.command ?? "";
    commandInput.focus();
  });
  element("console-clear").addEventListener("click", () => {
    clearConsole();
    notice.textContent = "";
    commandInput.focus();
  });
  commandInput.addEventListener("keydown", (event) => {
    if (!history.length || working || (event.key !== "ArrowUp" && event.key !== "ArrowDown")) return;
    event.preventDefault();
    if (historyIndex === history.length) historyDraft = commandInput.value;
    historyIndex = Math.max(0, Math.min(history.length, historyIndex + (event.key === "ArrowUp" ? -1 : 1)));
    commandInput.value = history[historyIndex] ?? historyDraft;
  });
  commandForm.addEventListener("submit", (event) => {
    event.preventDefault();
    if (!unlocked || working || status?.status !== "online") return;
    const command = commandInput.value.trim().replace(/^\//, "");
    if (!command || command.length > 512 || /[\x00-\x1f\x7f]/.test(command)) {
      notice.textContent = "Enter a single Minecraft command of up to 512 characters.";
      return;
    }
    if (command !== "list" && command !== "seed" && !window.confirm("Send this command to the Minecraft server?\n\n" + command)) return;
    const session = generation;
    history.push(command);
    if (history.length > 40) history.shift();
    historyIndex = history.length;
    historyDraft = "";
    commandInput.value = "";
    commandInput.focus();
    void run(async () => {
      try {
        const result = await request<{ response: string }>("/api/rcon", "POST", { command });
        addConsoleResult(command, result.response);
        return "Command response received.";
      } catch (error) {
        if (session === generation) {
          addConsoleResult(command, error instanceof Error ? error.message : "Command failed.", true);
          return "No successful response. Check server state before retrying.";
        }
        return;
      }
    });
  });

  async function refreshVersions(): Promise<void> {
    element("version-current").textContent = "Checking available releases…";
    element("version-list").replaceChildren();
    element("update-state").textContent = "";
    element("update-preview-state").textContent = "";
    element("update-preview-results").replaceChildren();
    element<HTMLButtonElement>("update-preview").hidden = true;
    element("update-state").removeAttribute("data-update");
    element<HTMLButtonElement>("update-install").hidden = true;
    const session = generation;
    try {
      const { platform, installedVersion, versions } = await request<{ platform: string; installedVersion: string | null; versions: string[] }>("/api/software/versions");
      element("version-current").textContent = platform + " · " + (installedVersion || "Not installed");
      list("version-list", versions.map((version) => {
        const row = document.createElement("li");
        row.textContent = version + (version === installedVersion ? " · Installed" : "");
        return row;
      }), "No releases available.");
      await showUpdateState(platform, installedVersion);
    } catch (error) {
      if (session === generation) element("version-current").textContent = error instanceof Error ? error.message : "Version list unavailable.";
    }
  }

  async function showUpdateState(platform: string, installedVersion: string | null): Promise<void> {
    const session = generation;
    try {
      const check = await request<{ latestVersion: string | null; updateAvailable: boolean; serverRunning: boolean }>("/api/software/update");
      if (session !== generation) return;
      if (!installedVersion) {
        element("update-state").textContent = "No installed version is recorded, so updates cannot be compared.";
        return;
      }
      if (!check.latestVersion) {
        element("update-state").textContent = "The newest release could not be checked right now.";
        return;
      }
      if (!check.updateAvailable) {
        element("update-state").textContent = platform + " " + installedVersion + " matches the newest release.";
        return;
      }
      element("update-state").textContent = "Update available: " + installedVersion + " → " + check.latestVersion + ".";
      element("update-state").dataset.update = "true";
      const button = element<HTMLButtonElement>("update-install");
      button.textContent = check.serverRunning ? "Stop Minecraft to replace its JAR" : "Replace server JAR only: " + check.latestVersion;
      button.disabled = check.serverRunning || working;
      button.hidden = false;
      button.dataset.version = check.latestVersion;
      element<HTMLButtonElement>("update-preview").hidden = false;
    } catch (error) {
      if (session === generation) element("update-state").textContent = error instanceof Error ? error.message : "Update check unavailable.";
    }
  }

  element<HTMLFormElement>("mod-search").addEventListener("submit", (event) => {
    event.preventDefault();
    const query = element<HTMLInputElement>("mod-query").value.trim();
    if (working || !unlocked || !query) return;
    const session = generation;
    element("mod-results").replaceChildren();
    element("mod-state").textContent = "Searching Modrinth…";
    void run(async () => {
      try {
        const { projects } = await request<{ projects: Array<{ id: string; title: string; description: string }> }>("/api/software/mods?" + new URLSearchParams({ q: query }));
        list("mod-results", projects.map((project) => {
          const row = document.createElement("li");
          const link = document.createElement("a");
          link.href = "https://modrinth.com/project/" + encodeURIComponent(project.id);
          link.target = "_blank";
          link.rel = "noopener noreferrer";
          link.textContent = project.title;
          const description = document.createElement("span");
          description.className = "muted";
          description.textContent = project.description;
          row.append(link, description);
          return row;
        }), "No matching projects.");
        element("mod-state").textContent = projects.length + " matching projects. Check individual files and dependencies before installing.";
      } catch (error) {
        if (session === generation) element("mod-state").textContent = error instanceof Error ? error.message : "Search unavailable.";
      }
    }, false);
  });

  function inventoryRows(items: SavedItem[]): HTMLElement[] {
    return items.map((item) => {
      const row = document.createElement("li");
      const summary = document.createElement("strong");
      summary.textContent = item.count + " × " + item.id;
      const slot = document.createElement("span");
      slot.className = "muted";
      const namedSlots: Record<number, string> = { "-106": "Offhand", 100: "Boots", 101: "Leggings", 102: "Chestplate", 103: "Helmet" };
      slot.textContent = namedSlots[item.slot] || "Slot " + item.slot;
      row.append(summary, slot);
      if (item.data) {
        const details = document.createElement("details");
        const label = document.createElement("summary");
        const tags = document.createElement("pre");
        label.textContent = "Item NBT";
        tags.textContent = JSON.stringify(item.data, null, 2);
        details.append(label, tags);
        row.append(details);
      }
      return row;
    });
  }

  async function loadModerationHistory(): Promise<void> {
    const session = generation;
    const result = await request<{ records: Array<{ action: string; player: string; status: string; actor: string; timestamp: string; response?: string }> }>("/api/moderation");
    if (session !== generation) return;
    list("moderation-records", result.records.map((record) => {
      const row = document.createElement("li");
      row.textContent = new Date(record.timestamp).toLocaleString() + " · " + record.actor + " · " + record.action + " " + record.player + " · " + record.status + (record.response ? ": " + record.response : "");
      return row;
    }), "No moderation actions recorded yet.");
  }
  element("moderation-history").addEventListener("click", () => { void run(loadModerationHistory); });
  element<HTMLFormElement>("moderation-form").addEventListener("submit", (event) => {
    event.preventDefault();
    if (working || status?.status !== "online") return;
    const player = element<HTMLInputElement>("moderation-player").value;
    const select = element<HTMLSelectElement>("moderation-action");
    const action = select.value;
    if (!window.confirm(select.selectedOptions[0]?.textContent + " — " + player + "?")) return;
    const session = generation;
    element("moderation-state").textContent = "Sending to Minecraft…";
    void run(async () => {
      try {
        const result = await request<{ transportSuccess: boolean; response: string }>("/api/moderation", "POST", { action, player });
        if (session !== generation) return;
        element("moderation-state").textContent = result.transportSuccess
          ? result.response || "Minecraft replied without output."
          : "No reliable response. Verify the result before retrying.";
      } catch (error) {
        if (session === generation) element("moderation-state").textContent = error instanceof Error ? error.message : "Moderation failed.";
        return;
      }
      await loadModerationHistory();
    });
  });

  element<HTMLFormElement>("stats").addEventListener("submit", (event) => {
    event.preventDefault();
    const username = element<HTMLInputElement>("username").value;
    for (const id of ["stats-result", "inventory-list", "ender-chest", "inventory-status"]) element(id).replaceChildren();
    void run(async () => {
      const playerPath = "/api/players/" + encodeURIComponent(username);
      const [stats, items] = await Promise.allSettled([
        request<PlayerStats>(playerPath + "/stats"),
        request<SavedInventory>(playerPath + "/inventory")
      ]);
      if (!unlocked) return;
      if (stats.status === "fulfilled") {
        const player = stats.value;
        const fields: Array<[string, string | number]> = player.rawStatsFound ? [
          ["Player", player.username],
          ["Playtime", player.playTimeHours + " hours"],
          ["Deaths", player.deaths],
          ["Mob kills", player.mobKills],
          ["Player kills", player.playerKills],
          ["Blocks mined", player.blocksMined],
          ["Jumps", player.jumps]
        ] : [["Player", username], ["Saved stats", "Unavailable"]];
        if (player.live) {
          const { sampledAt, deaths, totalKills, playTimeTicks } = player.live;
          fields.push(["Live scoreboard sample", new Date(sampledAt).toLocaleTimeString()]);
          if (deaths !== null) fields.push(["Tracked deaths", deaths]);
          if (totalKills !== null) fields.push(["Tracked total kills", totalKills]);
          if (playTimeTicks !== null) fields.push(["Tracked playtime", (playTimeTicks / 72_000).toFixed(1) + " hours"]);
        }
        details("stats-result", fields);
      } else {
        details("stats-result", [["Player", username], ["Stats", "Unavailable"]]);
      }
      if (items.status === "fulfilled") {
        const snapshot = items.value;
        element("inventory-status").textContent = "Saved " + new Date(snapshot.savedAt).toLocaleString();
        list("inventory-list", inventoryRows(snapshot.inventory), "Inventory is empty.");
        list("ender-chest", inventoryRows(snapshot.enderChest), "Ender Chest is empty.");
      } else {
        element("inventory-status").textContent = items.reason instanceof Error
          ? items.reason.message
          : "Saved inventory is unavailable.";
      }
    });
  });

  element<HTMLFormElement>("region-form").addEventListener("submit", (event) => {
    event.preventDefault();
    void run(refreshRegion);
  });
  const canvas = element<HTMLCanvasElement>("chunk-grid");
  canvas.addEventListener("pointermove", (event) => {
    if (!currentRegion) return;
    const boundary = canvas.getBoundingClientRect();
    const x = Math.floor((event.clientX - boundary.left) / boundary.width * 32);
    const z = Math.floor((event.clientY - boundary.top) / boundary.height * 32);
    const chunkX = currentRegion.regionX * 32 + x;
    const chunkZ = currentRegion.regionZ * 32 + z;
    element("chunk-coordinates").textContent = "Chunk " + chunkX + ", " + chunkZ
      + " · Block " + chunkX * 16 + ", " + chunkZ * 16;
  });

  element<HTMLFormElement>("settings-form").addEventListener("submit", (event) => {
    event.preventDefault();
    const getValue = (id: string) => element<HTMLInputElement>(id).value.trim();
    const settings: DashboardSettings = {
      java_ram_min: getValue("java_ram_min").toUpperCase(),
      java_ram_max: getValue("java_ram_max").toUpperCase(),
      backup_time: getValue("backup_time"),
      restart_time: getValue("restart_time"),
      backup_keep_days: Number(getValue("backup_keep_days")),
      custom_ip: getValue("custom_ip") || null,
      telemetry_objectives: {
        deaths: getValue("telemetry-deaths") || undefined,
        totalKills: getValue("telemetry-kills") || undefined,
        playTimeTicks: getValue("telemetry-playtime") || undefined
      }
    };
    void run(async () => {
      showSettings(await request<DashboardSettings>("/api/settings", "PATCH", settings));
      return "Settings saved. Heap changes take effect after Minecraft restarts.";
    });
  });

  element("update-preview").addEventListener("click", () => {
    const version = element<HTMLButtonElement>("update-install").dataset.version;
    if (!version || working) return;
    element("update-preview-state").textContent = "";
    element("update-preview-results").replaceChildren();
    void run(async () => {
      const session = generation;
      const report = await request<{ blocked: boolean; addons: Array<{ installedFile: string; status: string; reason?: string; candidateFile?: string; candidateVersion?: string }> }>(
        "/api/software/upgrade-preview?" + new URLSearchParams({ version })
      );
      if (session !== generation) return;
      element("update-preview-state").textContent = report.blocked
        ? "Some add-ons need review. No files were changed."
        : "Preview only. A matching release does not prove that the server will boot.";
      list("update-preview-results", report.addons.map((addon) => {
        const row = document.createElement("li");
        row.textContent = addon.installedFile + ": " + (addon.reason ?? (addon.candidateFile + " · " + addon.candidateVersion));
        return row;
      }), "No installed add-ons found for this platform.");
    });
  });

  element("update-install").addEventListener("click", () => {
    const button = element<HTMLButtonElement>("update-install");
    const version = button.dataset.version;
    if (!version || working) return;
    if (!window.confirm("Replace the server JAR with Minecraft " + version + "?\n\nThis does not update add-ons or back up your world. The server must be stopped; nothing starts automatically.")) return;
    void run(async () => {
      const result = await request<{ success: boolean; message: string }>("/api/software/install", "POST", { version });
      await refresh();
      await refreshVersions();
      return result.message;
    });
  });

  element("backup-create").addEventListener("click", () => void run(async () => {
    const backup = await request<{ filename: string }>("/api/backups", "POST", { name: "dashboard" });
    await refreshBackups();
    return "Backup created. " + backup.filename;
  }));

  window.setInterval(() => {
    if (!unlocked || document.hidden) return;
    void run(async () => {
      showStatus(await request<ServerStatus>("/api/status"));
      if (element("view-world").getAttribute("aria-current") && currentRegion) await refreshRegion();
    }, false);
  }, 15_000);
})();

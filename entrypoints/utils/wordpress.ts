/**
 * WordPress integration: shows the running timer in the WordPress admin bar and
 * starts a timer on the project "Onderhoud: {domain}" of the current website.
 * Needs the maintenance timer endpoint of the Loeihard solidtime fork, which
 * creates that project when it doesn't exist yet.
 */

import {
  accessToken,
  endpoint,
  ready,
  refreshAccessToken,
  refreshToken,
} from "./oauth";

export const ITEM_ID = "wp-admin-bar-solidtime-timer";
const STATE_KEY = "wordpress_timer_state";
const STYLE_ID = "solidtime-wordpress-style";
const POLL_INTERVAL_MS = 60_000;
// A page load or returning to the tab picks up timers started elsewhere
const PAGE_MAX_AGE_MS = 5_000;

export const PROJECT_PREFIX = "Onderhoud: ";

const DOMAIN_PATTERN =
  /^(?=.{1,200}$)([a-z0-9]([a-z0-9-]{0,61}[a-z0-9])?\.)+[a-z][a-z0-9-]{0,61}[a-z0-9]$/;

/**
 * The domain in "Onderhoud: {domain}", with the same rules as the server:
 * lowercase, without "www.", a host name with a dot (no localhost or IP).
 */
export function maintenanceDomain(hostname: string): string | null {
  let domain = hostname.trim().toLowerCase().replace(/\.$/, "");
  if (domain.startsWith("www.")) {
    domain = domain.slice(4);
  }
  return DOMAIN_PATTERN.test(domain) ? domain : null;
}

export function formatElapsed(totalSeconds: number): string {
  const seconds = Math.max(0, Math.floor(totalSeconds));
  const h = Math.floor(seconds / 3600);
  const m = Math.floor((seconds % 3600) / 60);
  const s = seconds % 60;
  return `${h}:${String(m).padStart(2, "0")}:${String(s).padStart(2, "0")}`;
}

export interface Timer {
  id: string;
  start: string;
  projectName: string | null;
  projectColor: string | null;
}

export interface TimerState {
  loggedIn: boolean;
  timer: Timer | null;
  error: string | null;
  updatedAt: number;
}

type Action = "start" | "switch" | "stop" | "openApp" | "refresh" | "login";

interface MenuItem {
  label: string;
  action: Action | null;
}

interface MenuModel {
  label: string;
  title: string;
  running: boolean;
  color: string | null;
  primary: Action | null;
  items: MenuItem[];
}

/** What the admin bar item shows for a timer state on a website */
export function menuModel(
  state: TimerState | null,
  domain: string | null,
  now: number,
): MenuModel {
  if (state === null) {
    return { label: "solidtime", title: "solidtime", running: false, color: null, primary: null, items: [] };
  }
  if (!state.loggedIn) {
    return {
      label: "solidtime: inloggen",
      title: "Log in via het solidtime-icoon in de werkbalk van je browser",
      running: false,
      color: null,
      primary: "login",
      items: [],
    };
  }

  const items: MenuItem[] = [];
  if (state.error !== null) {
    items.push({ label: `⚠ ${state.error}`, action: null });
    items.push({ label: "Opnieuw proberen", action: "refresh" });
  }

  const project = domain !== null ? PROJECT_PREFIX + domain : null;
  const timer = state.timer;
  if (timer !== null) {
    const elapsed = formatElapsed((now - Date.parse(timer.start)) / 1000);
    const name = timer.projectName ?? "Geen project";
    items.push({ label: "Timer stoppen", action: "stop" });
    if (project !== null && timer.projectName !== project) {
      items.push({ label: `Wisselen naar ${project}`, action: "switch" });
    }
    items.push({ label: "Open solidtime", action: "openApp" });
    return {
      label: `${elapsed} · ${name}`,
      title: `Timer loopt: ${name}`,
      running: true,
      color: timer.projectColor,
      primary: null,
      items,
    };
  }

  if (project !== null) {
    items.push({ label: `Start timer op ${project}`, action: "start" });
  }
  items.push({ label: "Open solidtime", action: "openApp" });
  return {
    label: project !== null ? "Onderhoud starten" : "Geen timer",
    title: project !== null ? `Start timer op ${project}` : "Er loopt geen timer",
    running: false,
    color: null,
    primary: project !== null ? "start" : null,
    items,
  };
}

// API

class ApiError extends Error {
  constructor(
    message: string,
    readonly status: number,
    readonly key: string | null,
  ) {
    super(message);
  }
}

interface TimerResponse {
  data: { id: string; start: string } | null;
  project: { name: string; color: string } | null;
}

async function organizationId(): Promise<string | null> {
  const storage = await browser.storage.local.get<{
    current_organization_id?: string;
  }>("current_organization_id");
  return storage.current_organization_id ?? null;
}

async function request<T>(
  method: string,
  path: string,
  body?: unknown,
): Promise<T> {
  const send = () =>
    fetch(`${endpoint.value}/api/v1${path}`, {
      method,
      headers: {
        Accept: "application/json",
        Authorization: `Bearer ${accessToken.value}`,
        ...(body !== undefined ? { "Content-Type": "application/json" } : {}),
      },
      body: body !== undefined ? JSON.stringify(body) : undefined,
    });

  let response: Response;
  try {
    response = await send();
    if (response.status === 401 && refreshToken.value) {
      await refreshAccessToken();
      response = await send();
    }
  } catch (error) {
    if (error instanceof Error && error.message.includes("logged out")) {
      throw new ApiError("Je bent uitgelogd", 401, null);
    }
    throw new ApiError("solidtime is niet bereikbaar", 0, null);
  }

  const json = (await response.json().catch(() => null)) as {
    message?: string;
    key?: string;
  } | null;
  if (!response.ok) {
    const message =
      response.status === 401
        ? "Je bent uitgelogd"
        : response.status === 404
          ? "Deze solidtime-server heeft geen onderhoudstimer"
          : (json?.message ?? `Fout ${response.status}`);
    throw new ApiError(message, response.status, json?.key ?? null);
  }
  return json as T;
}

function toTimer(response: TimerResponse): Timer | null {
  if (response.data === null) {
    return null;
  }
  return {
    id: response.data.id,
    start: response.data.start,
    projectName: response.project?.name ?? null,
    projectColor: response.project?.color ?? null,
  };
}

// State, shared between tabs through browser.storage

let state: TimerState | null = null;
let onState: (() => void) | null = null;

async function saveState(next: TimerState): Promise<void> {
  state = next;
  onState?.();
  await browser.storage.local.set({ [STATE_KEY]: next });
}

async function refresh(): Promise<void> {
  await ready;
  const organization = await organizationId();
  if (!accessToken.value || organization === null) {
    await saveState({ loggedIn: false, timer: null, error: null, updatedAt: Date.now() });
    return;
  }
  try {
    const response = await request<TimerResponse>(
      "GET",
      `/organizations/${organization}/maintenance-timer`,
    );
    await saveState({ loggedIn: true, timer: toTimer(response), error: null, updatedAt: Date.now() });
  } catch (error) {
    // Keep the last known timer, so a network hiccup doesn't hide it
    await saveState({
      loggedIn: !(error instanceof ApiError && error.status === 401),
      timer: state?.timer ?? null,
      error: error instanceof Error ? error.message : "Onbekende fout",
      updatedAt: Date.now(),
    });
  }
}

async function refreshIfStale(maxAge: number): Promise<void> {
  if (state === null) {
    const stored = await browser.storage.local.get<Record<string, TimerState>>(STATE_KEY);
    state = stored[STATE_KEY] ?? null;
    onState?.();
  }
  if (state === null || Date.now() - state.updatedAt > maxAge) {
    await refresh();
  }
}

async function start(domain: string, stopRunning: boolean): Promise<void> {
  const organization = await organizationId();
  const response = await request<TimerResponse>(
    "POST",
    `/organizations/${organization}/maintenance-timer`,
    { domain, stop_running: stopRunning },
  );
  await saveState({ loggedIn: true, timer: toTimer(response), error: null, updatedAt: Date.now() });
}

async function stop(): Promise<void> {
  const organization = await organizationId();
  await request("POST", `/organizations/${organization}/maintenance-timer/stop`);
  await saveState({ loggedIn: true, timer: null, error: null, updatedAt: Date.now() });
}

// Admin bar item

const STYLE = `
#wpadminbar #${ITEM_ID} > .ab-item { display: flex; align-items: center; gap: 6px; font-variant-numeric: tabular-nums; }
#wpadminbar #${ITEM_ID} .st-dot { width: 8px; height: 8px; border-radius: 50%; flex: none; box-sizing: border-box; border: 1.5px solid #8c8f94; }
#wpadminbar #${ITEM_ID}.st-running .st-dot { border: 0; background: #00a32a; animation: st-pulse 2s ease-in-out infinite; }
#wpadminbar #${ITEM_ID}.st-error .st-dot { border: 0; background: #d63638; }
#wpadminbar #${ITEM_ID} .st-label { max-width: 320px; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
#wpadminbar #${ITEM_ID}.hover > .ab-sub-wrapper { display: block; }
#wpadminbar #${ITEM_ID} .ab-submenu:empty { display: none; }
#wpadminbar #${ITEM_ID} .st-message { color: #f0b849; white-space: normal; max-width: 280px; height: auto; line-height: 1.4; padding: 4px 10px; }
@keyframes st-pulse { 50% { opacity: .35; } }
@media (prefers-reduced-motion: reduce) { #wpadminbar #${ITEM_ID}.st-running .st-dot { animation: none; } }
`;

export function initializeWordPress(): void {
  const container = document.getElementById("wp-admin-bar-top-secondary");
  if (container === null || document.getElementById(ITEM_ID) !== null) {
    return;
  }
  const domain = maintenanceDomain(location.hostname);
  let busy = false;
  let renderedItems = "";

  if (!document.getElementById(STYLE_ID)) {
    const style = document.createElement("style");
    style.id = STYLE_ID;
    style.textContent = STYLE;
    document.head.append(style);
  }

  const root = document.createElement("li");
  root.id = ITEM_ID;
  root.className = "menupop";
  const link = document.createElement("a");
  link.className = "ab-item";
  link.href = "#";
  link.setAttribute("role", "button");
  const dot = document.createElement("span");
  dot.className = "st-dot";
  const label = document.createElement("span");
  label.className = "st-label";
  link.append(dot, label);
  const wrapper = document.createElement("div");
  wrapper.className = "ab-sub-wrapper";
  const submenu = document.createElement("ul");
  submenu.className = "ab-submenu";
  wrapper.append(submenu);
  root.append(link, wrapper);
  // Admin bar items to the right come first in the DOM: this puts the timer left of "Howdy"
  container.append(root);

  root.addEventListener("mouseenter", () => root.classList.add("hover"));
  root.addEventListener("mouseleave", () => root.classList.remove("hover"));
  link.addEventListener("click", (event) => {
    event.preventDefault();
    const primary = menuModel(state, domain, Date.now()).primary;
    if (primary !== null) {
      void run(primary);
    } else {
      root.classList.toggle("hover");
    }
  });

  function render(): void {
    const model = menuModel(state, domain, Date.now());
    label.textContent = busy ? "Bezig…" : model.label;
    root.title = model.title;
    root.classList.toggle("st-running", model.running);
    root.classList.toggle("st-error", state?.error != null);
    dot.style.backgroundColor = model.running ? (model.color ?? "") : "";

    const key = JSON.stringify(model.items);
    if (key === renderedItems) {
      return;
    }
    renderedItems = key;
    submenu.replaceChildren(
      ...model.items.map((item) => {
        const li = document.createElement("li");
        const action = item.action;
        const el = document.createElement(action !== null ? "a" : "div");
        el.className = action !== null ? "ab-item" : "ab-item ab-empty-item st-message";
        el.textContent = item.label;
        if (action !== null) {
          (el as HTMLAnchorElement).href = "#";
          el.addEventListener("click", (event) => {
            event.preventDefault();
            root.classList.remove("hover");
            void run(action);
          });
        }
        li.append(el);
        return li;
      }),
    );
  }

  async function run(action: Action): Promise<void> {
    if (busy) {
      return;
    }
    if (action === "login") {
      alert("Log in bij solidtime via het solidtime-icoon in de werkbalk van je browser.");
      return;
    }
    if (action === "openApp") {
      await ready;
      window.open(`${endpoint.value}/time`, "_blank", "noopener");
      return;
    }
    busy = true;
    render();
    try {
      if (action === "refresh") {
        await refresh();
      } else if (action === "stop") {
        await stop();
      } else if (domain !== null) {
        const project = PROJECT_PREFIX + domain;
        if (action === "switch" && !confirm(`Huidige timer stoppen en starten op ${project}?`)) {
          return;
        }
        try {
          await start(domain, action === "switch");
        } catch (error) {
          if (!(error instanceof ApiError) || error.key !== "time_entry_still_running") {
            throw error;
          }
          // A timer was started elsewhere in the meantime
          await refresh();
          const running = state?.timer?.projectName ?? "een ander project";
          if (confirm(`Er loopt al een timer op ${running}. Stoppen en starten op ${project}?`)) {
            await start(domain, true);
          }
        }
      }
    } catch (error) {
      alert(`solidtime: ${error instanceof Error ? error.message : "Onbekende fout"}`);
    } finally {
      busy = false;
      render();
    }
  }

  onState = render;
  render();
  void refreshIfStale(PAGE_MAX_AGE_MS);
  window.setInterval(render, 1000);
  window.setInterval(() => {
    if (document.visibilityState === "visible") {
      void refreshIfStale(POLL_INTERVAL_MS - 1000);
    }
  }, POLL_INTERVAL_MS);
  document.addEventListener("visibilitychange", () => {
    if (document.visibilityState === "visible") {
      void refreshIfStale(PAGE_MAX_AGE_MS);
    }
  });

  browser.storage.onChanged.addListener((changes, area) => {
    if (area !== "local") {
      return;
    }
    if (changes[STATE_KEY]?.newValue) {
      state = changes[STATE_KEY].newValue as TimerState;
      render();
    }
    // Logging in or out, or switching organization in the popup
    if (changes.access_token || changes.current_organization_id) {
      void refresh();
    }
  });
}

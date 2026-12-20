import {
  test as base,
  chromium,
  expect,
  type BrowserContext,
  type Page,
} from "@playwright/test";
import { readFileSync } from "node:fs";
import path from "node:path";

const extensionPath = path.resolve(import.meta.dirname, "../.output/chrome-mv3");
const adminBarPage = readFileSync(
  path.resolve(import.meta.dirname, "fixtures", "wordpress-admin-bar.html"),
  "utf8",
);

// Only used inside the extension's service worker
declare const chrome: {
  storage: { local: { set(items: Record<string, string>): Promise<void> } };
};

const ORGANIZATION_ID = "9c4b4b5e-3f2a-4d7e-9a51-1d7c0f3e6a01";
const SELF_HOSTED = "https://time.example.com";
const SITE = "https://www.voorbeeld.nl";
const ITEM = "#wp-admin-bar-solidtime-timer";

interface Entry {
  id: string;
  start: string;
  projectName: string | null;
}

/** A fake solidtime with the maintenance timer endpoints of the fork */
class FakeSolidtime {
  active: Entry | null = null;
  starts: Record<string, unknown>[] = [];
  stops = 0;

  async install(context: BrowserContext, base: string) {
    const timer = `/api/v1/organizations/${ORGANIZATION_ID}/maintenance-timer`;
    await context.route(`${base}/api/**`, async (route) => {
      const request = route.request();
      const url = new URL(request.url());
      const headers = {
        "access-control-allow-origin": "*",
        "access-control-allow-headers": "*",
        "access-control-allow-methods": "GET, POST, PUT, PATCH, DELETE, OPTIONS",
      };
      const json = (status: number, body: unknown) =>
        route.fulfill({ status, headers, contentType: "application/json", body: JSON.stringify(body) });
      const current = () => ({
        data: this.active ? { id: this.active.id, start: this.active.start, organization_id: ORGANIZATION_ID } : null,
        project: this.active?.projectName ? { id: "p1", name: this.active.projectName, color: "#ef5350" } : null,
      });

      if (request.method() === "OPTIONS") {
        return route.fulfill({ status: 204, headers });
      }
      if (request.headers()["authorization"] !== "Bearer test-access-token") {
        return json(401, { message: "Unauthenticated." });
      }
      if (url.pathname === timer && request.method() === "GET") {
        return json(200, current());
      }
      if (url.pathname === timer && request.method() === "POST") {
        const body = request.postDataJSON();
        this.starts.push(body);
        if (this.active && !body.stop_running) {
          return json(400, { error: true, key: "time_entry_still_running", message: "Er loopt nog een timer" });
        }
        this.active = { id: `entry-${this.starts.length}`, start: new Date().toISOString(), projectName: `Onderhoud: ${body.domain}` };
        return json(201, current());
      }
      if (url.pathname === `${timer}/stop`) {
        this.stops++;
        this.active = null;
        return json(200, { data: null, project: null });
      }
      return json(404, { message: `Not mocked: ${request.method()} ${url.pathname}` });
    });
  }
}

const test = base.extend<{ context: BrowserContext; api: FakeSolidtime; page: Page; dialogs: string[] }>({
  context: async ({}, use) => {
    const context = await chromium.launchPersistentContext("", {
      channel: "chromium",
      args: [`--disable-extensions-except=${extensionPath}`, `--load-extension=${extensionPath}`],
    });
    let [worker] = context.serviceWorkers();
    worker ??= await context.waitForEvent("serviceworker");
    await worker.evaluate(
      ([organizationId, endpoint]) =>
        chrome.storage.local.set({
          access_token: "test-access-token",
          refresh_token: "",
          current_organization_id: organizationId,
          // Written by the popup for a self-hosted instance
          instance_endpoint: endpoint,
        }),
      [ORGANIZATION_ID, SELF_HOSTED],
    );
    await context.route(`${SITE}/**`, (route) =>
      route.fulfill({ contentType: "text/html", body: adminBarPage }),
    );
    await use(context);
    await context.close();
  },
  api: async ({ context }, use) => {
    const api = new FakeSolidtime();
    await api.install(context, SELF_HOSTED);
    await use(api);
  },
  dialogs: async ({}, use) => use([]),
  page: async ({ context, api, dialogs }, use) => {
    void api;
    const page = await context.newPage();
    page.on("dialog", (dialog) => {
      dialogs.push(dialog.message());
      void dialog.accept();
    });
    await use(page);
  },
});

test("starts a timer on the maintenance project of the site", async ({ page, api }) => {
  await page.goto(`${SITE}/over-ons/`);
  const item = page.locator(ITEM);
  await expect(item).toContainText("Onderhoud starten");
  // Left of "Hallo, dev", inside the right part of the admin bar
  await expect(page.locator(`#wp-admin-bar-top-secondary > ${ITEM}`)).toHaveCount(1);

  await item.locator("> a").click();

  await expect(item).toContainText(/0:00:0\d · Onderhoud: voorbeeld\.nl/);
  expect(api.starts).toEqual([{ domain: "voorbeeld.nl", stop_running: false }]);
  await item.hover();
  await expect(item.locator(".ab-submenu")).toContainText("Timer stoppen");
  await expect(item.locator(".ab-submenu")).not.toContainText("Wisselen");
});

test("stops the timer and updates other tabs", async ({ context, page, api }) => {
  api.active = { id: "entry-0", start: new Date(Date.now() - 3_723_000).toISOString(), projectName: "Onderhoud: voorbeeld.nl" };
  await page.goto(SITE);
  const other = await context.newPage();
  await other.goto(`${SITE}/contact/`);
  await expect(page.locator(ITEM)).toContainText("1:02:0");
  await expect(other.locator(ITEM)).toContainText("Onderhoud: voorbeeld.nl");

  await page.locator(ITEM).hover();
  await page.locator(`${ITEM} .ab-submenu a`, { hasText: "Timer stoppen" }).click();

  await expect(page.locator(ITEM)).toContainText("Onderhoud starten");
  await expect(other.locator(ITEM)).toContainText("Onderhoud starten");
  expect(api.stops).toBe(1);
});

test("switches from another running timer after confirming", async ({ page, api, dialogs }) => {
  api.active = { id: "entry-0", start: new Date(Date.now() - 600_000).toISOString(), projectName: "Klant X" };
  await page.goto(SITE);
  const item = page.locator(ITEM);
  await expect(item).toContainText(/0:10:\d\d · Klant X/);

  await item.hover();
  await item.locator(".ab-submenu a", { hasText: "Wisselen naar Onderhoud: voorbeeld.nl" }).click();

  await expect(item).toContainText(/0:00:0\d · Onderhoud: voorbeeld\.nl/);
  expect(dialogs).toEqual(["Huidige timer stoppen en starten op Onderhoud: voorbeeld.nl?"]);
  expect(api.starts).toEqual([{ domain: "voorbeeld.nl", stop_running: true }]);
});

test("asks before replacing a timer started elsewhere in the meantime", async ({ page, api, dialogs }) => {
  await page.goto(SITE);
  const item = page.locator(ITEM);
  await expect(item).toContainText("Onderhoud starten");
  // Started in the web app after the page loaded
  api.active = { id: "entry-0", start: new Date().toISOString(), projectName: "Klant X" };

  await item.locator("> a").click();

  await expect(item.locator(".st-label")).toHaveText(/0:00:0\d · Onderhoud: voorbeeld\.nl/);
  expect(dialogs).toEqual(["Er loopt al een timer op Klant X. Stoppen en starten op Onderhoud: voorbeeld.nl?"]);
  expect(api.starts.map((s) => s.stop_running)).toEqual([false, true]);
});

test("does nothing on pages without an admin bar", async ({ context, page, api }) => {
  void api;
  await context.route("https://elders.nl/**", (route) =>
    route.fulfill({ contentType: "text/html", body: "<p>Geen WordPress</p>" }),
  );
  await page.goto("https://elders.nl/");
  await page.waitForTimeout(500);
  await expect(page.locator(ITEM)).toHaveCount(0);
});

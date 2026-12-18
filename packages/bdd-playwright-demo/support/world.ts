import { setWorldConstructor, setDefaultTimeout, World, Before, After } from '@cucumber/cucumber';
import { chromium, type Browser, type BrowserContext, type Page } from 'playwright';

const BASE_URL = process.env.BASE_URL || 'https://www.saucedemo.com';

// One fresh browser per scenario. Step definitions get it as `this`.
export class PlaywrightWorld extends World {
  browser?: Browser;
  context?: BrowserContext;
  #page?: Page;

  // Steps only run after the Before hook opens the browser; this fails loudly if one doesn't.
  get page(): Page {
    if (!this.#page) throw new Error('No page: the Before hook did not open a browser');
    return this.#page;
  }

  async openBrowser(): Promise<void> {
    this.browser = await chromium.launch({ headless: true });
    this.context = await this.browser.newContext({ baseURL: BASE_URL, viewport: { width: 1280, height: 720 } });
    this.#page = await this.context.newPage();
  }

  async closeBrowser(): Promise<void> {
    await this.context?.close();
    await this.browser?.close();
  }
}

setWorldConstructor(PlaywrightWorld);

// Cucumber's own limit for a hook or step is 5 s. The Before hook opens a browser, and a cold CI runner
// took longer once (test/timeouts.test.ts keeps this). The limit is above Playwright's own 30 s, so a hung
// page fails with Playwright's message naming the locator or address, not a bare Cucumber timeout.
setDefaultTimeout(60_000);

Before(async function (this: PlaywrightWorld) {
  await this.openBrowser();
});

After(async function (this: PlaywrightWorld) {
  await this.closeBrowser();
});

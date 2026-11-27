const { _electron: electron } = require('playwright');
const assert = require('node:assert/strict');
const path = require('node:path');
async function run() {
  if (!process.argv[2]) throw new Error('Pass the path to the packaged application executable.');
  const app = await electron.launch({ executablePath: path.resolve(process.argv[2]), args: [] });
  try {
    const page = await app.firstWindow();
    const errors = [];
    page.on('pageerror', error => errors.push(error.message));
    await page.waitForFunction(() => document.querySelector('#message-count').textContent.includes('estimate'));
    assert.equal(await page.title(), 'Ekrain SMS service');
    const dataFolder = await app.evaluate(({ app }) => app.getPath('userData').split(/[\\/]/).pop());
    assert.equal(dataFolder, 'ekrain-sms', 'Renaming the app must preserve the existing contact/history folder.');
    const settings = await app.evaluate(({ BrowserWindow }) => {
      const window = BrowserWindow.getAllWindows()[0];
      window.setSize(900, 650);
      const preferences = window.webContents.getLastWebPreferences();
      return { sandbox: preferences.sandbox, contextIsolation: preferences.contextIsolation, nodeIntegration: preferences.nodeIntegration };
    });
    assert.deepEqual(settings, { sandbox: true, contextIsolation: true, nodeIntegration: false });
    assert.equal(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), true);
    await page.click('#open-settings');
    assert.ok(await page.locator('#settings-dialog').isVisible());
    await page.click('#close-settings');
    assert.deepEqual(errors, []);
    console.log('Packaged app passed: launch, renderer, minimum window size, settings and sandbox isolation. No contacts edited or SMS sent.');
  } finally { await app.close(); }
}
run().catch(error => { console.error(error); process.exitCode = 1; });

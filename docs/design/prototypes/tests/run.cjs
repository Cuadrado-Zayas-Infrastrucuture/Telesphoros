const path = require('node:path');
const req = require('node:module').createRequire(path.resolve(__dirname, '../../../../apps/frontend/package.json'));
const { chromium } = req('@playwright/test');
module.exports = async (run) => {
  process.chdir(path.resolve(__dirname, '../dist'));
  const browser = await chromium.launch({ headless: true, executablePath: process.env.CHROMIUM_PATH });
  try {
    await run(browser, req.resolve('axe-core/axe.min.js'));
  } finally {
    await browser.close();
  }
};

// Run against the local preview with a video fixture that has an English-tagged audio track.
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { pathToFileURL } from 'node:url';
import { execFileSync } from 'node:child_process';
import JSZip from 'jszip';
import { RELEASE } from '../src/release-notes.js';
import { SEEN_RELEASE_KEY } from '../src/app-updates.js';

const buffer = await readFile(process.argv[2]);
const { chromium } = await import(process.env.PLAYWRIGHT_MODULE ? pathToFileURL(process.env.PLAYWRIGHT_MODULE).href : 'playwright');
const browser = await chromium.launch({ channel: process.env.TEST_BROWSER_CHANNEL || 'chrome' });
try {
  const page = await browser.newPage({ acceptDownloads: true });
  const errors = [];
  page.on('pageerror', (e) => errors.push(e.message));
  await page.addInitScript(([key, value]) => localStorage.setItem(key, value), [SEEN_RELEASE_KEY, RELEASE.version]);
  if (process.env.TEST_FFMPEG === '1') await page.addInitScript(() => { window.VideoEncoder = undefined; });
  await page.goto(process.env.TEST_BASE_URL || 'http://127.0.0.1:4287');
  const file = (name) => ({ name, mimeType: 'video/mp4', buffer });
  await page.locator('#subtitleNav').click();
  await page.locator('#subtitleFile').setInputFiles(file('preview.mp4'));
  const preview = page.locator('#subtitleVideo');
  await preview.evaluate((video) => video.play());
  await page.locator('#videoNamingNav').click();
  await page.waitForFunction(() => document.querySelector('#subtitleVideo').paused);
  await page.locator('#namingNav').click();
  await page.locator('#fileInput').setInputFiles(file('261209_P-A11_H-OldHook_VL-S-3_S-169_L-en_D-A_M-1.mp4'));
  await page.locator('#videoList .status-chip.ok').waitFor();
  const oldName = await page.locator('#videoList .generated-name').innerText();
  await page.locator('#videoNamingNav').click();
  const root = page.locator('#videoNamingPage');
  const field = (name) => root.locator(`[name="${name}"]`);
  const names = () => root.locator('.generated-name').allTextContents();
  await page.locator('#videoNamingFiles').setInputFiles([
    file('261201_P-Goods_T-var_C-Market-Food-01_E-Joy_D-May_M-0.25.mp4'),
    file('261202_P-Cats_T-orig_C-BlueCat_E-Relax_L-ja_D-Lin_M-0.mp4'),
  ]);
  await page.waitForFunction(() => !document.querySelector('[data-video-run]').disabled);
  const originals = await names();
  assert.match(originals[0], /T-var_H-NA_C-Market-Food-01_E-Joy_VL-S-3_S-169_L-en/);
  assert.match(originals[1], /T-orig_H-NA_C-BlueCat_E-Relax_VL-S-3_S-169_L-ja/);
  await field('template').selectOption('P2V');
  await field('emotion').selectOption('omit');
  for (const name of await names()) {
    assert.match(name, /_T-P2V_/);
    assert.doesNotMatch(name, /_E-/);
  }
  await root.locator('[data-video-reset]').click();
  assert.deepEqual(await names(), originals);
  const model = await page.evaluate(async () => window.Translator?.availability
    ? window.Translator.availability({ sourceLanguage: 'en', targetLanguage: 'zh' }) : 'unsupported');
  console.log('Native en→zh translation model:', model);
  if (model !== 'available') {
    await page.evaluate(() => Object.defineProperty(window, 'Translator', { configurable: true, value: {
      create: async () => ({ translate: async (s) => ({ Market: '超市', Food: '食物', 'Blue Cat': '蓝猫' })[s] }),
    } }));
  }
  await root.locator('[data-video-translate]').click();
  await page.waitForFunction(() => /\p{Script=Han}/u.test(document.querySelector('[data-video-list] .generated-name').textContent.split('_C-')[1].split('_')[0]));
  assert.match((await names())[0], /-01_E-Joy/);
  await root.locator('[data-video-reset]').click();
  await field('emotion').selectOption('Satis');
  const expected = await names();
  await root.locator('[data-video-profile]').selectOption('small');
  await root.locator('[data-video-run]').click();
  await page.waitForFunction(() => document.querySelector('[data-video-status]').textContent.startsWith('已压缩'), null, { timeout: 120000 });
  assert.equal(await root.locator('[data-video-status]').innerText(), '已压缩 2 / 2 条视频',
    await root.locator('[data-video-list]').innerText());
  assert.deepEqual(await root.locator('.result-name').allTextContents(), expected);
  const engineInfo = await root.locator('.result-meta').first().textContent();
  if (process.env.TEST_FFMPEG === '1') assert.match(engineInfo, /FFmpeg/);
  const downloadEvent = page.waitForEvent('download');
  await root.locator('.download-button').first().click();
  const download = await downloadEvent;
  assert.equal(download.suggestedFilename(), expected[0]);
  const result = JSON.parse(execFileSync('ffprobe', ['-v', 'error', '-show_streams', '-show_format', '-of', 'json', await download.path()]));
  assert.ok(result.streams.some((s) => s.codec_name === 'h264'));
  assert.ok(result.streams.some((s) => s.codec_name === 'aac'));
  assert.ok(Math.abs(Number(result.format.duration) - 3) < 0.15);
  assert.ok(Number(result.format.size) < buffer.length);
  console.log(`${engineInfo}, H.264 + AAC, ${result.format.duration}s, ${buffer.length} → ${result.format.size} bytes`);
  const zipEvent = page.waitForEvent('download');
  await root.locator('[data-video-zip]').click();
  const archive = await zipEvent;
  assert.equal(archive.suggestedFilename(), '261201-Goods-May.zip');
  const zip = await JSZip.loadAsync(await readFile(await archive.path()));
  assert.deepEqual(Object.keys(zip.files), expected);
  await page.locator('#namingNav').click();
  assert.equal(await page.locator('#videoList .generated-name').innerText(), oldName);
  assert.equal(await page.locator('#results .result-item').count(), 0);
  await page.locator('#videoNamingNav').click();
  await root.locator('[data-video-clear]').click();
  assert.equal(await root.locator('.result-item').count(), 0);
  assert.equal(await page.locator('#videoList .generated-name').textContent(), oldName);
  assert.deepEqual(errors, []);
} finally {
  await browser.close();
}

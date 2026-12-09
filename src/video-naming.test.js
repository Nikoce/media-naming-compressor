import assert from 'node:assert/strict';
import test from 'node:test';
import { namingPresets, parseMediaName, planVideoNames, translateCreative, videoSize } from './video-naming.js';
import { parseMediaName as parseHookName } from './naming.js';

const source = '261119_P-Goods_T-Var_H-elder-02_C-Market-Food-01_E-Satis_VL-L-30_S-916_L-en_D-Niko＆May_M-0＆0.5_X-Sub.mp4';
const item = { tags: parseMediaName(source), metadata: { duration: 32, ratio: '169', language: 'ja' } };

test('video workflow preserves tagged fields and uses measured length and size', () => {
  const [row] = planVideoNames([item], {}, '261209');
  assert.deepEqual(row.missing, []);
  assert.equal(row.name, '261119_P-Goods_T-var_H-elder-02_C-Market-Food-01_E-Satis_VL-XL-32_S-169_L-en_D-Niko&May_M-0&0.5_X-Sub.mp4');
  assert.equal(videoSize(320, 50), '320x50');
  assert.equal(videoSize(1200, 628), '1911');
  assert.equal(Object.keys(namingPresets.template).length, 6);
  assert.equal(Object.keys(namingPresets.emotion).length, 23);
  assert.equal(parseHookName('clip_C-Market_E-Joy.mp4'), null);
});

test('partial names and batch overrides leave independent source values recoverable', () => {
  const second = { tags: parseMediaName('clip_P-ABC_T-orig_C-Shelf_E-Joy_M-0 (1).mov'), metadata: item.metadata };
  const items = [item, second];
  const rows = planVideoNames(items, { template: 'L2V', emotion: 'omit' }, '261209');
  assert.match(rows[1].name, /^261209_P-ABC_T-L2V_H-NA_C-Shelf_VL-XL-32_S-169_L-ja_D-制作人_M-0_X-NA/);
  assert.deepEqual(rows[1].missing, ['maker']);
  assert.equal(rows[0].name.includes('_E-'), false);
  assert.deepEqual(planVideoNames(items, {}, '261209').map((row) => row.values.emotion), ['Satis', 'Joy']);
  assert.deepEqual(parseMediaName('普通视频.mp4'), {});
});

test('numbered names cannot overwrite another source name in ZIP', () => {
  const plain = { ...item, tags: { ...item.tags, creative: 'Market' } };
  const numbered = { ...item, tags: { ...item.tags, creative: 'Market-01' } };
  const rows = planVideoNames([plain, plain, numbered], {}, '261209');
  assert.deepEqual(rows.map((row) => row.name.match(/_C-([^_]+)/)[1]), ['Market-02', 'Market-03', 'Market-01']);
});

test('C translation handles both directions, splits CamelCase, and keeps the version', async () => {
  const calls = [];
  const get = (from, to) => ({ translate(words) {
    calls.push([from, to, words]);
    return { 超市: 'food market', 'Food Market': '食品市场' }[words];
  } });
  assert.equal(await translateCreative('超市-01', get), 'FoodMarket-01');
  assert.equal(await translateCreative('FoodMarket-01', get), '食品市场-01');
  assert.deepEqual(calls, [['zh', 'en', '超市'], ['en', 'zh', 'Food Market']]);
});

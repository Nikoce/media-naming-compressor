import JSZip from 'jszip';
import {
  fieldLabels, namingPresets, normalizeLanguage, parseMediaName, planVideoNames, translateCreative, videoSize,
} from './video-naming.js';

export function setupVideoNaming(root, { readMetadata, compress, todayYYMMDD, triggerDownload, formatFileSize }) {
  const find = (role) => root.querySelector(`[data-video-${role}]`);
  const fields = Object.fromEntries([...find('fields').querySelectorAll('[name]')].map((el) => [el.name, el]));
  const placeholders = Object.fromEntries(Object.entries(fields).map(([key, el]) => [key, el.placeholder]));
  const picker = root.querySelector('input[type=file]');
  const results = find('results');
  const status = find('status');
  const items = [];
  const overrides = {};
  const translators = new Map();
  let busy = false;
  for (const [key, presets] of Object.entries(namingPresets)) {
    for (const [code, label] of Object.entries(presets)) fields[key].add(new Option(`${code} · ${label}`, code));
  }

  function element(tag, className, text) {
    const node = document.createElement(tag);
    node.className = className;
    node.textContent = text;
    return node;
  }

  function release(item) {
    if (item.output) URL.revokeObjectURL(item.output.url);
    delete item.output;
    delete item.compressError;
  }

  function invalidate() {
    items.forEach(release);
    status.textContent = '';
  }

  function render() {
    const rows = planVideoNames(items, overrides, todayYYMMDD());
    for (const [key, el] of Object.entries(fields)) {
      const values = new Set(rows.map((row) => row.values[key]));
      const common = values.size === 1 ? [...values][0] : '';
      if (namingPresets[key]) {
        let label = Object.hasOwn(namingPresets[key], common) ? namingPresets[key][common] : common;
        if (values.size > 1) label = '多种';
        el.options[0].textContent = label && !(key in overrides) ? `按素材识别 · ${label}` : '按素材识别';
        el.value = overrides[key] ?? '';
      } else if (!(key in overrides)) {
        el.placeholder = values.size > 1 ? '各素材不同' : placeholders[key];
        el.value = common || (key === 'date' && !items.length ? todayYYMMDD() : '');
      }
      el.disabled = busy;
    }
    const list = find('list');
    list.replaceChildren();
    results.replaceChildren();
    if (!items.length) list.append(element('div', 'empty-preview', '选择视频后可查看逐条命名预览。'));
    rows.forEach(({ name, missing }, i) => {
      const item = items[i];
      const row = element('div', `video-item ${missing.length ? 'issue' : 'ready'}`, '');
      const content = element('div', 'video-content', '');
      content.append(element('div', 'video-name', item.file.name), element('div', 'generated-name', name));
      const issue = item.error || item.compressError || (!item.metadata ? '正在读取视频信息…' : '');
      const summary = missing.length ? '待补全 ' + missing.map((key) => fieldLabels[key]).join('、') : '可压缩';
      content.append(element('div', 'video-meta', issue || summary));
      const remove = element('button', 'text-button', '移除');
      remove.type = 'button';
      remove.disabled = busy;
      remove.addEventListener('click', () => {
        invalidate();
        items.splice(i, 1);
        render();
      });
      row.append(content, remove);
      list.append(row);
      if (item.output) {
        const output = item.output;
        const result = element('div', 'result-item', '');
        const main = element('div', 'result-main', '');
        const engine = output.engine === 'ffmpeg' ? 'FFmpeg' : 'WebCodecs';
        main.append(element('div', 'result-name', output.outputName),
          element('div', 'result-meta', `${engine} · ${formatFileSize(item.file.size)} → ${formatFileSize(output.blob.size)}`));
        const download = element('button', 'download-button', '下载');
        download.type = 'button';
        download.addEventListener('click', () => triggerDownload(output.url, output.outputName));
        result.append(main, download);
        results.append(result);
      }
    });
    const creativeValues = overrides.creative ? [overrides.creative] : rows.map((row) => row.values.creative);
    const directions = new Set(creativeValues.flatMap((value) => value.split('-')).filter((word) => /\p{L}/u.test(word))
      .map((word) => /\p{Script=Han}/u.test(word) ? '中 → EN' : 'EN → 中'));
    find('translate').textContent = directions.size === 1 ? [...directions][0] : '中 ⇄ EN';
    find('translate').disabled = busy || !directions.size;
    picker.disabled = busy;
    find('profile').disabled = busy;
    find('reset').disabled = busy;
    find('clear').disabled = busy || !items.length;
    find('run').disabled = busy || !items.length || rows.some((row, i) => row.missing.length || !items[i].metadata);
    find('zip').disabled = busy || !items.some((item) => item.output);
    return rows;
  }

  function resetOverrides() {
    for (const key of Object.keys(overrides)) delete overrides[key];
    for (const item of items) delete item.translatedCreative;
  }

  for (const [key, field] of Object.entries(fields)) {
    if (field.readOnly) continue;
    field.addEventListener(namingPresets[key] ? 'change' : 'input', () => {
      invalidate();
      if (field.value.trim()) overrides[key] = field.value;
      else delete overrides[key];
      if (key === 'creative') for (const item of items) delete item.translatedCreative;
      render();
    });
  }
  find('profile').addEventListener('change', () => { invalidate(); render(); });
  find('reset').addEventListener('click', () => { invalidate(); resetOverrides(); render(); });
  find('clear').addEventListener('click', () => {
    invalidate();
    resetOverrides();
    items.length = 0;
    render();
  });

  async function addFiles(files) {
    if (busy) return;
    const batch = [...files].filter((file) => file.type.startsWith('video/') || /\.(mp4|mov|m4v|avi|mkv|webm|mpg|mpeg)$/i.test(file.name))
      .map((file) => ({ file, id: crypto.randomUUID(), tags: parseMediaName(file.name) }));
    if (!batch.length) return;
    invalidate();
    items.push(...batch);
    render();
    for (const item of batch) {
      if (!items.includes(item)) continue;
      try {
        const { duration, width, height, taggedLanguage } = await readMetadata(item.file);
        item.metadata = { duration, ratio: videoSize(width, height), language: normalizeLanguage(taggedLanguage) };
      } catch (error) {
        item.error = error.message || '视频读取失败';
      }
      if (items.includes(item)) render();
    }
  }
  picker.addEventListener('change', () => { addFiles(picker.files); picker.value = ''; });
  const drop = find('drop');
  for (const type of ['dragenter', 'dragover', 'dragleave', 'drop']) drop.addEventListener(type, (event) => {
    event.preventDefault();
    drop.classList.toggle('dragover', !busy && (type === 'dragenter' || type === 'dragover'));
    if (type === 'drop') addFiles(event.dataTransfer.files);
  });

  async function getTranslator(sourceLanguage, targetLanguage) {
    if (!window.Translator?.create) throw new Error('当前浏览器缺少本地中英翻译模型，请使用支持翻译的 Chrome。');
    if (!translators.has(sourceLanguage)) {
      const translator = await window.Translator.create({
        sourceLanguage, targetLanguage,
        monitor(monitor) {
          monitor.addEventListener('downloadprogress', ({ loaded }) => {
            if (Number.isFinite(loaded)) status.textContent = `正在准备本地翻译模型 · ${Math.round(loaded * 100)}%`;
          });
        },
      });
      translators.set(sourceLanguage, translator);
    }
    return translators.get(sourceLanguage);
  }

  find('translate').addEventListener('click', async () => {
    busy = true;
    render();
    status.textContent = '正在翻译画面要素…';
    try {
      if ('creative' in overrides) {
        const value = await translateCreative(overrides.creative, getTranslator);
        overrides.creative = fields.creative.value = value;
      } else {
        const values = items.map((item) => item.translatedCreative ?? item.tags.creative ?? '');
        const translations = new Map();
        for (const value of new Set(values.filter(Boolean))) translations.set(value, await translateCreative(value, getTranslator));
        items.forEach((item, i) => { item.translatedCreative = translations.get(values[i]); });
      }
      invalidate();
    } catch (error) {
      status.textContent = `画面要素翻译失败。 ${error.message}`;
    } finally {
      busy = false;
      render();
    }
  });

  find('run').addEventListener('click', async () => {
    if (busy) return;
    const rows = render();
    if (!rows.length || rows.some((row, i) => row.missing.length || !items[i].metadata)) return;
    invalidate();
    busy = true;
    render();
    const preset = find('profile').value;
    try {
      for (const [i, item] of items.entries()) {
        const message = `正在压缩 ${i + 1} / ${items.length}`;
        status.textContent = message;
        try {
          item.output = await compress(item, preset, rows[i].name, (progress) => {
            if (Number.isFinite(progress)) status.textContent = `${message} · ${Math.round(progress * 100)}%`;
          });
          const { date, product, maker } = rows[i].values;
          item.output.zipName = `${date}-${product}-${maker}.zip`;
        } catch (error) {
          item.compressError = error.message || '压缩失败';
        }
        render();
      }
      const count = items.filter((item) => item.output).length;
      status.textContent = `已压缩 ${count} / ${items.length} 条视频`;
    } finally {
      busy = false;
      render();
    }
  });
  find('zip').addEventListener('click', async () => {
    busy = true;
    render();
    try {
      const zip = new JSZip();
      const outputs = items.map((item) => item.output).filter(Boolean);
      for (const output of outputs) zip.file(output.outputName, output.blob);
      const url = URL.createObjectURL(await zip.generateAsync({ type: 'blob', compression: 'STORE' }));
      triggerDownload(url, outputs[0].zipName);
      window.setTimeout(() => URL.revokeObjectURL(url), 30000);
    } catch (error) {
      status.textContent = `打包失败。 ${error.message}`;
    } finally {
      busy = false;
      render();
    }
  });
  window.addEventListener('beforeunload', () => {
    items.forEach(release);
    for (const translator of translators.values()) translator.destroy?.();
  });
  render();
  return { hasWork: () => !!items.length || Object.keys(overrides).length > 0, isBusy: () => busy };
}

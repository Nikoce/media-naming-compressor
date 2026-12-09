import { normalizeTheme } from './naming.js';

export const namingPresets = {
  template: {
    orig: '完全原创', transfA: '原创素材衍生', transfB: '竞品素材衍生',
    var: '创意裂变', P2V: '试玩转视频', L2V: '关卡转视频',
  },
  emotion: {
    Satis: '满足', Relax: '放松', Curi: '好奇', Joy: '快乐', Frust: '挫败',
    Achv: '成就', Antic: '期待', Calm: '平静', Insig: '顿悟', Tens: '紧张',
    Excit: '兴奋', Surp: '惊讶', Sooth: '治愈', Relif: '释然', Confu: '困惑',
    Affec: '喜爱', Symp: '同情', Disg: '厌恶', Anger: '愤怒', Fear: '恐惧',
    Sad: '悲伤', Nosta: '怀旧', Envy: '羡慕',
  },
};

export function normalizeCreative(value) {
  return String(value ?? '').split('-').map(normalizeTheme).filter(Boolean).join('-');
}

export function durationPart(duration) {
  if (duration === '' || duration == null) return 'VL-S-时长';
  const seconds = Number(duration);
  if (!Number.isFinite(seconds) || seconds < 0) return 'VL-S-时长';
  const category = seconds <= 10 ? 'S' : seconds <= 20 ? 'M' : seconds <= 30 ? 'L' : 'XL';
  return `VL-${category}-${duration}`;
}

function validDate(date) {
  const year = 2000 + Number(date.slice(0, 2));
  const month = Number(date.slice(2, 4));
  const day = Number(date.slice(4, 6));
  const calendarDate = new Date(Date.UTC(year, month - 1, day));
  return calendarDate.getUTCFullYear() === year && calendarDate.getUTCMonth() === month - 1
    && calendarDate.getUTCDate() === day;
}

const fileTags = {
  P: 'product', T: 'template', H: 'theme', C: 'creative', E: 'emotion', VL: 'duration',
  S: 'ratio', L: 'language', D: 'maker', M: 'productionTime', X: 'extra',
};

export function normalizeLanguage(value) {
  const raw = String(value ?? '').trim().toLowerCase();
  if (!/^[a-z]{2,3}(?:-[a-z0-9]{1,8})*$/.test(raw) || ['und', 'unk', 'zxx'].includes(raw)) return '';
  if (raw === 'na') return 'NA';
  const aliases = {
    eng: 'en', jp: 'ja', jpn: 'ja', zho: 'zh', chi: 'zh', cmn: 'zh', deu: 'de', ger: 'de',
    fra: 'fr', fre: 'fr', spa: 'es', kor: 'ko', por: 'pt', ita: 'it', rus: 'ru',
    ara: 'ar', hin: 'hi', tha: 'th', vie: 'vi', ind: 'id',
  };
  const [language, ...region] = raw.split('-');
  return [aliases[language] || language, ...region].join('-');
}

export function parseMediaName(fileName) {
  const base = String(fileName ?? '').trim().replace(/\.(mp4|mov|m4v|avi|mkv|webm|mpeg|mpg)$/i, '');
  const values = {};
  const date = base.match(/^(\d{6})(?:_|$)/)?.[1];
  if (date && validDate(date)) values.date = date;
  for (const match of base.matchAll(/(?:^|_)(P|T|H|C|E|VL|S|L|D|M|X)-([^_]+)/gi)) {
    const key = fileTags[match[1].toUpperCase()];
    let value = match[2].trim();
    if (key === 'duration') value = value.match(/^(?:(?:S|M|L|XL)-)?(\d+(?:\.\d+)?)$/i)?.[1];
    if (key === 'ratio' && !/^\d+(?:x\d+)?$/i.test(value)) continue;
    if (key === 'language') value = normalizeLanguage(value);
    if (key === 'productionTime') value = value.replace(/\s*\(\d+\)$/, '').replaceAll('＆', '&');
    if (key === 'maker') value = value.replaceAll('＆', '&');
    if (key === 'template' || key === 'emotion') {
      value = Object.keys(namingPresets[key]).find((code) => code.toLowerCase() === value.toLowerCase()) || value;
    }
    if (value) values[key] = value;
  }
  return values;
}

export function videoSize(width, height) {
  if (!(width > 0 && height > 0)) return '';
  const ratios = [[9, 16, '916'], [16, 9, '169'], [4, 5, '45'], [1, 1, '11'], [1.91, 1, '1911']];
  return ratios.find(([w, h]) => Math.abs(width / height - w / h) < 0.01)?.[2] || `${width}x${height}`;
}

export const fieldLabels = {
  date: '日期', product: '产品 P', template: '模板 T', theme: '片头 H', creative: '画面要素 C',
  emotion: '情绪 E', duration: '时长 VL', ratio: '尺寸 S', language: '语言 L',
  maker: '制作人 D', productionTime: '工时 M', extra: '备注 X',
};

export function videoNamingValues(item, overrides, today) {
  const values = {
    date: today, product: '', template: '', theme: 'NA', emotion: '',
    language: item.metadata?.language || '', maker: '', productionTime: '', extra: 'NA',
    ...item.tags,
    creative: item.translatedCreative ?? item.tags.creative ?? '',
    ...overrides,
    duration: item.metadata?.duration ?? '', ratio: item.metadata?.ratio || '',
  };
  if (overrides.emotion === 'omit') values.emotion = '';
  values.creative = normalizeCreative(values.creative);
  return Object.fromEntries(Object.entries(values).map(([key, value]) =>
    [key, String(value).trim().replace(/[\\/:*?"<>|_\s]+/g, '-').replace(/^-+|-+$/g, '')]));
}

function filename(values, creative = values.creative) {
  const parts = [values.date];
  for (const [tag, key] of Object.entries(fileTags)) {
    if (key === 'emotion' && !values.emotion) continue;
    const value = key === 'creative' ? creative : values[key];
    parts.push(key === 'duration' ? durationPart(value) : `${tag}-${value || fieldLabels[key].split(' ')[0]}`);
  }
  return parts.join('_') + '.mp4';
}

export function planVideoNames(items, overrides, today) {
  const counts = new Map();
  const rows = items.map((item) => {
    const values = videoNamingValues(item, overrides, today);
    const missing = Object.keys(fieldLabels).filter((key) => key !== 'emotion' && !values[key]);
    const name = filename(values);
    const key = name.toLowerCase();
    counts.set(key, (counts.get(key) || 0) + 1);
    return { values, missing, name };
  });
  const reserved = new Set(counts.keys());
  const next = new Map();
  for (const row of rows) {
    const key = row.name.toLowerCase();
    if (counts.get(key) < 2 || !row.values.creative) continue;
    let sequence = next.get(key) || 0;
    do {
      sequence++;
      const base = row.values.creative.replace(/-\d{2,}$/, '');
      row.name = filename(row.values, `${base}-${String(sequence).padStart(2, '0')}`);
    } while (reserved.has(row.name.toLowerCase()));
    reserved.add(row.name.toLowerCase());
    next.set(key, sequence);
  }
  return rows;
}

export async function translateCreative(value, getTranslator) {
  const parts = value.split('-');
  for (const [i, part] of parts.entries()) {
    if (!/\p{L}/u.test(part)) continue;
    const chinese = /\p{Script=Han}/u.test(part);
    const translator = await getTranslator(chinese ? 'zh' : 'en', chinese ? 'en' : 'zh');
    const words = chinese ? part : part.replace(/([a-z])([A-Z])/g, '$1 $2');
    const translated = normalizeTheme(await translator.translate(words));
    if (!translated) throw new Error('翻译结果为空，请重试。');
    parts[i] = translated;
  }
  return parts.join('-');
}

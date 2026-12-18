import type { ImportIssue } from '../types';
import { CONTENT_TYPES, SCRIPT_STATUSES, SNAPSHOT_CHECKPOINTS } from '../types';

export interface ScriptImportPreviewRow {
  index: number;
  title: string;
  topic_title: string;
  topic_content_type: string;
  status: string;
  hashtags: string[];
  shot_count: number;
  shot_duration: number;
  duration_sec: number;
}

export interface ScriptImportValidation {
  issues: ImportIssue[];
  preview: ScriptImportPreviewRow[];
  normalizedPayload: { schema_version: number; scripts: Array<Record<string, unknown>> };
  summary: { total: number; storyboards: number; topicCount: number; errorCount: number };
}

export function parseScriptImportText(text: string): { value?: unknown; error?: string } {
  if (!text || !text.trim()) return { error: '文件内容为空' };
  try {
    return { value: JSON.parse(text) };
  } catch (err) {
    return { error: `JSON 解析失败：${(err as Error).message}` };
  }
}

function isPlainObject(v: unknown): v is Record<string, unknown> {
  return Boolean(v) && typeof v === 'object' && !Array.isArray(v);
}

function validateStringArray(
  raw: unknown,
  path: string,
  issues: ImportIssue[],
  index: number,
  label: string,
): string[] {
  if (raw === undefined || raw === null) return [];
  if (!Array.isArray(raw)) {
    issues.push({ index, field: path, message: `${label} 必须为字符串数组` });
    return [];
  }
  const cleaned: string[] = [];
  let ok = true;
  raw.forEach((item, i) => {
    if (typeof item !== 'string') {
      issues.push({ index, field: `${path}[${i}]`, message: `${label} 每一项必须为字符串` });
      ok = false;
      return;
    }
    const t = item.trim();
    if (t.length > 50) {
      issues.push({ index, field: `${path}[${i}]`, message: `${label} 单项长度不能超过 50 个字符` });
      ok = false;
    }
    if (t) cleaned.push(t);
  });
  const unique = Array.from(new Set(cleaned));
  if (raw.length > 30) {
    issues.push({ index, field: path, message: `${label} 最多 30 项` });
    ok = false;
  }
  return ok ? unique : unique;
}

function validateOptionalText(
  raw: unknown,
  path: string,
  issues: ImportIssue[],
  index: number,
): string | null {
  if (raw === undefined || raw === null) return null;
  if (typeof raw !== 'string') {
    issues.push({ index, field: path, message: '必须为字符串或 null' });
    return null;
  }
  if (raw.length > 10000) {
    issues.push({ index, field: path, message: '长度不能超过 10000 个字符' });
  }
  return raw === '' ? null : raw;
}

function validateShotArray(
  raw: unknown,
  path: string,
  index: number,
  issues: ImportIssue[],
): Array<Record<string, unknown>> {
  if (raw === undefined || raw === null) return [];
  if (!Array.isArray(raw)) {
    issues.push({ index, field: path, message: 'shot_list 必须为数组' });
    return [];
  }
  if (raw.length > 200) {
    issues.push({ index, field: path, message: 'shot_list 最多 200 个分镜' });
  }
  const seqSet = new Set<number>();
  const result: Array<Record<string, unknown>> = [];
  raw.forEach((item, j) => {
    const p = `${path}[${j}]`;
    if (!isPlainObject(item)) {
      issues.push({ index, field: p, message: '分镜条目必须为对象' });
      return;
    }
    let seq = j + 1;
    if (item.seq !== undefined && item.seq !== null) {
      if (typeof item.seq !== 'number' || !Number.isInteger(item.seq) || item.seq < 1 || item.seq > 9999) {
        issues.push({ index, field: `${p}.seq`, message: 'seq 必须为 1–9999 的整数' });
      } else {
        seq = item.seq;
      }
    }
    if (seqSet.has(seq)) {
      issues.push({ index, field: `${p}.seq`, message: `分镜序号重复：${seq}` });
    }
    seqSet.add(seq);

    const textField = (key: string): string => {
      const v = item[key];
      if (v === undefined || v === null) return '';
      if (typeof v !== 'string') {
        issues.push({ index, field: `${p}.${key}`, message: `${key} 必须为字符串` });
        return '';
      }
      if (v.length > 10000) {
        issues.push({ index, field: `${p}.${key}`, message: `${key} 长度不能超过 10000 个字符` });
      }
      return v;
    };

    let duration = 0;
    if (item.duration_sec !== undefined && item.duration_sec !== null) {
      if (typeof item.duration_sec !== 'number' || !Number.isFinite(item.duration_sec) || item.duration_sec < 0) {
        issues.push({ index, field: `${p}.duration_sec`, message: 'duration_sec 必须为 ≥0 的数字（秒）' });
      } else {
        duration = item.duration_sec;
      }
    }

    result.push({
      seq,
      scene: textField('scene'),
      shot_size: textField('shot_size'),
      visual: textField('visual'),
      line: textField('line'),
      on_screen_text: textField('on_screen_text'),
      props: textField('props'),
      duration_sec: duration,
      notes: textField('notes'),
    });
  });
  return result;
}

export function validateScriptImport(input: unknown): ScriptImportValidation {
  const issues: ImportIssue[] = [];
  const preview: ScriptImportPreviewRow[] = [];
  const normalizedScripts: Array<Record<string, unknown>> = [];
  let rawScripts: unknown = undefined;

  if (Array.isArray(input)) {
    rawScripts = input;
  } else if (isPlainObject(input)) {
    if (input.schema_version !== undefined && input.schema_version !== 1) {
      issues.push({
        index: null,
        field: 'schema_version',
        message: `schema_version 必须为 1（当前仅支持 1，收到 ${JSON.stringify(input.schema_version)}）`,
      });
    }
    rawScripts = input.scripts;
  } else {
    issues.push({ index: null, field: '', message: 'JSON 顶层必须为对象（包含 scripts 数组）或脚本数组' });
  }

  if (rawScripts === undefined || rawScripts === null) {
    issues.push({ index: null, field: 'scripts', message: '缺少 scripts 数组' });
  } else if (!Array.isArray(rawScripts)) {
    issues.push({ index: null, field: 'scripts', message: 'scripts 必须为数组' });
  } else if (rawScripts.length < 1 || rawScripts.length > 500) {
    issues.push({
      index: null,
      field: 'scripts',
      message: `scripts 数组长度必须为 1–500（当前 ${rawScripts.length} 条）`,
    });
  }

  const list = Array.isArray(rawScripts) ? rawScripts : [];
  const topicTitles = new Set<string>();
  let totalShots = 0;

  list.forEach((item, i) => {
    const p = `scripts[${i}]`;
    if (!isPlainObject(item)) {
      issues.push({ index: i, field: p, message: '脚本条目必须为对象' });
      return;
    }
    let topicTitle = '';
    if (typeof item.topic_title !== 'string' || !item.topic_title.trim()) {
      issues.push({ index: i, field: `${p}.topic_title`, message: 'topic_title 为必填项，不能为空' });
    } else if (item.topic_title.trim().length > 200) {
      issues.push({ index: i, field: `${p}.topic_title`, message: 'topic_title 长度不能超过 200 个字符' });
    } else {
      topicTitle = item.topic_title.trim();
      topicTitles.add(topicTitle);
    }

    let title = '';
    if (typeof item.title !== 'string' || !item.title.trim()) {
      issues.push({ index: i, field: `${p}.title`, message: 'title 为必填项，不能为空' });
    } else if (item.title.trim().length > 200) {
      issues.push({ index: i, field: `${p}.title`, message: 'title 长度不能超过 200 个字符' });
    } else {
      title = item.title.trim();
    }

    let contentType = '其他';
    if (item.topic_content_type !== undefined && item.topic_content_type !== null && item.topic_content_type !== '') {
      if (
        typeof item.topic_content_type !== 'string' ||
        !(CONTENT_TYPES as readonly string[]).includes(item.topic_content_type)
      ) {
        issues.push({
          index: i,
          field: `${p}.topic_content_type`,
          message: `内容类型必须为：${CONTENT_TYPES.join(' / ')}`,
        });
      } else {
        contentType = item.topic_content_type;
      }
    }

    const topicTags = validateStringArray(item.topic_tags, `${p}.topic_tags`, issues, i, 'topic_tags');
    const hashtags = validateStringArray(item.hashtags, `${p}.hashtags`, issues, i, 'hashtags');

    let status = '草稿';
    if (item.status !== undefined && item.status !== null) {
      if (typeof item.status !== 'string' || !(SCRIPT_STATUSES as readonly string[]).includes(item.status)) {
        issues.push({
          index: i,
          field: `${p}.status`,
          message: `脚本状态必须为：${SCRIPT_STATUSES.join(' / ')}`,
        });
      } else {
        status = item.status;
      }
    }

    let durationSec = 0;
    if (item.duration_sec !== undefined && item.duration_sec !== null) {
      if (
        typeof item.duration_sec !== 'number' ||
        !Number.isInteger(item.duration_sec) ||
        item.duration_sec < 0
      ) {
        issues.push({ index: i, field: `${p}.duration_sec`, message: 'duration_sec 必须为 ≥0 的整数（秒）' });
      } else {
        durationSec = item.duration_sec;
      }
    }

    const coverText = validateOptionalText(item.cover_text, `${p}.cover_text`, issues, i);
    const caption = validateOptionalText(item.caption, `${p}.caption`, issues, i);
    const bgm = validateOptionalText(item.bgm, `${p}.bgm`, issues, i);
    const notes = validateOptionalText(item.notes, `${p}.notes`, issues, i);

    const shots = validateShotArray(item.shot_list, `${p}.shot_list`, i, issues);
    const shotDuration = shots.reduce((sum, s) => sum + Number((s as { duration_sec?: number }).duration_sec || 0), 0);
    totalShots += shots.length;

    normalizedScripts.push({
      topic_title: topicTitle,
      topic_content_type: contentType,
      topic_tags: topicTags,
      title,
      status,
      duration_sec: durationSec,
      cover_text: coverText,
      caption,
      hashtags,
      bgm,
      shot_list: shots,
      notes,
    });

    preview.push({
      index: i,
      title: title || '（未填写标题）',
      topic_title: topicTitle || '（未填写选题）',
      topic_content_type: contentType,
      status,
      hashtags,
      shot_count: shots.length,
      shot_duration: shotDuration,
      duration_sec: durationSec,
    });
  });

  return {
    issues,
    preview,
    normalizedPayload: { schema_version: 1, scripts: normalizedScripts },
    summary: {
      total: list.length,
      storyboards: totalShots,
      topicCount: topicTitles.size,
      errorCount: issues.length,
    },
  };
}

export const SCRIPT_IMPORT_EXAMPLE = {
  schema_version: 1,
  scripts: [
    {
      topic_title: '期末周图书馆vlog',
      topic_content_type: '校园日常',
      topic_tags: ['校园', '期末周'],
      title: '凌晨六点的图书馆抢座实录',
      status: '草稿',
      duration_sec: 45,
      cover_text: '六点的图书馆',
      caption: '期末周生存指南，抢座攻略来了',
      hashtags: ['期末周', '校园vlog'],
      bgm: '轻快电子',
      shot_list: [
        {
          seq: 1,
          scene: '图书馆门口',
          shot_size: '全景',
          visual: '天没亮，队伍已排到台阶下',
          line: '期末周的图书馆，六点就满了',
          on_screen_text: '6:00 AM',
          props: '书包、保温杯',
          duration_sec: 4,
          notes: '手持跟拍',
        },
        {
          seq: 2,
          scene: '自习室',
          shot_size: '特写',
          visual: '台灯下翻书的手和堆成山的复习资料',
          line: '抢到座位只是第一步，真正的战斗现在开始',
          on_screen_text: '期末生存指南',
          props: '复习资料、荧光笔',
          duration_sec: 6,
          notes: '',
        },
      ],
      notes: '开头 3 秒必须抓人',
    },
    {
      topic_title: '情侣周末探店',
      topic_content_type: '情侣日常',
      topic_tags: ['情侣', '探店'],
      title: '人均 30 吃到扶墙出的宝藏小店',
      status: '待拍',
      hashtags: ['探店', '情侣日常'],
      shot_list: [
        {
          seq: 1,
          scene: '店门口',
          shot_size: '中景',
          visual: '两人牵手走进巷子里的小店',
          line: '这家店我们路过十次，今天终于进来了',
          on_screen_text: '人均 30？',
          props: '',
          duration_sec: 5,
          notes: '',
        },
      ],
    },
  ],
};

export const CHECKPOINT_HINT = `快照节点：${SNAPSHOT_CHECKPOINTS.join(' / ')}`;

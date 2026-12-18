import { z } from 'zod';
import {
  CHECKPOINTS,
  CONTENT_TYPES,
  PRIORITIES,
  PUBLISH_STATUSES,
  RELATED_TYPES,
  SCHEDULE_STATUSES,
  SCRIPT_STATUSES,
  TASK_FILTER_STATUSES,
  TASK_STATUSES,
  TOPIC_STATUSES,
} from '../constants.js';
import { AppError, FieldIssue, validationError } from './errors.js';
import { isValidDateString, isValidTimeString, normalizeTimestamp } from './time.js';

export interface ShotItem {
  seq: number;
  scene: string;
  shot_size: string;
  visual: string;
  line: string;
  on_screen_text: string;
  props: string;
  duration_sec: number;
  notes: string;
}

const emptyToUndefined = (v: unknown): unknown =>
  typeof v === 'string' && v.trim() === '' ? undefined : v;

export function formatZodIssues(error: z.ZodError): FieldIssue[] {
  return error.issues.map((issue) => ({
    path: issue.path.join('.'),
    message: issue.message,
  }));
}

export function parseWithSchema<T extends z.ZodTypeAny>(schema: T, data: unknown): z.infer<T> {
  const result = schema.safeParse(data);
  if (!result.success) {
    throw validationError(formatZodIssues(result.error));
  }
  return result.data;
}

export function normalizeOptionalText(value: string | null | undefined): string | null {
  if (value === null || value === undefined) return null;
  if (value.trim() === '') return null;
  return value;
}

function titleField(label: string) {
  return z
    .string({ required_error: `${label}不能为空`, invalid_type_error: `${label}必须为字符串` })
    .trim()
    .min(1, `${label}不能为空`)
    .max(200, `${label}不能超过 200 个字符`);
}

function requiredIdField(label: string) {
  return z
    .string({ required_error: `${label}不能为空`, invalid_type_error: `${label}必须为字符串` })
    .trim()
    .min(1, `${label}不能为空`)
    .max(200, `${label}不能超过 200 个字符`);
}

function enumField<T extends readonly [string, ...string[]]>(values: T, label: string) {
  return z.enum(values, {
    errorMap: () => ({ message: `${label}不合法，可选值：${values.join(' / ')}` }),
  });
}

function nullableTextField(label: string) {
  return z
    .string({ invalid_type_error: `${label}必须为字符串` })
    .max(10000, `${label}不能超过 10000 个字符`)
    .nullable();
}

function optionalTextField(label: string) {
  return nullableTextField(label).optional();
}

function stringListField(label: string, maxItems = 30, maxItemLen = 50) {
  return z
    .array(
      z
        .string({ invalid_type_error: `${label}必须为字符串` })
        .transform((s) => s.trim())
        .refine((s) => s.length <= maxItemLen, `${label}单条不能超过 ${maxItemLen} 个字符`),
      { invalid_type_error: `${label}必须为字符串数组` },
    )
    .max(maxItems, `${label}最多 ${maxItems} 项`)
    .transform((arr) => Array.from(new Set(arr.filter((s) => s.length > 0))));
}

function optionalStringListField(label: string) {
  return stringListField(label).optional();
}

function optionalShotString() {
  return z.preprocess(
    (v) => (v === null || v === undefined ? '' : v),
    z
      .string({ invalid_type_error: '分镜文本字段必须为字符串' })
      .max(10000, '分镜文本字段不能超过 10000 个字符'),
  );
}

function nonNegIntField(label: string) {
  return z
    .number({ invalid_type_error: `${label}必须为数字` })
    .int(`${label}必须为整数`)
    .min(0, `${label}不能小于 0`)
    .max(Number.MAX_SAFE_INTEGER, `${label}数值过大`);
}

const shotItemSchema = z.object(
  {
    seq: z.preprocess(
      (v) => (v === null || v === undefined ? undefined : v),
      z
        .number({ invalid_type_error: '分镜序号 seq 必须为整数' })
        .int('分镜序号 seq 必须为整数')
        .min(1, '分镜序号 seq 必须大于等于 1')
        .max(9999, '分镜序号 seq 不能超过 9999')
        .optional(),
    ),
    scene: optionalShotString(),
    shot_size: optionalShotString(),
    visual: optionalShotString(),
    line: optionalShotString(),
    on_screen_text: optionalShotString(),
    props: optionalShotString(),
    duration_sec: z.preprocess(
      (v) => (v === null || v === undefined ? 0 : v),
      z
        .number({ invalid_type_error: '分镜时长必须为数字' })
        .finite('分镜时长必须为有效数字')
        .min(0, '分镜时长不能小于 0'),
    ),
    notes: optionalShotString(),
  },
  { invalid_type_error: '分镜项必须为对象', required_error: '分镜项不能为空' },
);

function shotListField() {
  return z
    .array(shotItemSchema, { invalid_type_error: '分镜列表必须为数组' })
    .max(200, '分镜最多 200 项')
    .superRefine((items, ctx) => {
      const seen = new Set<number>();
      items.forEach((item, idx) => {
        const seq = item.seq ?? idx + 1;
        if (seen.has(seq)) {
          ctx.addIssue({
            code: z.ZodIssueCode.custom,
            path: [idx, 'seq'],
            message: `分镜序号 seq 重复：${seq}`,
          });
        }
        seen.add(seq);
      });
    })
    .transform((items): ShotItem[] =>
      items.map((item, idx) => ({
        seq: item.seq ?? idx + 1,
        scene: item.scene,
        shot_size: item.shot_size,
        visual: item.visual,
        line: item.line,
        on_screen_text: item.on_screen_text,
        props: item.props,
        duration_sec: item.duration_sec,
        notes: item.notes,
      })),
    );
}

function optionalShotListField() {
  return shotListField().optional();
}

function dateField(label: string) {
  return z
    .string({ required_error: `${label}不能为空`, invalid_type_error: `${label}格式不合法，需为 YYYY-MM-DD` })
    .trim()
    .refine(isValidDateString, `${label}格式不合法，需为 YYYY-MM-DD`);
}

function nullableDateField(label: string) {
  return z.preprocess(
    (v) => {
      if (v === null) return null;
      if (typeof v === 'string') {
        const t = v.trim();
        return t === '' ? null : t;
      }
      return v;
    },
    z
      .string({ invalid_type_error: `${label}格式不合法，需为 YYYY-MM-DD` })
      .refine(isValidDateString, `${label}格式不合法，需为 YYYY-MM-DD`)
      .nullable(),
  );
}

function optionalDateField(label: string) {
  return z.preprocess(
    (v) => {
      if (v === undefined) return undefined;
      if (v === null) return null;
      if (typeof v === 'string') {
        const t = v.trim();
        return t === '' ? null : t;
      }
      return v;
    },
    z
      .string({ invalid_type_error: `${label}格式不合法，需为 YYYY-MM-DD` })
      .refine(isValidDateString, `${label}格式不合法，需为 YYYY-MM-DD`)
      .nullable()
      .optional(),
  );
}

function nullableTimeField(label: string) {
  return z.preprocess(
    (v) => {
      if (v === null) return null;
      if (typeof v === 'string') {
        const t = v.trim();
        return t === '' ? null : t;
      }
      return v;
    },
    z
      .string({ invalid_type_error: `${label}格式不合法，需为 HH:mm` })
      .refine(isValidTimeString, `${label}格式不合法，需为 HH:mm`)
      .nullable(),
  );
}

function optionalTimeField(label: string) {
  return z.preprocess(
    (v) => {
      if (v === undefined) return undefined;
      if (v === null) return null;
      if (typeof v === 'string') {
        const t = v.trim();
        return t === '' ? null : t;
      }
      return v;
    },
    z
      .string({ invalid_type_error: `${label}格式不合法，需为 HH:mm` })
      .refine(isValidTimeString, `${label}格式不合法，需为 HH:mm`)
      .nullable()
      .optional(),
  );
}

function requiredTimestampField(label: string) {
  return z
    .string({ required_error: `${label}不能为空`, invalid_type_error: `${label}格式不合法，需为 ISO8601 时间` })
    .trim()
    .refine((v) => normalizeTimestamp(v) !== null, `${label}格式不合法，需为 ISO8601 时间`)
    .transform((v) => normalizeTimestamp(v) as string);
}

function nullableTimestampField(label: string) {
  return z.preprocess(
    (v) => {
      if (v === null) return null;
      if (typeof v === 'string') {
        const t = v.trim();
        return t === '' ? null : t;
      }
      return v;
    },
    z
      .string({ invalid_type_error: `${label}格式不合法，需为 ISO8601 时间` })
      .refine((v) => normalizeTimestamp(v) !== null, `${label}格式不合法，需为 ISO8601 时间`)
      .transform((v) => normalizeTimestamp(v) as string)
      .nullable(),
  );
}

function optionalTimestampField(label: string) {
  return z.preprocess(
    (v) => {
      if (v === undefined) return undefined;
      if (v === null) return null;
      if (typeof v === 'string') {
        const t = v.trim();
        return t === '' ? null : t;
      }
      return v;
    },
    z
      .string({ invalid_type_error: `${label}格式不合法，需为 ISO8601 时间` })
      .refine((v) => normalizeTimestamp(v) !== null, `${label}格式不合法，需为 ISO8601 时间`)
      .transform((v) => normalizeTimestamp(v) as string)
      .nullable()
      .optional(),
  );
}

function requiredTimestampWhenPresentField(label: string) {
  return z.preprocess(
    (v) => (typeof v === 'string' ? v.trim() : v),
    z
      .string({ invalid_type_error: `${label}不能为空，格式需为 ISO8601 时间` })
      .refine((v) => normalizeTimestamp(v) !== null, `${label}格式不合法，需为 ISO8601 时间`)
      .transform((v) => normalizeTimestamp(v) as string)
      .optional(),
  );
}

function nullableIdField(label: string) {
  return z.preprocess(
    (v) => {
      if (v === undefined) return undefined;
      if (v === null) return null;
      if (typeof v === 'string') {
        const t = v.trim();
        return t === '' ? null : t;
      }
      return v;
    },
    z
      .string({ invalid_type_error: `${label}必须为字符串` })
      .max(200, `${label}不能超过 200 个字符`)
      .nullable(),
  );
}

function nullableEnumField<T extends readonly [string, ...string[]]>(values: T, label: string) {
  return z.preprocess(
    (v) => (v === undefined ? undefined : v === null || (typeof v === 'string' && v.trim() === '') ? null : v),
    enumField(values, label).nullable(),
  );
}

// ---------------------------------------------------------------------------
// Query schemas
// ---------------------------------------------------------------------------

const queryText = z.preprocess(
  (v) => (typeof v === 'string' ? (v.trim() === '' ? undefined : v.trim()) : v),
  z.string().max(200, '搜索关键词不能超过 200 个字符').optional(),
);

const queryEnum = <T extends readonly [string, ...string[]]>(values: T, label: string) =>
  z.preprocess(emptyToUndefined, enumField(values, label).optional());

const queryDate = (label: string) =>
  z.preprocess(
    emptyToUndefined,
    z
      .string({ invalid_type_error: `${label}格式不合法，需为 YYYY-MM-DD` })
      .refine(isValidDateString, `${label}格式不合法，需为 YYYY-MM-DD`)
      .optional(),
  );

const queryId = (label: string) =>
  z.preprocess(emptyToUndefined, z.string({ invalid_type_error: `${label}必须为字符串` }).optional());

export function assertDateRange(from?: string, to?: string): void {
  if (from && to && from > to) {
    throw validationError([{ path: 'from', message: '开始日期不能晚于结束日期' }]);
  }
}

export const topicsQuerySchema = z.object({
  search: queryText,
  status: queryEnum(TOPIC_STATUSES, '选题状态'),
  content_type: queryEnum(CONTENT_TYPES, '内容类型'),
  priority: queryEnum(PRIORITIES, '优先级'),
});

export const scriptsQuerySchema = z.object({
  search: queryText,
  topic_id: queryId('选题 ID'),
  status: queryEnum(SCRIPT_STATUSES, '脚本状态'),
  content_type: queryEnum(CONTENT_TYPES, '内容类型'),
});

export const schedulesQuerySchema = z.object({
  search: queryText,
  status: queryEnum(SCHEDULE_STATUSES, '排期状态'),
  script_id: queryId('脚本 ID'),
  from: queryDate('开始日期'),
  to: queryDate('结束日期'),
});

export const tasksQuerySchema = z.object({
  search: queryText,
  status: queryEnum(TASK_FILTER_STATUSES, '待办状态'),
  priority: queryEnum(PRIORITIES, '优先级'),
  related_type: queryEnum(RELATED_TYPES, '关联类型'),
  related_id: queryId('关联对象 ID'),
  from: queryDate('截止开始日期'),
  to: queryDate('截止结束日期'),
});

export const publishesQuerySchema = z.object({
  search: queryText,
  status: queryEnum(PUBLISH_STATUSES, '发布状态'),
  script_id: queryId('脚本 ID'),
  content_type: queryEnum(CONTENT_TYPES, '内容类型'),
  from: queryDate('开始日期'),
  to: queryDate('结束日期'),
});

export const dashboardQuerySchema = z.object({
  from: queryDate('开始日期'),
  to: queryDate('结束日期'),
  content_type: queryEnum(CONTENT_TYPES, '内容类型'),
});

// ---------------------------------------------------------------------------
// Topics
// ---------------------------------------------------------------------------

const topicFields = {
  title: titleField('选题标题'),
  content_type: enumField(CONTENT_TYPES, '内容类型'),
  status: enumField(TOPIC_STATUSES, '选题状态'),
  priority: enumField(PRIORITIES, '优先级'),
  tags: stringListField('标签'),
  hook: nullableTextField('开场钩子'),
  notes: nullableTextField('备注'),
};

export const topicCreateSchema = z.object({
  title: topicFields.title,
  content_type: topicFields.content_type,
  status: topicFields.status.optional(),
  priority: topicFields.priority.optional(),
  tags: topicFields.tags.optional(),
  hook: topicFields.hook.optional(),
  notes: topicFields.notes.optional(),
});

export const topicPatchSchema = z.object(topicFields).partial();

// ---------------------------------------------------------------------------
// Scripts
// ---------------------------------------------------------------------------

const scriptFields = {
  topic_id: requiredIdField('所属选题'),
  title: titleField('脚本标题'),
  status: enumField(SCRIPT_STATUSES, '脚本状态'),
  duration_sec: nonNegIntField('时长'),
  cover_text: nullableTextField('封面文案'),
  caption: nullableTextField('发布文案'),
  hashtags: stringListField('话题标签'),
  bgm: nullableTextField('背景音乐'),
  shot_list: shotListField(),
  notes: nullableTextField('备注'),
};

export const scriptCreateSchema = z.object({
  topic_id: scriptFields.topic_id,
  title: scriptFields.title,
  status: scriptFields.status.optional(),
  duration_sec: scriptFields.duration_sec.optional(),
  cover_text: scriptFields.cover_text.optional(),
  caption: scriptFields.caption.optional(),
  hashtags: scriptFields.hashtags.optional(),
  bgm: scriptFields.bgm.optional(),
  shot_list: scriptFields.shot_list.optional(),
  notes: scriptFields.notes.optional(),
});

export const scriptPatchSchema = z.object(scriptFields).partial();

export const scriptFromTopicSchema = z.object({
  title: scriptFields.title.optional(),
  status: scriptFields.status.optional(),
  duration_sec: scriptFields.duration_sec.optional(),
  cover_text: scriptFields.cover_text.optional(),
  caption: scriptFields.caption.optional(),
  hashtags: scriptFields.hashtags.optional(),
  bgm: scriptFields.bgm.optional(),
  shot_list: scriptFields.shot_list.optional(),
  notes: scriptFields.notes.optional(),
});

export const scriptImportItemSchema = z.object({
  topic_title: titleField('选题标题'),
  topic_content_type: enumField(CONTENT_TYPES, '内容类型').optional(),
  topic_tags: optionalStringListField('选题标签'),
  title: titleField('脚本标题'),
  status: scriptFields.status.optional(),
  duration_sec: scriptFields.duration_sec.optional(),
  cover_text: scriptFields.cover_text.optional(),
  caption: scriptFields.caption.optional(),
  hashtags: scriptFields.hashtags.optional(),
  bgm: scriptFields.bgm.optional(),
  shot_list: scriptFields.shot_list.optional(),
  notes: scriptFields.notes.optional(),
});

export const scriptsImportEnvelopeSchema = z.object({
  schema_version: z.unknown().optional(),
  scripts: z.unknown(),
});

// ---------------------------------------------------------------------------
// Schedules
// ---------------------------------------------------------------------------

const scheduleFields = {
  script_id: nullableIdField('关联脚本'),
  title: titleField('排期标题'),
  shoot_date: dateField('拍摄日期'),
  start_time: nullableTimeField('开始时间'),
  end_time: nullableTimeField('结束时间'),
  location: nullableTextField('拍摄地点'),
  status: enumField(SCHEDULE_STATUSES, '排期状态'),
  notes: nullableTextField('备注'),
};

export const scheduleCreateSchema = z.object({
  script_id: scheduleFields.script_id.optional(),
  title: scheduleFields.title,
  shoot_date: scheduleFields.shoot_date,
  start_time: scheduleFields.start_time.optional(),
  end_time: scheduleFields.end_time.optional(),
  location: scheduleFields.location.optional(),
  status: scheduleFields.status.optional(),
  notes: scheduleFields.notes.optional(),
});

export const schedulePatchSchema = z.object(scheduleFields).partial();

// ---------------------------------------------------------------------------
// Tasks
// ---------------------------------------------------------------------------

const taskFields = {
  title: titleField('待办标题'),
  due_date: nullableDateField('截止日期'),
  priority: enumField(PRIORITIES, '优先级'),
  status: enumField(TASK_STATUSES, '待办状态'),
  related_type: nullableEnumField(RELATED_TYPES, '关联类型'),
  related_id: nullableIdField('关联对象 ID'),
  notes: nullableTextField('备注'),
};

export const taskCreateSchema = z.object({
  title: taskFields.title,
  due_date: taskFields.due_date.optional(),
  priority: taskFields.priority.optional(),
  status: taskFields.status.optional(),
  related_type: taskFields.related_type.optional(),
  related_id: taskFields.related_id.optional(),
  notes: taskFields.notes.optional(),
});

export const taskPatchSchema = z.object(taskFields).partial();

// ---------------------------------------------------------------------------
// Publishes & snapshots
// ---------------------------------------------------------------------------

const publishFields = {
  script_id: requiredIdField('所属脚本'),
  title: titleField('发布标题'),
  status: enumField(PUBLISH_STATUSES, '发布状态'),
  publish_at: nullableTimestampField('发布时间'),
  video_url: nullableTextField('视频链接'),
  cover_text: nullableTextField('封面文案'),
  caption: nullableTextField('发布文案'),
  hashtags: stringListField('话题标签'),
  review_good: nullableTextField('复盘-做得好'),
  review_improve: nullableTextField('复盘-待改进'),
  review_reusable: nullableTextField('复盘-可复用经验'),
};

export const publishCreateSchema = z.object({
  script_id: publishFields.script_id,
  title: publishFields.title,
  status: publishFields.status.optional(),
  publish_at: publishFields.publish_at.optional(),
  video_url: publishFields.video_url.optional(),
  cover_text: publishFields.cover_text.optional(),
  caption: publishFields.caption.optional(),
  hashtags: publishFields.hashtags.optional(),
  review_good: publishFields.review_good.optional(),
  review_improve: publishFields.review_improve.optional(),
  review_reusable: publishFields.review_reusable.optional(),
});

export const publishPatchSchema = z.object(publishFields).partial();

const completionRateField = z
  .number({ invalid_type_error: '完播率必须为数字' })
  .finite('完播率必须为有效数字')
  .min(0, '完播率不能小于 0')
  .max(100, '完播率不能大于 100')
  .nullable();

const snapshotMetricFields = {
  plays: nonNegIntField('播放量'),
  likes: nonNegIntField('点赞数'),
  comments: nonNegIntField('评论数'),
  shares: nonNegIntField('转发数'),
  favorites: nonNegIntField('收藏数'),
  followers_gained: nonNegIntField('涨粉数'),
  completion_rate: completionRateField,
  notes: nullableTextField('备注'),
};

export const snapshotCreateSchema = z.object({
  checkpoint: enumField(CHECKPOINTS, '快照节点'),
  captured_at: optionalTimestampField('采集时间'),
  plays: snapshotMetricFields.plays.optional(),
  likes: snapshotMetricFields.likes.optional(),
  comments: snapshotMetricFields.comments.optional(),
  shares: snapshotMetricFields.shares.optional(),
  favorites: snapshotMetricFields.favorites.optional(),
  followers_gained: snapshotMetricFields.followers_gained.optional(),
  completion_rate: snapshotMetricFields.completion_rate.optional(),
  notes: snapshotMetricFields.notes.optional(),
  overwrite: z.boolean({ invalid_type_error: 'overwrite 必须为布尔值' }).optional(),
});

export const snapshotPatchSchema = z.object({
  checkpoint: enumField(CHECKPOINTS, '快照节点').optional(),
  captured_at: requiredTimestampWhenPresentField('采集时间'),
  plays: snapshotMetricFields.plays.optional(),
  likes: snapshotMetricFields.likes.optional(),
  comments: snapshotMetricFields.comments.optional(),
  shares: snapshotMetricFields.shares.optional(),
  favorites: snapshotMetricFields.favorites.optional(),
  followers_gained: snapshotMetricFields.followers_gained.optional(),
  completion_rate: completionRateField.optional(),
  notes: snapshotMetricFields.notes.optional(),
});

// ---------------------------------------------------------------------------
// Export/import row schemas (all columns required; nullable columns accept null)
// ---------------------------------------------------------------------------

export const exportTopicRowSchema = z.object({
  id: requiredIdField('选题 ID'),
  title: titleField('选题标题'),
  content_type: enumField(CONTENT_TYPES, '内容类型'),
  status: enumField(TOPIC_STATUSES, '选题状态'),
  priority: enumField(PRIORITIES, '优先级'),
  tags: stringListField('标签'),
  hook: nullableTextField('开场钩子'),
  notes: nullableTextField('备注'),
  created_at: requiredTimestampField('创建时间'),
  updated_at: requiredTimestampField('更新时间'),
});

export const exportScriptRowSchema = z.object({
  id: requiredIdField('脚本 ID'),
  topic_id: requiredIdField('所属选题'),
  title: titleField('脚本标题'),
  status: enumField(SCRIPT_STATUSES, '脚本状态'),
  duration_sec: nonNegIntField('时长'),
  cover_text: nullableTextField('封面文案'),
  caption: nullableTextField('发布文案'),
  hashtags: stringListField('话题标签'),
  bgm: nullableTextField('背景音乐'),
  shot_list: shotListField(),
  notes: nullableTextField('备注'),
  created_at: requiredTimestampField('创建时间'),
  updated_at: requiredTimestampField('更新时间'),
});

export const exportScheduleRowSchema = z.object({
  id: requiredIdField('排期 ID'),
  script_id: nullableIdField('关联脚本'),
  title: titleField('排期标题'),
  shoot_date: dateField('拍摄日期'),
  start_time: nullableTimeField('开始时间'),
  end_time: nullableTimeField('结束时间'),
  location: nullableTextField('拍摄地点'),
  status: enumField(SCHEDULE_STATUSES, '排期状态'),
  notes: nullableTextField('备注'),
  created_at: requiredTimestampField('创建时间'),
  updated_at: requiredTimestampField('更新时间'),
});

export const exportTaskRowSchema = z.object({
  id: requiredIdField('待办 ID'),
  title: titleField('待办标题'),
  due_date: nullableDateField('截止日期'),
  priority: enumField(PRIORITIES, '优先级'),
  status: enumField(TASK_STATUSES, '待办状态'),
  related_type: nullableEnumField(RELATED_TYPES, '关联类型'),
  related_id: nullableIdField('关联对象 ID'),
  notes: nullableTextField('备注'),
  completed_at: nullableTimestampField('完成时间'),
  created_at: requiredTimestampField('创建时间'),
  updated_at: requiredTimestampField('更新时间'),
});

export const exportPublishRowSchema = z.object({
  id: requiredIdField('发布 ID'),
  script_id: requiredIdField('所属脚本'),
  title: titleField('发布标题'),
  status: enumField(PUBLISH_STATUSES, '发布状态'),
  publish_at: nullableTimestampField('发布时间'),
  video_url: nullableTextField('视频链接'),
  cover_text: nullableTextField('封面文案'),
  caption: nullableTextField('发布文案'),
  hashtags: stringListField('话题标签'),
  review_good: nullableTextField('复盘-做得好'),
  review_improve: nullableTextField('复盘-待改进'),
  review_reusable: nullableTextField('复盘-可复用经验'),
  created_at: requiredTimestampField('创建时间'),
  updated_at: requiredTimestampField('更新时间'),
});

export const exportSnapshotRowSchema = z.object({
  id: requiredIdField('快照 ID'),
  publish_id: requiredIdField('所属发布'),
  checkpoint: enumField(CHECKPOINTS, '快照节点'),
  captured_at: requiredTimestampField('采集时间'),
  plays: nonNegIntField('播放量'),
  likes: nonNegIntField('点赞数'),
  comments: nonNegIntField('评论数'),
  shares: nonNegIntField('转发数'),
  favorites: nonNegIntField('收藏数'),
  followers_gained: nonNegIntField('涨粉数'),
  completion_rate: completionRateField,
  notes: nullableTextField('备注'),
  created_at: requiredTimestampField('创建时间'),
});

export const exportAppMetaRowSchema = z.object({
  key: requiredIdField('元信息 key'),
  value: z.string({ invalid_type_error: '元信息 value 必须为字符串' }),
});

export function parseScriptsImportEnvelope(raw: unknown): {
  items: Array<z.infer<typeof scriptImportItemSchema>>;
} {
  const fail = (details: Array<{ index: number | null; path: string; message: string }>): never => {
    throw new AppError(
      400,
      'IMPORT_VALIDATION_FAILED',
      `脚本导入校验失败，共 ${details.length} 处错误，未写入任何数据`,
      details,
    );
  };

  if (raw === null || typeof raw !== 'object' || Array.isArray(raw)) {
    fail([{ index: null, path: 'scripts', message: '请求体必须为 JSON 对象且包含 scripts 数组' }]);
  }
  const body = raw as Record<string, unknown>;
  if ('schema_version' in body && body.schema_version !== undefined) {
    if (body.schema_version !== 1) {
      throw new AppError(
        400,
        'SCHEMA_VERSION_MISMATCH',
        `schema_version 不匹配：当前仅支持 1，收到 ${JSON.stringify(body.schema_version)}`,
        { expected: 1, received: body.schema_version },
      );
    }
  }
  const scripts = body.scripts;
  if (!Array.isArray(scripts)) {
    fail([{ index: null, path: 'scripts', message: 'scripts 必须为数组' }]);
  }
  const list = scripts as unknown[];
  if (list.length === 0) {
    fail([{ index: null, path: 'scripts', message: 'scripts 不能为空' }]);
  }
  if (list.length > 500) {
    fail([{ index: null, path: 'scripts', message: 'scripts 单次最多导入 500 条' }]);
  }

  const details: Array<{ index: number | null; path: string; message: string }> = [];
  const items: Array<z.infer<typeof scriptImportItemSchema>> = [];
  list.forEach((entry, index) => {
    const result = scriptImportItemSchema.safeParse(entry);
    if (!result.success) {
      for (const issue of result.error.issues) {
        const suffix = issue.path.length > 0 ? `.${issue.path.join('.')}` : '';
        details.push({
          index,
          path: `scripts[${index}]${suffix}`,
          message: issue.message,
        });
      }
    } else {
      items.push(result.data);
    }
  });
  if (details.length > 0) {
    throw new AppError(
      400,
      'IMPORT_VALIDATION_FAILED',
      `脚本导入校验失败，共 ${details.length} 处错误，未写入任何数据`,
      details,
    );
  }
  return { items };
}

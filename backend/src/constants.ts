export const CONTENT_TYPES = ['校园日常', '情侣日常', '其他'] as const;
export const PRIORITIES = ['高', '中', '低'] as const;
export const TOPIC_STATUSES = ['灵感', '已立项', '制作中', '已发布', '搁置'] as const;
export const SCRIPT_STATUSES = ['草稿', '待拍', '待剪', '待发布', '已发布', '归档'] as const;
export const SCHEDULE_STATUSES = ['计划中', '已拍摄', '已取消'] as const;
export const TASK_STATUSES = ['待办', '已完成'] as const;
export const TASK_FILTER_STATUSES = ['待办', '已完成', '逾期'] as const;
export const PUBLISH_STATUSES = ['待发布', '已发布'] as const;
export const CHECKPOINTS = ['24h', '72h', '7天', '自定义'] as const;
export const RELATED_TYPES = ['topic', 'script', 'schedule', 'publish'] as const;

export type ContentType = (typeof CONTENT_TYPES)[number];
export type Priority = (typeof PRIORITIES)[number];
export type TopicStatus = (typeof TOPIC_STATUSES)[number];
export type ScriptStatus = (typeof SCRIPT_STATUSES)[number];
export type ScheduleStatus = (typeof SCHEDULE_STATUSES)[number];
export type TaskStatus = (typeof TASK_STATUSES)[number];
export type PublishStatus = (typeof PUBLISH_STATUSES)[number];
export type Checkpoint = (typeof CHECKPOINTS)[number];
export type RelatedType = (typeof RELATED_TYPES)[number];

export const DEFAULTS = {
  priority: '中' as Priority,
  topicStatus: '灵感' as TopicStatus,
  scriptStatus: '草稿' as ScriptStatus,
  scheduleStatus: '计划中' as ScheduleStatus,
  taskStatus: '待办' as TaskStatus,
  publishStatus: '待发布' as PublishStatus,
};

export const ENUMS = {
  content_type: CONTENT_TYPES,
  priority: PRIORITIES,
  topic_status: TOPIC_STATUSES,
  script_status: SCRIPT_STATUSES,
  schedule_status: SCHEDULE_STATUSES,
  task_status: TASK_STATUSES,
  publish_status: PUBLISH_STATUSES,
  checkpoint: CHECKPOINTS,
  related_type: RELATED_TYPES,
};

export const DEFAULTS_PUBLIC = {
  priority: DEFAULTS.priority,
  topic_status: DEFAULTS.topicStatus,
  script_status: DEFAULTS.scriptStatus,
  schedule_status: DEFAULTS.scheduleStatus,
  task_status: DEFAULTS.taskStatus,
  publish_status: DEFAULTS.publishStatus,
};

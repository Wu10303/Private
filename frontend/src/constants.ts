export const SHOT_SIZES = ['大远景', '远景', '全景', '中景', '中近景', '近景', '特写', '大特写'];

export const STATUS_COLORS: Record<string, string> = {
  // 选题
  灵感: 'gold',
  已立项: 'blue',
  制作中: 'purple',
  已发布: 'green',
  搁置: 'default',
  // 脚本
  草稿: 'default',
  待拍: 'orange',
  待剪: 'gold',
  待发布: 'blue',
  归档: 'default',
  // 排期
  计划中: 'blue',
  已拍摄: 'green',
  已取消: 'default',
  // 待办
  待办: 'orange',
  已完成: 'green',
  // 发布
  // 快照节点
  '24h': 'blue',
  '72h': 'cyan',
  '7天': 'purple',
  自定义: 'default',
};

export const PRIORITY_COLORS: Record<string, string> = {
  高: 'red',
  中: 'gold',
  低: 'default',
};

export const RELATED_TYPE_LABELS: Record<string, string> = {
  topic: '选题',
  script: '脚本',
  schedule: '拍摄排期',
  publish: '发布记录',
};

export const CHART_PALETTE = ['#4f46e5', '#06b6d4', '#f59e0b', '#f43f5e', '#10b981', '#8b5cf6', '#f97316', '#3b82f6'];

export const CHART_FONT =
  "-apple-system, BlinkMacSystemFont, 'Segoe UI', 'PingFang SC', 'Hiragino Sans GB', 'Microsoft YaHei', sans-serif";

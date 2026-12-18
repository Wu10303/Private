import path from 'node:path';
import { DEFAULT_DB_PATH } from '../config.js';
import { closeDatabase, openDatabase } from '../db/database.js';
import { addDays, todayLocalDate } from '../lib/time.js';

const dbPath = process.env.WORKBENCH_DB_PATH
  ? path.resolve(process.env.WORKBENCH_DB_PATH)
  : DEFAULT_DB_PATH;

const db = openDatabase(dbPath);
const today = todayLocalDate();
const now = new Date();
const nowIso = now.toISOString();
const daysAgoIso = (days: number) => new Date(now.getTime() - days * 86400000).toISOString();
const hoursAgoIso = (hours: number) => new Date(now.getTime() - hours * 3600000).toISOString();
const localNoonIso = (date: string) => new Date(`${date}T12:00:00`).toISOString();

const shotListCampus = JSON.stringify([
  {
    seq: 1,
    scene: '图书馆门口',
    shot_size: '全景',
    visual: '清晨天还未亮，图书馆灯光亮起，学生陆续进入',
    line: '凌晨六点的图书馆，真的有人在努力吗？',
    on_screen_text: '凌晨六点的图书馆',
    props: '书包、校园卡',
    duration_sec: 8,
    notes: '用环境音保留清晨氛围',
  },
  {
    seq: 2,
    scene: '自习区',
    shot_size: '中景',
    visual: '翻书、写字、喝水等细节快切，最后定格在专注的侧脸',
    line: '每一个安静的清晨，都在悄悄拉开差距。',
    on_screen_text: '把清晨留给更重要的事',
    props: '书本、台灯、保温杯',
    duration_sec: 20,
    notes: '节奏逐渐加快',
  },
  {
    seq: 3,
    scene: '图书馆窗外',
    shot_size: '远景',
    visual: '太阳升起，主角合上书微笑',
    line: '明天早上，要不要一起？',
    on_screen_text: '评论区立个早起 flag',
    props: '书本',
    duration_sec: 8,
    notes: '结尾引导互动',
  },
]);

const shotListCouple = JSON.stringify([
  {
    seq: 1,
    scene: '高铁站出站口',
    shot_size: '全景',
    visual: '人群涌动，主角拖着行李小跑向镜头',
    line: '异地恋的第 128 天，我们终于见面了。',
    on_screen_text: '异地恋见面倒计时',
    props: '行李箱、花束',
    duration_sec: 10,
    notes: '保留现场收音',
  },
  {
    seq: 2,
    scene: '地铁上',
    shot_size: '近景',
    visual: '两人并肩坐着，手握着手，相视而笑',
    line: '见面的第一件事，是先吃一顿热乎的饭。',
    on_screen_text: '见面第一天',
    props: '背包',
    duration_sec: 15,
    notes: '手持跟拍',
  },
  {
    seq: 3,
    scene: '餐厅',
    shot_size: '中景',
    visual: '一起吃饭碰杯，镜头慢慢拉远',
    line: '把每一次见面，都过成值得纪念的日子。',
    on_screen_text: '下次见，很快',
    props: '餐具、饮料',
    duration_sec: 12,
    notes: '暖色调滤镜',
  },
]);

const run = db.transaction(() => {
  const insertTopic = db.prepare(`
    INSERT OR IGNORE INTO topics
      (id, title, content_type, status, priority, tags_json, hook, notes, created_at, updated_at)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
  `);
  insertTopic.run(
    'top_seed_campus',
    '期末周图书馆vlog',
    '校园日常',
    '制作中',
    '高',
    JSON.stringify(['校园', '期末', '学习']),
    '凌晨六点的图书馆，真的有人在努力吗？',
    '种子演示数据：记录校园学习与生活。',
    nowIso,
    nowIso,
  );
  insertTopic.run(
    'top_seed_couple',
    '异地恋周末见面',
    '情侣日常',
    '已发布',
    '中',
    JSON.stringify(['情侣', '异地恋']),
    '异地恋的第 128 天，我们终于见面了。',
    '种子演示数据：情侣日常记录。',
    nowIso,
    nowIso,
  );
  insertTopic.run(
    'top_seed_other',
    '独居生活碎片',
    '其他',
    '已立项',
    '低',
    JSON.stringify(['生活', '独居']),
    '一个人住之后，我学会了认真照顾自己。',
    '种子演示数据：其他内容类型。',
    nowIso,
    nowIso,
  );
  insertTopic.run(
    'top_seed_idea',
    '早八人自救指南',
    '校园日常',
    '灵感',
    '中',
    JSON.stringify(['校园', '早八']),
    '早八前十分钟，如何体面地出现在教室？',
    '种子演示数据：灵感状态。',
    nowIso,
    nowIso,
  );
  insertTopic.run(
    'top_seed_shelved',
    '宿舍改造计划',
    '校园日常',
    '搁置',
    '低',
    JSON.stringify(['宿舍', '收纳']),
    '预算两百元，把四人间改造成自习室。',
    '种子演示数据：搁置状态。',
    nowIso,
    nowIso,
  );

  const insertScript = db.prepare(`
    INSERT OR IGNORE INTO scripts
      (id, topic_id, title, status, duration_sec, cover_text, caption, hashtags_json, bgm,
       shot_list_json, notes, created_at, updated_at)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
  `);
  insertScript.run(
    'scr_seed_campus_pub',
    'top_seed_campus',
    '凌晨六点的图书馆',
    '已发布',
    48,
    '凌晨六点的图书馆｜真实记录',
    '每一个安静的清晨，都在悄悄拉开差距。',
    JSON.stringify(['#校园日常', '#期末周', '#图书馆']),
    '轻快钢琴',
    shotListCampus,
    '种子演示数据：已发布脚本，关联发布记录。',
    nowIso,
    nowIso,
  );
  insertScript.run(
    'scr_seed_campus_pub2',
    'top_seed_campus',
    '占座攻略',
    '已发布',
    35,
    '期末周占座攻略｜亲测有效',
    '期末周图书馆占座，这几个时间段成功率最高。',
    JSON.stringify(['#校园日常', '#占座攻略']),
    'Lo-fi 午后',
    '[]',
    '种子演示数据：已发布但尚未录入指标快照。',
    nowIso,
    nowIso,
  );
  insertScript.run(
    'scr_seed_campus_pending',
    'top_seed_campus',
    '闭馆前的十分钟',
    '待发布',
    36,
    '闭馆前的十分钟，大家都在做什么？',
    '闭馆音乐响起之前，图书馆里还有这些温暖的小事。',
    JSON.stringify(['#校园日常', '#图书馆']),
    '治愈吉他',
    '[]',
    '种子演示数据：待发布脚本。',
    nowIso,
    nowIso,
  );
  insertScript.run(
    'scr_seed_campus_draft',
    'top_seed_campus',
    '期末周复盘',
    '草稿',
    40,
    '期末周复盘：哪些方法真的有用？',
    '复盘一次期末周，把真正有效的方法留下来。',
    JSON.stringify(['#期末复习', '#学习分享']),
    null,
    '[]',
    '种子演示数据：草稿脚本。',
    nowIso,
    nowIso,
  );
  insertScript.run(
    'scr_seed_couple_pub',
    'top_seed_couple',
    '高铁站见面',
    '已发布',
    55,
    '异地恋见面｜高铁站飞奔拥抱',
    '异地恋的第 128 天，我们终于见面了。',
    JSON.stringify(['#情侣日常', '#异地恋', '#见面']),
    '校园民谣',
    shotListCouple,
    '种子演示数据：已发布脚本，含多条指标快照。',
    nowIso,
    nowIso,
  );
  insertScript.run(
    'scr_seed_couple_edit',
    'top_seed_couple',
    '周末两天一夜',
    '待剪',
    50,
    '异地恋周末两天一夜怎么过？',
    '两天一夜的见面行程，安排得满满当当。',
    JSON.stringify(['#情侣日常', '#周末去哪儿']),
    '轻快钢琴',
    '[]',
    '种子演示数据：待剪脚本，关联拍摄排期。',
    nowIso,
    nowIso,
  );
  insertScript.run(
    'scr_seed_other_pub',
    'top_seed_other',
    '周末独居vlog',
    '已发布',
    42,
    '独居周末vlog｜认真生活的一天',
    '一个人也要好好吃饭，好好生活。',
    JSON.stringify(['#独居生活', '#周末vlog']),
    'Lo-fi 午后',
    '[]',
    '种子演示数据：其他类型已发布脚本。',
    nowIso,
    nowIso,
  );
  insertScript.run(
    'scr_seed_other_plan',
    'top_seed_other',
    '一人食晚餐',
    '待拍',
    38,
    '一人食晚餐｜十五分钟搞定',
    '下班后十五分钟，给自己做一顿热乎的晚餐。',
    JSON.stringify(['#一人食', '#晚餐']),
    null,
    '[]',
    '种子演示数据：待拍脚本。',
    nowIso,
    nowIso,
  );

  const insertSchedule = db.prepare(`
    INSERT OR IGNORE INTO schedules
      (id, script_id, title, shoot_date, start_time, end_time, location, status, notes, created_at, updated_at)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
  `);
  insertSchedule.run(
    'sch_seed_campus_plan',
    'scr_seed_campus_pending',
    '补拍图书馆空镜与闭馆广播',
    addDays(today, 2),
    '09:00',
    '11:00',
    '学校图书馆',
    '计划中',
    '避开考试周高峰时段。',
    nowIso,
    nowIso,
  );
  insertSchedule.run(
    'sch_seed_couple_shot',
    'scr_seed_couple_edit',
    '高铁站外景补拍',
    addDays(today, -3),
    '15:00',
    '16:30',
    '高铁站南广场',
    '已拍摄',
    '已完成补拍，等待剪辑。',
    nowIso,
    nowIso,
  );
  insertSchedule.run(
    'sch_seed_other_cancel',
    'scr_seed_other_plan',
    '一人食晚餐拍摄',
    addDays(today, 1),
    '18:00',
    '19:30',
    '出租屋厨房',
    '已取消',
    '因临时加班取消，改期拍摄。',
    nowIso,
    nowIso,
  );
  insertSchedule.run(
    'sch_seed_detached',
    null,
    '整理下月选题清单',
    addDays(today, 5),
    null,
    null,
    '自习室',
    '计划中',
    '未关联具体脚本的独立排期。',
    nowIso,
    nowIso,
  );

  const insertTask = db.prepare(`
    INSERT OR IGNORE INTO tasks
      (id, title, due_date, priority, status, related_type, related_id, notes, completed_at, created_at, updated_at)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
  `);
  insertTask.run(
    'tsk_seed_overdue',
    '提交图书馆拍摄申请',
    addDays(today, -2),
    '高',
    '待办',
    'topic',
    'top_seed_campus',
    '需提前联系图书馆老师确认拍摄时间。',
    null,
    nowIso,
    nowIso,
  );
  insertTask.run(
    'tsk_seed_today',
    '剪辑《高铁站见面》',
    today,
    '中',
    '待办',
    'script',
    'scr_seed_couple_pub',
    '完成字幕与封面。',
    null,
    nowIso,
    nowIso,
  );
  insertTask.run(
    'tsk_seed_upcoming',
    '准备周末拍摄道具',
    addDays(today, 3),
    '低',
    '待办',
    'schedule',
    'sch_seed_campus_plan',
    '补光灯、收音麦、备用电池。',
    null,
    nowIso,
    nowIso,
  );
  insertTask.run(
    'tsk_seed_done',
    '整理上周数据快照',
    addDays(today, -1),
    '中',
    '已完成',
    'publish',
    'pub_seed_couple',
    '已录入 24h 与 72h 数据。',
    daysAgoIso(1),
    nowIso,
    nowIso,
  );
  insertTask.run(
    'tsk_seed_nodue',
    '补充灵感选题库',
    null,
    '低',
    '待办',
    null,
    null,
    '每周补充至少 3 个灵感选题。',
    null,
    nowIso,
    nowIso,
  );

  const insertPublish = db.prepare(`
    INSERT OR IGNORE INTO publish_records
      (id, script_id, title, status, publish_at, video_url, cover_text, caption, hashtags_json,
       review_good, review_improve, review_reusable, created_at, updated_at)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
  `);
  insertPublish.run(
    'pub_seed_campus',
    'scr_seed_campus_pub',
    '凌晨六点的图书馆｜真实记录',
    '已发布',
    localNoonIso(addDays(today, -2)),
    'https://www.douyin.com/video/demo-campus',
    '凌晨六点的图书馆',
    '每一个安静的清晨，都在悄悄拉开差距。',
    JSON.stringify(['#校园日常', '#期末周', '#图书馆']),
    '开头三秒氛围感强，评论区互动积极。',
    '中段节奏略慢，可以压缩翻书镜头。',
    '清晨校园类内容固定使用环境音开场。',
    nowIso,
    nowIso,
  );
  insertPublish.run(
    'pub_seed_campus2',
    'scr_seed_campus_pub2',
    '期末周占座攻略｜亲测有效',
    '已发布',
    localNoonIso(addDays(today, -4)),
    'https://www.douyin.com/video/demo-campus2',
    '期末周占座攻略',
    '期末周图书馆占座，这几个时间段成功率最高。',
    JSON.stringify(['#校园日常', '#占座攻略']),
    '信息密度高，收藏率不错。',
    '封面文字可以更醒目。',
    '攻略类内容用时间表呈现更直观。',
    nowIso,
    nowIso,
  );
  insertPublish.run(
    'pub_seed_couple',
    'scr_seed_couple_pub',
    '高铁站见面｜异地恋周末',
    '已发布',
    localNoonIso(addDays(today, -1)),
    'https://www.douyin.com/video/demo-couple',
    '异地恋见面｜高铁站飞奔拥抱',
    '异地恋的第 128 天，我们终于见面了。',
    JSON.stringify(['#情侣日常', '#异地恋', '#见面']),
    '情绪真实，评论区共鸣多。',
    '结尾可以补充下次见面的时间。',
    '异地恋题材用真实时间线更容易引发共鸣。',
    nowIso,
    nowIso,
  );
  insertPublish.run(
    'pub_seed_other',
    'scr_seed_other_pub',
    '周末独居vlog',
    '已发布',
    localNoonIso(addDays(today, -3)),
    'https://www.douyin.com/video/demo-other',
    '独居周末vlog',
    '一个人也要好好吃饭，好好生活。',
    JSON.stringify(['#独居生活', '#周末vlog']),
    '生活气息自然，画面干净。',
    '开头信息量偏少。',
    '一人食镜头可以固定使用俯拍机位。',
    nowIso,
    nowIso,
  );
  insertPublish.run(
    'pub_seed_pending',
    'scr_seed_campus_pending',
    '闭馆前的十分钟（待发布）',
    '待发布',
    null,
    null,
    '闭馆前的十分钟',
    '闭馆音乐响起之前，图书馆里还有这些温暖的小事。',
    JSON.stringify(['#校园日常', '#图书馆']),
    null,
    null,
    null,
    nowIso,
    nowIso,
  );

  const insertSnapshot = db.prepare(`
    INSERT OR IGNORE INTO metric_snapshots
      (id, publish_id, checkpoint, captured_at, plays, likes, comments, shares, favorites,
       followers_gained, completion_rate, notes, created_at)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
  `);
  insertSnapshot.run(
    'snp_seed_campus_24h',
    'pub_seed_campus',
    '24h',
    hoursAgoIso(36),
    8200,
    420,
    32,
    24,
    95,
    16,
    31.5,
    '发布 24 小时数据。',
    hoursAgoIso(36),
  );
  insertSnapshot.run(
    'snp_seed_campus_7d',
    'pub_seed_campus',
    '7天',
    hoursAgoIso(12),
    32000,
    1800,
    140,
    100,
    380,
    80,
    38.5,
    '发布 7 天数据。',
    hoursAgoIso(12),
  );
  insertSnapshot.run(
    'snp_seed_couple_24h',
    'pub_seed_couple',
    '24h',
    hoursAgoIso(20),
    4200,
    230,
    18,
    12,
    52,
    10,
    28.0,
    '发布 24 小时数据。',
    hoursAgoIso(20),
  );
  insertSnapshot.run(
    'snp_seed_couple_72h',
    'pub_seed_couple',
    '72h',
    hoursAgoIso(2),
    12000,
    700,
    60,
    40,
    130,
    30,
    33.2,
    '发布 72 小时数据。',
    hoursAgoIso(2),
  );
  insertSnapshot.run(
    'snp_seed_other_24h',
    'pub_seed_other',
    '24h',
    hoursAgoIso(60),
    6000,
    280,
    20,
    15,
    70,
    12,
    30.0,
    '发布 24 小时数据。',
    hoursAgoIso(60),
  );
});

run();
const count = (table: string): number =>
  (db.prepare(`SELECT COUNT(*) AS c FROM ${table}`).get() as { c: number }).c;
console.log(`种子数据已写入：${dbPath}`);
console.log(
  `topics=${count('topics')} scripts=${count('scripts')} schedules=${count('schedules')} tasks=${count('tasks')} publishes=${count('publish_records')} snapshots=${count('metric_snapshots')}`,
);
closeDatabase(db);

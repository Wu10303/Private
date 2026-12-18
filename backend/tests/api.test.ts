import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import type { FastifyInstance } from 'fastify';
import { buildApp } from '../src/app.js';
import { closeDatabase, openDatabase, setAppMeta } from '../src/db/database.js';
import { addDays, todayLocalDate } from '../src/lib/time.js';

const BACKEND_ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const TEST_ROOT = path.join(BACKEND_ROOT, '.tmp-tests');
fs.mkdirSync(TEST_ROOT, { recursive: true });

let caseSeq = 0;

interface TestEnv {
  app: FastifyInstance;
  dir: string;
  dataDir: string;
  dbPath: string;
  frontendDistDir: string;
  cleanup: () => Promise<void>;
}

async function createEnv(
  opts: {
    frontendFiles?: Record<string, string>;
    autoBackupOnStart?: boolean;
  } = {},
): Promise<TestEnv> {
  const dir = fs.mkdtempSync(
    path.join(TEST_ROOT, `case-${process.pid}-${Date.now()}-${caseSeq++}-`),
  );
  const dataDir = path.join(dir, 'data');
  const dbPath = path.join(dataDir, 'workbench.db');
  const frontendDistDir = path.join(dir, 'frontend-dist');
  if (opts.frontendFiles) {
    for (const [rel, content] of Object.entries(opts.frontendFiles)) {
      const full = path.join(frontendDistDir, rel);
      fs.mkdirSync(path.dirname(full), { recursive: true });
      fs.writeFileSync(full, content, 'utf8');
    }
  }
  const app = await buildApp({
    dataDir,
    dbPath,
    frontendDistDir,
    autoBackupOnStart: opts.autoBackupOnStart ?? false,
  });
  return {
    app,
    dir,
    dataDir,
    dbPath,
    frontendDistDir,
    async cleanup() {
      try {
        await app.close();
      } finally {
        fs.rmSync(dir, { recursive: true, force: true });
      }
    },
  };
}

async function api(
  env: TestEnv,
  method: string,
  url: string,
  payload?: unknown,
  headers: Record<string, string> = {},
) {
  const opts: Record<string, unknown> = {
    method,
    url,
    headers: { ...headers },
  };
  if (payload !== undefined) {
    if (typeof payload === 'string' || Buffer.isBuffer(payload)) {
      opts.payload = payload;
    } else {
      opts.payload = JSON.stringify(payload);
      if (!Object.keys(headers).some((k) => k.toLowerCase() === 'content-type')) {
        (opts.headers as Record<string, string>)['content-type'] = 'application/json';
      }
    }
  }
  return env.app.inject(opts as never);
}

function assertStatus(res: { statusCode: number; body: string }, expected: number): void {
  assert.equal(
    res.statusCode,
    expected,
    `期望 HTTP ${expected}，实际 ${res.statusCode}，响应：${res.body}`,
  );
}

function jsonOf(res: { body: string }): any {
  return JSON.parse(res.body);
}

function isoCheck(value: unknown): void {
  assert.equal(typeof value, 'string');
  assert.ok(!Number.isNaN(Date.parse(value as string)), `不是合法时间：${String(value)}`);
}

const today = todayLocalDate();

test('基础：健康检查与元信息接口', async (t) => {
  const env = await createEnv();
  t.after(() => env.cleanup());

  const health = await api(env, 'GET', '/api/health');
  assertStatus(health, 200);
  const h = jsonOf(health).data;
  assert.equal(h.status, 'ok');
  assert.equal(h.app, 'douyin-workbench-backend');
  assert.equal(h.version, '1.0.0');
  assert.equal(h.schema_version, 1);
  isoCheck(h.server_time);
  assert.equal(h.db.ready, true);
  assert.equal(h.db.journal_mode, 'wal');
  assert.equal(h.db.foreign_keys, true);
  assert.ok(String(h.db.relative_path).endsWith('workbench.db'));
  assert.equal(h.frontend.available, false);
  assert.ok(String(h.frontend.dist_relative_path).endsWith('frontend-dist'));

  const meta = await api(env, 'GET', '/api/meta');
  assertStatus(meta, 200);
  const m = jsonOf(meta).data;
  assert.equal(m.schema_version, 1);
  assert.deepEqual(m.enums.content_type, ['校园日常', '情侣日常', '其他']);
  assert.deepEqual(m.enums.priority, ['高', '中', '低']);
  assert.deepEqual(m.enums.topic_status, ['灵感', '已立项', '制作中', '已发布', '搁置']);
  assert.deepEqual(m.enums.script_status, [
    '草稿',
    '待拍',
    '待剪',
    '待发布',
    '已发布',
    '归档',
  ]);
  assert.deepEqual(m.enums.schedule_status, ['计划中', '已拍摄', '已取消']);
  assert.deepEqual(m.enums.task_status, ['待办', '已完成']);
  assert.deepEqual(m.enums.publish_status, ['待发布', '已发布']);
  assert.deepEqual(m.enums.checkpoint, ['24h', '72h', '7天', '自定义']);
  assert.deepEqual(m.enums.related_type, ['topic', 'script', 'schedule', 'publish']);
  assert.deepEqual(m.defaults, {
    priority: '中',
    topic_status: '灵感',
    script_status: '草稿',
    schedule_status: '计划中',
    task_status: '待办',
    publish_status: '待发布',
  });
});

test('基础：前端缺失说明页、统一错误响应与请求体限制', async (t) => {
  const env = await createEnv();
  t.after(() => env.cleanup());

  const home = await api(env, 'GET', '/');
  assertStatus(home, 200);
  assert.match(String(home.headers['content-type']), /text\/html/);
  assert.match(home.body, /前端构建产物/);
  assert.match(home.body, /\/api\/health/);

  const nested = await api(env, 'GET', '/some/nested/page');
  assertStatus(nested, 200);
  assert.match(nested.body, /前端构建产物/);

  const unknown = await api(env, 'GET', '/api/not-exist');
  assertStatus(unknown, 404);
  assert.deepEqual(jsonOf(unknown), {
    error: { code: 'NOT_FOUND', message: '接口不存在' },
  });

  const badJson = await api(env, 'POST', '/api/topics', '{bad', {
    'content-type': 'application/json',
  });
  assertStatus(badJson, 400);
  assert.equal(jsonOf(badJson).error.code, 'INVALID_JSON');
  assert.equal(jsonOf(badJson).error.message, '请求体不是合法的 JSON');

  const emptyBody = await api(env, 'POST', '/api/topics');
  assertStatus(emptyBody, 400);
  assert.equal(jsonOf(emptyBody).error.code, 'INVALID_JSON');

  const xml = await api(env, 'POST', '/api/topics', '<root/>', {
    'content-type': 'application/xml',
  });
  assertStatus(xml, 415);
  assert.equal(jsonOf(xml).error.code, 'UNSUPPORTED_MEDIA_TYPE');

  const huge = JSON.stringify({
    title: 'x'.repeat(16 * 1024 * 1024 + 128),
    content_type: '校园日常',
  });
  const tooLarge = await api(env, 'POST', '/api/topics', huge, {
    'content-type': 'application/json',
  });
  assertStatus(tooLarge, 413);
  assert.equal(jsonOf(tooLarge).error.code, 'PAYLOAD_TOO_LARGE');

  const cors = await api(
    env,
    'GET',
    '/api/health',
    undefined,
    { origin: 'http://localhost:5173' },
  );
  assertStatus(cors, 200);
  assert.equal(cors.headers['access-control-allow-origin'], 'http://localhost:5173');

  const preflight = await api(env, 'OPTIONS', '/api/topics', undefined, {
    origin: 'http://127.0.0.1:5173',
    'access-control-request-method': 'PATCH',
  });
  assertStatus(preflight, 204);
  assert.equal(preflight.headers['access-control-allow-origin'], 'http://127.0.0.1:5173');
  assert.equal(
    preflight.headers['access-control-allow-methods'],
    'GET,POST,PATCH,PUT,DELETE,OPTIONS',
  );
  assert.equal(preflight.headers['access-control-allow-headers'], 'Content-Type');
});

test('选题与脚本：CRUD、搜索筛选、校验与关联规则', async (t) => {
  const env = await createEnv();
  t.after(() => env.cleanup());

  const topicCreate = await api(env, 'POST', '/api/topics', {
    title: '  期末周图书馆vlog  ',
    content_type: '校园日常',
    tags: [' 学习 ', '学习', '', ' 校园 '],
    hook: '',
    notes: '  原样保留 ',
  });
  assertStatus(topicCreate, 201);
  const topicA = jsonOf(topicCreate).data;
  assert.match(topicA.id, /^top_/);
  assert.equal(topicA.title, '期末周图书馆vlog');
  assert.equal(topicA.status, '灵感');
  assert.equal(topicA.priority, '中');
  assert.deepEqual(topicA.tags, ['学习', '校园']);
  assert.equal(topicA.hook, null);
  assert.equal(topicA.notes, '  原样保留 ');
  assert.equal(topicA.script_count, 0);
  isoCheck(topicA.created_at);
  isoCheck(topicA.updated_at);

  const topicB = jsonOf(
    await api(env, 'POST', '/api/topics', {
      title: '情侣日常测试选题',
      content_type: '情侣日常',
      status: '已立项',
      priority: '高',
      tags: ['情侣'],
    }),
  ).data;
  const topicC = jsonOf(
    await api(env, 'POST', '/api/topics', {
      title: '100%_特殊选题',
      content_type: '其他',
      priority: '低',
    }),
  ).data;
  assert.ok(topicB.id && topicC.id);

  const missingTitle = await api(env, 'POST', '/api/topics', {
    content_type: '校园日常',
  });
  assertStatus(missingTitle, 400);
  assert.equal(jsonOf(missingTitle).error.code, 'VALIDATION_ERROR');
  assert.ok(
    jsonOf(missingTitle).error.details.some(
      (d: { path: string; message: string }) =>
        d.path === 'title' && d.message.includes('选题标题'),
    ),
  );

  const badEnum = await api(env, 'POST', '/api/topics', {
    title: '非法枚举',
    content_type: '不存在类型',
  });
  assertStatus(badEnum, 400);
  assert.ok(
    jsonOf(badEnum).error.details.some(
      (d: { path: string; message: string }) =>
        d.path === 'content_type' && d.message.includes('内容类型不合法'),
    ),
  );

  const badTags = await api(env, 'POST', '/api/topics', {
    title: '非法标签',
    content_type: '其他',
    tags: [123],
  });
  assertStatus(badTags, 400);
  assert.equal(jsonOf(badTags).error.code, 'VALIDATION_ERROR');

  const filtered = jsonOf(
    await api(
      env,
      'GET',
      `/api/topics?search=${encodeURIComponent('期末周')}&status=${encodeURIComponent('灵感')}&content_type=${encodeURIComponent('校园日常')}`,
    ),
  ).data;
  assert.equal(filtered.total, 1);
  assert.equal(filtered.items[0].id, topicA.id);

  const percentSearch = jsonOf(
    await api(env, 'GET', `/api/topics?search=${encodeURIComponent('%')}`),
  ).data;
  assert.equal(percentSearch.total, 1);
  assert.equal(percentSearch.items[0].id, topicC.id);

  const underscoreSearch = jsonOf(
    await api(env, 'GET', `/api/topics?search=${encodeURIComponent('_')}`),
  ).data;
  assert.equal(underscoreSearch.total, 1);
  assert.equal(underscoreSearch.items[0].id, topicC.id);

  const badQueryEnum = await api(env, 'GET', `/api/topics?status=${encodeURIComponent('不存在')}`);
  assertStatus(badQueryEnum, 400);
  assert.equal(jsonOf(badQueryEnum).error.code, 'VALIDATION_ERROR');

  const topicPatch = await api(env, 'PATCH', `/api/topics/${topicA.id}`, {
    notes: '更新备注',
    priority: '高',
    tags: ['新标签'],
  });
  assertStatus(topicPatch, 200);
  const patchedTopic = jsonOf(topicPatch).data;
  assert.equal(patchedTopic.title, topicA.title);
  assert.equal(patchedTopic.notes, '更新备注');
  assert.equal(patchedTopic.priority, '高');
  assert.deepEqual(patchedTopic.tags, ['新标签']);

  const topicDetail = await api(env, 'GET', `/api/topics/${topicA.id}`);
  assertStatus(topicDetail, 200);
  assert.equal(jsonOf(topicDetail).data.id, topicA.id);

  const scriptFromTopic = await api(env, 'POST', `/api/topics/${topicA.id}/scripts`, {
    title: '  第一条脚本  ',
    hashtags: [' #校园 ', '#校园', ''],
    shot_list: [
      { scene: '开场', visual: '画面', duration_sec: 5 },
      { seq: 3, scene: '结尾' },
    ],
  });
  assertStatus(scriptFromTopic, 201);
  const script1 = jsonOf(scriptFromTopic).data;
  assert.match(script1.id, /^scr_/);
  assert.equal(script1.title, '第一条脚本');
  assert.equal(script1.topic_id, topicA.id);
  assert.equal(script1.topic_title, '期末周图书馆vlog');
  assert.equal(script1.topic_content_type, '校园日常');
  assert.deepEqual(script1.topic_tags, ['新标签']);
  assert.deepEqual(script1.hashtags, ['#校园']);
  assert.equal(script1.status, '草稿');
  assert.equal(script1.duration_sec, 0);
  assert.equal(script1.shot_list.length, 2);
  assert.equal(script1.shot_list[0].seq, 1);
  assert.equal(script1.shot_list[1].seq, 3);
  assert.equal(script1.publish_count, 0);

  const topicAfterScript = jsonOf(await api(env, 'GET', `/api/topics/${topicA.id}`)).data;
  assert.equal(topicAfterScript.status, '已立项');
  assert.equal(topicAfterScript.script_count, 1);

  const script2 = jsonOf(
    await api(env, 'POST', '/api/scripts', {
      topic_id: topicA.id,
      title: '第二条脚本',
      status: '待拍',
      hashtags: ['#第二'],
    }),
  ).data;
  assert.equal(script2.status, '待拍');

  const scriptB = jsonOf(
    await api(env, 'POST', '/api/scripts', {
      topic_id: topicB.id,
      title: '情侣脚本',
      status: '待拍',
    }),
  ).data;
  assert.equal(scriptB.topic_content_type, '情侣日常');

  const topicMissingScript = await api(env, 'POST', '/api/topics/top_missing/scripts', {});
  assertStatus(topicMissingScript, 404);
  assert.equal(jsonOf(topicMissingScript).error.code, 'TOPIC_NOT_FOUND');

  const scriptMissingTopic = await api(env, 'POST', '/api/scripts', {
    topic_id: 'top_missing',
    title: '无选题脚本',
  });
  assertStatus(scriptMissingTopic, 400);
  assert.equal(jsonOf(scriptMissingTopic).error.code, 'VALIDATION_ERROR');
  assert.equal(jsonOf(scriptMissingTopic).error.details[0].path, 'topic_id');
  assert.equal(jsonOf(scriptMissingTopic).error.details[0].message, '关联的选题不存在');

  const dupShot = await api(env, 'POST', '/api/scripts', {
    topic_id: topicA.id,
    title: '重复分镜序号',
    shot_list: [
      { seq: 1, scene: 'a' },
      { seq: 1, scene: 'b' },
    ],
  });
  assertStatus(dupShot, 400);
  assert.equal(jsonOf(dupShot).error.code, 'VALIDATION_ERROR');
  assert.ok(
    jsonOf(dupShot).error.details.some(
      (d: { path: string; message: string }) =>
        d.path.includes('shot_list') && d.message.includes('重复'),
    ),
  );

  const scriptsByTopic = jsonOf(
    await api(env, 'GET', `/api/scripts?topic_id=${topicA.id}`),
  ).data;
  assert.equal(scriptsByTopic.total, 2);
  const scriptsDraft = jsonOf(await api(env, 'GET', `/api/scripts?status=${encodeURIComponent('草稿')}`)).data;
  assert.equal(scriptsDraft.total, 1);
  assert.equal(scriptsDraft.items[0].id, script1.id);
  const scriptsCampus = jsonOf(
    await api(env, 'GET', `/api/scripts?content_type=${encodeURIComponent('校园日常')}`),
  ).data;
  assert.equal(scriptsCampus.total, 2);
  const scriptsSearch = jsonOf(
    await api(env, 'GET', `/api/scripts?search=${encodeURIComponent('第二条')}`),
  ).data;
  assert.equal(scriptsSearch.total, 1);
  assert.equal(scriptsSearch.items[0].id, script2.id);

  const scriptPatch = await api(env, 'PATCH', `/api/scripts/${script1.id}`, {
    duration_sec: 42,
    hashtags: ['#新标签'],
    notes: '脚本备注',
    status: '待拍',
  });
  assertStatus(scriptPatch, 200);
  const patchedScript = jsonOf(scriptPatch).data;
  assert.equal(patchedScript.duration_sec, 42);
  assert.deepEqual(patchedScript.hashtags, ['#新标签']);
  assert.equal(patchedScript.notes, '脚本备注');
  assert.equal(patchedScript.status, '待拍');

  const scriptNotFound = await api(env, 'GET', '/api/scripts/scr_missing');
  assertStatus(scriptNotFound, 404);
  assert.equal(jsonOf(scriptNotFound).error.code, 'SCRIPT_NOT_FOUND');

  const deleteBlocked = await api(env, 'DELETE', `/api/topics/${topicA.id}`);
  assertStatus(deleteBlocked, 409);
  const blockedBody = jsonOf(deleteBlocked).error;
  assert.equal(blockedBody.code, 'TOPIC_HAS_SCRIPTS');
  assert.deepEqual(blockedBody.details, { topic_id: topicA.id, script_count: 2 });

  const deleteTopicC = await api(env, 'DELETE', `/api/topics/${topicC.id}`);
  assertStatus(deleteTopicC, 200);
  assert.deepEqual(jsonOf(deleteTopicC).data, { id: topicC.id, deleted: true });
  const topicCGone = await api(env, 'GET', `/api/topics/${topicC.id}`);
  assertStatus(topicCGone, 404);
  assert.equal(jsonOf(topicCGone).error.code, 'TOPIC_NOT_FOUND');

  const deleteScript2 = await api(env, 'DELETE', `/api/scripts/${script2.id}`);
  assertStatus(deleteScript2, 200);
  assert.deepEqual(jsonOf(deleteScript2).data, {
    id: script2.id,
    deleted: true,
    detached_schedules: 0,
  });
  const topicAfterDelete = jsonOf(await api(env, 'GET', `/api/topics/${topicA.id}`)).data;
  assert.equal(topicAfterDelete.script_count, 1);
});

test('脚本批量导入：36 条样例成功、同名选题匹配与失败整批回滚', async (t) => {
  const env = await createEnv();
  t.after(() => env.cleanup());

  const samplePath = path.join(BACKEND_ROOT, 'samples', 'scripts-import-sample.json');
  const sample = JSON.parse(fs.readFileSync(samplePath, 'utf8'));
  assert.equal(sample.schema_version, 1);
  assert.ok(Array.isArray(sample.scripts));
  assert.equal(sample.scripts.length, 36);
  const sampleTopicTitles = new Set(
    sample.scripts.map((s: { topic_title: string }) => s.topic_title),
  );
  assert.equal(sampleTopicTitles.size, 10);

  const imported = await api(env, 'POST', '/api/scripts/import', sample);
  assertStatus(imported, 201);
  const result = jsonOf(imported).data;
  assert.equal(result.imported, sample.scripts.length);
  assert.equal(result.topics_created, 10);
  assert.equal(result.topics_matched, 0);
  assert.equal(result.scripts.length, sample.scripts.length);
  assert.ok(result.scripts.every((s: { id: string }) => s.id.startsWith('scr_')));

  const topics = jsonOf(await api(env, 'GET', '/api/topics')).data;
  assert.equal(topics.total, 10);
  const firstTopic = topics.items.find(
    (x: { title: string }) => x.title === '期末周图书馆vlog',
  );
  assert.ok(firstTopic);
  assert.equal(firstTopic.content_type, '校园日常');
  assert.equal(firstTopic.status, '已立项');
  assert.equal(firstTopic.priority, '中');
  assert.deepEqual(firstTopic.tags, ['校园', '期末', '学习']);
  assert.equal(firstTopic.script_count, 5);

  const scriptsAll = jsonOf(await api(env, 'GET', '/api/scripts')).data;
  assert.equal(scriptsAll.total, sample.scripts.length);

  const beforeCounts = {
    topics: topics.total,
    scripts: scriptsAll.total,
  };

  // 匹配已有选题且不改动其内容，新选题自动创建
  const mixed = await api(env, 'POST', '/api/scripts/import', {
    schema_version: 1,
    scripts: [
      {
        topic_title: '期末周图书馆vlog',
        topic_content_type: '情侣日常',
        topic_tags: ['不应覆盖'],
        title: '已有选题下新增脚本',
        status: '待剪',
      },
      {
        topic_title: '全新批量导入选题',
        topic_content_type: '情侣日常',
        topic_tags: ['新选题'],
        title: '全新选题下脚本',
        status: '待发布',
      },
      {
        topic_title: '全新批量导入选题',
        title: '同批新建选题复用脚本',
      },
    ],
  });
  assertStatus(mixed, 201);
  const mixedData = jsonOf(mixed).data;
  assert.equal(mixedData.imported, 3);
  assert.equal(mixedData.topics_matched, 1);
  assert.equal(mixedData.topics_created, 1);
  assert.equal(mixedData.scripts.length, 3);
  assert.equal(mixedData.scripts[0].topic_id, firstTopic.id);
  assert.equal(mixedData.scripts[0].status, '待剪');
  assert.equal(mixedData.scripts[1].topic_id, mixedData.scripts[2].topic_id);

  const afterMixedTopics = jsonOf(await api(env, 'GET', '/api/topics')).data;
  const firstTopicAgain = afterMixedTopics.items.find(
    (x: { id: string }) => x.id === firstTopic.id,
  );
  assert.equal(firstTopicAgain.content_type, '校园日常');
  assert.deepEqual(firstTopicAgain.tags, ['校园', '期末', '学习']);
  const newTopic = afterMixedTopics.items.find(
    (x: { title: string }) => x.title === '全新批量导入选题',
  );
  assert.ok(newTopic);
  assert.equal(newTopic.content_type, '情侣日常');
  assert.equal(newTopic.status, '已立项');
  assert.deepEqual(newTopic.tags, ['新选题']);
  assert.equal(newTopic.script_count, 2);

  const countsBeforeFailure = {
    topics: afterMixedTopics.total,
    scripts: jsonOf(await api(env, 'GET', '/api/scripts')).data.total,
  };

  const failed = await api(env, 'POST', '/api/scripts/import', {
    schema_version: 1,
    scripts: [
      {
        topic_title: '回滚测试选题',
        title: '第一条有效',
      },
      {
        topic_title: '回滚测试选题',
        title: '',
        status: '非法状态',
      },
    ],
  });
  assertStatus(failed, 400);
  const failBody = jsonOf(failed).error;
  assert.equal(failBody.code, 'IMPORT_VALIDATION_FAILED');
  assert.match(failBody.message, /脚本导入校验失败/);
  assert.ok(Array.isArray(failBody.details));
  assert.ok(
    failBody.details.some(
      (d: { index: number; path: string; message: string }) =>
        d.index === 1 && d.path === 'scripts[1].title' && d.message === '脚本标题不能为空',
    ),
  );
  assert.ok(
    failBody.details.some(
      (d: { index: number; path: string }) =>
        d.index === 1 && d.path === 'scripts[1].status',
    ),
  );

  const afterFailTopics = jsonOf(await api(env, 'GET', '/api/topics')).data;
  assert.equal(afterFailTopics.total, countsBeforeFailure.topics);
  assert.equal(
    afterFailTopics.items.some((x: { title: string }) => x.title === '回滚测试选题'),
    false,
  );
  assert.equal(
    jsonOf(await api(env, 'GET', '/api/scripts')).data.total,
    countsBeforeFailure.scripts,
  );

  const badShape = await api(env, 'POST', '/api/scripts/import', {
    schema_version: 1,
    scripts: 'not-array',
  });
  assertStatus(badShape, 400);
  assert.equal(jsonOf(badShape).error.code, 'IMPORT_VALIDATION_FAILED');
  assert.equal(jsonOf(badShape).error.details[0].index, null);
  assert.equal(jsonOf(badShape).error.details[0].path, 'scripts');

  const emptyScripts = await api(env, 'POST', '/api/scripts/import', {
    schema_version: 1,
    scripts: [],
  });
  assertStatus(emptyScripts, 400);
  assert.equal(jsonOf(emptyScripts).error.code, 'IMPORT_VALIDATION_FAILED');

  const tooMany = await api(env, 'POST', '/api/scripts/import', {
    schema_version: 1,
    scripts: Array.from({ length: 501 }, (_, i) => ({
      topic_title: '超限测试',
      title: `脚本${i}`,
    })),
  });
  assertStatus(tooMany, 400);
  assert.equal(jsonOf(tooMany).error.code, 'IMPORT_VALIDATION_FAILED');
  assert.match(jsonOf(tooMany).error.details[0].message, /最多导入 500 条/);

  const wrongVersion = await api(env, 'POST', '/api/scripts/import', {
    schema_version: 2,
    scripts: [{ topic_title: '版本测试', title: '不应导入' }],
  });
  assertStatus(wrongVersion, 400);
  assert.equal(jsonOf(wrongVersion).error.code, 'SCHEMA_VERSION_MISMATCH');
  assert.deepEqual(jsonOf(wrongVersion).error.details, { expected: 1, received: 2 });

  // 清理未使用的 beforeCounts 变量引用
  assert.ok(beforeCounts.topics > 0 && beforeCounts.scripts > 0);
});

test('拍摄排期：CRUD、时间先后校验、筛选排序与脚本删除解绑', async (t) => {
  const env = await createEnv();
  t.after(() => env.cleanup());

  const topic = jsonOf(
    await api(env, 'POST', '/api/topics', {
      title: '排期测试选题',
      content_type: '校园日常',
      status: '已立项',
    }),
  ).data;
  const script = jsonOf(
    await api(env, 'POST', '/api/scripts', {
      topic_id: topic.id,
      title: '排期测试脚本',
    }),
  ).data;

  const invalidEnd = await api(env, 'POST', '/api/schedules', {
    title: '时间倒置',
    shoot_date: '2030-01-02',
    start_time: '10:00',
    end_time: '10:00',
  });
  assertStatus(invalidEnd, 400);
  assert.equal(jsonOf(invalidEnd).error.code, 'VALIDATION_ERROR');
  assert.equal(jsonOf(invalidEnd).error.details[0].path, 'end_time');
  assert.equal(jsonOf(invalidEnd).error.details[0].message, '结束时间必须晚于开始时间');

  const missingScript = await api(env, 'POST', '/api/schedules', {
    title: '脚本不存在',
    shoot_date: '2030-01-02',
    script_id: 'scr_missing',
  });
  assertStatus(missingScript, 400);
  assert.equal(jsonOf(missingScript).error.details[0].path, 'script_id');
  assert.equal(jsonOf(missingScript).error.details[0].message, '关联的脚本不存在');

  const missingFields = await api(env, 'POST', '/api/schedules', {});
  assertStatus(missingFields, 400);
  assert.equal(jsonOf(missingFields).error.code, 'VALIDATION_ERROR');

  const s1 = jsonOf(
    await api(env, 'POST', '/api/schedules', {
      script_id: script.id,
      title: '主拍摄',
      shoot_date: '2030-01-02',
      start_time: '09:00',
      end_time: '10:30',
      location: '图书馆',
      notes: '带三脚架',
    }),
  ).data;
  assert.match(s1.id, /^sch_/);
  assert.equal(s1.status, '计划中');
  assert.equal(s1.script_title, '排期测试脚本');
  assert.equal(s1.location, '图书馆');

  const s2 = jsonOf(
    await api(env, 'POST', '/api/schedules', {
      title: '无具体时间排期',
      shoot_date: '2030-01-02',
    }),
  ).data;
  assert.equal(s2.script_id, null);
  assert.equal(s2.script_title, null);
  assert.equal(s2.start_time, null);

  const s3 = jsonOf(
    await api(env, 'POST', '/api/schedules', {
      title: '前一天夜间拍摄',
      shoot_date: '2030-01-01',
      start_time: '23:00',
      end_time: '23:59',
      status: '已拍摄',
    }),
  ).data;

  const listAll = jsonOf(await api(env, 'GET', '/api/schedules')).data;
  assert.deepEqual(
    listAll.items.map((x: { id: string }) => x.id),
    [s3.id, s1.id, s2.id],
  );
  assert.equal(listAll.total, 3);

  const listFiltered = jsonOf(
    await api(
      env,
      'GET',
      `/api/schedules?from=2030-01-02&to=${encodeURIComponent('2030-01-02')}`,
    ),
  ).data;
  assert.equal(listFiltered.total, 2);
  const listSearch = jsonOf(
    await api(env, 'GET', `/api/schedules?search=${encodeURIComponent('无具体')}`),
  ).data;
  assert.equal(listSearch.total, 1);
  assert.equal(listSearch.items[0].id, s2.id);
  const listStatus = jsonOf(
    await api(env, 'GET', `/api/schedules?status=${encodeURIComponent('已拍摄')}`),
  ).data;
  assert.equal(listStatus.total, 1);
  assert.equal(listStatus.items[0].id, s3.id);

  const sEmptyTimes = jsonOf(
    await api(env, 'POST', '/api/schedules', {
      title: '空时间字符串排期',
      shoot_date: '2030-01-03',
      start_time: '',
      end_time: '   ',
    }),
  ).data;
  assert.equal(sEmptyTimes.start_time, null);
  assert.equal(sEmptyTimes.end_time, null);
  const setTimes = await api(env, 'PATCH', `/api/schedules/${sEmptyTimes.id}`, {
    start_time: '08:00',
    end_time: '09:00',
  });
  assertStatus(setTimes, 200);
  assert.equal(jsonOf(setTimes).data.start_time, '08:00');
  assert.equal(jsonOf(setTimes).data.end_time, '09:00');
  const clearTimes = await api(env, 'PATCH', `/api/schedules/${sEmptyTimes.id}`, {
    start_time: '',
    end_time: '  ',
  });
  assertStatus(clearTimes, 200);
  assert.equal(jsonOf(clearTimes).data.start_time, null);
  assert.equal(jsonOf(clearTimes).data.end_time, null);
  assertStatus(await api(env, 'DELETE', `/api/schedules/${sEmptyTimes.id}`), 200);

  const badRange = await api(env, 'GET', '/api/schedules?from=2030-01-03&to=2030-01-01');
  assertStatus(badRange, 400);
  assert.equal(jsonOf(badRange).error.code, 'VALIDATION_ERROR');

  const patchConflict = await api(env, 'PATCH', `/api/schedules/${s1.id}`, {
    start_time: '11:00',
  });
  assertStatus(patchConflict, 400);
  assert.equal(jsonOf(patchConflict).error.details[0].path, 'end_time');

  const patchOk = await api(env, 'PATCH', `/api/schedules/${s1.id}`, {
    end_time: '12:00',
    status: '已拍摄',
  });
  assertStatus(patchOk, 200);
  assert.equal(jsonOf(patchOk).data.end_time, '12:00');
  assert.equal(jsonOf(patchOk).data.status, '已拍摄');

  const patchInvalidScript = await api(env, 'PATCH', `/api/schedules/${s1.id}`, {
    script_id: 'scr_missing',
  });
  assertStatus(patchInvalidScript, 400);
  assert.equal(jsonOf(patchInvalidScript).error.details[0].path, 'script_id');

  const scheduleNotFound = await api(env, 'GET', '/api/schedules/sch_missing');
  assertStatus(scheduleNotFound, 404);
  assert.equal(jsonOf(scheduleNotFound).error.code, 'SCHEDULE_NOT_FOUND');

  const deleteScript = await api(env, 'DELETE', `/api/scripts/${script.id}`);
  assertStatus(deleteScript, 200);
  assert.equal(jsonOf(deleteScript).data.deleted, true);
  assert.equal(jsonOf(deleteScript).data.detached_schedules, 1);

  const scheduleAfterDetach = jsonOf(await api(env, 'GET', `/api/schedules/${s1.id}`)).data;
  assert.equal(scheduleAfterDetach.script_id, null);
  assert.equal(scheduleAfterDetach.script_title, null);

  const deleteSchedule = await api(env, 'DELETE', `/api/schedules/${s1.id}`);
  assertStatus(deleteSchedule, 200);
  assert.deepEqual(jsonOf(deleteSchedule).data, { id: s1.id, deleted: true });
  const gone = await api(env, 'GET', `/api/schedules/${s1.id}`);
  assertStatus(gone, 404);
  assert.equal(jsonOf(gone).error.code, 'SCHEDULE_NOT_FOUND');
});

test('待办：成对关联、完成时间服务端维护、逾期筛选与排序', async (t) => {
  const env = await createEnv();
  t.after(() => env.cleanup());

  const typeOnly = await api(env, 'POST', '/api/tasks', {
    title: '只有类型',
    related_type: 'topic',
  });
  assertStatus(typeOnly, 400);
  assert.equal(jsonOf(typeOnly).error.code, 'VALIDATION_ERROR');
  assert.equal(jsonOf(typeOnly).error.details[0].path, 'related_id');

  const idOnly = await api(env, 'POST', '/api/tasks', {
    title: '只有ID',
    related_id: 'top_x',
  });
  assertStatus(idOnly, 400);
  assert.equal(jsonOf(idOnly).error.details[0].path, 'related_type');

  const emptyDue = await api(env, 'POST', '/api/tasks', {
    title: '空截止日期字符串',
    due_date: '',
  });
  assertStatus(emptyDue, 201);
  const emptyDueData = jsonOf(emptyDue).data;
  assert.equal(emptyDueData.due_date, null);
  assert.equal(emptyDueData.overdue, false);
  assertStatus(await api(env, 'DELETE', `/api/tasks/${emptyDueData.id}`), 200);

  const plain = jsonOf(
    await api(env, 'POST', '/api/tasks', { title: '  普通待办  ' }),
  ).data;
  assert.match(plain.id, /^tsk_/);
  assert.equal(plain.title, '普通待办');
  assert.equal(plain.priority, '中');
  assert.equal(plain.status, '待办');
  assert.equal(plain.due_date, null);
  assert.equal(plain.related_type, null);
  assert.equal(plain.related_id, null);
  assert.equal(plain.completed_at, null);
  assert.equal(plain.overdue, false);

  const completed = jsonOf(
    await api(env, 'POST', '/api/tasks', {
      title: '已完成任务',
      due_date: addDays(today, -2),
      status: '已完成',
    }),
  ).data;
  assert.equal(completed.status, '已完成');
  isoCheck(completed.completed_at);
  assert.equal(completed.overdue, false);

  const overdue = jsonOf(
    await api(env, 'POST', '/api/tasks', {
      title: '已逾期待办',
      due_date: addDays(today, -1),
      priority: '高',
      related_type: 'topic',
      related_id: 'top_soft_ref_not_checked',
      notes: '包含关键字搜索词',
    }),
  ).data;
  assert.equal(overdue.overdue, true);

  const dueToday = jsonOf(
    await api(env, 'POST', '/api/tasks', {
      title: '今天截止',
      due_date: today,
      priority: '中',
    }),
  ).data;
  assert.equal(dueToday.overdue, false);

  const future = jsonOf(
    await api(env, 'POST', '/api/tasks', {
      title: '未来截止',
      due_date: addDays(today, 3),
      priority: '低',
      related_type: 'script',
      related_id: 'scr_soft_ref',
    }),
  ).data;

  const listTodo = jsonOf(
    await api(env, 'GET', `/api/tasks?status=${encodeURIComponent('待办')}`),
  ).data;
  assert.equal(listTodo.total, 4);
  assert.deepEqual(
    listTodo.items.map((x: { id: string }) => x.id),
    [overdue.id, dueToday.id, future.id, plain.id],
  );
  // 已完成的即使截止日期早，也排在待办之后
  const listAll = jsonOf(await api(env, 'GET', '/api/tasks')).data;
  assert.equal(listAll.items[listAll.items.length - 1].id, completed.id);

  const listOverdue = jsonOf(
    await api(env, 'GET', `/api/tasks?status=${encodeURIComponent('逾期')}`),
  ).data;
  assert.equal(listOverdue.total, 1);
  assert.equal(listOverdue.items[0].id, overdue.id);
  assert.equal(listOverdue.items[0].overdue, true);

  const listCompleted = jsonOf(
    await api(env, 'GET', `/api/tasks?status=${encodeURIComponent('已完成')}`),
  ).data;
  assert.equal(listCompleted.total, 1);
  assert.equal(listCompleted.items[0].id, completed.id);

  const listHigh = jsonOf(
    await api(env, 'GET', `/api/tasks?priority=${encodeURIComponent('高')}`),
  ).data;
  assert.equal(listHigh.total, 1);
  assert.equal(listHigh.items[0].id, overdue.id);

  const listSearch = jsonOf(
    await api(env, 'GET', `/api/tasks?search=${encodeURIComponent('关键字搜索词')}`),
  ).data;
  assert.equal(listSearch.total, 1);
  assert.equal(listSearch.items[0].id, overdue.id);

  const listRelated = jsonOf(
    await api(env, 'GET', '/api/tasks?related_type=script&related_id=scr_soft_ref'),
  ).data;
  assert.equal(listRelated.total, 1);
  assert.equal(listRelated.items[0].id, future.id);

  const listRange = jsonOf(
    await api(env, 'GET', `/api/tasks?from=${today}&to=${today}`),
  ).data;
  assert.equal(listRange.total, 1);
  assert.equal(listRange.items[0].id, dueToday.id);

  const badRange = await api(
    env,
    'GET',
    `/api/tasks?from=${addDays(today, 1)}&to=${today}`,
  );
  assertStatus(badRange, 400);
  assert.equal(jsonOf(badRange).error.code, 'VALIDATION_ERROR');

  const completeIt = await api(env, 'PATCH', `/api/tasks/${overdue.id}`, {
    status: '已完成',
  });
  assertStatus(completeIt, 200);
  const completedOverdue = jsonOf(completeIt).data;
  assert.equal(completedOverdue.status, '已完成');
  isoCheck(completedOverdue.completed_at);
  assert.equal(completedOverdue.overdue, false);
  const firstCompletedAt = completedOverdue.completed_at;

  const ignoreCompletedAt = await api(env, 'PATCH', `/api/tasks/${overdue.id}`, {
    title: '改名但保持完成',
    completed_at: null,
  });
  assertStatus(ignoreCompletedAt, 200);
  assert.equal(jsonOf(ignoreCompletedAt).data.completed_at, firstCompletedAt);
  assert.equal(jsonOf(ignoreCompletedAt).data.title, '改名但保持完成');

  const reopen = await api(env, 'PATCH', `/api/tasks/${overdue.id}`, {
    status: '待办',
  });
  assertStatus(reopen, 200);
  assert.equal(jsonOf(reopen).data.completed_at, null);
  assert.equal(jsonOf(reopen).data.overdue, true);

  const redo = await api(env, 'PATCH', `/api/tasks/${overdue.id}`, {
    status: '已完成',
  });
  assertStatus(redo, 200);
  isoCheck(jsonOf(redo).data.completed_at);

  const pairPatchInvalid = await api(env, 'PATCH', `/api/tasks/${plain.id}`, {
    related_type: 'topic',
  });
  assertStatus(pairPatchInvalid, 400);
  assert.equal(jsonOf(pairPatchInvalid).error.code, 'VALIDATION_ERROR');

  const pairPatchValid = await api(env, 'PATCH', `/api/tasks/${plain.id}`, {
    related_type: 'topic',
    related_id: 'top_1',
    due_date: addDays(today, 1),
  });
  assertStatus(pairPatchValid, 200);
  assert.equal(jsonOf(pairPatchValid).data.related_type, 'topic');
  assert.equal(jsonOf(pairPatchValid).data.related_id, 'top_1');
  assert.equal(jsonOf(pairPatchValid).data.due_date, addDays(today, 1));

  const clearDueDate = await api(env, 'PATCH', `/api/tasks/${plain.id}`, {
    due_date: '',
  });
  assertStatus(clearDueDate, 200);
  assert.equal(jsonOf(clearDueDate).data.due_date, null);

  const clearPairs = await api(env, 'PATCH', `/api/tasks/${plain.id}`, {
    related_type: null,
    related_id: null,
  });
  assertStatus(clearPairs, 200);
  assert.equal(jsonOf(clearPairs).data.related_type, null);
  assert.equal(jsonOf(clearPairs).data.related_id, null);

  const detail = await api(env, 'GET', `/api/tasks/${plain.id}`);
  assertStatus(detail, 200);
  assert.equal(jsonOf(detail).data.id, plain.id);

  const notFound = await api(env, 'GET', '/api/tasks/tsk_missing');
  assertStatus(notFound, 404);
  assert.equal(jsonOf(notFound).error.code, 'TASK_NOT_FOUND');

  const deleted = await api(env, 'DELETE', `/api/tasks/${plain.id}`);
  assertStatus(deleted, 200);
  assert.deepEqual(jsonOf(deleted).data, { id: plain.id, deleted: true });
  assertStatus(await api(env, 'DELETE', `/api/tasks/${plain.id}`), 404);
});

test('发布记录与快照：联动脚本状态、同节点覆盖、PATCH 冲突与二次确认级联删除', async (t) => {
  const env = await createEnv();
  t.after(() => env.cleanup());

  const topic = jsonOf(
    await api(env, 'POST', '/api/topics', {
      title: '发布测试选题',
      content_type: '校园日常',
      status: '已立项',
    }),
  ).data;
  const makeScript = async (title: string) =>
    jsonOf(
      await api(env, 'POST', '/api/scripts', {
        topic_id: topic.id,
        title,
        status: '草稿',
      }),
    ).data;
  const s1 = await makeScript('发布脚本1');
  const s2 = await makeScript('发布脚本2');
  const s3 = await makeScript('发布脚本3');

  const badScript = await api(env, 'POST', '/api/publishes', {
    script_id: 'scr_missing',
    title: '不存在脚本',
  });
  assertStatus(badScript, 400);
  assert.equal(jsonOf(badScript).error.code, 'VALIDATION_ERROR');
  assert.equal(jsonOf(badScript).error.details[0].path, 'script_id');
  assert.equal(jsonOf(badScript).error.details[0].message, '关联的脚本不存在');

  const noPublishAt = await api(env, 'POST', '/api/publishes', {
    script_id: s1.id,
    title: '已发布但无时间',
    status: '已发布',
  });
  assertStatus(noPublishAt, 400);
  assert.equal(jsonOf(noPublishAt).error.code, 'PUBLISH_AT_REQUIRED');

  const p1 = jsonOf(
    await api(env, 'POST', '/api/publishes', {
      script_id: s1.id,
      title: '待发布记录',
      publish_at: '',
      hashtags: ['#测试', '#测试', ''],
      caption: '初始文案',
    }),
  ).data;
  assert.match(p1.id, /^pub_/);
  assert.equal(p1.status, '待发布');
  assert.equal(p1.publish_at, null);
  assert.equal(p1.script_title, '发布脚本1');
  assert.equal(p1.topic_id, topic.id);
  assert.equal(p1.topic_title, '发布测试选题');
  assert.equal(p1.content_type, '校园日常');
  assert.deepEqual(p1.hashtags, ['#测试']);
  assert.equal(p1.snapshot_count, 0);
  assert.equal(p1.latest_snapshot, null);
  assert.equal(p1.snapshots, undefined);

  const s1BeforePublish = jsonOf(await api(env, 'GET', `/api/scripts/${s1.id}`)).data;
  assert.equal(s1BeforePublish.status, '草稿');

  const p2 = jsonOf(
    await api(env, 'POST', '/api/publishes', {
      script_id: s2.id,
      title: '已发布记录',
      status: '已发布',
      publish_at: '2026-12-10T12:00:00',
      video_url: 'https://www.douyin.com/video/123',
    }),
  ).data;
  assert.equal(p2.status, '已发布');
  assert.match(p2.publish_at, /Z$/);
  isoCheck(p2.publish_at);
  const s2AfterPublish = jsonOf(await api(env, 'GET', `/api/scripts/${s2.id}`)).data;
  assert.equal(s2AfterPublish.status, '已发布');

  const patchNoPublishAt = await api(env, 'PATCH', `/api/publishes/${p1.id}`, {
    status: '已发布',
  });
  assertStatus(patchNoPublishAt, 400);
  assert.equal(jsonOf(patchNoPublishAt).error.code, 'PUBLISH_AT_REQUIRED');

  const patchPublished = await api(env, 'PATCH', `/api/publishes/${p1.id}`, {
    status: '已发布',
    publish_at: '2026-12-11T10:00:00',
    review_good: '效果好',
  });
  assertStatus(patchPublished, 200);
  assert.equal(jsonOf(patchPublished).data.status, '已发布');
  assert.match(jsonOf(patchPublished).data.publish_at, /Z$/);
  assert.equal(jsonOf(patchPublished).data.review_good, '效果好');
  const s1AfterPatch = jsonOf(await api(env, 'GET', `/api/scripts/${s1.id}`)).data;
  assert.equal(s1AfterPatch.status, '已发布');

  const clearPublishAtInvalid = await api(env, 'PATCH', `/api/publishes/${p1.id}`, {
    publish_at: null,
  });
  assertStatus(clearPublishAtInvalid, 400);
  assert.equal(jsonOf(clearPublishAtInvalid).error.code, 'PUBLISH_AT_REQUIRED');

  const clearPublishAtEmptyInvalid = await api(env, 'PATCH', `/api/publishes/${p1.id}`, {
    publish_at: '',
  });
  assertStatus(clearPublishAtEmptyInvalid, 400);
  assert.equal(jsonOf(clearPublishAtEmptyInvalid).error.code, 'PUBLISH_AT_REQUIRED');

  const revertPending = await api(env, 'PATCH', `/api/publishes/${p1.id}`, {
    status: '待发布',
    publish_at: '',
  });
  assertStatus(revertPending, 200);
  assert.equal(jsonOf(revertPending).data.status, '待发布');
  assert.equal(jsonOf(revertPending).data.publish_at, null);
  const s1AfterRevert = jsonOf(await api(env, 'GET', `/api/scripts/${s1.id}`)).data;
  assert.equal(s1AfterRevert.status, '已发布');

  const republish = await api(env, 'PATCH', `/api/publishes/${p1.id}`, {
    status: '已发布',
    publish_at: '2026-12-11T10:00:00',
  });
  assertStatus(republish, 200);

  const changeScript = await api(env, 'PATCH', `/api/publishes/${p1.id}`, {
    script_id: s3.id,
  });
  assertStatus(changeScript, 200);
  assert.equal(jsonOf(changeScript).data.script_id, s3.id);
  const s3AfterChange = jsonOf(await api(env, 'GET', `/api/scripts/${s3.id}`)).data;
  assert.equal(s3AfterChange.status, '已发布');

  const changeScriptInvalid = await api(env, 'PATCH', `/api/publishes/${p1.id}`, {
    script_id: 'scr_missing',
  });
  assertStatus(changeScriptInvalid, 400);
  assert.equal(jsonOf(changeScriptInvalid).error.details[0].path, 'script_id');

  const p3 = jsonOf(
    await api(env, 'POST', '/api/publishes', {
      script_id: s3.id,
      title: '无发布日期关键字记录',
      caption: '搜索关键字',
    }),
  ).data;

  const listAll = jsonOf(await api(env, 'GET', '/api/publishes')).data;
  assert.equal(listAll.total, 3);
  assert.deepEqual(
    listAll.items.map((x: { id: string }) => x.id),
    [p1.id, p2.id, p3.id],
  );

  const listPublished = jsonOf(
    await api(env, 'GET', `/api/publishes?status=${encodeURIComponent('已发布')}`),
  ).data;
  assert.equal(listPublished.total, 2);

  const listByScript = jsonOf(
    await api(env, 'GET', `/api/publishes?script_id=${p2.script_id}`),
  ).data;
  assert.equal(listByScript.total, 1);
  assert.equal(listByScript.items[0].id, p2.id);

  const listByType = jsonOf(
    await api(env, 'GET', `/api/publishes?content_type=${encodeURIComponent('校园日常')}`),
  ).data;
  assert.equal(listByType.total, 3);

  const listBySearch = jsonOf(
    await api(env, 'GET', `/api/publishes?search=${encodeURIComponent('搜索关键字')}`),
  ).data;
  assert.equal(listBySearch.total, 1);
  assert.equal(listBySearch.items[0].id, p3.id);

  const listByDate = jsonOf(
    await api(env, 'GET', '/api/publishes?from=2026-12-11&to=2026-12-11'),
  ).data;
  assert.equal(listByDate.total, 1);
  assert.equal(listByDate.items[0].id, p1.id);

  const listFromOnly = jsonOf(
    await api(env, 'GET', '/api/publishes?from=2026-12-10'),
  ).data;
  assert.equal(listFromOnly.total, 2);
  assert.equal(
    listFromOnly.items.some((x: { id: string }) => x.id === p3.id),
    false,
  );

  const badRange = await api(env, 'GET', '/api/publishes?from=2026-12-12&to=2026-12-10');
  assertStatus(badRange, 400);
  assert.equal(jsonOf(badRange).error.code, 'VALIDATION_ERROR');

  // 快照
  const missingSnapshots = await api(env, 'GET', '/api/publishes/pub_missing/snapshots');
  assertStatus(missingSnapshots, 404);
  assert.equal(jsonOf(missingSnapshots).error.code, 'PUBLISH_NOT_FOUND');
  const postMissingPublish = await api(env, 'POST', '/api/publishes/pub_missing/snapshots', {
    checkpoint: '24h',
  });
  assertStatus(postMissingPublish, 404);
  assert.equal(jsonOf(postMissingPublish).error.code, 'PUBLISH_NOT_FOUND');

  const snap24 = await api(env, 'POST', `/api/publishes/${p2.id}/snapshots`, {
    checkpoint: '24h',
    captured_at: '2026-12-10T18:00:00Z',
    plays: 1000,
    likes: 50,
    comments: 5,
    shares: 4,
    favorites: 10,
    followers_gained: 2,
    completion_rate: null,
    notes: '',
  });
  assertStatus(snap24, 201);
  const s24 = jsonOf(snap24).data;
  assert.match(s24.id, /^snp_/);
  assert.equal(s24.publish_id, p2.id);
  assert.equal(s24.checkpoint, '24h');
  assert.equal(s24.captured_at, '2026-12-10T18:00:00.000Z');
  assert.equal(s24.plays, 1000);
  assert.equal(s24.completion_rate, null);
  assert.equal(s24.notes, null);

  const dupSnap = await api(env, 'POST', `/api/publishes/${p2.id}/snapshots`, {
    checkpoint: '24h',
    plays: 999,
  });
  assertStatus(dupSnap, 409);
  const dupSnapErr = jsonOf(dupSnap).error;
  assert.equal(dupSnapErr.code, 'SNAPSHOT_CHECKPOINT_EXISTS');
  assert.equal(dupSnapErr.details.publish_id, p2.id);
  assert.equal(dupSnapErr.details.checkpoint, '24h');
  assert.equal(dupSnapErr.details.existing_snapshot.id, s24.id);
  assert.equal(dupSnapErr.details.existing_snapshot.plays, 1000);

  const snap72Res = await api(env, 'POST', `/api/publishes/${p2.id}/snapshots`, {
    checkpoint: '72h',
    captured_at: '2026-12-13T18:00:00Z',
    plays: 3000,
    likes: 120,
    comments: 10,
    shares: 8,
    favorites: 20,
    followers_gained: 5,
    completion_rate: 36.5,
    notes: '72小时数据',
  });
  assertStatus(snap72Res, 201);
  const s72 = jsonOf(snap72Res).data;

  const overwrite = await api(env, 'POST', `/api/publishes/${p2.id}/snapshots`, {
    checkpoint: '24h',
    plays: 1200,
    overwrite: true,
  });
  assertStatus(overwrite, 200);
  const s24Overwritten = jsonOf(overwrite).data;
  assert.equal(s24Overwritten.id, s24.id);
  assert.equal(s24Overwritten.created_at, s24.created_at);
  assert.notEqual(s24Overwritten.captured_at, s24.captured_at);
  assert.equal(s24Overwritten.plays, 1200);
  assert.equal(s24Overwritten.likes, 0);
  assert.equal(s24Overwritten.completion_rate, null);
  assert.equal(s24Overwritten.notes, null);

  const detailP2 = jsonOf(await api(env, 'GET', `/api/publishes/${p2.id}`)).data;
  assert.equal(detailP2.snapshot_count, 2);
  assert.deepEqual(
    detailP2.snapshots.map((x: { id: string }) => x.id),
    [s72.id, s24.id],
  );
  assert.equal(detailP2.latest_snapshot.id, s24.id);

  const snapList = jsonOf(
    await api(env, 'GET', `/api/publishes/${p2.id}/snapshots`),
  ).data;
  assert.equal(snapList.total, 2);
  assert.deepEqual(
    snapList.items.map((x: { id: string }) => x.id),
    [s72.id, s24.id],
  );

  const patchSnap = await api(
    env,
    'PATCH',
    `/api/publishes/${p2.id}/snapshots/${s72.id}`,
    {
      plays: 3500,
      completion_rate: 40.5,
      captured_at: '2026-12-13T19:00:00',
    },
  );
  assertStatus(patchSnap, 200);
  assert.equal(jsonOf(patchSnap).data.plays, 3500);
  assert.equal(jsonOf(patchSnap).data.completion_rate, 40.5);
  assert.match(jsonOf(patchSnap).data.captured_at, /Z$/);

  const patchSnapNullTime = await api(
    env,
    'PATCH',
    `/api/publishes/${p2.id}/snapshots/${s72.id}`,
    { captured_at: null },
  );
  assertStatus(patchSnapNullTime, 400);
  assert.equal(jsonOf(patchSnapNullTime).error.code, 'VALIDATION_ERROR');
  assert.ok(
    jsonOf(patchSnapNullTime).error.details.some(
      (d: { path: string }) => d.path === 'captured_at',
    ),
  );

  const patchSnapConflict = await api(
    env,
    'PATCH',
    `/api/publishes/${p2.id}/snapshots/${s72.id}`,
    { checkpoint: '24h' },
  );
  assertStatus(patchSnapConflict, 409);
  assert.equal(jsonOf(patchSnapConflict).error.code, 'SNAPSHOT_CHECKPOINT_EXISTS');

  const patchSnapWrongPublish = await api(
    env,
    'PATCH',
    `/api/publishes/${p1.id}/snapshots/${s72.id}`,
    { plays: 1 },
  );
  assertStatus(patchSnapWrongPublish, 404);
  assert.equal(jsonOf(patchSnapWrongPublish).error.code, 'SNAPSHOT_NOT_FOUND');

  const patchSnapMissingPublish = await api(
    env,
    'PATCH',
    `/api/publishes/pub_missing/snapshots/${s72.id}`,
    { plays: 1 },
  );
  assertStatus(patchSnapMissingPublish, 404);
  assert.equal(jsonOf(patchSnapMissingPublish).error.code, 'PUBLISH_NOT_FOUND');

  const patchSnapCheckpoint = await api(
    env,
    'PATCH',
    `/api/publishes/${p2.id}/snapshots/${s72.id}`,
    { checkpoint: '自定义' },
  );
  assertStatus(patchSnapCheckpoint, 200);
  assert.equal(jsonOf(patchSnapCheckpoint).data.checkpoint, '自定义');

  const deleteSnap = await api(
    env,
    'DELETE',
    `/api/publishes/${p2.id}/snapshots/${s72.id}`,
  );
  assertStatus(deleteSnap, 200);
  assert.deepEqual(jsonOf(deleteSnap).data, { id: s72.id, deleted: true });
  assertStatus(
    await api(env, 'DELETE', `/api/publishes/${p2.id}/snapshots/${s72.id}`),
    404,
  );

  const snap7d = jsonOf(
    await api(env, 'POST', `/api/publishes/${p2.id}/snapshots`, {
      checkpoint: '7天',
      plays: 5000,
    }),
  ).data;

  const deleteNoConfirm = await api(env, 'DELETE', `/api/publishes/${p2.id}`);
  assertStatus(deleteNoConfirm, 409);
  const deleteNoConfirmErr = jsonOf(deleteNoConfirm).error;
  assert.equal(deleteNoConfirmErr.code, 'PUBLISH_DELETE_CONFIRM_REQUIRED');
  assert.deepEqual(deleteNoConfirmErr.details, {
    publish_id: p2.id,
    snapshot_count: 2,
  });
  assertStatus(await api(env, 'GET', `/api/publishes/${p2.id}`), 200);

  const deleteFalseConfirm = await api(env, 'DELETE', `/api/publishes/${p2.id}?confirm=false`);
  assertStatus(deleteFalseConfirm, 409);

  const deleteConfirmed = await api(env, 'DELETE', `/api/publishes/${p2.id}?confirm=1`);
  assertStatus(deleteConfirmed, 200);
  assert.deepEqual(jsonOf(deleteConfirmed).data, {
    id: p2.id,
    deleted: true,
    deleted_snapshots: 2,
  });
  assertStatus(await api(env, 'GET', `/api/publishes/${p2.id}`), 404);
  assertStatus(await api(env, 'GET', `/api/publishes/${p2.id}/snapshots`), 404);

  // 脚本仍关联发布记录时不能删除
  const deleteScriptBlocked = await api(env, 'DELETE', `/api/scripts/${s3.id}`);
  assertStatus(deleteScriptBlocked, 409);
  const scriptBlockedErr = jsonOf(deleteScriptBlocked).error;
  assert.equal(scriptBlockedErr.code, 'SCRIPT_HAS_PUBLISHES');
  assert.equal(scriptBlockedErr.details.script_id, s3.id);
  assert.ok(scriptBlockedErr.details.publish_count >= 1);

  assert.ok(snap7d.id);
});

test('看板：汇总指标、最新快照、日/周趋势、内容类型表现、Top5 与状态分布', async (t) => {
  const env = await createEnv();
  t.after(() => env.cleanup());

  const topicCampus = jsonOf(
    await api(env, 'POST', '/api/topics', {
      title: '看板-校园',
      content_type: '校园日常',
      status: '灵感',
    }),
  ).data;
  const topicCouple = jsonOf(
    await api(env, 'POST', '/api/topics', {
      title: '看板-情侣',
      content_type: '情侣日常',
      status: '灵感',
    }),
  ).data;
  const topicOther = jsonOf(
    await api(env, 'POST', '/api/topics', {
      title: '看板-其他',
      content_type: '其他',
      status: '灵感',
    }),
  ).data;

  const makeScript = async (topicId: string, title: string, status = '草稿') =>
    jsonOf(
      await api(env, 'POST', '/api/scripts', {
        topic_id: topicId,
        title,
        status,
      }),
    ).data;

  const publishRecord = async (payload: Record<string, unknown>) =>
    jsonOf(
      await api(env, 'POST', '/api/publishes', {
        status: '已发布',
        ...payload,
      }),
    ).data;

  const addSnapshot = async (
    publishId: string,
    payload: Record<string, unknown>,
  ) =>
    jsonOf(
      await api(env, 'POST', `/api/publishes/${publishId}/snapshots`, payload),
    ).data;

  const dateAgo = (days: number) => addDays(today, -days);
  const at = (daysAgo: number, time: string) => `${dateAgo(daysAgo)}T${time}`;

  const sA1 = await makeScript(topicCampus.id, '校园发布1');
  const pA1 = await publishRecord({
    script_id: sA1.id,
    title: '看板发布A1',
    publish_at: at(1, '12:00:00'),
  });
  await addSnapshot(pA1.id, {
    checkpoint: '24h',
    captured_at: at(2, '10:00:00'),
    plays: 10000,
    likes: 500,
    comments: 30,
    shares: 20,
    favorites: 100,
    followers_gained: 20,
    completion_rate: 30,
  });
  const latestA1 = await addSnapshot(pA1.id, {
    checkpoint: '7天',
    captured_at: at(0, '09:00:00'),
    plays: 30000,
    likes: 2000,
    comments: 150,
    shares: 100,
    favorites: 400,
    followers_gained: 80,
    completion_rate: 38.5,
  });

  const sA2 = await makeScript(topicCampus.id, '校园发布2-无快照');
  const pA2 = await publishRecord({
    script_id: sA2.id,
    title: '看板发布A2-无快照',
    publish_at: at(2, '12:00:00'),
  });

  const sC1 = await makeScript(topicCouple.id, '情侣发布1');
  const pC1 = await publishRecord({
    script_id: sC1.id,
    title: '看板发布C1',
    publish_at: at(3, '12:00:00'),
  });
  const latestC1 = await addSnapshot(pC1.id, {
    checkpoint: '72h',
    captured_at: at(0, '10:00:00'),
    plays: 12000,
    likes: 700,
    comments: 60,
    shares: 40,
    favorites: 130,
    followers_gained: 30,
    completion_rate: 33.2,
  });

  const sO1 = await makeScript(topicOther.id, '其他发布1');
  const pO1 = await publishRecord({
    script_id: sO1.id,
    title: '看板发布O1',
    publish_at: at(4, '12:00:00'),
  });
  const latestO1 = await addSnapshot(pO1.id, {
    checkpoint: '24h',
    captured_at: at(0, '11:00:00'),
    plays: 5000,
    likes: 200,
    comments: 10,
    shares: 10,
    favorites: 40,
    followers_gained: 5,
    completion_rate: 25,
  });

  const sOld = await makeScript(topicCampus.id, '旧发布');
  const pOld = await publishRecord({
    script_id: sOld.id,
    title: '看板发布-20天前',
    publish_at: at(20, '12:00:00'),
  });
  await addSnapshot(pOld.id, {
    checkpoint: '7天',
    captured_at: at(0, '12:00:00'),
    plays: 99999,
    likes: 1,
    comments: 1,
    shares: 1,
    favorites: 1,
    followers_gained: 1,
    completion_rate: 10,
  });

  const sOutside = await makeScript(topicOther.id, '范围外发布');
  const pOutside = await publishRecord({
    script_id: sOutside.id,
    title: '看板发布-40天前',
    publish_at: at(40, '12:00:00'),
  });
  await addSnapshot(pOutside.id, {
    checkpoint: '24h',
    captured_at: at(0, '13:00:00'),
    plays: 7777,
  });

  const sPending = await makeScript(topicCampus.id, '待发布脚本', '待发布');
  await api(env, 'POST', '/api/publishes', {
    script_id: sPending.id,
    title: '待发布但有时间',
    status: '待发布',
    publish_at: at(0, '12:00:00'),
  });

  await api(env, 'POST', '/api/tasks', {
    title: '看板逾期任务',
    due_date: addDays(today, -1),
    status: '待办',
  });
  await api(env, 'POST', '/api/tasks', {
    title: '看板未来任务',
    due_date: addDays(today, 2),
    status: '待办',
  });
  await api(env, 'POST', '/api/tasks', {
    title: '看板已完成任务',
    status: '已完成',
  });

  const from = dateAgo(5);
  const to = today;
  const dashRes = await api(env, 'GET', `/api/dashboard?from=${from}&to=${to}`);
  assertStatus(dashRes, 200);
  const d = jsonOf(dashRes).data;

  assert.deepEqual(d.filters, {
    from,
    to,
    content_type: null,
    granularity: 'day',
    days: 6,
  });
  assert.equal(d.summary.published_count, 4);
  assert.equal(d.summary.with_snapshot_count, 3);
  assert.equal(d.summary.missing_snapshot_count, 1);
  assert.equal(d.summary.total_plays, 47000);
  assert.equal(d.summary.total_likes, 2900);
  assert.equal(d.summary.total_comments, 220);
  assert.equal(d.summary.total_shares, 150);
  assert.equal(d.summary.total_favorites, 570);
  assert.equal(d.summary.total_followers_gained, 115);
  assert.equal(d.summary.total_interactions, 3840);
  assert.equal(d.summary.interaction_rate, 0.0817);
  assert.equal(d.summary.interaction_rate_display, '8.17%');
  assert.equal(d.summary.avg_completion_rate, 32.23);

  assert.equal(d.trend.length, 6);
  assert.deepEqual(
    d.trend.map((b: { period: string }) => b.period),
    [dateAgo(5), dateAgo(4), dateAgo(3), dateAgo(2), dateAgo(1), today],
  );
  for (const b of d.trend) {
    assert.equal(b.period_type, 'day');
    assert.equal(b.period_end, b.period);
  }
  const bucketZero = d.trend[0];
  assert.equal(bucketZero.publish_count, 0);
  assert.equal(bucketZero.plays, 0);
  assert.equal(bucketZero.interaction_rate, null);
  assert.equal(bucketZero.interaction_rate_display, '—');
  const bucketA1 = d.trend[4];
  assert.equal(bucketA1.publish_count, 1);
  assert.equal(bucketA1.plays, 30000);
  assert.equal(bucketA1.interactions, 2650);
  assert.equal(bucketA1.interaction_rate, 0.0883);
  assert.equal(bucketA1.interaction_rate_display, '8.83%');
  const bucketNoSnap = d.trend[3];
  assert.equal(bucketNoSnap.publish_count, 1);
  assert.equal(bucketNoSnap.plays, 0);
  assert.equal(bucketNoSnap.interaction_rate, null);
  assert.equal(bucketNoSnap.interaction_rate_display, '—');

  assert.deepEqual(
    d.content_type_performance.map((x: { content_type: string }) => x.content_type),
    ['校园日常', '情侣日常', '其他'],
  );
  const campusPerf = d.content_type_performance[0];
  assert.equal(campusPerf.published_count, 2);
  assert.equal(campusPerf.with_snapshot_count, 1);
  assert.equal(campusPerf.total_plays, 30000);
  assert.equal(campusPerf.total_interactions, 2650);
  assert.equal(campusPerf.interaction_rate, 0.0883);
  assert.equal(campusPerf.interaction_rate_display, '8.83%');
  const couplePerf = d.content_type_performance[1];
  assert.equal(couplePerf.published_count, 1);
  assert.equal(couplePerf.interaction_rate, 0.0775);
  assert.equal(couplePerf.interaction_rate_display, '7.75%');
  const otherPerf = d.content_type_performance[2];
  assert.equal(otherPerf.published_count, 1);
  assert.equal(otherPerf.interaction_rate, 0.052);
  assert.equal(otherPerf.interaction_rate_display, '5.20%');

  assert.equal(d.top5.length, 3);
  assert.deepEqual(
    d.top5.map((x: { publish_id: string }) => x.publish_id),
    [pA1.id, pC1.id, pO1.id],
  );
  assert.equal(d.top5[0].rank, 1);
  assert.equal(d.top5[0].snapshot_id, latestA1.id);
  assert.equal(d.top5[0].interactions, 2650);
  assert.equal(d.top5[0].interaction_rate, 0.0883);
  assert.equal(d.top5[0].publish_date, dateAgo(1));
  assert.equal(d.top5[1].snapshot_id, latestC1.id);
  assert.equal(d.top5[1].interaction_rate, 0.0775);
  assert.equal(d.top5[2].snapshot_id, latestO1.id);
  assert.equal(d.top5[2].interaction_rate, 0.052);

  assert.deepEqual(d.missing_snapshot, {
    count: 1,
    items: [
      {
        publish_id: pA2.id,
        title: '看板发布A2-无快照',
        publish_at: pA2.publish_at,
        publish_date: dateAgo(2),
      },
    ],
  });

  assert.deepEqual(d.status_distribution.topics, {
    灵感: 0,
    已立项: 3,
    制作中: 0,
    已发布: 0,
    搁置: 0,
  });
  assert.equal(d.status_distribution.scripts['已发布'], 6);
  assert.equal(d.status_distribution.scripts['待发布'], 1);
  assert.deepEqual(d.status_distribution.schedules, {
    计划中: 0,
    已拍摄: 0,
    已取消: 0,
  });
  assert.deepEqual(d.status_distribution.tasks, {
    待办: 2,
    已完成: 1,
    逾期: 1,
  });
  assert.deepEqual(d.status_distribution.publishes, {
    待发布: 1,
    已发布: 6,
  });

  // 内容类型筛选
  const filtered = jsonOf(
    await api(
      env,
      'GET',
      `/api/dashboard?from=${from}&to=${to}&content_type=${encodeURIComponent('校园日常')}`,
    ),
  ).data;
  assert.equal(filtered.filters.content_type, '校园日常');
  assert.equal(filtered.summary.published_count, 2);
  assert.equal(filtered.summary.with_snapshot_count, 1);
  assert.equal(filtered.summary.missing_snapshot_count, 1);
  assert.equal(filtered.summary.total_plays, 30000);
  assert.equal(filtered.summary.interaction_rate_display, '8.83%');
  assert.equal(filtered.top5.length, 1);
  assert.equal(filtered.top5[0].publish_id, pA1.id);
  assert.equal(filtered.content_type_performance[1].published_count, 0);
  assert.equal(filtered.content_type_performance[2].published_count, 0);
  // status_distribution 不受筛选影响
  assert.deepEqual(filtered.status_distribution.publishes, {
    待发布: 1,
    已发布: 6,
  });
  assert.deepEqual(filtered.status_distribution.tasks, {
    待办: 2,
    已完成: 1,
    逾期: 1,
  });

  // 默认区间：最近 30 天
  const defaultDash = jsonOf(await api(env, 'GET', '/api/dashboard')).data;
  assert.equal(defaultDash.filters.to, today);
  assert.equal(defaultDash.filters.from, dateAgo(29));
  assert.equal(defaultDash.filters.days, 30);
  assert.equal(defaultDash.filters.granularity, 'day');
  assert.equal(defaultDash.trend.length, 30);
  assert.equal(defaultDash.summary.published_count, 5);

  // 小于 31 天仍按日，大于 31 天按周且补齐边界周
  const weekFrom = dateAgo(40);
  const weekly = jsonOf(
    await api(env, 'GET', `/api/dashboard?from=${weekFrom}&to=${today}`),
  ).data;
  assert.equal(weekly.filters.days, 41);
  assert.equal(weekly.filters.granularity, 'week');
  assert.ok(weekly.trend.length > 0);
  for (const b of weekly.trend) {
    assert.equal(b.period_type, 'week');
    const [y, m, day] = b.period.split('-').map(Number);
    assert.equal(new Date(Date.UTC(y, m - 1, day)).getUTCDay(), 1);
    assert.equal(b.period_end, addDays(b.period, 6));
  }
  assert.ok(weekly.trend[0].period <= weekFrom);
  assert.ok(weekly.trend[weekly.trend.length - 1].period_end >= today);
  const totalPublishInBuckets = weekly.trend.reduce(
    (sum: number, b: { publish_count: number }) => sum + b.publish_count,
    0,
  );
  assert.equal(totalPublishInBuckets, 6);

  // 错误参数
  const badRange = await api(env, 'GET', `/api/dashboard?from=${today}&to=${dateAgo(1)}`);
  assertStatus(badRange, 400);
  assert.equal(jsonOf(badRange).error.code, 'VALIDATION_ERROR');
  const badDate = await api(env, 'GET', '/api/dashboard?from=2026-02-30');
  assertStatus(badDate, 400);
  const badType = await api(
    env,
    'GET',
    `/api/dashboard?content_type=${encodeURIComponent('非法')}`,
  );
  assertStatus(badType, 400);
});

test('备份：创建、列表、保留 14 份与严格校验的 SQLite 下载接口', async (t) => {
  const env = await createEnv();
  t.after(() => env.cleanup());

  await api(env, 'POST', '/api/topics', {
    title: '备份前的数据',
    content_type: '校园日常',
  });

  const created = await api(env, 'POST', '/api/backup');
  assertStatus(created, 201);
  const b = jsonOf(created).data;
  assert.match(b.file_name, /^workbench-\d{8}-\d{6}\.db$/);
  assert.ok(b.relative_path.endsWith(`data/backups/${b.file_name}`));
  assert.ok(b.size_bytes > 0);
  assert.equal(b.retention, 14);
  assert.equal(b.pruned_count, 0);
  isoCheck(b.created_at);
  const backupPath = path.join(env.dataDir, 'backups', b.file_name);
  assert.equal(fs.existsSync(backupPath), true);
  const diskContent = fs.readFileSync(backupPath);
  assert.equal(diskContent.subarray(0, 16).toString('utf8'), 'SQLite format 3\u0000');

  const list = await api(env, 'GET', '/api/backup');
  assertStatus(list, 200);
  const listData = jsonOf(list).data;
  assert.equal(listData.retention, 14);
  assert.equal(listData.total, 1);
  assert.equal(listData.items[0].file_name, b.file_name);

  // 正常下载
  const download = await api(env, 'GET', `/api/backup/${b.file_name}/download`);
  assertStatus(download, 200);
  assert.match(String(download.headers['content-type']), /^application\/octet-stream/);
  assert.equal(
    download.headers['content-disposition'],
    `attachment; filename="${b.file_name}"`,
  );
  assert.equal(download.headers['content-length'], String(diskContent.length));
  assert.equal(download.rawPayload.length, diskContent.length);
  assert.deepEqual(download.rawPayload, diskContent);
  assert.equal(
    download.rawPayload.subarray(0, 16).toString('utf8'),
    'SQLite format 3\u0000',
  );

  // 非法文件名与路径穿越
  for (const badName of [
    'not-a-backup.txt',
    encodeURIComponent('../../package.json'),
    encodeURIComponent('../workbench.db'),
    encodeURIComponent('..\\..\\package.json'),
    'workbench-20261217-041500.db.bak',
  ]) {
    const bad = await api(env, 'GET', `/api/backup/${badName}/download`);
    assertStatus(bad, 400);
    assert.equal(jsonOf(bad).error.code, 'VALIDATION_ERROR');
    assert.equal(jsonOf(bad).error.message, '请求参数校验失败');
    assert.deepEqual(jsonOf(bad).error.details, [
      { path: 'file_name', message: '备份文件名不合法' },
    ]);
  }

  // 非法文件名不会泄露 backups 目录外的文件
  const traversalOutside = await api(
    env,
    'GET',
    `/api/backup/${encodeURIComponent('../workbench.db')}/download`,
  );
  assertStatus(traversalOutside, 400);

  // 合法命名但不存在
  const missing = await api(env, 'GET', '/api/backup/workbench-20200101-000000.db/download');
  assertStatus(missing, 404);
  assert.deepEqual(jsonOf(missing).error, {
    code: 'BACKUP_NOT_FOUND',
    message: '备份文件不存在',
    details: { file_name: 'workbench-20200101-000000.db' },
  });

  // 符号链接即使名称合法也不允许读取
  const symlinkName = 'workbench-19990101-000000.db';
  fs.symlinkSync(path.join(BACKEND_ROOT, 'package.json'), path.join(env.dataDir, 'backups', symlinkName));
  const symlinkRes = await api(env, 'GET', `/api/backup/${symlinkName}/download`);
  assertStatus(symlinkRes, 404);
  assert.equal(jsonOf(symlinkRes).error.code, 'BACKUP_NOT_FOUND');
  fs.unlinkSync(path.join(env.dataDir, 'backups', symlinkName));

  // 保留最近 14 份
  const backupsDir = path.join(env.dataDir, 'backups');
  const dummyNames: string[] = [];
  for (let i = 0; i < 16; i++) {
    const name = `workbench-20200101-0000${String(i).padStart(2, '0')}.db`;
    dummyNames.push(name);
    fs.writeFileSync(path.join(backupsDir, name), 'dummy');
  }
  const beforePrune = jsonOf(await api(env, 'GET', '/api/backup')).data;
  assert.equal(beforePrune.total, 17);
  const afterBackup = await api(env, 'POST', '/api/backup');
  assertStatus(afterBackup, 201);
  const b2 = jsonOf(afterBackup).data;
  assert.equal(b2.retention, 14);
  assert.equal(b2.pruned_count, 4);
  const afterList = jsonOf(await api(env, 'GET', '/api/backup')).data;
  assert.equal(afterList.total, 14);
  assert.equal(afterList.items.length, 14);
  for (const removed of dummyNames.slice(0, 4)) {
    assert.equal(fs.existsSync(path.join(backupsDir, removed)), false);
    assert.equal(afterList.items.some((x: { file_name: string }) => x.file_name === removed), false);
  }
  assert.equal(
    afterList.items.some((x: { file_name: string }) => x.file_name === b.file_name),
    true,
  );
  assert.equal(
    afterList.items.some((x: { file_name: string }) => x.file_name === b2.file_name),
    true,
  );
});

test('每日自动备份：当天首次启动创建且同日重启不重复，跨天再次创建', async () => {
  const dir = fs.mkdtempSync(
    path.join(TEST_ROOT, `case-${process.pid}-${Date.now()}-${caseSeq++}-`),
  );
  const dataDir = path.join(dir, 'data');
  const dbPath = path.join(dataDir, 'workbench.db');
  const frontendDistDir = path.join(dir, 'frontend-dist');
  let app: FastifyInstance | null = null;
  try {
    app = await buildApp({
      dataDir,
      dbPath,
      frontendDistDir,
      autoBackupOnStart: true,
    });
    let res = await app.inject({ method: 'GET', url: '/api/backup' });
    assert.equal(res.statusCode, 200);
    let data = JSON.parse(res.body).data;
    assert.equal(data.total, 1);
    const firstBackup = data.items[0].file_name;
    await app.close();
    app = null;

    // 同日再次启动不重复备份
    app = await buildApp({
      dataDir,
      dbPath,
      frontendDistDir,
      autoBackupOnStart: true,
    });
    res = await app.inject({ method: 'GET', url: '/api/backup' });
    data = JSON.parse(res.body).data;
    assert.equal(data.total, 1);
    assert.equal(data.items[0].file_name, firstBackup);
    await app.close();
    app = null;

    // 模拟跨天：把上次自动备份日期改为昨天
    const db = openDatabase(dbPath);
    setAppMeta(db, 'last_auto_backup_date', addDays(today, -1));
    closeDatabase(db);

    app = await buildApp({
      dataDir,
      dbPath,
      frontendDistDir,
      autoBackupOnStart: true,
    });
    res = await app.inject({ method: 'GET', url: '/api/backup' });
    data = JSON.parse(res.body).data;
    assert.equal(data.total, 2);
    assert.notEqual(data.items[0].file_name, firstBackup);
    const db2 = openDatabase(dbPath);
    const row = db2
      .prepare("SELECT value FROM app_meta WHERE key = 'last_auto_backup_date'")
      .get() as { value: string };
    assert.equal(row.value, today);
    closeDatabase(db2);
  } finally {
    if (app) await app.close();
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test('导出与导入：全表 JSON、原始下载、往返恢复、版本校验与校验失败自动备份', async (t) => {
  const env = await createEnv();
  t.after(() => env.cleanup());

  const topic = jsonOf(
    await api(env, 'POST', '/api/topics', {
      title: '导出测试选题',
      content_type: '校园日常',
      tags: ['导出', '测试'],
      hook: '钩子',
    }),
  ).data;
  const script = jsonOf(
    await api(env, 'POST', '/api/scripts', {
      topic_id: topic.id,
      title: '导出测试脚本',
      status: '待发布',
      hashtags: ['#导出'],
      shot_list: [{ seq: 1, scene: '开场', visual: '画面', duration_sec: 3 }],
    }),
  ).data;
  await api(env, 'POST', '/api/schedules', {
    script_id: script.id,
    title: '导出测试排期',
    shoot_date: '2030-02-01',
    start_time: '09:00',
    end_time: '10:00',
  });
  await api(env, 'POST', '/api/tasks', {
    title: '导出测试待办',
    due_date: '2030-02-01',
    related_type: 'topic',
    related_id: topic.id,
  });
  const publish = jsonOf(
    await api(env, 'POST', '/api/publishes', {
      script_id: script.id,
      title: '导出测试发布',
      status: '已发布',
      publish_at: '2026-12-10T12:00:00',
      hashtags: ['#导出发布'],
    }),
  ).data;
  const snap = jsonOf(
    await api(env, 'POST', `/api/publishes/${publish.id}/snapshots`, {
      checkpoint: '24h',
      plays: 1000,
      likes: 50,
      completion_rate: 30.5,
    }),
  ).data;

  const exportPost = await api(env, 'POST', '/api/export');
  assertStatus(exportPost, 201);
  const meta = jsonOf(exportPost).data;
  assert.match(meta.file_name, /^workbench-export-\d{8}-\d{6}\.json$/);
  assert.ok(meta.relative_path.endsWith(`data/exports/${meta.file_name}`));
  assert.equal(meta.schema_version, 1);
  isoCheck(meta.created_at);
  assert.deepEqual(meta.counts, {
    topics: 1,
    scripts: 1,
    schedules: 1,
    tasks: 1,
    publish_records: 1,
    metric_snapshots: 1,
    app_meta: 1,
  });
  const exportFilePath = path.join(env.dataDir, 'exports', meta.file_name);
  assert.equal(fs.existsSync(exportFilePath), true);
  const exportedPayload = JSON.parse(fs.readFileSync(exportFilePath, 'utf8'));
  assert.equal(exportedPayload.schema_version, 1);
  assert.equal(exportedPayload.app, 'douyin-workbench');
  isoCheck(exportedPayload.exported_at);
  assert.deepEqual(exportedPayload.tables.topics[0].tags, ['导出', '测试']);
  assert.equal('script_count' in exportedPayload.tables.topics[0], false);
  assert.deepEqual(exportedPayload.tables.scripts[0].hashtags, ['#导出']);
  assert.equal(Array.isArray(exportedPayload.tables.scripts[0].shot_list), true);
  assert.equal('publish_count' in exportedPayload.tables.scripts[0], false);
  assert.equal('overdue' in exportedPayload.tables.tasks[0], false);
  assert.deepEqual(exportedPayload.tables.publish_records[0].hashtags, ['#导出发布']);
  assert.equal(exportedPayload.tables.metric_snapshots[0].id, snap.id);
  assert.deepEqual(exportedPayload.tables.app_meta, [
    { key: 'schema_version', value: '1' },
  ]);

  const exportGet = await api(env, 'GET', '/api/export');
  assertStatus(exportGet, 200);
  assert.equal(
    exportGet.headers['content-type'],
    'application/json; charset=utf-8',
  );
  assert.match(
    String(exportGet.headers['content-disposition']),
    /^attachment; filename="workbench-export-\d{8}-\d{6}\.json"$/,
  );
  assert.equal(exportGet.headers['content-length'], String(exportGet.rawPayload.length));
  const getPayload = JSON.parse(exportGet.rawPayload.toString('utf8'));
  assert.equal(getPayload.schema_version, 1);
  assert.equal(getPayload.data, undefined);
  assert.equal(getPayload.tables.topics.length, 1);
  const exportFiles = fs
    .readdirSync(path.join(env.dataDir, 'exports'))
    .filter((n) => n.endsWith('.json'));
  assert.equal(exportFiles.length, 2);

  // 改动数据库后导入恢复
  await api(env, 'POST', '/api/topics', {
    title: '导入后应被覆盖删除',
    content_type: '其他',
  });
  const importRes = await api(env, 'POST', '/api/import', exportedPayload);
  assertStatus(importRes, 200);
  const importData = jsonOf(importRes).data;
  assert.equal(importData.imported, true);
  assert.equal(importData.schema_version, 1);
  assert.deepEqual(importData.counts, meta.counts);
  assert.match(importData.backup_file.file_name, /^workbench-\d{8}-\d{6}\.db$/);
  assert.ok(
    fs.existsSync(path.join(env.dataDir, 'backups', importData.backup_file.file_name)),
  );

  const topicsAfter = jsonOf(await api(env, 'GET', '/api/topics')).data;
  assert.equal(topicsAfter.total, 1);
  assert.equal(topicsAfter.items[0].id, topic.id);
  const publishAfter = jsonOf(await api(env, 'GET', `/api/publishes/${publish.id}`)).data;
  assert.equal(publishAfter.id, publish.id);
  assert.equal(publishAfter.snapshots.length, 1);
  assert.equal(publishAfter.snapshots[0].id, snap.id);

  // schema_version 不符：不修改数据、不产生备份
  const backupsBeforeVersion = jsonOf(await api(env, 'GET', '/api/backup')).data.total;
  const wrongVersionPayload = { ...exportedPayload, schema_version: 2 };
  const wrongVersion = await api(env, 'POST', '/api/import', wrongVersionPayload);
  assertStatus(wrongVersion, 400);
  assert.equal(jsonOf(wrongVersion).error.code, 'SCHEMA_VERSION_MISMATCH');
  assert.deepEqual(jsonOf(wrongVersion).error.details, { expected: 1, received: 2 });
  assert.equal(
    jsonOf(await api(env, 'GET', '/api/backup')).data.total,
    backupsBeforeVersion,
  );
  assert.equal(jsonOf(await api(env, 'GET', '/api/topics')).data.total, 1);

  const missingVersion = await api(env, 'POST', '/api/import', { tables: {} });
  assertStatus(missingVersion, 400);
  assert.equal(jsonOf(missingVersion).error.code, 'SCHEMA_VERSION_MISMATCH');
  assert.equal(jsonOf(missingVersion).error.details.received, null);

  const nonObject = await api(env, 'POST', '/api/import', []);
  assertStatus(nonObject, 400);
  assert.equal(jsonOf(nonObject).error.code, 'SCHEMA_VERSION_MISMATCH');
  assert.equal(jsonOf(nonObject).error.details.received, null);

  // 内容校验失败：先自动备份，再返回错误，数据保持不变
  const invalidPayload = JSON.parse(JSON.stringify(exportedPayload));
  invalidPayload.tables.topics.push({ ...invalidPayload.tables.topics[0] });
  invalidPayload.tables.scripts.push({
    ...invalidPayload.tables.scripts[0],
    id: 'scr_bad_ref',
    topic_id: 'top_not_exists',
  });
  const backupsBeforeInvalid = jsonOf(await api(env, 'GET', '/api/backup')).data.total;
  const invalidRes = await api(env, 'POST', '/api/import', invalidPayload);
  assertStatus(invalidRes, 400);
  const invalidErr = jsonOf(invalidRes).error;
  assert.equal(invalidErr.code, 'IMPORT_VALIDATION_FAILED');
  assert.equal(Array.isArray(invalidErr.details), true);
  assert.ok(
    invalidErr.details.some(
      (d: { table: string; field: string }) =>
        d.table === 'topics' && d.field === 'id' && d.message.includes('重复'),
    ),
  );
  assert.ok(
    invalidErr.details.some(
      (d: { table: string; id: string; field: string }) =>
        d.table === 'scripts' &&
        d.id === 'scr_bad_ref' &&
        d.field === 'topic_id' &&
        d.message === '引用的选题不存在',
    ),
  );
  const backupsAfterInvalid = jsonOf(await api(env, 'GET', '/api/backup')).data.total;
  assert.equal(backupsAfterInvalid, backupsBeforeInvalid + 1);
  assert.equal(jsonOf(await api(env, 'GET', '/api/topics')).data.total, 1);
  assert.equal(jsonOf(await api(env, 'GET', '/api/scripts')).data.total, 1);

  // app_meta 可省略
  const minimalPayload = JSON.parse(JSON.stringify(exportedPayload));
  delete minimalPayload.tables.app_meta;
  const minimalRes = await api(env, 'POST', '/api/import', minimalPayload);
  assertStatus(minimalRes, 200);
  assert.equal(jsonOf(minimalRes).data.counts.app_meta, 1);
});

test('静态托管：存在前端构建产物时提供文件、SPA 回退与缺失静态资源 404', async (t) => {
  const env = await createEnv({
    frontendFiles: {
      'index.html':
        '<!doctype html><html lang="zh-CN"><head><meta charset="utf-8"><title>测试</title></head><body><div id="app">前端入口页面</div></body></html>',
      'assets/app.js': 'console.log("frontend-ready");',
      'assets/style.css': 'body { color: #333; }',
    },
  });
  t.after(() => env.cleanup());

  const health = jsonOf(await api(env, 'GET', '/api/health')).data;
  assert.equal(health.frontend.available, true);

  const home = await api(env, 'GET', '/');
  assertStatus(home, 200);
  assert.match(String(home.headers['content-type']), /text\/html/);
  assert.match(home.body, /前端入口页面/);

  const js = await api(env, 'GET', '/assets/app.js');
  assertStatus(js, 200);
  assert.match(String(js.headers['content-type']), /javascript/);
  assert.match(js.body, /frontend-ready/);

  const css = await api(env, 'GET', '/assets/style.css');
  assertStatus(css, 200);
  assert.match(String(css.headers['content-type']), /text\/css/);

  const spa = await api(env, 'GET', '/projects/123', undefined, {
    accept: 'text/html',
  });
  assertStatus(spa, 200);
  assert.match(String(spa.headers['content-type']), /text\/html/);
  assert.match(spa.body, /前端入口页面/);

  const spaNoAccept = await api(env, 'GET', '/another/route');
  assertStatus(spaNoAccept, 200);
  assert.match(spaNoAccept.body, /前端入口页面/);

  const missingAsset = await api(env, 'GET', '/assets/missing.js', undefined, {
    accept: '*/*',
  });
  assertStatus(missingAsset, 404);
  assert.deepEqual(jsonOf(missingAsset), {
    error: { code: 'NOT_FOUND', message: '资源不存在' },
  });

  const missingAssetHtmlAccept = await api(env, 'GET', '/assets/missing.js', undefined, {
    accept: 'text/html',
  });
  assertStatus(missingAssetHtmlAccept, 200);
  assert.match(missingAssetHtmlAccept.body, /前端入口页面/);

  const apiNotFound = await api(env, 'GET', '/api/unknown');
  assertStatus(apiNotFound, 404);
  assert.deepEqual(jsonOf(apiNotFound), {
    error: { code: 'NOT_FOUND', message: '接口不存在' },
  });

  const postNotFound = await api(env, 'POST', '/some/route', {});
  assertStatus(postNotFound, 404);
  assert.equal(jsonOf(postNotFound).error.code, 'NOT_FOUND');
});

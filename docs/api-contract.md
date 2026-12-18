# 抖音创作工作台 · 后端 REST API 契约

- 版本：`schema_version = 1`（接口契约 v1.0）
- 服务地址：`http://127.0.0.1:8787`（仅监听本机回环地址）
- 技术栈：Node.js 20 LTS + TypeScript + Fastify + SQLite（better-sqlite3，WAL，`foreign_keys=ON`）+ Zod
- 数据事实来源：`backend/data/workbench.db`
- 配套文件：
  - 脚本批量导入样例（36 条脚本 / 10 个选题）：`backend/samples/scripts-import-sample.json`
  - 导出 JSON 示例结构见本文「导出与导入」章节

> 前端协作说明：生产模式下前端构建产物 `frontend/dist` 由后端同源托管，前端直接请求 `/api/...` 即可。开发模式下（如 Vite dev server 使用其他端口）可将 `/api` 代理到 `http://127.0.0.1:8787`；后端也对 `http://localhost:*` 与 `http://127.0.0.1:*` 的跨域请求返回受限 CORS 头（`Content-Type` 请求头、`GET/POST/PATCH/PUT/DELETE/OPTIONS`），但仍推荐使用同源或代理。

---

## 1. 通用约定

### 1.1 请求与响应格式

- 所有 API 请求与响应均为 `application/json; charset=utf-8`（`GET /api/export` 返回可下载的 JSON 文件；非 API 的页面请求由静态托管处理）。
- 请求体最大 16 MB。
- 成功响应统一包装为：
  ```json
  { "data": <结果> }
  ```
  - 创建成功：HTTP `201`
  - 查询/更新/删除成功：HTTP `200`
  - 列表统一返回：`{ "data": { "items": [...], "total": 12 } }`
  - 删除统一返回：`{ "data": { "id": "...", "deleted": true, ... } }`
- 错误响应统一包装为：
  ```json
  {
    "error": {
      "code": "TOPIC_HAS_SCRIPTS",
      "message": "该选题下仍有关联脚本，无法删除",
      "details": { "topic_id": "top_xxx", "script_count": 2 }
    }
  }
  ```
  - `error.code`：机器可读错误码（见 1.4）
  - `error.message`：中文错误提示，可直接展示给用户
  - `error.details`：可选，结构化细节（校验错误为数组，其他多为对象）
- 未知路由返回 HTTP `404`：
  ```json
  { "error": { "code": "NOT_FOUND", "message": "接口不存在" } }
  ```
- 非法 JSON 请求体返回 HTTP `400`：
  ```json
  { "error": { "code": "INVALID_JSON", "message": "请求体不是合法的 JSON" } }
  ```

### 1.2 字段格式约定

| 类型 | 格式 | 说明 |
| --- | --- | --- |
| ID | 字符串 | 服务端生成，带前缀的 nanoid：`top_`、`scr_`、`sch_`、`tsk_`、`pub_`、`snp_`；对前端视为不透明字符串。导入时保留文件中的 ID |
| 日期 | `YYYY-MM-DD` | 真实存在的日历日期，如 `2026-12-17`；用于 `shoot_date`、`due_date`、查询参数 `from`/`to` |
| 时间 | `HH:mm` | 24 小时制两位，如 `09:30`；用于 `start_time`、`end_time` |
| 时间戳 | ISO8601 | 服务端输出统一为 UTC：`2026-12-17T04:10:00.000Z`。输入接受带时区的 ISO8601（`Z` 或 `±HH:mm`），也兼容无时区的 `YYYY-MM-DDTHH:mm[:ss]` 或 `YYYY-MM-DD HH:mm[:ss]`（按服务器本地时区解释），入库前归一化为 UTC ISO 字符串 |
| 数组字段 | JSON 数组 | 数据库中存为 `*_json` 文本（如 `tags_json`、`shot_list_json`、`hashtags_json`），API 请求/响应一律使用解析后的数组字段：`tags`、`shot_list`、`hashtags` |

**可选字段空值规则**

- 可选字符串字段传 `""`（或纯空白）或 `null` 时，统一按 `null` 入库并返回 `null`。
- 可选日期/时间字段传 `""` 或 `null` 时按 `null` 处理；非空则必须符合格式。
- PATCH 为局部更新：未传的字段保持不变；显式传 `null` 可清空可空字段。
- 未在契约中定义的请求字段会被忽略；`id`、`created_at`、`updated_at`、`completed_at` 等由服务端维护（导入除外）。
- 必填标题类字段（`title`）去除首尾空白后不能为空，最长 200 字符；其余文本字段最长 10000 字符。
- 标题类字段以去除首尾空白后的值保存；其他文本保留原文，仅将空串归一化为 `null`。

**列表搜索与筛选**

- 所有列表接口均不分页，返回全部匹配项并带 `total`。
- `search` 为大小写不敏感的模糊匹配（SQLite `LIKE`，`%`、`_` 按字面量转义），匹配字段在各自接口中说明。
- 枚举类查询参数传入非法值时返回 `400 VALIDATION_ERROR`。
- `from`/`to` 同时出现且 `from > to` 时返回 `400 VALIDATION_ERROR`。

### 1.3 枚举

| 枚举 | 取值 | 默认值 | 适用 |
| --- | --- | --- | --- |
| 内容类型 `content_type` | `校园日常` / `情侣日常` / `其他` | 无（必填；批量导入新建选题时默认 `其他`） | 仅挂在选题 `topics`；脚本/发布通过所属选题关联内容类型 |
| 优先级 `priority` | `高` / `中` / `低` | `中` | 选题、待办 |
| 选题状态 `topics.status` | `灵感` / `已立项` / `制作中` / `已发布` / `搁置` | `灵感` | 选题 |
| 脚本状态 `scripts.status` | `草稿` / `待拍` / `待剪` / `待发布` / `已发布` / `归档` | `草稿` | 脚本 |
| 排期状态 `schedules.status` | `计划中` / `已拍摄` / `已取消` | `计划中` | 排期 |
| 待办状态 `tasks.status` | `待办` / `已完成` | `待办` | 待办 |
| 待办展示状态 | `逾期`（派生，不落库） | — | 仅作为列表筛选 `status=逾期`；`逾期 = status === '待办' && due_date < 今天（本地日期）`，实时推导 |
| 发布状态 `publish_records.status` | `待发布` / `已发布` | `待发布` | 发布记录 |
| 快照节点 `checkpoint` | `24h` / `72h` / `7天` / `自定义` | 无（必填） | 指标快照 |
| 关联类型 `related_type` | `topic` / `script` / `schedule` / `publish` 或 `null` | `null` | 待办软关联，与 `related_id` 同时提供或同时为空；不校验目标是否存在、不随目标删除联动 |

### 1.4 错误码与 HTTP 状态码

| HTTP | code | 中文 message（示例） | 说明 |
| --- | --- | --- | --- |
| 400 | `VALIDATION_ERROR` | `请求参数校验失败` | 参数缺失/格式/枚举非法；`details` 为 `[{ "path": "title", "message": "标题不能为空" }, ...]`，路径用点号/下标表示（如 `shot_list.0.seq`） |
| 400 | `INVALID_JSON` | `请求体不是合法的 JSON` | 请求体无法解析（含空请求体用于需要 body 的接口时） |
| 400 | `PUBLISH_AT_REQUIRED` | `发布状态为「已发布」时必须填写 publish_at` | 发布记录状态为已发布但 `publish_at` 为空 |
| 400 | `SCHEMA_VERSION_MISMATCH` | `schema_version 不匹配：当前仅支持 1` | 导入数据版本不符；`details: { expected: 1, received: 2 }` |
| 400 | `IMPORT_VALIDATION_FAILED` | `导入数据校验失败，未修改任何数据` | 导入内容校验不通过；`details` 为 `[{ "table": "scripts", "index": 0, "id": "scr_x", "field": "topic_id", "message": "引用的选题不存在" }, ...]`（结构错误时 `table` 为顶层键、`index` 为 `null`） |
| 400 | `IMPORT_ROLLBACK` | `导入失败已回滚：<原因>` | 校验通过但事务写入阶段失败，整批回滚，数据未变 |
| 404 | `NOT_FOUND` | `接口不存在` | 未知 API 路由 |
| 404 | `TOPIC_NOT_FOUND` / `SCRIPT_NOT_FOUND` / `SCHEDULE_NOT_FOUND` / `TASK_NOT_FOUND` / `PUBLISH_NOT_FOUND` / `SNAPSHOT_NOT_FOUND` | `选题不存在` 等 | 资源不存在（或快照不属于该发布记录） |
| 404 | `BACKUP_NOT_FOUND` | `备份文件不存在` | 下载的备份文件不存在（`details: { file_name }`） |
| 409 | `TOPIC_HAS_SCRIPTS` | `该选题下仍有关联脚本，无法删除` | 删除选题被阻止；`details: { topic_id, script_count }` |
| 409 | `SCRIPT_HAS_PUBLISHES` | `该脚本仍有关联发布记录，无法删除` | 删除脚本被阻止；`details: { script_id, publish_count }` |
| 409 | `SNAPSHOT_CHECKPOINT_EXISTS` | `该发布记录已存在「7天」节点的快照，如需覆盖请传 overwrite: true` | 同节点重复录入未确认覆盖；`details: { publish_id, checkpoint, existing_snapshot }` |
| 409 | `PUBLISH_DELETE_CONFIRM_REQUIRED` | `删除发布记录将级联删除其全部指标快照，请二次确认（confirm=true）` | 删除发布记录缺少二次确认；`details: { publish_id, snapshot_count }` |
| 413 | `PAYLOAD_TOO_LARGE` | `请求体过大，最大支持 16MB` | 请求体超过 16 MB 限制 |
| 415 | `UNSUPPORTED_MEDIA_TYPE` | `不支持的内容类型，请使用 application/json` | 请求 Content-Type 不受支持 |
| 500 | `BACKUP_FAILED` | `创建备份失败：<原因>` | 创建备份文件失败（如磁盘空间或目录权限问题） |
| 500 | `INTERNAL_ERROR` | `服务器内部错误，请稍后重试` | 未预期异常（详情只写服务端日志，不返回堆栈） |

> 业务校验失败（如关联的 `topic_id`/`script_id` 不存在、排期结束时间不晚于开始时间、状态合并后不满足 `publish_at` 要求）统一以 `400 VALIDATION_ERROR` + `details` 给出精确字段路径；仅上述列出的业务冲突/二次确认使用 `409`。

### 1.5 健康检查与元信息

#### `GET /api/health`
```json
{
  "data": {
    "status": "ok",
    "app": "douyin-workbench-backend",
    "version": "1.0.0",
    "schema_version": 1,
    "server_time": "2026-12-17T04:10:00.000Z",
    "db": {
      "ready": true,
      "relative_path": "data/workbench.db",
      "journal_mode": "wal",
      "foreign_keys": true
    },
    "frontend": {
      "dist_relative_path": "../frontend/dist",
      "available": true
    }
  }
}
```
- 服务启动后即可访问；不依赖前端产物。

#### `GET /api/meta`
返回枚举与默认值，便于前端动态对齐（可选使用）：
```json
{
  "data": {
    "schema_version": 1,
    "enums": {
      "content_type": ["校园日常", "情侣日常", "其他"],
      "priority": ["高", "中", "低"],
      "topic_status": ["灵感", "已立项", "制作中", "已发布", "搁置"],
      "script_status": ["草稿", "待拍", "待剪", "待发布", "已发布", "归档"],
      "schedule_status": ["计划中", "已拍摄", "已取消"],
      "task_status": ["待办", "已完成"],
      "publish_status": ["待发布", "已发布"],
      "checkpoint": ["24h", "72h", "7天", "自定义"],
      "related_type": ["topic", "script", "schedule", "publish"]
    },
    "defaults": {
      "priority": "中",
      "topic_status": "灵感",
      "script_status": "草稿",
      "schedule_status": "计划中",
      "task_status": "待办",
      "publish_status": "待发布"
    }
  }
}
```

### 1.6 静态托管行为（非 `/api` 路径）

- 启动时检测 `../frontend/dist`（相对 `backend/`）是否存在 `index.html`：
  - 存在：托管该目录静态文件；`GET` 非 `/api` 且非静态资源（无扩展名或 Accept 含 `text/html`）的路径回退到 `index.html`（SPA 路由支持）；缺失静态资源返回 JSON 404。
  - 不存在：不崩溃。`GET /` 等非 `/api` 页面请求返回 HTTP `200` 的说明页（中文提示前端尚未构建、产物应位于 `frontend/dist`，API 与 `/api/health` 正常可用）；`/api/*` 全部正常工作。
- 前端构建完成后重启后端（或在具备产物时重新启动）即可生效。

---

## 2. 资源模型（API 返回字段）

数据库列与 API 字段映射：`tags_json` → `tags`，`hashtags_json` → `hashtags`，`shot_list_json` → `shot_list`（API 层均为数组）。标注「只读/计算」的字段由服务端返回，不可写入。

### 2.1 Topic 选题

| 字段 | 类型 | 说明 |
| --- | --- | --- |
| `id` | string | 只读，`top_...` |
| `title` | string | 必填，1–200 字符 |
| `content_type` | enum | 必填：校园日常 / 情侣日常 / 其他（内容类型只挂选题） |
| `status` | enum | 默认 `灵感` |
| `priority` | enum | 默认 `中`：高 / 中 / 低 |
| `tags` | string[] | 默认 `[]`；每项去首尾空白、去重、过滤空串；最多 30 项，每项 ≤50 字符 |
| `hook` | string \| null | 可选，最长 10000 |
| `notes` | string \| null | 可选，最长 10000 |
| `created_at` | ISO8601 | 只读 |
| `updated_at` | ISO8601 | 只读，每次成功更新刷新 |
| `script_count` | number | 只读计算：关联脚本数量（用于前端判断能否删除） |

### 2.2 Script 脚本

| 字段 | 类型 | 说明 |
| --- | --- | --- |
| `id` | string | 只读，`scr_...` |
| `topic_id` | string | 必填，必须存在对应选题 |
| `title` | string | 必填，1–200 字符 |
| `status` | enum | 默认 `草稿`：草稿 / 待拍 / 待剪 / 待发布 / 已发布 / 归档 |
| `duration_sec` | number(int) | 默认 `0`，≥0 整数（建议时长，秒） |
| `cover_text` | string \| null | 可选，封面文案 |
| `caption` | string \| null | 可选，发布文案 |
| `hashtags` | string[] | 默认 `[]`，规则同 tags（返回时不含自动补 `#`） |
| `bgm` | string \| null | 可选 |
| `shot_list` | ShotItem[] | 默认 `[]`，最多 200 项，见下表 |
| `notes` | string \| null | 可选 |
| `created_at` / `updated_at` | ISO8601 | 只读 |
| `topic_title` | string | 只读计算：所属选题标题 |
| `topic_content_type` | enum | 只读计算：所属选题内容类型 |
| `topic_tags` | string[] | 只读计算：所属选题标签 |
| `publish_count` | number | 只读计算：关联发布记录数量 |

**ShotItem（`shot_list` 每一项，返回时 9 个字段齐全）**

| 字段 | 类型 | 说明 |
| --- | --- | --- |
| `seq` | number(int) | 分镜序号，≥1；未传时按数组下标自动填 `index + 1`；同一脚本内不可重复，最大 9999 |
| `scene` | string | 场景，默认 `""` |
| `shot_size` | string | 景别，默认 `""` |
| `visual` | string | 画面，默认 `""` |
| `line` | string | 台词/旁白，默认 `""` |
| `on_screen_text` | string | 屏幕花字，默认 `""` |
| `props` | string | 道具，默认 `""` |
| `duration_sec` | number | 时长（秒），≥0，默认 `0`（可小数） |
| `notes` | string | 备注，默认 `""` |

入参中的字符串字段为 `null`/未传时归一化为 `""`；未知字段丢弃。

### 2.3 Schedule 拍摄排期

| 字段 | 类型 | 说明 |
| --- | --- | --- |
| `id` | string | 只读，`sch_...` |
| `script_id` | string \| null | 可选，提供时必须存在对应脚本；脚本被删除时自动置 `null`（SET NULL） |
| `title` | string | 必填，1–200 字符 |
| `shoot_date` | date | 必填，`YYYY-MM-DD` |
| `start_time` | time \| null | 可选，`HH:mm` |
| `end_time` | time \| null | 可选，`HH:mm`；与 `start_time` 同时存在时必须晚于 `start_time`（不支持跨天） |
| `location` | string \| null | 可选 |
| `status` | enum | 默认 `计划中`：计划中 / 已拍摄 / 已取消 |
| `notes` | string \| null | 可选 |
| `created_at` / `updated_at` | ISO8601 | 只读 |
| `script_title` | string \| null | 只读计算：关联脚本标题 |

### 2.4 Task 待办

| 字段 | 类型 | 说明 |
| --- | --- | --- |
| `id` | string | 只读，`tsk_...` |
| `title` | string | 必填，1–200 字符 |
| `due_date` | date \| null | 可选截止日期 `YYYY-MM-DD` |
| `priority` | enum | 默认 `中`：高 / 中 / 低 |
| `status` | enum | 默认 `待办`：待办 / 已完成 |
| `related_type` | enum \| null | `topic` / `script` / `schedule` / `publish` / `null` |
| `related_id` | string \| null | 与 `related_type` 需同时提供或同时为空（软关联，不校验存在性） |
| `notes` | string \| null | 可选 |
| `completed_at` | ISO8601 \| null | 只读（服务端维护）：状态变为 `已完成` 时写入当前时间；改回 `待办` 时清空；新建即已完成时写入当前时间 |
| `created_at` / `updated_at` | ISO8601 | 只读 |
| `overdue` | boolean | 只读计算：`status === '待办' && due_date !== null && due_date < 今天(服务器本地日期)`，每次查询实时推导 |

### 2.5 PublishRecord 发布记录

| 字段 | 类型 | 说明 |
| --- | --- | --- |
| `id` | string | 只读，`pub_...` |
| `script_id` | string | 必填，必须存在对应脚本；脚本存在关联发布记录时不可删除 |
| `title` | string | 必填，1–200 字符 |
| `status` | enum | 默认 `待发布`：待发布 / 已发布 |
| `publish_at` | ISO8601 \| null | 发布日期时间；**状态为 `已发布` 时必填**（新建与 PATCH 合并后的最终状态都必须满足）。允许待发布时预先填写 |
| `video_url` | string \| null | 可选，视频链接 |
| `cover_text` | string \| null | 可选 |
| `caption` | string \| null | 可选 |
| `hashtags` | string[] | 默认 `[]`，规则同 tags |
| `review_good` | string \| null | 复盘：做得好 |
| `review_improve` | string \| null | 复盘：待改进 |
| `review_reusable` | string \| null | 复盘：可复用经验 |
| `created_at` / `updated_at` | ISO8601 | 只读 |
| `script_title` | string | 只读计算 |
| `topic_id` | string | 只读计算：脚本所属选题 ID |
| `topic_title` | string | 只读计算：脚本所属选题标题 |
| `content_type` | enum | 只读计算：脚本所属选题内容类型 |
| `snapshot_count` | number | 只读计算：指标快照数量 |
| `latest_snapshot` | MetricSnapshot \| null | 只读计算：按 `captured_at DESC, created_at DESC, id DESC` 取最新一条快照 |

`GET /api/publishes/:id` 在上述字段基础上额外返回 `snapshots: MetricSnapshot[]`（按 `captured_at ASC, created_at ASC, id ASC` 排序）。

### 2.6 MetricSnapshot 指标快照

| 字段 | 类型 | 说明 |
| --- | --- | --- |
| `id` | string | 只读，`snp_...` |
| `publish_id` | string | 所属发布记录 ID（来自路径参数） |
| `checkpoint` | enum | 必填：`24h` / `72h` / `7天` / `自定义`；同一发布记录每个节点唯一 |
| `captured_at` | ISO8601 | 采集时间；创建时未传默认服务器当前时间；PATCH 不可置空 |
| `plays` | number(int) | 播放，累计值，≥0 整数，默认 `0` |
| `likes` | number(int) | 点赞，累计值，默认 `0` |
| `comments` | number(int) | 评论，累计值，默认 `0` |
| `shares` | number(int) | 转发，累计值，默认 `0` |
| `favorites` | number(int) | 收藏，累计值，默认 `0` |
| `followers_gained` | number(int) | 涨粉，累计值，默认 `0` |
| `completion_rate` | number \| null | 完播率，百分比数值 `0–100`（如 `35.5` 表示 35.5%），可空，默认 `null` |
| `notes` | string \| null | 可选 |
| `created_at` | ISO8601 | 只读，首次创建时间（覆盖同节点时保持不变） |

> 快照指标均为**累计值**（发布后到采集时刻的累计数据）；同一节点重复录入默认拒绝，需显式 `overwrite: true` 覆盖，见 5.3。

---

## 3. 选题 `/api/topics`

### 3.1 `GET /api/topics`
查询参数（均可选）：

| 参数 | 说明 |
| --- | --- |
| `search` | 模糊匹配 `title`、`hook`、`notes`、`tags_json` |
| `status` | 选题状态枚举 |
| `content_type` | 内容类型枚举 |
| `priority` | 优先级枚举 |

- 排序：`updated_at DESC, id DESC`
- 返回：`{ data: { items: Topic[], total } }`（每项含 `script_count`）

### 3.2 `POST /api/topics`
请求体：
```json
{
  "title": "期末周图书馆抢座实录",
  "content_type": "校园日常",
  "status": "灵感",
  "priority": "高",
  "tags": ["校园", "vlog"],
  "hook": "凌晨六点的图书馆门口",
  "notes": "可以拍成吐槽向"
}
```
- 必填：`title`、`content_type`；其余可选并使用默认值（`status=灵感`、`priority=中`、`tags=[]`、`hook=null`、`notes=null`）。
- 响应：HTTP `201`，`{ data: Topic }`。

### 3.3 `GET /api/topics/:id`
- 响应：`{ data: Topic }`；不存在返回 `404 TOPIC_NOT_FOUND`。

### 3.4 `PATCH /api/topics/:id`
- 请求体：Topic 可写字段的任意子集（`title`、`content_type`、`status`、`priority`、`tags`、`hook`、`notes`）。
- 响应：`{ data: Topic }`；不存在返回 `404 TOPIC_NOT_FOUND`。

### 3.5 `DELETE /api/topics/:id`
- 若存在关联脚本：`409 TOPIC_HAS_SCRIPTS`，`details: { topic_id, script_count }`。
- 成功：`200`，`{ data: { id, deleted: true } }`；不存在返回 `404 TOPIC_NOT_FOUND`。

### 3.6 `POST /api/topics/:id/scripts`（从选题创建脚本）
请求体可为 `{}` 或脚本可写字段的任意子集（`title`、`status`、`duration_sec`、`cover_text`、`caption`、`hashtags`、`bgm`、`shot_list`、`notes`；不接受 `topic_id`，以路径为准）：

```json
{
  "title": "可省略，省略时使用选题标题",
  "status": "草稿",
  "duration_sec": 45,
  "shot_list": []
}
```
行为（事务内）：
1. 校验选题存在（否则 `404 TOPIC_NOT_FOUND`）。
2. 新建脚本：`topic_id = :id`；未传 `title` 时使用选题 `title`；其余字段按脚本默认值。
3. 若选题当前状态为 `灵感`，自动更新为 `已立项`（**仅灵感时变更**；其他状态保持不变）。`updated_at` 刷新。
4. 返回 `201`，`{ data: Script }`（脚本含 `topic_title`、`topic_content_type`、`topic_tags`，对应「带入标题/类型/标签」；内容类型与标签仍只存于选题）。
- 说明：普通 `POST /api/scripts` 创建脚本时同样适用「选题为灵感则自动改为已立项」规则。

---

## 4. 脚本 `/api/scripts`

### 4.1 `GET /api/scripts`
查询参数（均可选）：

| 参数 | 说明 |
| --- | --- |
| `search` | 模糊匹配脚本 `title`、`caption`、`cover_text`、`bgm`、`notes`、`hashtags_json` 及所属选题 `title` |
| `topic_id` | 精确匹配所属选题 |
| `status` | 脚本状态枚举 |
| `content_type` | 所属选题内容类型枚举（跨表筛选） |

- 排序：`updated_at DESC, id DESC`
- 返回：`{ data: { items: Script[], total } }`（含 `topic_*` 计算字段与 `publish_count`）

### 4.2 `POST /api/scripts`
```json
{
  "topic_id": "top_xxx",
  "title": "图书馆抢座实录",
  "status": "草稿",
  "duration_sec": 45,
  "cover_text": "六点的图书馆",
  "caption": "期末周生存指南",
  "hashtags": ["期末周", "校园vlog"],
  "bgm": "轻快电子",
  "shot_list": [
    {
      "seq": 1,
      "scene": "图书馆门口",
      "shot_size": "全景",
      "visual": "天没亮，队伍已排到台阶下",
      "line": "期末周的图书馆，六点就满了",
      "on_screen_text": "6:00 AM",
      "props": "书包、保温杯",
      "duration_sec": 4,
      "notes": "手持跟拍"
    }
  ],
  "notes": "开头节奏要快"
}
```
- 必填：`topic_id`、`title`；其余可选使用默认值。
- `topic_id` 不存在 → `400 VALIDATION_ERROR`（`details.path = "topic_id"`）。
- 所属选题若为 `灵感` → 自动改为 `已立项`（事务内），其他状态不变。
- 响应：HTTP `201`，`{ data: Script }`。

### 4.3 `GET /api/scripts/:id`
- 响应：`{ data: Script }`；不存在 `404 SCRIPT_NOT_FOUND`。

### 4.4 `PATCH /api/scripts/:id`
- 请求体：脚本可写字段任意子集（含 `topic_id`；若修改 `topic_id` 需存在对应选题，且不触发选题状态联动）。
- 响应：`{ data: Script }`；不存在 `404 SCRIPT_NOT_FOUND`。

### 4.5 `DELETE /api/scripts/:id`
- 若存在关联发布记录：`409 SCRIPT_HAS_PUBLISHES`，`details: { script_id, publish_count }`。
- 关联排期的 `script_id` 自动置为 `null`（ON DELETE SET NULL），排期本身保留。
- 成功：`200`，`{ data: { id, deleted: true, detached_schedules: 2 } }`（`detached_schedules` 为被解除关联的排期数量）。

### 4.6 `POST /api/scripts/import`（脚本批量导入）

**请求体模板**（完整 36 条样例见 `backend/samples/scripts-import-sample.json`，覆盖 10 个选题、108 个分镜）：
```json
{
  "schema_version": 1,
  "scripts": [
    {
      "topic_title": "期末周图书馆vlog",
      "topic_content_type": "校园日常",
      "topic_tags": ["校园", "期末周"],
      "title": "凌晨六点的图书馆抢座实录",
      "status": "草稿",
      "duration_sec": 45,
      "cover_text": "六点的图书馆",
      "caption": "期末周生存指南，抢座攻略来了",
      "hashtags": ["期末周", "校园vlog"],
      "bgm": "轻快电子",
      "shot_list": [
        {
          "seq": 1,
          "scene": "图书馆门口",
          "shot_size": "全景",
          "visual": "天没亮，队伍已排到台阶下",
          "line": "期末周的图书馆，六点就满了",
          "on_screen_text": "6:00 AM",
          "props": "书包、保温杯",
          "duration_sec": 4,
          "notes": "手持跟拍"
        }
      ],
      "notes": "开头 3 秒必须抓人"
    }
  ]
}
```

字段规则：
- 顶层：`scripts` 必填，数组，长度 1–500；`schema_version` 可选，默认 `1`，若提供必须等于 `1`（否则 `400 SCHEMA_VERSION_MISMATCH`）。
- 每一项：
  - 必填：`topic_title`（非空字符串，去除首尾空白后 1–200 字符）、`title`（1–200 字符）。
  - 可选（默认值）：`topic_content_type`（内容类型枚举，默认 `其他`，仅新建选题时使用）、`topic_tags`（string[]，默认 `[]`，仅新建选题时使用）、`status`（脚本状态，默认 `草稿`）、`duration_sec`（默认 `0`）、`cover_text`/`caption`/`bgm`/`notes`（默认 `null`）、`hashtags`（默认 `[]`）、`shot_list`（默认 `[]`，规则同 2.2）。
- 选题匹配与创建规则：
  - 按 `topic_title` **去除首尾空白后的精确字符串**（区分大小写）匹配已有选题；若存在多个同名选题，取 `created_at ASC, id ASC` 最早的一条。
  - 匹配到已有选题：复用该选题，**不修改**其内容类型、标签、状态等任何字段。
  - 未匹配到：新建选题，`title = topic_title`、`content_type = topic_content_type`（默认 `其他`）、`tags = topic_tags`、`status = 已立项`、`priority = 中`、`hook = null`、`notes = null`。同批次内相同 `topic_title` 的后续条目复用本批新建的选题。
  - 返回字段统计口径：`topics_created` 为本批新建的去重选题数；`topics_matched` 仅统计命中**导入前已存在选题**的脚本条目数（按脚本条数计，每条脚本最多计 1 次）；同批次内复用本批新建的选题不计入 `topics_matched`。例如全新空库导入 36 条样例返回 `topics_created: 10, topics_matched: 0`；若导入前已存在这 10 个选题，则返回 `topics_created: 0, topics_matched: 36`。
- 执行流程（严格两阶段）：
  1. **先校验**：对整批所有条目完成结构与字段校验，**收集全部错误**后统一返回，不写入任何数据。错误响应 HTTP `400`：
     ```json
     {
       "error": {
         "code": "IMPORT_VALIDATION_FAILED",
         "message": "脚本导入校验失败，共 2 处错误，未写入任何数据",
         "details": [
           { "index": 0, "path": "scripts[0].title", "message": "标题不能为空" },
           { "index": 3, "path": "scripts[3].status", "message": "脚本状态不合法" }
         ]
       }
     }
     ```
     顶层错误时 `index` 为 `null`，如 `{ "index": null, "path": "scripts", "message": "scripts 不能为空" }`。
  2. **事务提交**：全部通过后在单个 SQLite 事务内创建选题与脚本；任一数据库错误整批回滚并返回 `500` 或 `400 IMPORT_ROLLBACK`（不会出现部分写入）。
- 成功响应 HTTP `201`：
  ```json
  {
    "data": {
      "imported": 36,
      "topics_created": 10,
      "topics_matched": 0,
      "scripts": [ /* 新建的 Script 完整对象，顺序与输入一致 */ ]
    }
  }
  ```

---

## 5. 排期、待办、发布记录与快照

### 5.1 排期 `/api/schedules`

- `GET /api/schedules` 查询参数：
  - `search`：模糊匹配 `title`、`location`、`notes` 及关联脚本 `title`
  - `status`：计划中 / 已拍摄 / 已取消
  - `script_id`：精确匹配
  - `from` / `to`：`shoot_date` 闭区间（`YYYY-MM-DD`）
  - 排序：`shoot_date ASC`，`start_time` 升序且空值在后，`created_at ASC, id ASC`
  - 返回：`{ data: { items: Schedule[], total } }`
- `POST /api/schedules`：必填 `title`、`shoot_date`；可选 `script_id`、`start_time`、`end_time`、`location`、`status`、`notes`。
  - `script_id` 非空且不存在 → `400 VALIDATION_ERROR`（`details.path = "script_id"`，`message = "关联的脚本不存在"`）。
  - 同时提供 `start_time`、`end_time` 且 `end_time <= start_time` → `400 VALIDATION_ERROR`（`details.path = "end_time"`）。
  - 响应 `201`，`{ data: Schedule }`。
- `GET /api/schedules/:id` → `{ data: Schedule }`；不存在 `404 SCHEDULE_NOT_FOUND`。
- `PATCH /api/schedules/:id`：局部更新；时间先后校验基于**合并后的最终值**（例如只改 `end_time` 时会与已有 `start_time` 比较）。响应 `{ data: Schedule }`。
- `DELETE /api/schedules/:id` → `{ data: { id, deleted: true } }`；不存在 `404 SCHEDULE_NOT_FOUND`。

### 5.2 待办 `/api/tasks`

- `GET /api/tasks` 查询参数：
  - `search`：模糊匹配 `title`、`notes`
  - `status`：`待办` / `已完成` / `逾期`（逾期为派生筛选：未完成且 `due_date < 今天`）
  - `priority`：高 / 中 / 低
  - `related_type`、`related_id`：精确匹配
  - `from` / `to`：`due_date` 闭区间（`YYYY-MM-DD`）
  - 排序：`待办` 在前、`已完成` 在后；同状态内 `due_date` 升序（无截止日期排后）；再按 `priority` 高→中→低；再按 `created_at ASC, id ASC`
  - 返回：`{ data: { items: Task[], total } }`（每项含实时 `overdue`）
- `POST /api/tasks`：必填 `title`；可选 `due_date`、`priority`（默认中）、`status`（默认待办）、`related_type`、`related_id`、`notes`。
  - `related_type` 与 `related_id` 必须成对提供或同时为空，否则 `400 VALIDATION_ERROR`。
  - 创建时 `status = 已完成` → `completed_at = 当前时间`；`待办` → `completed_at = null`。
  - 响应 `201`，`{ data: Task }`。
- `GET /api/tasks/:id` → `{ data: Task }`；不存在 `404 TASK_NOT_FOUND`。
- `PATCH /api/tasks/:id`：局部更新。
  - 状态由非已完成变为 `已完成` → `completed_at = 当前时间`；已是已完成则保留原 `completed_at`；
  - 状态变为 `待办` → `completed_at = null`；
  - 请求体中的 `completed_at` 会被忽略（服务端维护）。
  - 响应 `{ data: Task }`。
- `DELETE /api/tasks/:id` → `{ data: { id, deleted: true } }`；不存在 `404 TASK_NOT_FOUND`。

### 5.3 发布记录 `/api/publishes` 与快照

#### 5.3.1 `GET /api/publishes`
查询参数（均可选）：

| 参数 | 说明 |
| --- | --- |
| `search` | 模糊匹配 `title`、`caption`、`cover_text`、`video_url`、`review_good`、`review_improve`、`review_reusable`、`hashtags_json`、关联脚本 `title`、所属选题 `title` |
| `status` | 待发布 / 已发布 |
| `script_id` | 精确匹配脚本 |
| `content_type` | 所属选题内容类型枚举（跨表筛选） |
| `from` / `to` | 按**发布日期（服务器本地时区）** 闭区间筛选已填写 `publish_at` 的记录；区间外的 `publish_at IS NULL` 记录仅在未传 `from`/`to` 时返回 |

- 排序：`publish_at DESC`（空值在后），`created_at DESC`，`id DESC`
- 返回：`{ data: { items: PublishRecord[], total } }`（每项含 `latest_snapshot`、`snapshot_count` 等计算字段）

#### 5.3.2 `POST /api/publishes`
请求体字段：`script_id`（必填）、`title`（必填）、`status`、`publish_at`、`video_url`、`cover_text`、`caption`、`hashtags`、`review_good`、`review_improve`、`review_reusable`。
- `script_id` 不存在 → `400 VALIDATION_ERROR`（`details.path = "script_id"`，`message = "关联的脚本不存在"`）。
- 规则：
  1. 最终 `status === '已发布'` 时 `publish_at` 必填，否则 `400 PUBLISH_AT_REQUIRED`。
  2. 新建即 `已发布` 时，事务内将关联脚本 `status` 更新为 `已发布`（并刷新脚本 `updated_at`）。
- 响应 `201`，`{ data: PublishRecord }`。

#### 5.3.3 `GET /api/publishes/:id`
- 返回 `{ data: PublishRecord & { snapshots: MetricSnapshot[] } }`；不存在 `404 PUBLISH_NOT_FOUND`。

#### 5.3.4 `PATCH /api/publishes/:id`
- 可写字段：`script_id`、`title`、`status`、`publish_at`、`video_url`、`cover_text`、`caption`、`hashtags`、`review_good`、`review_improve`、`review_reusable`。
- 基于合并后的最终状态校验：
  - 最终 `status === '已发布'` 且 `publish_at` 为空 → `400 PUBLISH_AT_REQUIRED`。
  - 当状态从 `待发布` 变为 `已发布`（或已发布状态下更换了 `script_id`）→ 事务内将该发布记录关联脚本状态联动为 `已发布`。
  - 状态由 `已发布` 改回 `待发布` 时：不强制清空 `publish_at`，也不自动回退脚本状态（由用户自行调整）。
- 响应 `{ data: PublishRecord }`；不存在 `404 PUBLISH_NOT_FOUND`。

#### 5.3.5 `DELETE /api/publishes/:id?confirm=true`（二次确认 + 级联删快照）
- **必须显式二次确认**：查询参数 `confirm=true`（`?confirm=true` 或 `?confirm=1`）。
- 未确认或 `confirm` 非真值：返回 `409 PUBLISH_DELETE_CONFIRM_REQUIRED`，不删除任何数据：
  ```json
  {
    "error": {
      "code": "PUBLISH_DELETE_CONFIRM_REQUIRED",
      "message": "删除发布记录将级联删除其全部指标快照，请二次确认（使用 ?confirm=true）",
      "details": { "publish_id": "pub_xxx", "snapshot_count": 3 }
    }
  }
  ```
- `confirm=true`：在同一事务内删除发布记录及其全部快照（数据库外键 `ON DELETE CASCADE`），返回：
  ```json
  { "data": { "id": "pub_xxx", "deleted": true, "deleted_snapshots": 3 } }
  ```
- 不存在返回 `404 PUBLISH_NOT_FOUND`。

#### 5.3.6 `GET /api/publishes/:id/snapshots`
- 校验发布记录存在（否则 `404 PUBLISH_NOT_FOUND`）。
- 返回：`{ data: { items: MetricSnapshot[], total } }`，排序 `captured_at ASC, created_at ASC, id ASC`。

#### 5.3.7 `POST /api/publishes/:id/snapshots`（同节点覆盖确认）
请求体：
```json
{
  "checkpoint": "72h",
  "captured_at": "2026-12-17T10:30:00+08:00",
  "plays": 12000,
  "likes": 820,
  "comments": 65,
  "shares": 40,
  "favorites": 150,
  "followers_gained": 35,
  "completion_rate": 38.5,
  "notes": "晚上数据",
  "overwrite": false
}
```
- 必填：`checkpoint`；其余可选：`captured_at`（默认当前时间）、`plays`/`likes`/`comments`/`shares`/`favorites`/`followers_gained`（非负整数，默认 0）、`completion_rate`（0–100 或 null）、`notes`、`overwrite`（布尔，默认 `false`）。
- 发布记录不存在 → `404 PUBLISH_NOT_FOUND`。
- **同节点唯一与覆盖规则**：
  - 若该发布记录已存在相同 `checkpoint` 的快照且 `overwrite` 不为 `true`：返回 `409 SNAPSHOT_CHECKPOINT_EXISTS`，不修改数据：
    ```json
    {
      "error": {
        "code": "SNAPSHOT_CHECKPOINT_EXISTS",
        "message": "该发布记录已存在「72h」节点的快照，如需覆盖请传 overwrite: true",
        "details": {
          "publish_id": "pub_xxx",
          "checkpoint": "72h",
          "existing_snapshot": { "id": "snp_xxx", "checkpoint": "72h", "captured_at": "...", "plays": 9800, "...": "..." }
        }
      }
    }
    ```
  - `overwrite: true` 且节点已存在：**整条覆盖**该节点快照（保留原 `id` 与 `created_at`；`captured_at` 未传时更新为当前时间；未传的指标按默认值 `0` / `completion_rate: null` 覆盖，不做局部合并），HTTP `200`，`{ data: MetricSnapshot }`。
  - 节点不存在（无论 `overwrite` 真假）：新建，HTTP `201`，`{ data: MetricSnapshot }`。
- 说明：POST 是「整节点快照」语义（累计值）；如需只修改某个字段，使用 PATCH 单条快照接口。

#### 5.3.8 `PATCH /api/publishes/:publishId/snapshots/:snapshotId`
- 局部更新快照字段：`checkpoint`、`captured_at`、`plays`、`likes`、`comments`、`shares`、`favorites`、`followers_gained`、`completion_rate`、`notes`（不可改为空的时间：`captured_at: null` 校验失败）。
- 发布记录不存在 → `404 PUBLISH_NOT_FOUND`；快照不存在或不属于该发布记录 → `404 SNAPSHOT_NOT_FOUND`。
- 若修改后的 `checkpoint` 与该发布记录的另一条快照冲突 → `409 SNAPSHOT_CHECKPOINT_EXISTS`。
- 响应：`{ data: MetricSnapshot }`。

#### 5.3.9 `DELETE /api/publishes/:publishId/snapshots/:snapshotId`
- 发布记录不存在 → `404 PUBLISH_NOT_FOUND`；快照不存在或不属于该发布记录 → `404 SNAPSHOT_NOT_FOUND`。
- 响应：`{ data: { id, deleted: true } }`。

---

## 6. 看板 `/api/dashboard`

### 6.1 查询参数

| 参数 | 类型 | 说明 |
| --- | --- | --- |
| `from` | `YYYY-MM-DD` | 发布日期（服务器本地时区）起，闭区间。默认见下 |
| `to` | `YYYY-MM-DD` | 发布日期（服务器本地时区）止，闭区间。默认见下 |
| `content_type` | enum | 按所属选题内容类型筛选；不传为全部 |

- 默认区间：
  - 两者都不传：`to = 今天`，`from = 今天 - 29 天`（共 30 天）；
  - 只传 `to`：`from = to - 29 天`；
  - 只传 `from`：`to = 今天`。
  - `from > to` → `400 VALIDATION_ERROR`。
- 统计范围：**仅 `publish_records.status = '已发布'` 且 `publish_at` 非空**的记录，再应用 `publish_at` 本地日期闭区间与 `content_type` 筛选。
- 「发布日期」= `publish_at` 按服务器本地时区转换后的日期字符串（`YYYY-MM-DD`）。
- **每条发布只取最新一条快照**：按 `captured_at DESC, created_at DESC, id DESC` 取第一条快照参与所有统计；无快照的发布计入发布条数与未录快照提示，指标按 0 参与汇总（不参与 Top5 排名）。
- 互动率公式：`interactions = likes + comments + favorites + shares`；`interaction_rate = interactions / plays`（比例数值，保留 4 位小数）。
  - `plays <= 0` 或没有快照：`interaction_rate = null`，`interaction_rate_display = "—"`；
  - 有快照且 `plays > 0`：`interaction_rate_display = (interaction_rate * 100).toFixed(2) + "%"`（如 `"4.52%"`）。
  - 聚合场景（summary、趋势桶、类型表现）使用各项最新快照指标求和后再套用同一公式（先求和再相除）。

### 6.2 趋势粒度

- `days = to - from + 1`（含首尾）。
- `days <= 31`：按日聚合，`granularity = "day"`；桶键 `period` 为日期 `YYYY-MM-DD`，`period_end = period`；从 `from` 到 `to` **补齐每一天**（无发布的日期也返回零值桶）。
- `days > 31`：按周聚合，`granularity = "week"`；以周一为一周开始，`period` 为周一日期 `YYYY-MM-DD`、`period_end` 为周日日期；覆盖与 `[from, to]` 有交集的每一周并补零（首周可能早于 `from`，末周可能晚于 `to`）。
- 每个桶的指标为该桶内各发布最新快照指标之和；`publish_count` 为桶内已发布条数（含无快照发布）。

### 6.3 响应结构

```json
{
  "data": {
    "filters": {
      "from": "2026-11-18",
      "to": "2026-12-17",
      "content_type": null,
      "granularity": "day",
      "days": 30
    },
    "summary": {
      "published_count": 5,
      "with_snapshot_count": 4,
      "missing_snapshot_count": 1,
      "total_plays": 52000,
      "total_likes": 3200,
      "total_comments": 260,
      "total_shares": 180,
      "total_favorites": 610,
      "total_followers_gained": 120,
      "total_interactions": 4250,
      "interaction_rate": 0.0817,
      "interaction_rate_display": "8.17%",
      "avg_completion_rate": 36.5
    },
    "trend": [
      {
        "period": "2026-11-18",
        "period_end": "2026-11-18",
        "period_type": "day",
        "publish_count": 0,
        "plays": 0,
        "likes": 0,
        "comments": 0,
        "shares": 0,
        "favorites": 0,
        "followers_gained": 0,
        "interactions": 0,
        "interaction_rate": null,
        "interaction_rate_display": "—"
      }
    ],
    "content_type_performance": [
      {
        "content_type": "校园日常",
        "published_count": 3,
        "with_snapshot_count": 3,
        "total_plays": 40000,
        "total_likes": 2500,
        "total_comments": 200,
        "total_shares": 140,
        "total_favorites": 480,
        "total_followers_gained": 90,
        "total_interactions": 3320,
        "interaction_rate": 0.083,
        "interaction_rate_display": "8.30%"
      },
      {
        "content_type": "情侣日常",
        "published_count": 1,
        "with_snapshot_count": 1,
        "total_plays": 12000,
        "total_likes": 700,
        "total_comments": 60,
        "total_shares": 40,
        "total_favorites": 130,
        "total_followers_gained": 30,
        "total_interactions": 930,
        "interaction_rate": 0.0775,
        "interaction_rate_display": "7.75%"
      },
      {
        "content_type": "其他",
        "published_count": 1,
        "with_snapshot_count": 0,
        "total_plays": 0,
        "total_likes": 0,
        "total_comments": 0,
        "total_shares": 0,
        "total_favorites": 0,
        "total_followers_gained": 0,
        "total_interactions": 0,
        "interaction_rate": null,
        "interaction_rate_display": "—"
      }
    ],
    "top5": [
      {
        "rank": 1,
        "publish_id": "pub_xxx",
        "title": "凌晨六点的图书馆",
        "script_id": "scr_xxx",
        "topic_id": "top_xxx",
        "topic_title": "期末周图书馆vlog",
        "content_type": "校园日常",
        "publish_at": "2026-12-10T10:00:00.000Z",
        "publish_date": "2026-12-10",
        "snapshot_id": "snp_xxx",
        "checkpoint": "7天",
        "captured_at": "2026-12-17T10:00:00.000Z",
        "plays": 30000,
        "likes": 2000,
        "comments": 150,
        "shares": 100,
        "favorites": 400,
        "followers_gained": 80,
        "completion_rate": 38.5,
        "interactions": 2650,
        "interaction_rate": 0.0883,
        "interaction_rate_display": "8.83%"
      }
    ],
    "status_distribution": {
      "topics": { "灵感": 2, "已立项": 3, "制作中": 1, "已发布": 4, "搁置": 1 },
      "scripts": { "草稿": 3, "待拍": 1, "待剪": 1, "待发布": 2, "已发布": 4, "归档": 1 },
      "schedules": { "计划中": 2, "已拍摄": 1, "已取消": 0 },
      "tasks": { "待办": 3, "已完成": 2, "逾期": 1 },
      "publishes": { "待发布": 1, "已发布": 4 }
    },
    "missing_snapshot": {
      "count": 1,
      "items": [
        {
          "publish_id": "pub_yyy",
          "title": "尚未录数据的发布",
          "publish_at": "2026-12-15T12:00:00.000Z",
          "publish_date": "2026-12-15"
        }
      ]
    }
  }
}
```

字段说明：
- `summary.avg_completion_rate`：当前范围内有最新快照且 `completion_rate` 非空的发布的算术平均值（保留 2 位小数）；无有效值则为 `null`。
- `content_type_performance`：固定按 `校园日常`、`情侣日常`、`其他` 顺序返回三项（无数据也返回零值项）。
- `top5`：在筛选范围内**有至少一条快照**的已发布记录中，按 `plays DESC, interactions DESC, publish_at DESC, publish_id ASC` 排序取前 5；每条使用其最新快照数据。不足 5 条时返回实际条数（可为 `[]`）。
- `status_distribution`：**全库当前实时状态计数**，不受日期与 `content_type` 筛选影响。各枚举键始终存在（无数据为 0）。`tasks.逾期` 为「待办且已逾期」的子集，与 `待办` 存在重叠，非互斥分类。
- `missing_snapshot`：筛选范围内已发布但尚无任何快照的记录，`count` 与 `items` 同源；`summary.missing_snapshot_count` 与之相等。`items` 按 `publish_at DESC, publish_id ASC` 排序。

---

## 7. 备份、导出与导入

### 7.1 数据目录（相对 `backend/`）

| 路径 | 用途 |
| --- | --- |
| `data/workbench.db` | 唯一事实来源（SQLite，WAL 模式，`foreign_keys=ON`） |
| `data/backups/workbench-YYYYMMDD-HHmmss.db` | 自动/手动备份（`VACUUM INTO` 生成） |
| `data/exports/workbench-export-YYYYMMDD-HHmmss.json` | 导出的全表 JSON |

- 文件名中的时间为**服务器本地时间**；同一秒内重复备份/导出时，时间戳自动顺延 1 秒直至文件名不冲突（仍符合命名格式）。
- **自动备份时机**：
  1. 每天首次启动后端时（通过 `app_meta.last_auto_backup_date` 与当天本地日期比较；当天已备过则不重复）；
  2. 每次导入（`POST /api/import`）正式写入前（`schema_version` 校验通过后、数据校验前执行）。
- **保留策略**：`data/backups/` 仅保留最近 14 份 `workbench-*.db`（按文件名时间升序，超出的最旧文件自动删除）。手动 `POST /api/backup` 同样触发清理。
- 备份使用 SQLite `VACUUM INTO`，与 WAL 并发安全，不阻塞读且生成独立一致的完整数据库文件。

### 7.2 `POST /api/backup` / `GET /api/backup`

- `POST /api/backup`：立即创建一份备份并清理旧备份。响应 HTTP `201`：
  ```json
  {
    "data": {
      "file_name": "workbench-20261217-041500.db",
      "relative_path": "data/backups/workbench-20261217-041500.db",
      "size_bytes": 98304,
      "created_at": "2026-12-17T04:15:00.000Z",
      "retention": 14,
      "pruned_count": 0
    }
  }
  ```
- `GET /api/backup`：列出当前备份（按文件名降序，新→旧）：
  ```json
  {
    "data": {
      "items": [
        {
          "file_name": "workbench-20261217-041500.db",
          "relative_path": "data/backups/workbench-20261217-041500.db",
          "size_bytes": 98304,
          "created_at": "2026-12-17T04:15:00.000Z"
        }
      ],
      "total": 1,
      "retention": 14
    }
  }
  ```
- `GET /api/backup/:file_name/download`：下载指定备份的 SQLite `.db` 文件（设置页「下载 SQLite 备份」使用）。
  - `:file_name` 必须严格匹配 `^workbench-\d{8}-\d{6}\.db$`（仅允许 `data/backups/` 目录内实际存在的备份文件）；任何包含路径分隔符、`..` 或其他字符的文件名均被拒绝，杜绝路径穿越。
  - 成功响应 HTTP `200`：返回 `.db` 二进制文件内容（**不使用 `{data}` 包装**），响应头：
    - `Content-Type: application/octet-stream`
    - `Content-Length: <文件字节数>`
    - `Content-Disposition: attachment; filename="<file_name>"`
  - 非法文件名 → HTTP `400 VALIDATION_ERROR`，中文提示 `备份文件名不合法`（`details: [{ path: "file_name", message: "备份文件名不合法" }]`）：
    ```json
    {
      "error": {
        "code": "VALIDATION_ERROR",
        "message": "请求参数校验失败",
        "details": [{ "path": "file_name", "message": "备份文件名不合法" }]
      }
    }
    ```
  - 文件名合法但文件不存在 → HTTP `404 BACKUP_NOT_FOUND`，`{ "error": { "code": "BACKUP_NOT_FOUND", "message": "备份文件不存在", "details": { "file_name": "workbench-20200101-000000.db" } } }`。
  - 示例：`curl -OJ http://127.0.0.1:8787/api/backup/workbench-20261217-041500.db/download`

### 7.3 导出 `GET /api/export` 与 `POST /api/export`

导出内容（**含 `schema_version` 与全表**，在单个读事务内读取以保证一致性）：

```json
{
  "schema_version": 1,
  "app": "douyin-workbench",
  "exported_at": "2026-12-17T04:10:00.000Z",
  "tables": {
    "topics": [
      {
        "id": "top_xxx",
        "title": "期末周图书馆vlog",
        "content_type": "校园日常",
        "status": "制作中",
        "priority": "高",
        "tags": ["校园", "期末周"],
        "hook": "六点的图书馆",
        "notes": null,
        "created_at": "2026-12-01T02:00:00.000Z",
        "updated_at": "2026-12-02T03:00:00.000Z"
      }
    ],
    "scripts": [
      {
        "id": "scr_xxx",
        "topic_id": "top_xxx",
        "title": "图书馆抢座实录",
        "status": "待发布",
        "duration_sec": 45,
        "cover_text": "六点的图书馆",
        "caption": "期末周生存指南",
        "hashtags": ["期末周", "校园vlog"],
        "bgm": "轻快电子",
        "shot_list": [
          {
            "seq": 1,
            "scene": "图书馆门口",
            "shot_size": "全景",
            "visual": "天没亮，队伍已排到台阶下",
            "line": "期末周的图书馆，六点就满了",
            "on_screen_text": "6:00 AM",
            "props": "书包、保温杯",
            "duration_sec": 4,
            "notes": "手持跟拍"
          }
        ],
        "notes": null,
        "created_at": "2026-12-01T02:10:00.000Z",
        "updated_at": "2026-12-02T03:10:00.000Z"
      }
    ],
    "schedules": [
      {
        "id": "sch_xxx",
        "script_id": "scr_xxx",
        "title": "图书馆外景拍摄",
        "shoot_date": "2026-12-05",
        "start_time": "06:30",
        "end_time": "08:00",
        "location": "校图书馆",
        "status": "计划中",
        "notes": null,
        "created_at": "2026-12-01T02:20:00.000Z",
        "updated_at": "2026-12-01T02:20:00.000Z"
      }
    ],
    "tasks": [
      {
        "id": "tsk_xxx",
        "title": "剪辑图书馆脚本",
        "due_date": "2026-12-08",
        "priority": "高",
        "status": "待办",
        "related_type": "script",
        "related_id": "scr_xxx",
        "notes": null,
        "completed_at": null,
        "created_at": "2026-12-01T02:30:00.000Z",
        "updated_at": "2026-12-01T02:30:00.000Z"
      }
    ],
    "publish_records": [
      {
        "id": "pub_xxx",
        "script_id": "scr_xxx",
        "title": "凌晨六点的图书馆",
        "status": "已发布",
        "publish_at": "2026-12-10T10:00:00.000Z",
        "video_url": "https://www.douyin.com/video/xxx",
        "cover_text": "六点的图书馆",
        "caption": "期末周生存指南",
        "hashtags": ["期末周", "校园vlog"],
        "review_good": "开头冲突感强",
        "review_improve": "结尾略仓促",
        "review_reusable": "第一视角跟拍",
        "created_at": "2026-12-09T02:00:00.000Z",
        "updated_at": "2026-12-10T10:05:00.000Z"
      }
    ],
    "metric_snapshots": [
      {
        "id": "snp_xxx",
        "publish_id": "pub_xxx",
        "checkpoint": "24h",
        "captured_at": "2026-12-11T10:00:00.000Z",
        "plays": 12000,
        "likes": 820,
        "comments": 65,
        "shares": 40,
        "favorites": 150,
        "followers_gained": 35,
        "completion_rate": 38.5,
        "notes": null,
        "created_at": "2026-12-11T10:01:00.000Z"
      }
    ],
    "app_meta": [
      { "key": "schema_version", "value": "1" },
      { "key": "last_auto_backup_date", "value": "2026-12-17" }
    ]
  }
}
```

- 表行只含表字段本身（数组字段以数组形式给出，不含接口计算字段如 `script_count`、`topic_title`、`overdue` 等）；每张表按 `id ASC` 排序（`app_meta` 按 `key ASC`）。
- `GET /api/export`：生成并写入 `data/exports/workbench-export-YYYYMMDD-HHmmss.json`，同时直接返回该 JSON 文件内容（**不使用 `{data}` 包装**），响应头：
  - `Content-Type: application/json; charset=utf-8`
  - `Content-Disposition: attachment; filename="workbench-export-YYYYMMDD-HHmmss.json"`
- `POST /api/export`：仅生成文件并返回元信息（HTTP `201`）：
  ```json
  {
    "data": {
      "file_name": "workbench-export-20261217-041000.json",
      "relative_path": "data/exports/workbench-export-20261217-041000.json",
      "created_at": "2026-12-17T04:10:00.000Z",
      "schema_version": 1,
      "counts": {
        "topics": 10,
        "scripts": 36,
        "schedules": 5,
        "tasks": 6,
        "publish_records": 4,
        "metric_snapshots": 9,
        "app_meta": 2
      }
    }
  }
  ```

### 7.4 导入 `POST /api/import`

- 请求体：与导出的 JSON **完全同构**（`schema_version` + `exported_at` + `tables` 全表；`exported_at` 可为任意字符串或省略）。
- 语义：**全量替换**（清空当前全部业务表后写入导入数据，导入文件的 ID 原样保留）。
- 处理顺序（严格）：
  1. 解析 JSON；校验顶层为对象且 `schema_version === 1`。不符立即返回 `400 SCHEMA_VERSION_MISMATCH`（**不修改数据、不产生备份**）：
     ```json
     {
       "error": {
         "code": "SCHEMA_VERSION_MISMATCH",
         "message": "schema_version 不匹配：当前仅支持 1，收到 2",
         "details": { "expected": 1, "received": 2 }
       }
     }
     ```
  2. **自动备份**当前数据库到 `data/backups/`（`VACUUM INTO`，并执行保留 14 份清理）。
  3. **校验导入数据**（不写库）。校验项：
     - `tables` 为对象，必须包含 6 张业务表数组：`topics`、`scripts`、`schedules`、`tasks`、`publish_records`、`metric_snapshots`；`app_meta` 可省略（默认 `[]`），若提供必须为 `{ key, value }` 对象数组。
     - 每一行使用与 API 相同的字段规则（含枚举、日期/时间/时间戳格式、数值范围、`shot_list` 结构、`tags`/`hashtags` 规则）；`created_at`、`updated_at`、`captured_at` 必填且为合法 ISO8601；`publish_records` 为 `已发布` 时 `publish_at` 必填；排期时间先后、待办 `related_type`/`related_id` 成对规则与 API 一致。
     - 各表内 `id` 非空且表内唯一；`metric_snapshots` 的 `(publish_id, checkpoint)` 唯一。
     - 引用完整性：`scripts.topic_id` 必须存在于导入的 `topics`；`schedules.script_id`（非空时）必须存在于导入的 `scripts`；`publish_records.script_id` 必须存在于导入的 `scripts`；`metric_snapshots.publish_id` 必须存在于导入的 `publish_records`。
     - 收集全部错误，若有则返回 HTTP `400 IMPORT_VALIDATION_FAILED`（数据库保持原样，备份文件保留）：
       ```json
       {
         "error": {
           "code": "IMPORT_VALIDATION_FAILED",
           "message": "导入数据校验失败，共 1 处错误，未修改任何数据",
           "details": [
             { "table": "scripts", "index": 0, "id": "scr_x", "field": "topic_id", "message": "引用的选题不存在" }
           ]
         }
       }
       ```
  4. 单个事务内：按子表→父表清空 `metric_snapshots`、`publish_records`、`schedules`、`tasks`、`scripts`、`topics`、`app_meta`，再按父表→子表写入导入数据；`app_meta` 写入导入项后确保 `schema_version = "1"`。任一步失败整事务回滚，返回 `400 IMPORT_ROLLBACK` 或 `500 INTERNAL_ERROR`，原数据不变。
- 成功响应 HTTP `200`：
  ```json
  {
    "data": {
      "imported": true,
      "schema_version": 1,
      "counts": {
        "topics": 10,
        "scripts": 36,
        "schedules": 5,
        "tasks": 6,
        "publish_records": 4,
        "metric_snapshots": 9,
        "app_meta": 2
      },
      "backup_file": {
        "file_name": "workbench-20261217-041200.db",
        "relative_path": "data/backups/workbench-20261217-041200.db",
        "size_bytes": 98304,
        "created_at": "2026-12-17T04:12:00.000Z"
      }
    }
  }
  ```

---

## 8. 关键业务规则汇总

| 规则 | 接口行为 |
| --- | --- |
| 内容类型只挂选题 | `scripts`、`publish_records` 表无 `content_type` 列；脚本/发布通过 `topic_id → topics.content_type` 关联；筛选与看板均跨表取选题内容类型 |
| 选题存在关联脚本不可删 | `DELETE /api/topics/:id` → `409 TOPIC_HAS_SCRIPTS` |
| 脚本存在关联发布记录不可删 | `DELETE /api/scripts/:id` → `409 SCRIPT_HAS_PUBLISHES`；关联排期 `script_id` 置空 |
| 删发布记录需二次确认并级联删快照 | `DELETE /api/publishes/:id?confirm=true`；未带确认 → `409 PUBLISH_DELETE_CONFIRM_REQUIRED`；确认后同事务删除快照 |
| 从选题建脚本带入标题/类型/标签 | `POST /api/topics/:id/scripts`（或 `POST /api/scripts`）：默认取选题标题；返回脚本含 `topic_content_type`、`topic_tags`；**仅当选题状态为 `灵感` 时**自动改为 `已立项` |
| 发布改已发布需 `publish_at` 并联动脚本 | 新建/更新后最终状态为 `已发布` 且无 `publish_at` → `400 PUBLISH_AT_REQUIRED`；满足时将关联脚本状态置为 `已发布` |
| 快照为累计值，同节点重复录入需覆盖确认 | 同 `publish_id + checkpoint` 再次 POST 默认 `409 SNAPSHOT_CHECKPOINT_EXISTS`；传 `overwrite: true` 整节点覆盖（HTTP 200，保留原 `id`/`created_at`） |
| 批量脚本导入先校验后事务 | 全部错误收集后一次性返回 `IMPORT_VALIDATION_FAILED`；通过后单事务写入；按 `topic_title` 匹配已有选题（不改动已有选题）否则新建（`已立项`）；`topics_matched` 仅统计命中导入前已存在选题的脚本条数，同批新建选题复用不计入 |
| 导出导入一致性 | 导出在单读事务内读取全表并写文件；导入先校验 `schema_version`，再自动备份，再全量校验，最后单事务全量替换 |
| 待办逾期实时推导 | 不落库；`overdue = status==='待办' && due_date && due_date < 今天`；列表 `status=逾期` 筛选 |
| 日期分组时区 | 看板与发布日期筛选按服务器本地时区对 `publish_at` 取日期；个人本机使用即用户本地时区 |

---

## 9. 快速联调示例（curl）

```bash
# 健康检查
curl http://127.0.0.1:8787/api/health

# 新建选题
curl -X POST http://127.0.0.1:8787/api/topics \
  -H 'Content-Type: application/json' \
  -d '{"title":"期末周图书馆vlog","content_type":"校园日常","tags":["校园"]}'

# 从选题建脚本（topic_id 换成上一步返回的 id）
curl -X POST http://127.0.0.1:8787/api/topics/top_xxx/scripts \
  -H 'Content-Type: application/json' -d '{"duration_sec":45}'

# 批量导入样例（36 条）
curl -X POST http://127.0.0.1:8787/api/scripts/import \
  -H 'Content-Type: application/json' \
  --data-binary @backend/samples/scripts-import-sample.json

# 导出（保存到文件并下载）
curl -OJ http://127.0.0.1:8787/api/export

# 从导出文件导入（会先自动备份）
curl -X POST http://127.0.0.1:8787/api/import \
  -H 'Content-Type: application/json' \
  --data-binary @workbench-export-YYYYMMDD-HHmmss.json

# 手动备份
curl -X POST http://127.0.0.1:8787/api/backup

# 看板（自定义区间与类型）
curl 'http://127.0.0.1:8787/api/dashboard?from=2026-11-18&to=2026-12-17&content_type=%E6%A0%A1%E5%9B%AD%E6%97%A5%E5%B8%B8'
```

# 前端接口对齐与实现假设

本文档记录前端（`frontend/`）对 [`docs/api-contract.md`](../docs/api-contract.md) 契约（`schema_version = 1`）的对齐方式、实现假设与已确认的限制。契约与后端实现为唯一事实来源；如本文档与契约不一致，以契约和后端实际行为为准。

## 1. 通用约定

- **基础路径**：所有接口统一为同源 `/api/...`，通过 `src/api/http.ts` 的 `apiRequest` / `apiDownload` 发出；开发模式下由 Vite 将 `/api` 代理到 `http://127.0.0.1:8787`，生产环境由后端同源托管 `frontend/dist`。
- **响应解包**：成功响应按 `{ "data": ... }` 包装解析（`unwrapEntity`）；列表响应读取 `data.items`（`unwrapList` 兼容 `items` 等键）。`GET /api/export` 与 `GET /api/backup/:file_name/download` 直接返回文件内容，不走 `{ data }` 包装，分别由 `apiDownload` 处理。
- **错误处理**：非 2xx 响应解析 `{ error: { code, message, details } }` 为 `ApiError`（保留 `status`、`code`、`details`、`baseMessage`）。当 `details` 为对象数组时，消息中拼接前 3 条 `path/field + message`；网络不可达统一提示本地后端服务未启动（`NETWORK_ERROR`）。4xx 不重试，网络错误与 5xx 最多重试 1 次。
- **枚举与字段**：内容类型（校园日常 / 情侣日常 / 其他）、优先级（高 / 中 / 低）、选题状态（灵感 / 已立项 / 制作中 / 已发布 / 搁置）、脚本状态（草稿 / 待拍 / 待剪 / 待发布 / 已发布 / 归档）、排期状态（计划中 / 已拍摄 / 已取消）、待办状态（待办 / 已完成）、发布状态（待发布 / 已发布）、快照节点（24h / 72h / 7天 / 自定义）、待办关联类型（topic / script / schedule / publish 或 null）均与契约 1.3 一致。
- **请求序列化**（`src/api/index.ts`）：标题类字段提交前 `trim()`；可选文本为空字符串时原样提交（后端按 `normalizeOptionalText` 视为 `null`）；`PATCH` 仅用于局部更新（如状态切换），表单编辑则提交完整可编辑字段集合。
- **ID 编码**：所有路径参数经 `encodeURIComponent` 拼接。

## 2. 接口覆盖清单

| 能力 | 前端调用 | 契约章节 |
| --- | --- | --- |
| 健康检查 | `GET /api/health`（多语言嵌套结构经 `normalizeHealth` 拍平为 `db.*` / `frontend.*` 字段） | 1.5 |
| 选题 CRUD | `GET/POST /api/topics`、`GET/PATCH/DELETE /api/topics/:id` | 3 |
| 选题转脚本 | `POST /api/topics/:id/scripts`（请求体 `{}`） | 3.6 |
| 脚本 CRUD | `GET/POST /api/scripts`、`GET/PATCH/DELETE /api/scripts/:id` | 4 |
| 脚本批量导入 | `POST /api/scripts/import` | 4.6 |
| 排期 CRUD | `GET/POST /api/schedules`、`PATCH/DELETE /api/schedules/:id` | 5.1 |
| 待办 CRUD | `GET/POST /api/tasks`、`PATCH/DELETE /api/tasks/:id` | 5.2 |
| 发布 CRUD | `GET/POST /api/publishes`、`GET/PATCH /api/publishes/:id`、`DELETE /api/publishes/:id?confirm=true` | 5.3 |
| 快照 | `GET/POST /api/publishes/:id/snapshots`、`PATCH/DELETE /api/publishes/:publishId/snapshots/:snapshotId` | 5.3.6–5.3.9 |
| 看板 | `GET /api/dashboard?from=&to=&content_type=` | 6 |
| 备份 | `GET /api/backup`、`POST /api/backup`、`GET /api/backup/:file_name/download` | 7.2 |
| 导出 / 导入 | `GET /api/export`、`POST /api/import` | 7.3 / 7.4 |

`GET /api/meta` 与 `POST /api/export`（仅落盘不下载）前端未使用，不实现对应入口。

## 3. 备份下载（最终路由，无降级假设）

按最新契约 7.2 实现，**不使用任何替代路由或降级探测**：

- 「下载 SQLite 备份」按钮（`SettingsPage.handleDownloadBackup`）：
  1. `POST /api/backup` 创建新备份，取得 `file_name`；
  2. 直接请求 `GET /api/backup/${encodeURIComponent(file_name)}/download`，由浏览器保存为 `.db` 附件（文件名优先取响应头 `Content-Disposition`，否则回退为 `file_name`）；
  3. 成功后刷新备份列表并提示下载文件名；创建或下载失败均直接展示服务端错误信息。
- 备份列表行内「下载」（`handleRowDownload`）：
  - 直接请求 `GET /api/backup/${encodeURIComponent(file_name)}/download`；
  - 若返回 `404 BACKUP_NOT_FOUND`：重新拉取备份列表并提示「备份文件不存在或已被清理：<file_name>」；
  - 若返回 `400 VALIDATION_ERROR`（如文件名不合法）或其他错误：按 `error.message`（含 `details` 摘要）提示。
- 设置页说明文案与 README 均按上述最终路由描述。

## 4. 看板 `/api/dashboard`

- 默认查询近 30 天：`from = 今天 - 29 天`、`to = 今天`（本地日期 `YYYY-MM-DD`），可选 `content_type`。
- 时间范围选项：7 天、30 天、90 天、全部（不传 `from`/`to`）、自定义（RangePicker）。内容类型支持全部（不传）与三种枚举值。
- 响应经 `normalizeDashboard` 标准化：`summary`、`trend`、`content_type_performance`（固定三种类型）、`top5`、`status_distribution`、`missing_snapshot` 等字段做缺省兜底；互动率统一按契约公式 `(likes + comments + favorites + shares) / plays` 展示（后端返回值为准），前端仅做格式化（百分比保留 2 位）。
- 趋势图：柱状为播放量，折线为互动率（%），`granularity` 为 `week` 时按周标签展示；当区间内所有桶均无数据（`publish_count` 及各指标均为 0 且 `interaction_rate` 为 `null`）时，不渲染全零图表，趋势卡片显示空态「当前区间暂无可展示的趋势数据」；Top5 与未录快照列表可点击跳转 `/publishes/:id` 或 `/publishes?nosnapshot=1`。
- 总览页使用同一接口（默认近 30 天、无内容类型筛选），queryKey 为 `['dashboard', 'overview']`，与数据分析页参数化 queryKey 隔离。

## 5. 列表筛选与前端派生

- 契约中列表接口的查询参数均为可选；前端统一不传查询参数一次性获取全量列表，再在客户端完成搜索、筛选、排序（如选题/脚本/发布筛选，看板中的待复盘、未来 7 天排期，待办逾期判断等），避免重复请求与状态不同步。
- 待办「逾期」为前端派生状态：`status === '待办' && due_date < 今天`，不修改后端枚举。
- 脚本 `duration_sec` 在表单编辑时按分镜 `duration_sec` 之和自动重算并提交；导入接口仍以文件中的 `duration_sec` 为准。

## 6. 脚本批量导入 `POST /api/scripts/import`

- 输入文件解析与校验（`src/utils/scriptImport.ts`）在本地先行完成：支持 `{ schema_version, scripts }` 或直接数组，校验项镜像契约 4.6（`schema_version` 为 1、`scripts` 长度 1–500、`topic_title`/`title` 必填且 ≤200、枚举、`duration_sec` 非负整数、`hashtags`/`topic_tags` ≤30 项且单项 ≤50 字符、`shot_list` ≤200 且 `seq` 唯一、可选文本 ≤10000 等），展示预览与全部问题列表；存在本地错误时不发请求。
- 本地校验仅用于前置提示，最终仍提交标准化后的 `{ schema_version: 1, scripts: [...] }` 给后端裁决。
- 服务端返回 `400 IMPORT_VALIDATION_FAILED` 时，逐条展示 `details` 中的 `index`（顶部错误为 `null`）、`path`、`message`；整批未写入，页面数据保持不变。
- `400 SCHEMA_VERSION_MISMATCH` 由错误消息直接提示。
- 成功响应统计口径（契约 4.6）：`topics_created` 为本批新建的去重选题数；`topics_matched` 仅统计命中「导入前已存在选题」的脚本条目数（按脚本条数计，每条脚本最多计 1 次），同批次复用本批新建选题不计入 `topics_matched`（全新空库导入 36 条样例为 `topics_created: 10, topics_matched: 0`）。前端成功弹窗文案与之一致：「新建选题 X 个，命中导入前已有选题 Y 次（按脚本条数计）」。

## 7. JSON 全量导入 / 导出

- 导出：`GET /api/export` 下载后端生成的 JSON 文件（文件名为响应头或 `workbench-export-<时间戳>.json`）。
- 导入前本地预检（`precheckImportFile`）：文件 ≤16MB、合法 JSON、顶层对象且 `schema_version === 1`、`tables` 为对象、包含 6 张必填业务表数组（`topics`、`scripts`、`schedules`、`tasks`、`publish_records`、`metric_snapshots`）、`app_meta` 若存在须为数组、各表行 `id` 非空且表内唯一；预检失败仅本地弹窗提示，不发请求。
- 预检通过后弹窗展示各表记录数与全量替换警告，要求勾选「我已知晓并确认覆盖当前全部数据」，再经 `modal.confirm` 二次确认后才调用 `POST /api/import`（请求体直接使用文件解析结果，保持与导出同构）。
- 服务端校验失败时错误明细通过表格展示 `table / index / id / field / message`；`SCHEMA_VERSION_MISMATCH` 的 `details.expected/received` 亦转换为表格行展示。成功后展示各表导入数量与自动备份路径并刷新全部查询缓存。

## 8. 发布记录与指标快照

- 发布新增/编辑：`status === '已发布'` 时要求 `publish_at` 非空（与契约一致）；`script_id` 必填并从已有脚本中选择。
- 删除发布：先 `modal.confirm` 二次确认，确认后调用 `DELETE /api/publishes/:id?confirm=true`；后端 `409 PUBLISH_DELETE_CONFIRM_REQUIRED` 已被前置确认避免。
- 快照新增：`POST /api/publishes/:id/snapshots`，请求体包含 `overwrite`（默认 `false`）；遇 `409 SNAPSHOT_CHECKPOINT_EXISTS` 时弹窗询问是否覆盖同节点快照，确认后以 `overwrite: true` 重试；数值字段提交前非负取整，`completion_rate` 允许为空（`null`）。
- 快照编辑：`PATCH` 仅提交表单中可编辑字段。
- 互动率等派生指标展示使用后端返回/契约公式，前端不重新定义统计口径。

## 9. 其他实现假设与边界

- **无鉴权、本地单用户**：不实现登录、权限与多用户逻辑；后端固定监听 `127.0.0.1:8787`，前端不提供可配置 API 地址的界面。
- **健康检查结构**：契约 1.5 的 `/api/health` 为嵌套结构（`db.ready`、`frontend.available` 等），前端 `normalizeHealth` 同时兼容扁平与嵌套字段，仅用于设置页状态展示。
- **备份列表**：`GET /api/backup` 返回 `{ items, total, retention }`，`retention` 缺失时界面回退显示 14（与契约保留策略一致）。
- **日期时间**：日期字段使用本地日期 `YYYY-MM-DD`，时间字段 `HH:mm`；`publish_at`、`captured_at` 等提交 ISO 8601 字符串；展示时本地化格式。
- **表单长度限制**：标题类输入限制 200 字符；其余可选文本字段（选题 `hook`/`notes`、脚本 `cover_text`/`caption`/`bgm`/`notes`、分镜各文本字段、排期 `location`/`notes`、待办 `notes`、发布 `video_url`/`cover_text`/`caption`/`review_good`/`review_improve`/`review_reusable`、快照 `notes`）统一限制 10000 字符，与契约 1.2、后端校验及批量导入上限一致。
- **标签与话题 `#` 前缀**：`tags`/`hashtags` 在读取归一化、表单回填、提交保存全链路保留原值（仅 `trim` 与过滤空串，保留拆分与去重逻辑），不再剥离 `#`，避免 UI 编辑保存静默改写导入或 API 写入的原值；展示带 `#` 的话题时仅在原值未以 `#` 开头时补一个 `#`，避免出现 `##`。
- **ECharts 体积**：全量引入 ECharts 与 Ant Design，生产包为单 chunk（约 2 MB，gzip 约 650 KB），构建时可能出现体积提示，不影响本地运行；无外部 CDN 依赖。
- **未启用功能**：不实现离线缓存、跨标签页实时同步、导入导出历史管理界面（导出文件仅由后端落盘到 `data/exports/`，界面只负责下载与展示导入自动备份路径）。

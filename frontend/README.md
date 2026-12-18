# 抖音创作工作台 · 前端

本地运行的单用户创作管理工作台前端。技术栈：React 18 + Vite 5 + TypeScript + React Router 6 + Ant Design 5 + TanStack Query 5 + ECharts 5 + dayjs。

- 所有请求统一走同源 `/api`（开发模式由 Vite 代理到 `http://127.0.0.1:8787`，生产构建由后端托管）。
- 无登录、无外部 CDN / 字体 / 图片，全部界面为中文，适配 1366×768 及以上桌面分辨率。
- 生产构建产物输出到 `frontend/dist`，由后端（`http://127.0.0.1:8787`）静态托管并支持 SPA 路由回退。

## 构建与运行

环境要求：Node.js 20 LTS 或更高版本、npm。

```bash
cd frontend
npm install          # 首次安装依赖（需要网络访问 npm 源）
npm run build        # tsc -b && vite build，产物输出到 frontend/dist
npm run typecheck    # 仅做 TypeScript 类型检查
npm run dev          # 本地开发，http://localhost:5173，/api 代理到 127.0.0.1:8787
npm run preview      # 预览构建产物（配合后端联调时请直接使用后端托管）
```

日常使用：在项目根目录执行 `./start.command`（macOS / Linux）或 `start.bat`（Windows）启动后端，然后访问 <http://127.0.0.1:8787>。修改前端代码后重新执行 `npm run build` 并重启后端即可生效。

## 页面与路由

| 路由 | 页面 | 主要内容 |
| --- | --- | --- |
| `/` | 总览 | 返回看板核心指标（播放、点赞、评论、收藏、分享、涨粉、互动率）、待拍脚本、内容流转入口、最近发布、今日/逾期待办（可直接勾选完成）、待复盘发布、未来 7 天排期与快捷新建 |
| `/topics` | 选题库 | 选题列表、关键字/内容类型/状态/优先级筛选、新建/编辑/删除、从选题创建脚本 |
| `/scripts` | 脚本库 | 脚本列表、状态/内容类型/关键词筛选、新建脚本、脚本 JSON 批量导入向导、从模板复制示例 |
| `/scripts/:id` | 脚本详情 | 元信息、分镜表（增删改、总时长自动汇总）、发布记录关联、去排期/去发布入口 |
| `/planner` | 拍摄排期与待办 | 月历视图（按日期展示排期）+ 排期列表/新建/编辑/状态流转/删除；待办列表、逾期高亮、关联对象、状态切换 |
| `/publishes` | 发布记录 | 发布列表、状态/内容类型/关键词筛选、未录快照提示（支持 `?nosnapshot=1`）、新建/编辑/删除（删除带二次确认）、进入详情 |
| `/publishes/:id` | 发布详情 | 发布信息、复盘字段、指标快照时间线（新增/编辑/删除、同节点覆盖确认）、互动率与相对播放变化展示 |
| `/analytics` | 数据分析 | 时间范围（7 天 / 30 天 / 90 天 / 全部 / 自定义）、内容类型筛选、KPI、播放与互动率趋势图（日/周粒度）、内容类型表现图与表格、Top5 榜单（可跳转发布详情）、状态分布、未录快照提示 |
| `/settings` | 设置与数据 | 后端健康状态、本地数据统计、SQLite 备份列表/立即备份/下载备份、导出 JSON、导入 JSON（本地预检 + 二次确认 + 服务端校验错误明细） |
| `*` | 404 | 未匹配路由提示并可返回总览 |

## 关键交互约定

- **统一请求封装**：`src/api/http.ts` 负责 `/api` 前缀、JSON 编解码、`{ data }` 解包、`{ error: { code, message, details } }` 错误解析与文件下载（含 `Content-Disposition` 文件名解析）。
- **服务端状态**：TanStack Query 管理缓存与失效；列表接口不带查询参数一次性拉取，筛选、搜索、排序均在前端完成（数据量为本地个人使用规模）。
- **脚本批量导入**：选择 JSON 文件后先本地校验并展示预览（选题数、分镜数、逐条问题），确认后 `POST /api/scripts/import`；若服务端返回 `400 IMPORT_VALIDATION_FAILED`，按 `details` 逐条展示 `index / path / message`，不写入任何数据。
- **JSON 全量导入**：选择导出格式的 JSON 文件后本地预检（`schema_version === 1`、6 张必填业务表、`id` 非空唯一等），弹窗展示各表数量并要求勾选二次确认，再经 `modal.confirm` 后调用 `POST /api/import`；服务端校验失败时以表格展示 `table / index / id / field / message`。
- **备份下载**：
  - 「下载 SQLite 备份」先 `POST /api/backup` 创建新备份，再请求最终下载路由 `GET /api/backup/:file_name/download`（`Content-Disposition` 返回 `.db` 附件名）。
  - 备份列表每行「下载」直接请求 `GET /api/backup/:file_name/download`。
  - 无任何降级/回退路由：非法文件名按服务端 `400 VALIDATION_ERROR` 展示错误信息；文件不存在返回 `404 BACKUP_NOT_FOUND` 时刷新备份列表并提示「备份文件不存在或已被清理」。
- **发布删除**：`DELETE /api/publishes/:id?confirm=true`，前端先弹窗二次确认后再携带确认参数。
- **同节点快照**：新增快照遇到 `409 SNAPSHOT_CHECKPOINT_EXISTS` 时提示用户确认覆盖，并以 `overwrite: true` 重新提交。

更详细的接口对齐说明与实现假设见 [`API_ASSUMPTIONS.md`](./API_ASSUMPTIONS.md)。

## 目录结构

```text
frontend/
├── index.html
├── package.json
├── vite.config.ts
├── tsconfig*.json
├── README.md
├── API_ASSUMPTIONS.md
├── dist/                       # 生产构建产物（由 npm run build 生成，后端托管此目录）
└── src/
    ├── main.tsx                # 应用入口：ConfigProvider(zhCN) + QueryClientProvider + RouterProvider
    ├── router.tsx              # 路由表（含 404）
    ├── theme.ts                # Ant Design 主题配置
    ├── constants.ts            # 枚举与展示元数据
    ├── types.ts                # 与 docs/api-contract.md 对齐的数据模型
    ├── styles.css              # 全局与页面样式（响应式）
    ├── api/
    │   ├── http.ts             # fetch 封装、错误结构、下载
    │   ├── normalize.ts        # 响应数据标准化（兼容字段缺省）
    │   ├── index.ts            # 所有接口方法与入参序列化
    │   └── hooks.ts            # TanStack Query hooks 与 queryKey
    ├── utils/
    │   ├── format.ts           # 日期/数字/百分比/文件下载等工具
    │   └── scriptImport.ts     # 脚本批量导入本地校验与示例模板
    ├── components/
    │   ├── AppLayout.tsx       # 侧边导航 + 顶栏外壳
    │   ├── DataState.tsx       # 加载/错误/空态统一展示
    │   ├── EChart.tsx          # ECharts React 封装（自适应尺寸、点击事件）
    │   ├── PageHeader.tsx
    │   ├── Tags.tsx
    │   ├── TopicFormModal.tsx
    │   ├── ScriptCreateModal.tsx
    │   ├── ScriptImportWizard.tsx
    │   ├── ScheduleFormModal.tsx
    │   ├── TaskFormModal.tsx
    │   ├── PublishFormModal.tsx
    │   └── SnapshotFormModal.tsx
    └── pages/
        ├── OverviewPage.tsx
        ├── TopicsPage.tsx
        ├── ScriptsPage.tsx
        ├── ScriptDetailPage.tsx
        ├── PlannerPage.tsx
        ├── PublishesPage.tsx
        ├── PublishDetailPage.tsx
        ├── AnalyticsPage.tsx
        ├── SettingsPage.tsx
        └── NotFoundPage.tsx
```

## 已知事项

- 构建时 Vite 可能提示单个 JS chunk 超过默认体积警告线（已内联 Ant Design 与 ECharts），不影响本地运行。
- 前端不主动轮询健康状态；设置页提供刷新按钮。多标签页同时编辑时以各页面重新拉取的数据为准。

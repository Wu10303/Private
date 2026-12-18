# 抖音创作工作台

本地运行的抖音创作管理工作台：后端提供 REST API + SQLite 持久化，并负责托管前端构建产物；全部数据保存在本机，无需登录或联网。

- 后端地址：`http://127.0.0.1:8787`
- 接口契约：[`docs/api-contract.md`](docs/api-contract.md)
- 前端源码：`frontend/`（前端构建产物输出到 `frontend/dist`，由后端静态托管）
- 后端源码：`backend/`（Node.js + TypeScript + Fastify + SQLite）

## 环境要求

- **Node.js 20 或更高版本**（推荐 **Node.js 22.5+ x64**，如 Node 24 LTS x64）
- npm（随 Node.js 安装）
- Windows / macOS / Linux 均可运行

**SQLite 驱动与 Node.js 版本：**

- **Node.js 22.5 及以上（推荐）**：自动使用 Node.js 内置 `node:sqlite`，**无需编译原生模块，也无需安装 Visual Studio C++ 构建工具**。Node 22.13+/24.x 可直接使用；若较早的 22.5–22.12 版本因实验开关导致 `node:sqlite` 无法直接加载，启动脚本会自动回退安装 `better-sqlite3`（npmmirror 提供对应 ABI 127 预编译包）。
- **Node.js 20–22.4**：自动回退可选依赖 `better-sqlite3`。Windows x64 下 Node 22.0–22.4（ABI 127）可从 npmmirror 获取预编译包；Node 20/23 没有官方 Windows 预编译包（`better-sqlite3@12.11.1` 仅提供 Node 22/24/25/26 的 win32-x64 预编译），需要安装 Visual Studio Build Tools（C++ 生成工具）或升级到 Node.js 22.5+。
- 默认 `auto` 按上述规则自动选择驱动，也可通过环境变量 `WORKBENCH_DB_DRIVER=node:sqlite` 或 `WORKBENCH_DB_DRIVER=better-sqlite3` 强制指定。两种驱动读写同一份 SQLite 数据库文件，可随时切换，**无需迁移数据**。

> 首次安装依赖需要网络访问 npmmirror（`https://registry.npmmirror.com`）；安装完成后，工作台本身完全离线可用。

## 快速启动

### 方式一：一键脚本（推荐）

- **Windows**：双击根目录的 `start.bat`（或在终端运行 `start.bat`）
- **macOS / Linux**：在根目录运行 `./start.command`

脚本（`start.bat` 与 `start.command` 行为一致）会自动完成：

1. 检查 `node` / `npm` 与 Node.js 版本（低于 20 会中文报错退出），并按版本选择内置 `node:sqlite` 或 `better-sqlite3`；
2. 实际校验关键依赖是否可加载（fastify、@fastify/static、nanoid、zod；需要构建时还包括 typescript；原生模式还包括 better-sqlite3），**不只是看 `node_modules` 目录是否存在**：
   - 已有完整可用的 `node_modules` 会直接复用，不重复安装；
   - 依赖缺失或不完整时，先清理残留的 `backend/node_modules`（最多 3 次、每次等待 2 秒，仍被占用则报错并给出中文处理步骤），再通过 npmmirror 安装；
   - **Node.js 22.5+**：执行 `npm install --omit=optional --include=dev --registry=https://registry.npmmirror.com --no-audit --no-fund`，跳过可选的 `better-sqlite3` 原生模块；
   - **旧版 Node（回退 better-sqlite3）**：设置 `npm_config_better_sqlite3_binary_host=https://cdn.npmmirror.com/binaries/better-sqlite3` 后执行 `npm install --include=dev --registry=https://registry.npmmirror.com --no-audit --no-fund`，从 npmmirror 下载预编译二进制；
   - 安装失败时保留并打印 npm 真实输出与退出码，清理不完整的 `node_modules` 后最多重试 3 次；若 npm 报错但核心依赖已完整可加载则继续启动；最终失败时打印最后退出码、中文处理指引，Windows 下 `pause` 保留窗口；
3. 若 `backend/dist/server.js` 已存在则跳过重复构建，否则执行 `npm run build`；
4. 启动服务 `npm start`；Windows 下服务异常退出会显示退出码并 `pause` 保留窗口。

### 方式二：手动启动

**Node.js 22.5+（推荐，无需原生编译）：**

```bash
cd backend
npm install --omit=optional --include=dev --registry=https://registry.npmmirror.com --no-audit --no-fund
npm run build
npm start
```

**Node.js 20–22.4 或需要显式使用 better-sqlite3（使用预编译镜像）：**

macOS / Linux：

```bash
cd backend
export npm_config_better_sqlite3_binary_host=https://cdn.npmmirror.com/binaries/better-sqlite3
npm install --include=dev --registry=https://registry.npmmirror.com --no-audit --no-fund
npm run build
npm start
```

Windows（cmd）：

```bat
cd /d D:\douyin-workbench\douyin-workbench\backend
set npm_config_better_sqlite3_binary_host=https://cdn.npmmirror.com/binaries/better-sqlite3
npm.cmd install --include=dev --registry=https://registry.npmmirror.com --no-audit --no-fund
npm.cmd run build
npm.cmd start
```

Windows（PowerShell）：

```powershell
cd backend
$env:npm_config_better_sqlite3_binary_host = "https://cdn.npmmirror.com/binaries/better-sqlite3"
npm install --include=dev --registry=https://registry.npmmirror.com --no-audit --no-fund
npm run build
npm start
```

> 说明：`better-sqlite3` 已改为 `optionalDependencies`；Node 20/23 在 Windows 上缺少官方预编译包，若必须使用这两个版本，需要安装 Visual Studio Build Tools（C++ 工作负载）或改用 Node 22.5+。

启动成功后访问：<http://127.0.0.1:8787>

- 如果 `frontend/dist/index.html` 存在，根路径会直接打开工作台页面，并支持前端 SPA 路由回退。
- 如果前端尚未构建，后端仍会正常启动，根路径会显示中文说明页，所有 `/api/*` 接口可正常使用；完成前端构建（产物位于 `frontend/dist`）后**重启后端**即可生效。

### 数据库驱动切换（`WORKBENCH_DB_DRIVER`）

- `auto`（默认，不设置时）：Node ≥22.5 且内置 `node:sqlite` 可加载时优先使用 `node:sqlite`，否则回退 `better-sqlite3`；两者都不可用时给出含 Node.js 版本提示的中文错误。
- 强制指定：
  - macOS / Linux：`WORKBENCH_DB_DRIVER=node:sqlite npm start`、`WORKBENCH_DB_DRIVER=better-sqlite3 npm start`
  - Windows cmd：`set WORKBENCH_DB_DRIVER=node:sqlite && npm.cmd start`
  - Windows PowerShell：`$env:WORKBENCH_DB_DRIVER="node:sqlite"; npm start`
- 非法值会直接报中文错误并列出可选值。
- 适配层统一了两驱动行为：WAL、`foreign_keys=ON`、事务（含嵌套 SAVEPOINT）、`VACUUM INTO` 备份、PRAGMA、`run` 返回 `changes`/`lastInsertRowid`、行对象与值类型、约束错误码（`SQLITE_CONSTRAINT_UNIQUE` / `PRIMARYKEY` / `NOTNULL` / `CHECK` / `FOREIGNKEY` 等）；两种驱动共用同一数据库文件与备份格式，可随时切换，**无需数据迁移**。
- 使用 `node:sqlite` 时 Node.js 会输出 `ExperimentalWarning: SQLite is an experimental feature`，属于正常提示，不影响功能。

### 开发模式

```bash
cd backend
npm run dev
```

开发模式直接用 `tsx` 运行 TypeScript 源码，修改后端代码后重启即可。

## 种子数据

提供一个可重复执行的种子脚本，写入覆盖所有内容类型、状态、指标快照与未录快照发布的演示数据（固定 ID，重复运行不会产生重复记录）：

```bash
cd backend
npm run seed
```

- 默认写入 `backend/data/workbench.db`。
- 可用于快速体验完整功能；如需从空库开始，停止后端后删除 `backend/data/workbench.db`（以及同目录的 `-wal` / `-shm` 文件）再启动即可。
- 如需在临时数据库上试用种子脚本，可设置环境变量：`WORKBENCH_DB_PATH=/path/to/demo.db npm run seed`。

## 数据存储、备份与恢复

所有数据均保存在 `backend/data/` 下，**不需要外部数据库**：

| 路径（相对 `backend/`） | 说明 |
| --- | --- |
| `data/workbench.db` | 唯一事实来源（SQLite，WAL 模式，`foreign_keys=ON`） |
| `data/backups/workbench-YYYYMMDD-HHmmss.db` | 自动/手动备份（SQLite `VACUUM INTO`） |
| `data/exports/workbench-export-YYYYMMDD-HHmmss.json` | 导出的全表 JSON（含 `schema_version`） |

- **自动备份**：
  1. 每天首次启动后端时自动创建一份（按服务器本地日期判断，同一天重启不重复）；
  2. 每次导入数据（`POST /api/import`）正式写入前自动创建一份。
- **保留策略**：仅保留最近 14 份 `workbench-*.db`，超出自动删除最旧文件；手动备份同样触发清理。
- **手动备份与下载**：
  - `POST /api/backup` 立即创建备份；
  - `GET /api/backup` 列出备份；
  - `GET /api/backup/:file_name/download` 下载指定的 `.db` 备份文件（设置页「下载 SQLite 备份」使用；文件名严格校验，仅允许 `data/backups/` 内符合 `workbench-YYYYMMDD-HHmmss.db` 的文件）。
- **从备份恢复**：先停止后端，将 `data/workbench.db` 替换为备份的 `.db` 文件，并删除旧的 `workbench.db-wal`、`workbench.db-shm` 文件，然后重新启动后端。

### 导出与导入

- `GET /api/export`：生成并下载包含全表的 JSON 文件（同时落盘到 `data/exports/`）。
- `POST /api/export`：仅生成 JSON 文件并返回文件元信息。
- `POST /api/import`：上传与导出格式一致的 JSON 进行**全量替换**导入；会先校验 `schema_version`（当前仅支持 `1`）与全部表数据，校验通过后在单个事务内写入；校验或写入失败不会部分修改数据。

## 脚本批量导入

- 接口：`POST /api/scripts/import`
- 请求体：`{ "schema_version": 1, "scripts": [ ... ] }`，单次最多 500 条。
- 按 `topic_title` 精确匹配已有选题；不存在时自动创建（状态 `已立项`，内容类型默认 `其他`，优先级默认 `中`）。已有同名选题不会被改写。
- 任意一条校验失败整批不写入并返回逐条错误；写入过程异常自动回滚。
- 示例文件：[`backend/samples/scripts-import-sample.json`](backend/samples/scripts-import-sample.json)（36 条脚本、10 个选题、108 个分镜、总时长 2130 秒，覆盖三种内容类型与多种脚本状态）。
- 导入结果统计：`topics_created` 为本批新建的去重选题数；`topics_matched` 仅统计命中导入前已存在选题的脚本条数，同批新建选题的后续复用不计入。

## 测试与校验

```bash
cd backend
npm run build   # TypeScript 编译检查
npm test        # 全量自动化测试（12 个 API 测试 + 5 个数据库适配测试）
```

按驱动分别跑全量测试（`better-sqlite3` 未安装时，自动模式会使用 `node:sqlite`；强制 `better-sqlite3` 需先安装该可选依赖）：

```bash
cd backend
WORKBENCH_DB_DRIVER=node:sqlite npm test
WORKBENCH_DB_DRIVER=better-sqlite3 npm test
```

Windows cmd / PowerShell：

```bat
set WORKBENCH_DB_DRIVER=node:sqlite && npm.cmd test
set WORKBENCH_DB_DRIVER=better-sqlite3 && npm.cmd test
```

```powershell
$env:WORKBENCH_DB_DRIVER="node:sqlite"; npm test
$env:WORKBENCH_DB_DRIVER="better-sqlite3"; npm test
```

自动化测试使用独立的临时数据目录（`backend/.tmp-tests/`，测试结束自动清理），不会改动 `backend/data/workbench.db`。覆盖范围包括：

- API 自动化测试（`tests/api.test.ts`）：健康检查 / 元信息 / 统一错误结构与静态托管（前端产物存在与缺失两种场景）；选题、脚本、排期、待办、发布记录与指标快照 CRUD、搜索筛选、排序与业务规则；脚本批量导入（36 条样例成功、同名选题匹配、批内新建选题复用不计入 `topics_matched`、失败整批回滚）；发布记录状态与脚本状态联动、同节点快照覆盖确认、发布删除二次确认与级联删除；看板汇总、最新快照、日/周趋势、内容类型表现、Top5、状态分布与未录快照；备份创建/列表/保留 14 份、每日自动备份幂等、SQLite 备份下载（正常、非法文件名、路径穿越、不存在、符号链接）；导出/导入往返恢复、`schema_version` 版本校验、导入校验失败自动备份与数据不变
- 数据库适配测试（`tests/database.test.ts`）：PRAGMA、查询、类型、JSON/聚合函数、`run` 返回 `changes`/`lastInsertRowid`、行对象为普通对象；事务提交、回滚、嵌套 SAVEPOINT、WAL 与外键；约束错误码映射与错误消息（UNIQUE/NOTNULL/CHECK/FOREIGNKEY/PRIMARYKEY）；`VACUUM INTO` 备份（含带引号路径与 `integrity_check`）；非法 `WORKBENCH_DB_DRIVER` 与自动驱动选择

## 目录结构

```text
douyin-workbench/
├── docs/
│   └── api-contract.md          # 前后端 API 契约（唯一接口依据）
├── frontend/                    # 前端源码与构建产物 frontend/dist（由前端构建生成）
├── backend/
│   ├── src/
│   │   ├── app.ts               # Fastify 应用组装、静态托管、统一错误处理
│   │   ├── server.ts            # 监听 127.0.0.1:8787、优雅退出
│   │   ├── config.ts            # 路径与默认配置
│   │   ├── constants.ts         # 枚举与默认值
│   │   ├── db/                  # SQLite 建表、查询、行映射；driver.ts 为双驱动适配层
│   │   ├── lib/                 # 错误、时间、校验、HTTP 工具
│   │   ├── routes/              # 各资源 REST 路由
│   │   ├── services/            # 备份、导入导出、看板、脚本批量导入
│   │   └── scripts/seed.ts      # 幂等种子脚本
│   ├── tests/
│   │   ├── api.test.ts          # API 自动化测试（12 项）
│   │   └── database.test.ts     # 数据库适配层测试（5 项）
│   ├── samples/
│   │   └── scripts-import-sample.json  # 36 条脚本批量导入样例
│   ├── data/                    # 运行时数据（SQLite、备份、导出）
│   └── dist/                    # 后端编译产物（npm run build 生成）
├── start.bat                    # Windows 一键启动
├── start.command                # macOS / Linux 一键启动
└── README.md
```

## 常见问题

- **页面显示「后端已启动 / 未找到前端构建产物」**：说明后端运行正常，但 `frontend/dist/index.html` 尚不存在。请构建前端使其产物输出到 `frontend/dist`，然后重启后端。
- **端口 8787 被占用**：关闭占用该端口的进程后重新启动；后端固定监听 `127.0.0.1:8787`，仅本机可访问。
- **首次 `npm install` 失败 / `better-sqlite3` 下载超时或缺少 VS C++ 构建工具**：推荐安装 Node.js 22.5+（如 Node 24 LTS x64），一键脚本会用 npmmirror 并加 `--omit=optional` 跳过 `better-sqlite3`，直接使用内置 `node:sqlite`；手动安装也请使用上文带 `--omit=optional --registry=https://registry.npmmirror.com` 的命令。若停留在 Node 20/23，Windows 没有 `better-sqlite3` 官方预编译包，需要 Visual Studio Build Tools 或升级 Node。
- **出现 `npm cleanup EPERM` / `EBUSY`**：多为旧的 `node.exe` 进程、终端窗口、杀毒软件或编辑器仍占用 `backend/node_modules`。关闭旧的工作台窗口与残留 `node.exe` 后重新运行启动脚本；脚本会自动尝试清理（最多 3 次、间隔 2 秒）并保留打印每次 npm 退出码与真实报错，清理仍失败时会给出中文处理步骤并暂停窗口。
- **看到 `ExperimentalWarning: SQLite is an experimental feature`**：使用 Node.js 内置 `node:sqlite` 时的正常提示，不影响功能；也可通过 `WORKBENCH_DB_DRIVER=better-sqlite3` 切换（需已安装该可选依赖）。
- **`backend/dist/server.js` 已存在时为何没有重新编译**：启动脚本在同名构建产物已存在时会跳过重复构建以加快启动；修改过后端源码后请在 `backend/` 手动执行 `npm run build`（或删除 `backend/dist` 后再运行启动脚本）。
- **数据在哪里 / 如何迁移**：直接复制整个 `backend/data/` 目录即可；跨机器迁移前建议先停止后端，确保 WAL 已合并，或使用导出 JSON / SQLite 备份文件。

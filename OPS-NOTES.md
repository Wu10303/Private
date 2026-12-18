# 抖音创作工作台交付运维说明（OPS-NOTES）

更新时间：2026-12-17（UTC）
项目路径：`/data/shared/douyin-workbench`
本次实测环境：Linux x86_64、Node.js `v22.23.2`、npm `10.9.8`、curl `7.81.0`、SQLite `3.37.2`

## 1. 启动方式

### 一键启动（README 推荐方式）

- Linux / macOS：在项目根目录执行 `./start.command`
- Windows：双击或在终端运行 `start.bat`
- 脚本流程（`start.bat` 与 `start.command` 行为一致，2026-12-17 更新）：
  1. 检查 `node` / `npm`（Windows 使用 `npm.cmd`，批处理为 UTF-8 无 BOM + CRLF，`chcp 65001`）及 Node 主版本 ≥ 20；
  2. 选择 SQLite 驱动：Node ≥ 22.5 且 `require('node:sqlite')` 可加载 → 内置 `node:sqlite`；否则回退 `better-sqlite3`（`WORKBENCH_DB_DRIVER` 可覆盖运行时选择）；
  3. 校验依赖：检查 fastify、@fastify/static、nanoid、zod 的 `package.json` 并用 `node --input-type=module` 实际 `import`；需要构建时检查 typescript；原生模式检查 `require('better-sqlite3')`。完整可用则直接复用；
  4. 依赖缺失/不完整：先清理 `backend/node_modules`（`rmdir /s /q` 或 `rm -rf`，最多 3 次、每次等待 2 秒，仍失败则输出退出码与中文处理步骤）；之后最多 3 次安装：
     - Node ≥ 22.5：`npm install --omit=optional --include=dev --registry=https://registry.npmmirror.com --no-audit --no-fund`（跳过可选 `better-sqlite3`）；
     - 旧版 Node：设置 `npm_config_better_sqlite3_binary_host=https://cdn.npmmirror.com/binaries/better-sqlite3` 后执行 `npm install --include=dev --registry=https://registry.npmmirror.com --no-audit --no-fund`；
     - 每次失败保留并打印 npm 原始输出与退出码；若核心依赖已完整可加载则继续；否则清理后重试。最终失败打印最后退出码和中文指引，Windows 下 `pause` 保留窗口并返回退出码 1；
  5. 若 `backend/dist/server.js` 已存在则跳过构建并提示，否则执行 `npm run build`（失败中文提示并暂停）；
  6. 检查 `../frontend/dist/index.html` 并提示 → `npm start` 启动服务；Windows 下服务异常退出会显示退出码并 `pause`。
- 启动后访问：<http://127.0.0.1:8787>

### 手动启动

Node.js 22.5+（推荐，跳过原生模块）：

```bash
cd /data/shared/douyin-workbench/backend
npm install --omit=optional --include=dev --registry=https://registry.npmmirror.com --no-audit --no-fund
npm run build
npm start
```

Node.js 20–22.4 或需显式安装 `better-sqlite3`（预编译镜像）：

```bash
cd /data/shared/douyin-workbench/backend
export npm_config_better_sqlite3_binary_host=https://cdn.npmmirror.com/binaries/better-sqlite3
npm install --include=dev --registry=https://registry.npmmirror.com --no-audit --no-fund
npm run build
npm start
```

- `npm start` 实际执行 `node dist/server.js`。
- `better-sqlite3` 已移至 `optionalDependencies`；`backend/package.json` 的 `test` 为 `node --import tsx --test tests/api.test.ts tests/database.test.ts`。
- 开发模式：`cd backend && npm run dev`（`tsx src/server.ts`）。
- 种子数据：`cd backend && npm run seed`。仅在运行种子脚本时支持 `WORKBENCH_DB_PATH=/path/to/temp.db npm run seed`。

### 隔离启动要求（重要）

服务端**不支持**通过环境变量修改监听端口或数据库路径：`backend/src/config.ts` 固定 `DEFAULT_HOST=127.0.0.1`、`DEFAULT_PORT=8787`、`DEFAULT_DB_PATH=<backend>/data/workbench.db`，`server.ts` 固定监听该地址。

因此，做验证或测试时不能直接对原项目运行默认启动命令（会打开并写入原库）。隔离做法：

1. 在独立任务目录复制 `backend/`（含 `node_modules/`，可离线直接构建）、`frontend/dist/`、`README.md`、`start.command`、`start.bat`；
2. 使用副本内的 `backend/data/workbench.db` 作为临时数据（或不放数据库让服务新建空库）；
3. 在副本根目录执行 `./start.command`；
4. 用进程 cwd 与 `/proc/<pid>/fd` 核实打开的是副本数据库，而非原项目路径。

## 2. 端口与数据位置

### 端口

- 固定监听：`127.0.0.1:8787`（仅本机回环可访问）。
- 监听配置：`backend/src/config.ts` 的 `DEFAULT_HOST` / `DEFAULT_PORT`；监听入口：`backend/src/server.ts`。
- 无命令行参数或环境变量可改端口/主机；同一时刻只能启动一个实例占用 8787。

### 数据位置（均相对 `backend/`）

| 路径 | 用途 |
| --- | --- |
| `data/workbench.db` | 唯一事实来源，SQLite；WAL 模式，`foreign_keys=ON`，`busy_timeout=5000` |
| `data/workbench.db-wal`、`data/workbench.db-shm` | SQLite 运行期 WAL/SHM 文件；服务运行期间不要删除或拷贝后单独恢复 |
| `data/backups/workbench-YYYYMMDD-HHmmss.db` | 自动/手动 SQLite 备份（`VACUUM INTO`），仅保留最近 14 份 `workbench-*.db` |
| `data/exports/workbench-export-YYYYMMDD-HHmmss.json` | 全表 JSON 导出（含 `schema_version`） |
| `dist/` | 后端编译产物；`start.command` / `start.bat` 在 `dist/server.js` 不存在时才执行 `npm run build`，已存在则跳过重复构建；修改后端源码后需手动执行 `npm run build` 或删除 `dist/` 再启动 |
| `../frontend/dist/index.html`、`../frontend/dist/assets/*` | 前端静态产物；存在时由后端托管，支持 SPA 路由回退 |

- 服务进程需要对 `backend/data/`（数据库、`-wal`、`-shm`、备份、导出）有写权限；需要执行构建时还要求项目目录可写以更新 `backend/dist/`。
- `/api/health` 返回的 `db.relative_path` 为相对 `backend/` 的路径（如 `data/workbench.db`），用于快速确认服务使用的是预期数据目录。

## 3. 备份与恢复步骤

### 创建备份

**在线手动备份（推荐，服务运行中可执行）**

```bash
curl -fsS -X POST http://127.0.0.1:8787/api/backup
curl -fsS http://127.0.0.1:8787/api/backup
```

- 返回的 `file_name` 形如 `workbench-YYYYMMDD-HHmmss.db`，保存在 `backend/data/backups/`。
- 下载备份（文件名必须符合 `workbench-YYYYMMDD-HHmmss.db` 且位于 `data/backups/`）：

```bash
curl -fL -o workbench-YYYYMMDD-HHmmss.db \
  "http://127.0.0.1:8787/api/backup/workbench-YYYYMMDD-HHmmss.db/download"
```

**自动备份时机**

- 每天首次启动后端时自动创建一份（按服务器本地日期判断，同日重启不重复）；
- 每次 `POST /api/import` 正式写入前自动创建一份；
- 手动备份与自动备份都会触发 14 份保留策略清理最旧备份。

**冷备份（迁移或升级前最稳妥）**

1. 优雅停止后端（前台 `Ctrl+C`，或对已核实的自身 node 进程发送 `SIGTERM`）；
2. 确认 8787 不再监听，且没有 `workbench.db-wal` 活跃写入；
3. 完整复制整个 `backend/data/` 目录（包含 `workbench.db` 与需要的 `backups/`）。

**导出 JSON（辅助迁移，不是 SQLite 文件备份替代品）**

```bash
curl -fL -o workbench-export.json http://127.0.0.1:8787/api/export
```

### 从 SQLite 备份恢复

1. 停止后端；确认端口已释放：`ss -ltnp '( sport = :8787 )'` 无输出。
2. 可选地保留当前现场以便回退，例如将现有 `backend/data/workbench.db` 另存到任务目录。
3. 校验待恢复备份的完整性：

```bash
cd /data/shared/douyin-workbench/backend
sqlite3 data/backups/workbench-YYYYMMDD-HHmmss.db "PRAGMA integrity_check;"
```

4. 用备份替换主库，并删除旧的 WAL/SHM 文件（**必须在服务停止时操作**）：

```bash
cp -p data/backups/workbench-YYYYMMDD-HHmmss.db data/workbench.db
rm -f data/workbench.db-wal data/workbench.db-shm
```

5. 重新启动（`./start.command` 或 `cd backend && npm start`），访问 `/api/health` 确认 `status=ok`、`db.ready=true`，再核对业务列表中的关键记录。
6. 备份来自不同 `schema_version` 时不能直接恢复；当前仅支持 `schema_version = 1`，版本不符时启动会报错。

### 本次备份功能实测

- `POST /api/backup` 返回 `201`，生成 `workbench-20261217-044600.db`（106496 字节）。
- 对备份文件执行 `PRAGMA integrity_check` 返回 `ok`，且备份中包含本次写入的标记选题与标记待办。
- `GET /api/backup/:file_name/download` 返回 `200` 与 `application/octet-stream`，下载文件与磁盘备份 SHA-256 一致。
- 同日重启后备份列表仍为 1 份，未重复创建自动备份。

## 4. 常见故障排查

### 端口 8787 被占用

1. 查看占用者：

```bash
ss -ltnp '( sport = :8787 )'
# 或：lsof -nP -iTCP:8787 -sTCP:LISTEN
```

2. **先核实归属，禁止按端口盲杀**：

```bash
ps -fp <PID>
readlink -f /proc/<PID>/cwd
ls -l /proc/<PID>/fd | grep -E 'workbench\.db|socket'
tr '\0' ' ' < /proc/<PID>/cmdline; echo
```

- 若 cwd/打开的数据库指向本项目或本项目的临时副本，且确认可以停止，则优雅停止：优先在前台 `Ctrl+C`，或 `kill -TERM <node_pid>`，等待端口释放（`ss` 无监听）。
- 若属于其他任务/无关进程，不要直接 kill；先联系负责人或改用独立环境。由于后端固定端口且无覆盖参数，不能在 8787 上并行启动第二个实例。
- 启动前可先确认：`ss -ltnp '( sport = :8787 )'`。

### Node.js 版本 / SQLite 驱动 / 原生依赖问题

- 要求 Node.js ≥ 20（`backend/package.json` 的 `engines.node` 为 `>=20`）；启动脚本检查主版本小于 20 会直接中文报错退出。检查版本：`node -v`、`npm -v`。
- 驱动适配层 `backend/src/db/driver.ts`（`database.ts` 通过 `openSqliteDatabase` 打开数据库）：
  - `auto`（默认）：Node ≥ 22.5 且内置 `node:sqlite` 可加载时使用 `node:sqlite`；否则回退 `better-sqlite3`；两者均失败时抛出含 Node 版本提示的中文错误。
  - `WORKBENCH_DB_DRIVER=node:sqlite` 或 `better-sqlite3` 可强制指定（兼容别名 `node-sqlite`/`builtin`/`node`、`native`/`better`；非法值中文报错并列出可选值）。
  - `node:sqlite` 适配统一了行对象（转普通对象）、`run` 返回数字 `changes`/`lastInsertRowid`、PRAGMA（`=` 赋值与 `{simple:true}`）、事务与嵌套 SAVEPOINT、错误码映射（`errcode` → `SQLITE_CONSTRAINT_UNIQUE`/`PRIMARYKEY`/`NOTNULL`/`CHECK`/`FOREIGNKEY` 等及基础码，保留原 message）、`VACUUM INTO`；`better-sqlite3` 委托原生实现。保留 WAL、`foreign_keys=ON`、`busy_timeout=5000`、DDL 与 `schema_version` 检查。两种驱动读写同一 SQLite 文件，可互换、无需数据迁移。
  - Node 22.5–22.12 若因实验开关导致 `require('node:sqlite')` 不可用，启动脚本探测后会回退 `better-sqlite3`（npmmirror 提供对应 ABI 127 预编译包）；Node 22.13+/24.x 可直接加载。
- 版本与预编译镜像实测（`better-sqlite3@12.11.1`，2026-12-17 UTC）：
  - 官方 win32-x64 预编译仅覆盖 Node 22(ABI127)、24(ABI137)、25(ABI141)、26(ABI147)；**没有 Node 20(ABI115)/23(ABI131)** 的 Windows 预编译。
  - 镜像地址 `https://cdn.npmmirror.com/binaries/better-sqlite3/v12.11.1/better-sqlite3-v12.11.1-node-v137-win32-x64.tar.gz` 实测 HTTP 200、`content-length` 1039428、SHA-256 `4ee5e653174d6ddd301605d351798cdae2613da06c4f37ecdce263021fcf1255`，与官方下载 `/data/shared/douyin-workbench-win-diag/better-sqlite3-v12.11.1-node-v137-win32-x64.tar.gz` 一致；tar 内含 `build/Release/better_sqlite3.node`。
  - 镜像目录 `https://registry.npmmirror.com/-/binary/better-sqlite3/v12.11.1/`（302 到 CDN）共 140 个文件，win32-x64 的 Node ABI 仅有 v127/v137/v141/v147，无 v115/v131。
  - `prebuild-install` 对 `better-sqlite3` 读取环境变量 `npm_config_better_sqlite3_binary_host`（已实测 npm lifecycle 进程能收到该变量）；设为 `https://cdn.npmmirror.com/binaries/better-sqlite3` 后自动请求 `/v12.11.1/better-sqlite3-v12.11.1-node-v{ABI}-win32-x64.tar.gz`。
  - 结论：Windows 推荐 Node.js ≥ 22.5（推荐 Node 24 LTS x64）使用内置 `node:sqlite`，零原生编译、无需 Visual Studio Build Tools；Node 22.0–22.4 x64 回退 `better-sqlite3` 可通过镜像 ABI127 预编译安装；Node 20/23 在 Windows 上无官方预编译，必须安装 VS Build Tools（C++ 工作负载）或升级 Node.js，不能宣称镜像可用。
- 若仍出现 `better-sqlite3` 的 `NODE_MODULE_VERSION` / `Could not locate the bindings file` 等原生绑定错误：启动脚本的实际加载探测会发现失败并自动清理 `node_modules` 后重装；也可在 `backend/` 手动删除 `node_modules` 后用当前 Node 重新安装或 `npm ci`。
- 出现 `npm cleanup EPERM` / `EBUSY`：通常是旧工作台窗口、残留 `node.exe`、杀毒软件或编辑器占用 `backend/node_modules`。启动脚本清理依赖时最多尝试 3 次、每次等待 2 秒并打印失败退出码；安装失败会保留 npm 原始输出与退出码后重试；最终失败输出中文指引并在 Windows 下 `pause`。若目录仍被占用，需先人工关闭占用进程。
- 使用内置 `node:sqlite` 时 stderr 输出 `ExperimentalWarning: SQLite is an experimental feature` 属正常提示，不影响功能。
- 首次安装依赖需要网络访问 `https://registry.npmmirror.com`；离线运行前需确保依赖已安装并构建完成。

### 目录权限 / 磁盘问题

- 出现 `SQLITE_CANTOPEN`、`EACCES`、`readonly database`、备份失败时：
  - 确认运行用户对 `backend/data/` 有读写权限（以及该目录所在文件系统可写、磁盘空间充足）；
  - `test -w backend/data && echo writable`、`stat backend/data`、`id` 检查属主；
  - 首次部署可先创建目录并授权：`mkdir -p backend/data/backups backend/data/exports`，再由运行用户修正属主/权限。
- 启动脚本仅在 `backend/dist/server.js` 不存在时执行 `npm run build`，此时需要 `backend/`、`backend/dist/` 可写；只读部署可预先手动构建（存在 `dist/server.js` 时脚本会跳过构建）。
- `frontend/dist/` 对服务只需可读。
- 不要在服务运行中删除/替换 `workbench.db`、`-wal`、`-shm`；恢复、迁移前必须先停服务。

### 页面提示「未找到前端构建产物」

- 现象：`/` 返回 200 中文说明页、`/api/*` 正常，说明后端运行正常但 `frontend/dist/index.html` 缺失。
- 处理：在 `frontend/` 按前端 README 构建产物到 `frontend/dist/`，然后重启后端；后端只在启动时检测前端产物是否存在。
- 若 `frontend/dist` 存在但静态资源 404，核对 `index.html` 引用的 `/assets/<name>.js|css` 与磁盘 `frontend/dist/assets/` 是否一致，并重启后端。

### 数据库锁定 / schema 不兼容 / 恢复后异常

- `database is locked`：确认没有多个后端实例或外部 SQLite 工具长时间占用同一数据库；服务停止后再做文件操作。
- 启动报 `不支持的数据库 schema_version`：当前代码仅支持 `1`，不要直接恢复更高版本备份。
- 恢复后建议确认：`/api/health` 的 `db.ready=true`、SQLite `PRAGMA integrity_check` 为 `ok`、关键业务数据存在。
- 应急导出：`GET /api/export` 生成全表 JSON（落盘 `data/exports/`）；`POST /api/import` 会先校验并自动备份再全量替换，导入前仍建议保留当前 SQLite 备份。

## 5. 本次检查结果（2026-12-17 UTC）

### 5.1 隔离方式与原库保护

- 服务端固定写入原项目 `backend/data/workbench.db`，不能仅靠临时数据环境变量隔离；本次**没有**在原项目直接启动服务或运行种子/导入命令。
- 实际隔离位置：`/data/shared/douyin-workbench-ops-check/project-copy`
  - 复制了原项目的 `backend/`（含 `node_modules/`）、`frontend/dist/`、`README.md`、`start.command`、`start.bat`；
  - 副本数据从原库只读复制一个初始快照 `workbench.db`（复制时 106496 字节，SHA-256 `cc6efbea686ececa28cb5979b076c8b0557d088a91cc9f7eef70d74e6ccf053e`，SQLite 完整性 `ok`，初始 5 选题、8 脚本、5 待办）；
  - 仅在副本内清理临时运行残留（副本的 `backups/`、`-wal`、`-shm`）后，按 README 在副本根目录执行 `./start.command`。
- 两次启动均核实进程 cwd 为 `/data/shared/douyin-workbench-ops-check/project-copy/backend`，`/proc/<pid>/fd` 打开的数据库与 WAL 文件均在副本 `backend/data/` 下，未指向原项目数据目录。
- **未修改任何业务代码或项目配置**；只在交付文档中新增本 `OPS-NOTES.md`，临时副本与证据全部位于 `/data/shared/douyin-workbench-ops-check/`。

> **原库并发变更观察（需交付负责人确认）**：本次隔离实例自身没有写入原库；但在检查期间（04:45:10–04:45:17 UTC），环境中另一个非本次检查启动的并发进程 `node launcher.mjs`（PID 13548，已退出）对原项目 `backend/data/` 产生了变更：新增 `backups/workbench-20261217-044510.db`，`workbench.db` 从 106496 字节（SHA-256 `cc6efbea…`）变为 245760 字节（SHA-256 `b5582f4f5b01f8941a8a78173df0b8485bd7dc33edacc70636b8fc24f7ca29e5`）。本次检查未回滚、覆盖或进一步写入原库；如该并发操作不是交付负责人预期，请在交付前核实来源并确认原库内容。

### 5.2 端口占用与处置

- 检查开始时 `127.0.0.1:8787` 被 `node` 进程 PID 12954 占用。
- 核实结果：其 cwd 为 `/tmp/dy-wb-retest/workbench-copy/backend`，打开的数据库为 `/tmp/dy-wb-retest/workbench-copy/backend/data/workbench.db`，日志为 `/tmp/dy-wb-retest/run/server-8787-restart.log`——确认是本项目此前测试遗留的临时副本进程，不是原项目服务，也不是无关进程。
- 处置：仅向该已确认归属的 PID 发送 `SIGTERM`，进程优雅退出，8787 释放；未影响其他进程。检查结束后，本次启动的最终临时实例也已优雅停止，端口恢复空闲。

### 5.3 关键 HTTP 与静态资源（首次启动，PID 13813）

| 检查项 | 结果 |
| --- | --- |
| `GET http://127.0.0.1:8787/api/health` | **200**，`application/json`；`status=ok`、`db.ready=true`、`journal_mode=wal`、`foreign_keys=true`、`frontend.available=true`、`schema_version=1` |
| `GET /` | **200**，`text/html; charset=utf-8`，458 字节（前端 SPA 入口 `index.html`） |
| `GET /assets/index-CxD0dQDP.js` | **200**，`application/javascript; charset=utf-8`，2050682 字节，SHA-256 `93d00aa2791af4898e3e5eea356852b3e9af525b0d18ed5ada1f9244a558d66c`，与副本前端产物一致 |
| `GET /assets/index-Bf_FDDHP.css` | **200**，`text/css; charset=utf-8`，14676 字节，SHA-256 `b20eef9d208f262f861db55251968b1cb79dbd534fee2d983c05359d65f96cfe`，与副本前端产物一致 |
| `GET /topics`（`Accept: text/html`） | **200**，SPA 回退返回与 `index.html` 一致的 458 字节 |
| `GET /api/meta` | **200**，`schema_version=1`，返回完整枚举 |

启动日志显示 `start.command` 完成 `tsc -p tsconfig.json` 构建后启动 `node dist/server.js`，监听 `http://127.0.0.1:8787`，无报错。

### 5.4 写入数据与重启持久化

1. 通过临时实例 API 写入：
   - `POST /api/topics` → **201**，选题 ID `top_yqkbxfpv0d9z`，标题 `交付前检查-持久化标记-20261217-044559`；
   - `POST /api/tasks` → **201**，待办 ID `tsk_0xfybrj93s8p`，标题 `交付前检查-待办-20261217-044559`；
   - `GET /api/topics?search=交付前检查-持久化标记-20261217-044559` → **200**，`total=1`。
2. 手动备份：`POST /api/backup` → **201**，`workbench-20261217-044600.db`（106496 字节）；备份 SQLite 完整性 `ok`，包含上述选题与待办；`GET /api/backup` 返回 1 份。
3. 优雅停止第一个临时实例（PID 13813，`SIGTERM`）：端口释放，WAL 合并完成，临时库离线检查 `PRAGMA integrity_check=ok`，选题 6 条、待办 6 条（标记数据均在），停止后无 `-wal`/`-shm` 遗留。
4. 用同一副本目录再次执行 `./start.command` 重启（新 PID 14003）：
   - `/api/health` → **200**，`status=ok`、`db.ready=true`、`frontend.available=true`；
   - `/`、JS、CSS 静态资源均再次 **200**（字节数同上）；
   - `GET /api/topics/top_yqkbxfpv0d9z` 与 `GET /api/tasks/tsk_0xfybrj93s8p` 均 **200**，标题、状态、标签、优先级与写入前一致；
   - 搜索接口仍返回 `total=1`；
   - `/api/backup` 仍为 1 份（同日重启未重复自动备份），备份下载 **200**，下载文件与备份文件 SHA-256 一致；
   - 重启后最终优雅停止，再次离线 `PRAGMA integrity_check=ok`，标记选题/待办各 1 条，端口 8787 释放。

**结论：数据在停止并按 README 重启同一临时实例后完整保留，持久化检查通过。**

### 5.5 启动脚本与 README 一致性核对

| 核对项 | README 描述 | 脚本/代码实际 | 结论 |
| --- | --- | --- | --- |
| 启动入口 | Windows `start.bat`；macOS/Linux `./start.command` | 根目录两脚本均存在；`start.command` 权限 755、`bash -n` 通过；`start.bat` 为 UTF-8 无 BOM + CRLF（224 行），带 `chcp 65001`；当前 Linux 环境未执行 bat | 静态一致；Windows 实机未执行 |
| Node 检查与驱动选择 | Node ≥20；Node ≥22.5 用内置 `node:sqlite`，旧版回退 `better-sqlite3` | 两脚本检查 `node` / `npm`，主版本 `<20` 中文报错退出；Node ≥22.5 探测 `require('node:sqlite')`，失败或旧版使用 `better-sqlite3`；`backend/src/db/driver.ts` 支持 `auto` 与 `WORKBENCH_DB_DRIVER` 强制指定 | 一致；Node v22.23.2 实测两种驱动均通过 |
| 依赖完整性检查 | 实际校验关键依赖是否可加载，完整则复用 | 两脚本校验 fastify / @fastify/static / nanoid / zod（需要构建时含 typescript；原生模式含 better-sqlite3）的 `package.json` 并实际 `import`/`require`；不完整时先清理 `node_modules` | 一致；fresh 副本验证通过 |
| 首次安装依赖 | npmmirror；Node ≥22.5 `--omit=optional --include=dev`；旧版设置 better-sqlite3 镜像并 `--include=dev` | 两脚本实现一致；`better-sqlite3` 位于 `optionalDependencies`；fresh 副本实测安装 78 个包、未安装 better-sqlite3 | 一致 |
| 失败重试与输出 | 保留 npm 真实输出与退出码；清理最多 3 次、安装最多 3 次；最终失败中文指引，Windows `pause` 保留窗口 | `start.bat` 调用 `npm.cmd` 不重定向输出，每次失败打印退出码；`rmdir` 清理最多 3 次、间隔 2 秒并打印退出码；安装最多 3 次；失败分支中文指引并 `pause` 返回 1；`start.command` 等价逻辑（`set -u`、逐项错误输出） | 一致；Windows 下安装失败/EPERM 分支仅静态核对，未实机触发 |
| 编译后端 | `backend/dist/server.js` 已存在则跳过构建，否则 `npm run build` | 两脚本均判断 `dist/server.js`；fresh 副本首次构建成功，二次启动打印跳过重复构建 | 一致；实测通过 |
| 前端产物缺失处理 | 缺失时页面显示中文说明，API 正常；构建后需重启后端 | 两脚本检查 `../frontend/dist/index.html` 并提示；`app.ts` 在启动时判断静态托管，缺失时 `/` 返回说明页 200 且 `/api/*` 正常 | 一致 |
| 监听地址/端口 | `http://127.0.0.1:8787`，仅本机 | `config.ts` 固定 `DEFAULT_HOST=127.0.0.1`、`DEFAULT_PORT=8787`，`server.ts` 使用该值 | 一致 |
| 手动/开发命令 | Node 22.5+ `npm install --omit=optional --include=dev --registry=...`、旧版镜像 env + `--include=dev`；`npm run build`/`npm start`/`npm run dev` | `backend/package.json` 脚本分别为 `tsc -p tsconfig.json`、`node dist/server.js`、`tsx src/server.ts`；手动安装命令与脚本一致 | 一致（开发模式未在本次运行实测） |
| 测试命令 | `npm test` 共 17 项（12 API + 5 数据库适配），支持按驱动环境变量运行 | `backend/package.json` 的 `test` 为 `node --import tsx --test tests/api.test.ts tests/database.test.ts`；两种驱动各 17/17 通过 | 一致 |
| 种子数据路径 | 默认写 `backend/data/workbench.db`；`WORKBENCH_DB_PATH` 仅用于临时试用种子脚本 | `seed.ts` 支持 `WORKBENCH_DB_PATH`；`server.ts`/`app.ts` 无该环境变量支持，固定使用默认数据目录 | 一致；但需注意服务端不支持该变量（隔离必须复制项目） |
| Windows 批处理兼容 | Windows 可双击运行 | `start.bat` 静态核对：UTF-8 无 BOM + CRLF、`chcp 65001`、`npm.cmd`、标签/退出码处理、所有失败分支 `pause`；当前 Linux 环境未执行 | 静态一致；Windows 实机未执行 |

**细节差异与注意点：**

- `start.command` 使用 `set -u`，两脚本都显式检查 `node` / `npm` 并对缺失依赖、清理失败、安装失败、构建失败输出中文错误；`start.command` 无 `pause`（终端自然保留输出），`start.bat` 所有失败分支 `pause` 保留窗口。
- `start.bat` 必须保持 UTF-8 无 BOM + CRLF，否则中文提示或批处理标签解析可能异常；用编辑器修改时请保持编码与换行格式。中文输出依赖 `chcp 65001`，Windows 实机尚未验证显示效果。
- 两个脚本不会自动执行前端构建（README 也未承诺自动构建前端），仅检测 `frontend/dist/index.html` 并提示。
- 同日自动备份幂等边界：若手工只复制了 `workbench.db` 到新环境，而其 `app_meta.last_auto_backup_date` 已是当天且未带当天备份文件，首次启动不会补建自动备份（本次隔离副本即出现该情况，初始 `/api/backup` 为空）；跨环境迁移请连同 `backups/` 一起复制，或启动后手动执行 `POST /api/backup`。
- Node 22.5–22.12 若内置 `node:sqlite` 因实验开关不可直接加载，脚本会回退 `better-sqlite3`（镜像有 ABI 127 预编译）；Node 20/23 在 Windows 无官方预编译，需要 VS Build Tools 或升级 Node，文档已明确说明，不承诺镜像可用。

### 5.6 风险与待办（更新）

1. **原库并发更新来源**：见 5.1 提示；本次修复前后复核原库 `backend/data/workbench.db` 仍为 245760 字节、mtime `2026-12-17 04:45:16.977553923 UTC`、SHA-256 `b5582f4f5b01f8941a8a78173df0b8485bd7dc33edacc70636b8fc24f7ca29e5`，备份 `workbench-20261217-044510.db` SHA-256 `da1837575cc8ae21ef4ee33aa40cb26558d87dc1c2b04956ff828a0c9ba14f7d` 均未变化；来源仍请交付负责人知悉。
2. **隔离前先停旧实例**：服务端口与数据路径均固定，运行另一副本前必须先确认并释放 8787，否则 `listen EADDRINUSE`；不要在未核实归属时杀进程。
3. **脚本依赖判定（已修复）**：两脚本现在实际加载校验关键依赖并检查原生绑定，损坏/不匹配时会清理 `node_modules` 后重装；仅当目录被其他进程占用导致清理失败时需人工关闭窗口/`node.exe` 后重试（脚本会给出中文步骤并暂停）。
4. **备份恢复必须停服务**：恢复时只替换 `workbench.db` 并清理旧 `-wal`/`-shm`，服务运行期间直接替换会导致数据库损坏或旧数据回放。
5. **Windows 批处理未在 Linux 环境实机执行**：仅完成静态语法/编码/流程核对与等价 shell 脚本实跑；若交付目标含 Windows，建议在 Windows 机器再跑一次 `start.bat` 冒烟（含缺失依赖安装、已有依赖复用、EPERM 锁定提示路径）。
6. **Node 20/23 Windows 预编译缺失**：仅 Node 22/24/25/26 有官方 win32-x64 预编译；Node 20/23 需 VS Build Tools 或升级 Node 22.5+，文档与脚本失败提示已说明。
7. **`node:sqlite` 实验性提示**：Node 输出 `ExperimentalWarning` 属正常现象，不影响功能；如遇兼容问题可安装 `better-sqlite3` 后用 `WORKBENCH_DB_DRIVER=better-sqlite3` 强制切换。

### 5.7 本次启动失败修复与验证（2026-12-17 UTC，Coding Helper）

**用户环境与根因**

- 用户 Windows（`D:\douyin-workbench\douyin-workbench`，Node v24.14.0 win32 x64）运行 `start.bat` 失败：`better-sqlite3` 原为必需依赖，prebuild-install 默认从 GitHub 下载预编译包超时，回退 node-gyp 时缺少 Visual Studio C++ 构建工具，随后出现 `npm cleanup EPERM`，导致依赖安装失败、无法启动。
- 修复思路：Node ≥22.5 默认使用内置 `node:sqlite`，将 `better-sqlite3` 改为 `optionalDependencies`，通过统一 DB 适配层兼容两种驱动；启动脚本改用 npmmirror 并在内置驱动模式下 `--omit=optional` 跳过原生模块，同时完善依赖完整性校验、清理重试、真实错误输出与中文指引。

**代码与脚本改动**

- 新增 `backend/src/db/driver.ts`：`openSqliteDatabase` 统一驱动选择（`auto`：Node ≥22.5 且 `node:sqlite` 可加载优先内置，否则回退 `better-sqlite3`；`WORKBENCH_DB_DRIVER` 支持 `node:sqlite` / `better-sqlite3` 及别名，非法值中文报错）；`NodeSqliteAdapter` 实现行对象归一、PRAGMA、事务/嵌套 SAVEPOINT、错误码映射、`run` 返回数字、`exec`/`close`；`BetterSqliteAdapter` 委托原生实现。
- 修改 `backend/src/db/database.ts`：移除静态 `better-sqlite3` 导入，`Db` 类型改为 `SqliteDatabase`，`openDatabase` 调 `openSqliteDatabase`，保留 WAL、`foreign_keys=ON`、`busy_timeout=5000`、DDL、`schema_version` 校验与失败关闭清理。
- 修改 `backend/package.json`、`backend/package-lock.json`：`better-sqlite3` 从 `dependencies` 移入 `optionalDependencies`；`test` 脚本纳入 `tests/database.test.ts`；其余依赖版本未变。
- 新增 `backend/tests/database.test.ts`（5 项）：驱动选择/非法环境变量/自动模式；PRAGMA/查询/类型/JSON/聚合/`run` 返回/行对象；事务提交/回滚/嵌套 SAVEPOINT/WAL/外键；约束错误码映射与消息；`VACUUM INTO`（含带引号路径与 `integrity_check`）。
- 重写 `start.bat` 与 `start.command`：版本与驱动选择、依赖真实加载校验、清理残留 `node_modules`（最多 3 次、间隔 2 秒、打印退出码）、npmmirror 安装（Node ≥22.5 `--omit=optional --include=dev`；旧版设置 `npm_config_better_sqlite3_binary_host=https://cdn.npmmirror.com/binaries/better-sqlite3` 并 `--include=dev`）、每次失败保留 npm 原始输出与退出码、最多 3 次重试、最终中文指引（Windows `pause`）、`dist/server.js` 存在则跳过构建、启动服务失败暂停；`start.bat` 使用 `npm.cmd`、`chcp 65001`、UTF-8 无 BOM + CRLF；`start.command` 为 LF 且可执行。
- 同步更新 `README.md`、`USER-GUIDE.md`、`OPS-NOTES.md`；未修改 `frontend/`、`docs/api-contract.md` 与接口契约。

**验证命令与结果（均在 Linux x86_64 / Node v22.23.2 / npm 10.9.8 实测）**

| 验证项 | 命令/方式 | 结果 |
| --- | --- | --- |
| 后端构建 | `cd backend && WORKBENCH_DB_DRIVER=node:sqlite npm run build`（修改前后各一次，最终产物已更新） | 通过（tsc 无错误） |
| `node:sqlite` 全量测试 | `WORKBENCH_DB_DRIVER=node:sqlite npm test` | 17/17 通过（12 API + 5 数据库适配） |
| `better-sqlite3` 全量测试 | `WORKBENCH_DB_DRIVER=better-sqlite3 npm test`（原生模块已安装） | 17/17 通过 |
| fresh 副本无 `node_modules`/`dist`/`data` 跑 `./start.command` | 复制 `backend` 源/配置/测试/样例、`frontend/dist`、`start.command` 到 `.tmp-verify-start` 后执行 | 识别 Node v22.23 内置 `node:sqlite`；npmmirror `--omit=optional --include=dev` 安装 78 个包（1s），`node_modules/better-sqlite3` 不存在；自动构建成功；启动 `node dist/server.js` PID 16734 监听 8787 |
| 启动冒烟 `/api/health` | `GET http://127.0.0.1:8787/api/health` | HTTP 200：`status=ok`、`db.ready=true`、`db.relative_path=data/workbench.db`、`journal_mode=wal`、`foreign_keys=true`、`frontend.available=true`；启动时自动创建当日备份 |
| 备份（`VACUUM INTO`） | `POST /api/backup` | HTTP 201，生成 98304 字节备份；`PRAGMA integrity_check=ok` |
| 脚本批量导入 | `POST /api/scripts/import` 使用 `backend/samples/scripts-import-sample.json` | HTTP 201：`imported=36`、`topics_created=10`、`topics_matched=0` |
| 导入后备份 | 再次 `POST /api/backup` | HTTP 201，生成 147456 字节备份；`integrity_check=ok`，备份内 `topics=10`、`scripts=36` |
| 优雅停止与端口释放 | 核对进程 cwd/fd 均指向临时副本后 `kill -TERM 16734` | 日志显示收到 SIGTERM 正在关闭；8787 释放；无临时进程遗留 |
| 已有依赖/dist 二次启动 | 临时副本再次执行 `./start.command` | 跳过依赖安装与构建（提示已有 `backend/dist`），直接启动成功（PID 16917），随后优雅停止并释放 8787 |
| 无 `better-sqlite3` 自动模式测试 | 临时副本 `cd backend && npm test`（不设 `WORKBENCH_DB_DRIVER`，`better-sqlite3` 未安装） | 自动选择 `node:sqlite`，17/17 通过 |
| 正式库副本只读核对 | 复制正式库到 `/tmp` 后用 `node:sqlite` `readOnly` 打开 | `integrity_check=ok`、`journal_mode=wal`、`topics=36`、`scripts=41`；副本已删除，正式库未直接打开写入 |
| 正式库与备份未被改动 | `sha256sum` / `stat`（验证前后） | `backend/data/workbench.db` 245760 字节、mtime `2026-12-17 04:45:16.977553923 UTC`、SHA-256 `b5582f4f5b01f8941a8a78173df0b8485bd7dc33edacc70636b8fc24f7ca29e5`；`backend/data/backups/workbench-20261217-044510.db` SHA-256 `da1837575cc8ae21ef4ee33aa40cb26558d87dc1c2b04956ff828a0c9ba14f7d`；正式 `data/` 无 `-wal`/`-shm` 遗留 |
| 脚本静态检查 | `bash -n start.command`；`file start.bat start.command`；Python 检查换行 | `start.command` 可执行、LF、语法通过；`start.bat` UTF-8 无 BOM、CRLF（224 行）、无孤立 LF |
| 临时文件清理 | 删除 `.tmp-verify-start`、`/tmp/dy-wb-*.log/json`、`.tmp-tests` 空目录 | 已清理；未改动其他任务文件（`test-artifacts/`、`test-report.md` 等保留） |

**最终状态与限制**

- 正式库与既有备份未改动；接口契约未改；`frontend/` 业务源码与 `frontend/dist` 未改。
- 未在真实 Windows 环境执行 `start.bat`（当前环境为 Linux）；bat 的批处理语法、编码、CRLF、`npm.cmd`、`pause`/退出码分支仅完成静态核对，`start.command` 等价流程已实跑通过。建议在 Windows 实机按「删除/保留旧 `node_modules`」两种情形各跑一次 `start.bat` 做最终冒烟。
- 用户本机最少操作：关闭旧工作台窗口与残留 `node.exe`；用新文件覆盖项目（或重新解压更新的 zip，保留 `backend/data/`）；确认 Node 为 v22.5+ x64（当前 v24.14.0 可直接用，推荐 Node 24 LTS x64）；双击 `start.bat`。旧的失败 `node_modules` 会被依赖探测识别为不完整，自动清理（最多 3 次）后用 npmmirror `--omit=optional` 重装；若提示目录被占用，按窗口提示关闭占用进程或手动删除 `backend/node_modules` 后重试即可。正式库与备份无需删除。

## 6. 本次证据位置

- 临时项目副本与临时数据：`/data/shared/douyin-workbench-ops-check/project-copy/`
- 请求/响应、静态资源、健康检查、备份下载与日志：`/data/shared/douyin-workbench-ops-check/evidence/`
  - 首次启动日志：`start-1.log`；重启日志：`start-2.log`
  - 健康检查：`health-first.json`、`health-restart.json`
  - 静态资源：`index-first.html`、`asset-first.js`、`asset-first.css`
  - 写入/重启数据：`topic-create.json`、`task-create.json`、`topic-after-restart.json`、`task-after-restart.json`、`topic-search-after-restart.json`
  - 备份证据：`backup-create.json`、`backups-after-restart.json`、`backup-downloaded.db`
  - 汇总：`post-restart-summary.json`、`temp-hashes-after-stop.txt`

检查结束后 8787 端口处于空闲状态；未遗留运行中的本次临时实例。

### 2026-12-17 启动失败修复（Coding Helper）

- 修复说明、代码改动与完整验证证据见 5.7；未修改原项目正式库与备份。
- 临时冒烟副本 `.tmp-verify-start`、临时日志 `/tmp/dy-wb-startcmd*.log`、`/tmp/dy-wb-*.json` 及只读核对用正式库副本已清理。
- 项目内改动文件：`backend/src/db/driver.ts`（新增）、`backend/src/db/database.ts`、`backend/package.json`、`backend/package-lock.json`、`backend/tests/database.test.ts`（新增）、`backend/dist/`（重新构建）、`start.bat`、`start.command`、`README.md`、`USER-GUIDE.md`、`OPS-NOTES.md`。

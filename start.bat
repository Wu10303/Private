@echo off
setlocal EnableExtensions DisableDelayedExpansion
chcp 65001 >nul
title 抖音创作工作台

set "NPM_REGISTRY=https://registry.npmmirror.com"
set "BS3_MIRROR=https://cdn.npmmirror.com/binaries/better-sqlite3"
set "MAX_INSTALL_ATTEMPTS=3"
set "MAX_CLEAN_ATTEMPTS=3"
set "INSTALL_ATTEMPT=0"
set "INSTALL_RC=unknown"
set "CLEAN_ATTEMPT=0"
set "CLEAN_RC=unknown"
set "BUILD_RC=unknown"
set "START_RC=unknown"

where node >nul 2>nul
if errorlevel 1 goto :no_node
where npm.cmd >nul 2>nul
if errorlevel 1 goto :no_npm

cd /d "%~dp0backend"
if errorlevel 1 goto :no_backend

set "NODE_MAJOR=0"
set "NODE_MINOR=0"
for /f "tokens=1,2 delims=." %%a in ('node -p "process.versions.node" 2^>nul') do (
  set "NODE_MAJOR=%%a"
  set "NODE_MINOR=%%b"
)

if %NODE_MAJOR% LSS 20 goto :old_node

set "USE_NODE_SQLITE=0"
if %NODE_MAJOR% GTR 22 set "USE_NODE_SQLITE=1"
if %NODE_MAJOR% EQU 22 if %NODE_MINOR% GEQ 5 set "USE_NODE_SQLITE=1"
if "%USE_NODE_SQLITE%"=="1" goto :probe_node_sqlite
goto :after_driver

:probe_node_sqlite
node -e "try{require('node:sqlite');process.exit(0)}catch(e){process.exit(1)}" >nul 2>nul
if errorlevel 1 goto :node_sqlite_unavailable
echo [提示] 当前 Node.js v%NODE_MAJOR%.%NODE_MINOR% 使用内置 node:sqlite（无需原生编译）。
goto :after_driver

:node_sqlite_unavailable
echo [提示] 当前 Node.js 无法启用内置 node:sqlite，将回退安装 better-sqlite3。
set "USE_NODE_SQLITE=0"

:after_driver
set "NEED_BUILD=1"
if exist "dist\server.js" set "NEED_BUILD=0"

call :deps_ok
if not errorlevel 1 goto :deps_ready

echo [提示] 检测到后端依赖缺失或不完整，将先清理残留目录再安装。
call :cleanup_deps
if errorlevel 1 goto :cleanup_failed

:install_loop
if %INSTALL_ATTEMPT% GEQ %MAX_INSTALL_ATTEMPTS% goto :install_failed
set /a INSTALL_ATTEMPT+=1
echo.
echo [提示] 正在使用 npmmirror 安装后端依赖（第 %INSTALL_ATTEMPT%/%MAX_INSTALL_ATTEMPTS% 次）...
if "%USE_NODE_SQLITE%"=="1" goto :install_with_node_sqlite
set "npm_config_better_sqlite3_binary_host=%BS3_MIRROR%"
echo [提示] 当前环境使用 better-sqlite3，预编译镜像：%BS3_MIRROR%
call npm.cmd install --include=dev --registry=%NPM_REGISTRY% --no-audit --no-fund
set "INSTALL_RC=%ERRORLEVEL%"
goto :install_finished

:install_with_node_sqlite
echo [提示] 安装纯 JS 依赖（--omit=optional，跳过 better-sqlite3 原生模块）。
call npm.cmd install --omit=optional --include=dev --registry=%NPM_REGISTRY% --no-audit --no-fund
set "INSTALL_RC=%ERRORLEVEL%"

:install_finished
if "%INSTALL_RC%"=="0" goto :verify_deps
echo [错误] 依赖安装失败（退出码 %INSTALL_RC%，第 %INSTALL_ATTEMPT%/%MAX_INSTALL_ATTEMPTS% 次）。
call :deps_ok
if not errorlevel 1 goto :deps_recovered
if %INSTALL_ATTEMPT% GEQ %MAX_INSTALL_ATTEMPTS% goto :install_failed
echo [提示] 依赖仍不完整，将清理 node_modules 后重试...
call :cleanup_deps
if errorlevel 1 goto :cleanup_failed
call :wait_retry
goto :install_loop

:verify_deps
call :deps_ok
if not errorlevel 1 goto :deps_ready
echo [错误] npm 命令已结束，但关键依赖仍不完整（第 %INSTALL_ATTEMPT%/%MAX_INSTALL_ATTEMPTS% 次）。
if %INSTALL_ATTEMPT% GEQ %MAX_INSTALL_ATTEMPTS% goto :install_failed
call :cleanup_deps
if errorlevel 1 goto :cleanup_failed
call :wait_retry
goto :install_loop

:deps_recovered
echo [提示] 检测到核心依赖已完整，继续启动。

:deps_ready
if "%NEED_BUILD%"=="0" goto :dist_ready
echo [提示] 正在构建后端...
call npm.cmd run build
set "BUILD_RC=%ERRORLEVEL%"
if not "%BUILD_RC%"=="0" goto :build_failed
if not exist "dist\server.js" goto :build_failed
echo [提示] 后端构建完成。
goto :after_build

:dist_ready
echo [提示] 检测到已有后端构建产物 backend\dist，跳过重复构建。

:after_build
if not exist "..\frontend\dist\index.html" echo [提示] 未检测到 frontend\dist\index.html，页面将显示中文说明；API 仍可正常使用。
echo [提示] 正在启动抖音创作工作台：http://127.0.0.1:8787
echo [提示] 按 Ctrl+C 可停止服务。
call npm.cmd start
set "START_RC=%ERRORLEVEL%"
if not "%START_RC%"=="0" goto :server_failed
exit /b 0

:deps_ok
if not exist "node_modules\fastify\package.json" exit /b 1
if not exist "node_modules\@fastify\static\package.json" exit /b 1
if not exist "node_modules\nanoid\package.json" exit /b 1
if not exist "node_modules\zod\package.json" exit /b 1
if "%NEED_BUILD%"=="1" if not exist "node_modules\typescript\package.json" exit /b 1
node --input-type=module -e "try{await import('fastify');await import('@fastify/static');await import('nanoid');await import('zod');process.exit(0)}catch(e){process.exit(1)}" >nul 2>nul
if errorlevel 1 exit /b 1
if "%USE_NODE_SQLITE%"=="1" exit /b 0
node -e "try{require('better-sqlite3');process.exit(0)}catch(e){process.exit(1)}" >nul 2>nul
if errorlevel 1 exit /b 1
exit /b 0

:cleanup_deps
if not exist "node_modules" exit /b 0
set /a CLEAN_ATTEMPT=0

:cleanup_loop
set /a CLEAN_ATTEMPT+=1
echo [提示] 正在清理不完整的依赖目录 node_modules（第 %CLEAN_ATTEMPT%/%MAX_CLEAN_ATTEMPTS% 次）...
rmdir /s /q "node_modules"
set "CLEAN_RC=%ERRORLEVEL%"
if not exist "node_modules" goto :cleanup_done
echo [错误] 清理 node_modules 失败（退出码 %CLEAN_RC%，目录仍存在，可能被进程占用）。
if %CLEAN_ATTEMPT% GEQ %MAX_CLEAN_ATTEMPTS% exit /b 1
call :wait_retry
goto :cleanup_loop

:cleanup_done
echo [提示] 已清理不完整的依赖目录。
exit /b 0

:wait_retry
timeout /t 2 /nobreak >nul 2>nul
if errorlevel 1 ping -n 3 127.0.0.1 >nul 2>nul
exit /b 0

:cleanup_failed
echo.
echo [错误] 无法清理 backend\node_modules，依赖目录仍被占用。
echo        为避免在不完整依赖上启动失败，已停止本次启动。
echo        请按以下步骤处理后重新双击 start.bat：
echo        1. 关闭之前启动的工作台窗口、命令提示符以及任务管理器中的 node.exe 进程；
echo        2. 关闭可能正在扫描或占用该目录的杀毒软件、编辑器或同步工具；
echo        3. 也可手动删除目录 "%~dp0backend\node_modules"，然后重试。
echo        推荐使用 Node.js 22.5 或更高版本（如 Node 24 LTS x64），无需安装 Visual Studio C++ 构建工具。
pause
exit /b 1

:install_failed
echo.
echo [错误] 后端依赖安装失败，已尝试 %MAX_INSTALL_ATTEMPTS% 次（最后退出码：%INSTALL_RC%）。
call :cleanup_deps
if errorlevel 1 goto :cleanup_failed
echo        请检查网络是否可以访问 %NPM_REGISTRY%，然后重新双击 start.bat。
echo        如提示 EPERM/EBUSY：请先关闭旧的工作台窗口和残留 node.exe 进程后重试。
if "%USE_NODE_SQLITE%"=="0" echo        当前使用 better-sqlite3：Node 22.x/24.x x64 有预编译镜像；Node 20/23 无官方 Windows 预编译，需要 Visual Studio Build Tools 或升级到 Node.js 22.5+。
echo        推荐安装 Node.js 22.5 或更高版本（如 Node 24 LTS x64），无需 Visual Studio C++ 构建工具。
pause
exit /b 1

:build_failed
echo.
echo [错误] 后端构建失败或未生成 dist\server.js（退出码：%BUILD_RC%）。
echo        请确认 backend\node_modules 完整，可尝试删除 backend\node_modules 后重新双击 start.bat。
echo        也可在 backend 目录手动执行：
echo        npm.cmd install --omit=optional --include=dev --registry=%NPM_REGISTRY%
echo        npm.cmd run build
pause
exit /b 1

:server_failed
echo.
echo [错误] 后端服务异常退出（退出码：%START_RC%）。
echo        如提示端口 8787 被占用，请关闭已启动的工作台实例或占用该端口的程序后重试。
echo        如提示数据库驱动加载失败，请检查 Node.js 版本或重新安装依赖。
pause
exit /b 1

:no_node
echo [错误] 未找到 Node.js，请先安装 Node.js 22.5+（推荐 Node 24 LTS x64），最低要求 Node.js 20：https://nodejs.org/
pause
exit /b 1

:no_npm
echo [错误] 未找到 npm.cmd，请重新安装完整的 Node.js（包含 npm）后重试。
pause
exit /b 1

:no_backend
echo [错误] 未找到 backend 目录，请确认 start.bat 位于项目根目录且未单独移动。
pause
exit /b 1

:old_node
echo [错误] 当前 Node.js 版本过低（%NODE_MAJOR%.%NODE_MINOR%），需要 Node.js 20 或更高版本。
echo        推荐安装 Node.js 22.5 或更高版本（如 Node 24 LTS x64），无需 Visual Studio C++ 构建工具。
node -v
pause
exit /b 1

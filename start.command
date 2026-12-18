#!/usr/bin/env bash
set -u

NPM_REGISTRY="https://registry.npmmirror.com"
BS3_MIRROR="https://cdn.npmmirror.com/binaries/better-sqlite3"
MAX_INSTALL_ATTEMPTS=3
MAX_CLEAN_ATTEMPTS=3

SCRIPT_DIR="$(cd "$(dirname "$0")" && pwd)"
cd "$SCRIPT_DIR/backend" || {
  echo "[错误] 未找到 backend 目录，请确认 start.command 位于项目根目录且未单独移动。"
  exit 1
}

if ! command -v node >/dev/null 2>&1; then
  echo "[错误] 未找到 Node.js，请先安装 Node.js 22.5+（推荐 Node 24 LTS），最低要求 Node.js 20：https://nodejs.org/"
  exit 1
fi
if ! command -v npm >/dev/null 2>&1; then
  echo "[错误] 未找到 npm，请重新安装完整的 Node.js（包含 npm）后重试。"
  exit 1
fi

NODE_VERSION="$(node -p "process.versions.node" 2>/dev/null || echo 0.0.0)"
NODE_MAJOR="${NODE_VERSION%%.*}"
NODE_REST="${NODE_VERSION#*.}"
NODE_MINOR="${NODE_REST%%.*}"
case "$NODE_MAJOR" in ''|*[!0-9]*) NODE_MAJOR=0 ;; esac
case "$NODE_MINOR" in ''|*[!0-9]*) NODE_MINOR=0 ;; esac

if [ "$NODE_MAJOR" -lt 20 ]; then
  echo "[错误] 当前 Node.js 版本过低（$NODE_VERSION），需要 Node.js 20 或更高版本。"
  echo "        推荐安装 Node.js 22.5 或更高版本（如 Node 24 LTS），无需本地编译原生模块。"
  node -v
  exit 1
fi

USE_NODE_SQLITE=0
if [ "$NODE_MAJOR" -gt 22 ] || { [ "$NODE_MAJOR" -eq 22 ] && [ "$NODE_MINOR" -ge 5 ]; }; then
  if node -e "try{require('node:sqlite');process.exit(0)}catch(e){process.exit(1)}" >/dev/null 2>&1; then
    USE_NODE_SQLITE=1
    echo "[提示] 当前 Node.js v$NODE_MAJOR.$NODE_MINOR 使用内置 node:sqlite（无需原生编译）。"
  else
    echo "[提示] 当前 Node.js 无法启用内置 node:sqlite，将回退安装 better-sqlite3。"
  fi
fi

NEED_BUILD=1
if [ -f dist/server.js ]; then
  NEED_BUILD=0
fi

deps_ok() {
  [ -f node_modules/fastify/package.json ] || return 1
  [ -f node_modules/@fastify/static/package.json ] || return 1
  [ -f node_modules/nanoid/package.json ] || return 1
  [ -f node_modules/zod/package.json ] || return 1
  if [ "$NEED_BUILD" = "1" ] && [ ! -f node_modules/typescript/package.json ]; then
    return 1
  fi
  node --input-type=module -e "try{await import('fastify');await import('@fastify/static');await import('nanoid');await import('zod');process.exit(0)}catch(e){process.exit(1)}" >/dev/null 2>&1 || return 1
  if [ "$USE_NODE_SQLITE" = "1" ]; then
    return 0
  fi
  node -e "try{require('better-sqlite3');process.exit(0)}catch(e){process.exit(1)}" >/dev/null 2>&1 || return 1
  return 0
}

wait_retry() {
  sleep 2
}

cleanup_failed() {
  echo ""
  echo "[错误] 无法清理 backend/node_modules，依赖目录仍被占用。"
  echo "        为避免在不完整依赖上启动失败，已停止本次启动。"
  echo "        请关闭之前启动的工作台窗口/终端及残留 node 进程，并检查目录占用后重试；"
  echo "        也可手动删除目录：$SCRIPT_DIR/backend/node_modules，然后重新运行 ./start.command。"
  echo "        推荐使用 Node.js 22.5 或更高版本（如 Node 24 LTS），无需本地编译原生模块。"
  exit 1
}

cleanup_deps() {
  if [ ! -e node_modules ]; then
    return 0
  fi
  local attempt=0 rc
  while [ "$attempt" -lt "$MAX_CLEAN_ATTEMPTS" ]; do
    attempt=$((attempt + 1))
    echo "[提示] 正在清理不完整的依赖目录 node_modules（第 $attempt/$MAX_CLEAN_ATTEMPTS 次）..."
    rm -rf -- node_modules
    rc=$?
    if [ ! -e node_modules ]; then
      echo "[提示] 已清理不完整的依赖目录。"
      return 0
    fi
    echo "[错误] 清理 node_modules 失败（退出码 $rc，目录仍存在，可能被进程占用）。"
    if [ "$attempt" -lt "$MAX_CLEAN_ATTEMPTS" ]; then
      wait_retry
    fi
  done
  return 1
}

if ! deps_ok; then
  echo "[提示] 检测到后端依赖缺失或不完整，将先清理残留目录再安装。"
  cleanup_deps || cleanup_failed

  installed=0
  attempt=0
  rc="unknown"
  while [ "$attempt" -lt "$MAX_INSTALL_ATTEMPTS" ]; do
    attempt=$((attempt + 1))
    echo ""
    echo "[提示] 正在使用 npmmirror 安装后端依赖（第 $attempt/$MAX_INSTALL_ATTEMPTS 次）..."
    if [ "$USE_NODE_SQLITE" = "1" ]; then
      echo "[提示] 安装纯 JS 依赖（--omit=optional，跳过 better-sqlite3 原生模块）。"
      npm install --omit=optional --include=dev --registry="$NPM_REGISTRY" --no-audit --no-fund
      rc=$?
    else
      export npm_config_better_sqlite3_binary_host="$BS3_MIRROR"
      echo "[提示] 当前环境使用 better-sqlite3，预编译镜像：$BS3_MIRROR"
      npm install --include=dev --registry="$NPM_REGISTRY" --no-audit --no-fund
      rc=$?
    fi

    if [ "$rc" -eq 0 ]; then
      if deps_ok; then
        installed=1
        break
      fi
      echo "[错误] npm 命令已结束，但关键依赖仍不完整（第 $attempt/$MAX_INSTALL_ATTEMPTS 次）。"
    else
      echo "[错误] 依赖安装失败（退出码 $rc，第 $attempt/$MAX_INSTALL_ATTEMPTS 次）。"
      if deps_ok; then
        echo "[提示] 检测到核心依赖已完整，继续启动。"
        installed=1
        break
      fi
    fi

    if [ "$attempt" -ge "$MAX_INSTALL_ATTEMPTS" ]; then
      break
    fi
    echo "[提示] 依赖仍不完整，将清理 node_modules 后重试..."
    cleanup_deps || cleanup_failed
    wait_retry
  done

  if [ "$installed" -ne 1 ]; then
    echo ""
    echo "[错误] 后端依赖安装失败，已尝试 $MAX_INSTALL_ATTEMPTS 次（最后退出码：$rc）。"
    cleanup_deps || cleanup_failed
    echo "        请检查网络是否可以访问 $NPM_REGISTRY，然后重新运行 ./start.command。"
    echo "        如提示 EPERM/EBUSY：请先关闭旧的工作台窗口和残留 node 进程后重试。"
    if [ "$USE_NODE_SQLITE" = "0" ]; then
      echo "        当前使用 better-sqlite3：Node 22.x/24.x 有预编译镜像；Node 20/23 无官方预编译，需要本地编译工具或升级到 Node.js 22.5+。"
    fi
    echo "        推荐安装 Node.js 22.5 或更高版本（如 Node 24 LTS），无需本地 C++ 构建工具。"
    exit 1
  fi
fi

if [ "$NEED_BUILD" = "1" ]; then
  echo "[提示] 正在构建后端..."
  npm run build
  rc=$?
  if [ "$rc" -ne 0 ] || [ ! -f dist/server.js ]; then
    echo ""
    echo "[错误] 后端构建失败或未生成 dist/server.js（退出码：$rc）。"
    echo "        请确认 backend/node_modules 完整，可删除 backend/node_modules 后重新运行 ./start.command。"
    exit 1
  fi
  echo "[提示] 后端构建完成。"
else
  echo "[提示] 检测到已有后端构建产物 backend/dist，跳过重复构建。"
fi

if [ ! -f ../frontend/dist/index.html ]; then
  echo "[提示] 未检测到 frontend/dist/index.html，页面将显示中文说明；API 仍可正常使用。"
fi

echo "[提示] 正在启动抖音创作工作台：http://127.0.0.1:8787"
echo "[提示] 按 Ctrl+C 可停止服务。"
exec npm start

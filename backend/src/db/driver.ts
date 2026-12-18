import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);

export type SqliteDriverName = 'node:sqlite' | 'better-sqlite3';

export interface SqliteRunResult {
  changes: number;
  lastInsertRowid: number;
}

export interface SqliteStatement {
  run(...params: unknown[]): SqliteRunResult;
  get(...params: unknown[]): any;
  all(...params: unknown[]): any[];
}

export interface SqliteDatabase {
  readonly driver: SqliteDriverName;
  prepare(sql: string): SqliteStatement;
  exec(sql: string): void;
  pragma(source: string, options?: { simple?: boolean }): unknown;
  transaction<T extends (...args: any[]) => any>(fn: T): T;
  close(): void;
}

type NativeSqliteError = Error & {
  code?: string;
  errcode?: number;
  errstr?: string;
  cause?: unknown;
};

const SQLITE_BASE_CODES: Record<number, string> = {
  1: 'SQLITE_ERROR',
  5: 'SQLITE_BUSY',
  6: 'SQLITE_LOCKED',
  7: 'SQLITE_NOMEM',
  8: 'SQLITE_READONLY',
  9: 'SQLITE_INTERRUPT',
  10: 'SQLITE_IOERR',
  11: 'SQLITE_CORRUPT',
  13: 'SQLITE_FULL',
  14: 'SQLITE_CANTOPEN',
  17: 'SQLITE_SCHEMA',
  18: 'SQLITE_TOOBIG',
  19: 'SQLITE_CONSTRAINT',
  20: 'SQLITE_MISMATCH',
  21: 'SQLITE_MISUSE',
  25: 'SQLITE_RANGE',
  26: 'SQLITE_NOTADB',
};

const SQLITE_EXTENDED_CODES: Record<number, string> = {
  275: 'SQLITE_CONSTRAINT_CHECK',
  531: 'SQLITE_CONSTRAINT_COMMITHOOK',
  787: 'SQLITE_CONSTRAINT_FOREIGNKEY',
  1043: 'SQLITE_CONSTRAINT_FUNCTION',
  1299: 'SQLITE_CONSTRAINT_NOTNULL',
  1555: 'SQLITE_CONSTRAINT_PRIMARYKEY',
  1811: 'SQLITE_CONSTRAINT_TRIGGER',
  2067: 'SQLITE_CONSTRAINT_UNIQUE',
  2323: 'SQLITE_CONSTRAINT_VTAB',
  2579: 'SQLITE_CONSTRAINT_ROWID',
  2835: 'SQLITE_CONSTRAINT_PINNED',
  3091: 'SQLITE_CONSTRAINT_DATATYPE',
};

export function mapSqliteError(error: unknown): unknown {
  if (!(error instanceof Error)) return error;
  const err = error as NativeSqliteError;
  const errcode = typeof err.errcode === 'number' ? err.errcode : undefined;
  if (errcode === undefined) return error;
  const mapped =
    SQLITE_EXTENDED_CODES[errcode] ??
    SQLITE_BASE_CODES[errcode & 0xff] ??
    (err.code && err.code !== 'ERR_SQLITE_ERROR' ? err.code : 'SQLITE_ERROR');
  try {
    err.code = mapped;
    return err;
  } catch {
    const wrapped = new Error(err.message) as NativeSqliteError;
    wrapped.code = mapped;
    wrapped.errcode = errcode;
    wrapped.cause = error;
    return wrapped;
  }
}

function normalizeRow(row: unknown): any {
  if (row && typeof row === 'object') {
    return { ...(row as Record<string, unknown>) };
  }
  return row;
}

class NodeSqliteAdapter implements SqliteDatabase {
  readonly driver = 'node:sqlite' as const;
  private readonly raw: {
    prepare(sql: string): {
      run(...params: unknown[]): { changes: number | bigint; lastInsertRowid: number | bigint };
      get(...params: unknown[]): Record<string, unknown> | undefined;
      all(...params: unknown[]): Record<string, unknown>[];
    };
    exec(sql: string): void;
    close(): void;
  };
  private txDepth = 0;

  constructor(DatabaseSync: new (path: string) => unknown, dbPath: string) {
    this.raw = new DatabaseSync(dbPath) as NodeSqliteAdapter['raw'];
  }

  prepare(sql: string): SqliteStatement {
    let stmt: ReturnType<NodeSqliteAdapter['raw']['prepare']>;
    try {
      stmt = this.raw.prepare(sql);
    } catch (error) {
      throw mapSqliteError(error);
    }
    return {
      run: (...params: unknown[]): SqliteRunResult => {
        try {
          const result = stmt.run(...params);
          return {
            changes: Number(result.changes),
            lastInsertRowid:
              typeof result.lastInsertRowid === 'bigint'
                ? Number(result.lastInsertRowid)
                : result.lastInsertRowid,
          };
        } catch (error) {
          throw mapSqliteError(error);
        }
      },
      get: (...params: unknown[]): any => {
        try {
          const row = stmt.get(...params);
          return row === undefined ? undefined : normalizeRow(row);
        } catch (error) {
          throw mapSqliteError(error);
        }
      },
      all: (...params: unknown[]): any[] => {
        try {
          return stmt.all(...params).map(normalizeRow);
        } catch (error) {
          throw mapSqliteError(error);
        }
      },
    };
  }

  exec(sql: string): void {
    try {
      this.raw.exec(sql);
    } catch (error) {
      throw mapSqliteError(error);
    }
  }

  pragma(source: string, options: { simple?: boolean } = {}): unknown {
    const normalized = String(source)
      .trim()
      .replace(/;\s*$/, '')
      .replace(/^pragma\s+/i, '');
    if (normalized.includes('=')) {
      this.exec(`PRAGMA ${normalized}`);
      return [];
    }
    const rows = this.prepare(`PRAGMA ${normalized}`).all();
    if (options.simple) {
      if (rows.length === 0) return undefined;
      const row = rows[0];
      if (!row) return undefined;
      const keys = Object.keys(row);
      return keys.length > 0 ? row[keys[0]] : undefined;
    }
    return rows;
  }

  transaction<T extends (...args: any[]) => any>(fn: T): T {
    const adapter = this;
    const wrapped = (...args: Parameters<T>): ReturnType<T> => {
      const depth = adapter.txDepth;
      const isOuter = depth === 0;
      const savepoint = `wb_tx_${depth}`;
      adapter.exec(isOuter ? 'BEGIN' : `SAVEPOINT ${savepoint}`);
      adapter.txDepth = depth + 1;
      try {
        const result = fn(...args);
        if (
          result &&
          (typeof result === 'object' || typeof result === 'function') &&
          typeof result.then === 'function'
        ) {
          throw new Error('SQLite 事务回调不支持异步函数');
        }
        adapter.exec(isOuter ? 'COMMIT' : `RELEASE ${savepoint}`);
        adapter.txDepth = depth;
        return result;
      } catch (error) {
        try {
          if (isOuter) {
            adapter.exec('ROLLBACK');
          } else {
            adapter.exec(`ROLLBACK TO ${savepoint}`);
            adapter.exec(`RELEASE ${savepoint}`);
          }
        } catch {
          // 保留原始异常，避免回滚异常覆盖根因
        }
        adapter.txDepth = depth;
        throw error;
      }
    };
    return wrapped as T;
  }

  close(): void {
    try {
      this.raw.close();
    } catch (error) {
      throw mapSqliteError(error);
    }
  }
}

class BetterSqliteAdapter implements SqliteDatabase {
  readonly driver = 'better-sqlite3' as const;
  private readonly raw: {
    prepare(sql: string): {
      run(...params: unknown[]): { changes: number | bigint; lastInsertRowid: number | bigint };
      get(...params: unknown[]): Record<string, unknown> | undefined;
      all(...params: unknown[]): Record<string, unknown>[];
    };
    exec(sql: string): void;
    pragma(source: string, options?: { simple?: boolean }): unknown;
    transaction<T extends (...args: any[]) => any>(fn: T): T;
    close(): void;
  };

  constructor(Database: new (path: string) => unknown, dbPath: string) {
    this.raw = new Database(dbPath) as BetterSqliteAdapter['raw'];
  }

  prepare(sql: string): SqliteStatement {
    const stmt = this.raw.prepare(sql);
    return {
      run: (...params: unknown[]): SqliteRunResult => {
        const result = stmt.run(...params);
        return {
          changes: Number(result.changes),
          lastInsertRowid:
            typeof result.lastInsertRowid === 'bigint'
              ? Number(result.lastInsertRowid)
              : result.lastInsertRowid,
        };
      },
      get: (...params: unknown[]): any => stmt.get(...params),
      all: (...params: unknown[]): any[] => stmt.all(...params),
    };
  }

  exec(sql: string): void {
    this.raw.exec(sql);
  }

  pragma(source: string, options?: { simple?: boolean }): unknown {
    return this.raw.pragma(source, options);
  }

  transaction<T extends (...args: any[]) => any>(fn: T): T {
    return this.raw.transaction(fn);
  }

  close(): void {
    this.raw.close();
  }
}

function supportsBuiltinNodeSqliteVersion(): boolean {
  const parts = process.versions.node.split('.').map((part) => Number(part));
  const major = parts[0] ?? 0;
  const minor = parts[1] ?? 0;
  return major > 22 || (major === 22 && minor >= 5);
}

function normalizeRequestedDriver(): 'auto' | SqliteDriverName {
  const raw = (process.env.WORKBENCH_DB_DRIVER ?? '').trim().toLowerCase();
  if (!raw || raw === 'auto') return 'auto';
  if (raw === 'node:sqlite' || raw === 'node-sqlite' || raw === 'builtin' || raw === 'node') {
    return 'node:sqlite';
  }
  if (raw === 'better-sqlite3' || raw === 'native' || raw === 'better') {
    return 'better-sqlite3';
  }
  throw new Error(
    `不支持的 WORKBENCH_DB_DRIVER：${process.env.WORKBENCH_DB_DRIVER}，可选值：node:sqlite、better-sqlite3（或 auto）`,
  );
}

function errorMessage(error: unknown): string {
  if (error instanceof Error) return error.message;
  return String(error);
}

function createNodeSqliteAdapter(dbPath: string): SqliteDatabase {
  let mod: { DatabaseSync?: new (path: string) => unknown };
  try {
    mod = require('node:sqlite') as { DatabaseSync?: new (path: string) => unknown };
  } catch (error) {
    throw new Error(
      `无法加载内置 node:sqlite（当前 Node.js ${process.version}，需要 Node.js 22.5 及以上）：${errorMessage(error)}`,
      { cause: error },
    );
  }
  if (typeof mod.DatabaseSync !== 'function') {
    throw new Error(`当前 Node.js ${process.version} 的 node:sqlite 未导出 DatabaseSync`);
  }
  return new NodeSqliteAdapter(mod.DatabaseSync, dbPath);
}

function createBetterSqliteAdapter(dbPath: string): SqliteDatabase {
  let mod: unknown;
  try {
    mod = require('better-sqlite3');
  } catch (error) {
    throw new Error(
      `无法加载 better-sqlite3 原生驱动：${errorMessage(error)}。推荐升级到 Node.js 22.5+ 使用内置 node:sqlite（无需原生编译）；如必须使用 better-sqlite3，请安装可选依赖并确保存在对应平台的预编译二进制或 C++ 构建工具。`,
      { cause: error },
    );
  }
  const Database =
    typeof mod === 'function'
      ? mod
      : (mod as { default?: unknown })?.default;
  if (typeof Database !== 'function') {
    throw new Error('better-sqlite3 模块未导出数据库构造函数');
  }
  return new BetterSqliteAdapter(Database as new (path: string) => unknown, dbPath);
}

export function openSqliteDatabase(dbPath: string): SqliteDatabase {
  const requested = normalizeRequestedDriver();
  if (requested === 'node:sqlite') {
    return createNodeSqliteAdapter(dbPath);
  }
  if (requested === 'better-sqlite3') {
    return createBetterSqliteAdapter(dbPath);
  }

  let nodeSqliteError: unknown;
  if (supportsBuiltinNodeSqliteVersion()) {
    try {
      return createNodeSqliteAdapter(dbPath);
    } catch (error) {
      nodeSqliteError = error;
    }
  }
  try {
    return createBetterSqliteAdapter(dbPath);
  } catch (betterError) {
    const nodeHint =
      nodeSqliteError === undefined
        ? `当前 Node.js ${process.version} 低于 22.5，无法使用内置 node:sqlite`
        : errorMessage(nodeSqliteError);
    throw new Error(
      `无法初始化 SQLite 数据库：${errorMessage(betterError)}（${nodeHint}）`,
      { cause: betterError },
    );
  }
}

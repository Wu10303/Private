import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { closeDatabase, openDatabase, Db } from '../src/db/database.js';
import { openSqliteDatabase } from '../src/db/driver.js';

const BACKEND_ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const TEST_ROOT = path.join(BACKEND_ROOT, '.tmp-tests');
fs.mkdirSync(TEST_ROOT, { recursive: true });

let seq = 0;
function tempDir(prefix: string): string {
  return fs.mkdtempSync(
    path.join(TEST_ROOT, `${prefix}-${process.pid}-${Date.now()}-${seq++}-`),
  );
}

function captureError(fn: () => unknown): any {
  try {
    fn();
  } catch (error) {
    return error;
  }
  assert.fail('预期抛出错误，但执行成功');
}

test('数据库适配：PRAGMA、查询、类型、JSON/聚合与 run 结果', (t) => {
  const db = openDatabase(':memory:');
  t.after(() => closeDatabase(db));

  assert.equal(Number(db.pragma('foreign_keys', { simple: true })), 1);
  db.pragma('user_version = 7');
  assert.equal(Number(db.pragma('user_version', { simple: true })), 7);

  assert.deepEqual(db.prepare('SELECT * FROM app_meta WHERE key = ?').all('missing'), []);
  assert.equal(db.prepare('SELECT * FROM app_meta WHERE key = ?').get('missing'), undefined);

  db.exec(`
    CREATE TABLE test_items (
      id INTEGER PRIMARY KEY,
      name TEXT NOT NULL,
      score REAL,
      views INTEGER NOT NULL DEFAULT 0,
      meta_json TEXT NOT NULL DEFAULT '{}',
      created_at TEXT NOT NULL
    )
  `);

  const insert = db.prepare(
    'INSERT INTO test_items (name, score, views, meta_json, created_at) VALUES (?, ?, ?, ?, ?)',
  );
  const r1 = insert.run('中文选题', 12.5, 100, JSON.stringify({ tag: '校园' }), '2026-12-17T05:00:00Z');
  assert.deepEqual(r1, { changes: 1, lastInsertRowid: 1 });
  assert.equal(typeof r1.changes, 'number');
  assert.equal(typeof r1.lastInsertRowid, 'number');
  const r2 = insert.run('第二条', null, 250, JSON.stringify({ tag: '情侣' }), '2026-12-18T05:00:00Z');
  assert.deepEqual(r2, { changes: 1, lastInsertRowid: 2 });

  const row = db.prepare('SELECT * FROM test_items WHERE id = ?').get(1);
  assert.equal(Object.getPrototypeOf(row), Object.prototype);
  assert.equal(row.id, 1);
  assert.equal(row.name, '中文选题');
  assert.equal(row.score, 12.5);
  assert.equal(row.views, 100);
  assert.deepEqual(JSON.parse(row.meta_json), { tag: '校园' });

  const nullRow = db.prepare('SELECT score FROM test_items WHERE id = ?').get(2);
  assert.equal(nullRow.score, null);

  const aggregated = db
    .prepare(
      `SELECT COUNT(*) AS c, SUM(views) AS total_views, AVG(score) AS avg_score,
              json_extract(meta_json, '$.tag') AS tag, strftime('%Y', created_at) AS year
       FROM test_items GROUP BY tag ORDER BY tag ASC`,
    )
    .all();
  assert.equal(aggregated.length, 2);
  assert.deepEqual(
    aggregated.map((x: any) => ({ tag: x.tag, c: x.c, views: x.total_views, year: x.year })),
    [
      { tag: '情侣', c: 1, views: 250, year: '2026' },
      { tag: '校园', c: 1, views: 100, year: '2026' },
    ],
  );

  const updated = db.prepare('UPDATE test_items SET views = views + ? WHERE id = ?').run(50, 1);
  assert.equal(updated.changes, 1);
  const deleted = db.prepare('DELETE FROM test_items WHERE id = ?').run(2);
  assert.equal(deleted.changes, 1);
  assert.equal(db.prepare('SELECT COUNT(*) AS c FROM test_items').get().c, 1);

  const tableInfo = db.pragma('table_info(test_items)');
  assert.ok(Array.isArray(tableInfo) && tableInfo.length === 6);
  assert.ok(tableInfo.some((col: any) => col.name === 'meta_json'));
});

test('数据库适配：事务提交、回滚、嵌套保存点与持久化', (t) => {
  const dir = tempDir('tx');
  const dbPath = path.join(dir, 'workbench.db');
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));

  let db: Db = openDatabase(dbPath);
  try {
    assert.equal(String(db.pragma('journal_mode', { simple: true })).toLowerCase(), 'wal');
    assert.equal(Number(db.pragma('foreign_keys', { simple: true })), 1);
    db.exec('CREATE TABLE test_tx (id INTEGER PRIMARY KEY, v TEXT NOT NULL UNIQUE)');

    const add = db.transaction((value: string) => {
      db.prepare('INSERT INTO test_tx (v) VALUES (?)').run(value);
      return value.toUpperCase();
    });
    assert.equal(add('a'), 'A');

    const failing = db.transaction((value: string) => {
      db.prepare('INSERT INTO test_tx (v) VALUES (?)').run(value);
      throw new Error('boom');
    });
    assert.throws(() => failing('rolled-back'), /boom/);

    const outer = db.transaction(() => {
      db.prepare('INSERT INTO test_tx (v) VALUES (?)').run('outer-1');
      const inner = db.transaction((shouldThrow: boolean) => {
        db.prepare('INSERT INTO test_tx (v) VALUES (?)').run(
          shouldThrow ? 'inner-fail' : 'inner-ok',
        );
        if (shouldThrow) throw new Error('inner-boom');
      });
      assert.throws(() => inner(true), /inner-boom/);
      inner(false);
      return 'outer-ok';
    });
    assert.equal(outer(), 'outer-ok');

    const outerFailing = db.transaction(() => {
      db.prepare('INSERT INTO test_tx (v) VALUES (?)').run('outer-fail');
      throw new Error('outer-boom');
    });
    assert.throws(() => outerFailing(), /outer-boom/);

    const values = db
      .prepare('SELECT v FROM test_tx ORDER BY id ASC')
      .all()
      .map((x: any) => x.v);
    assert.deepEqual(values, ['a', 'outer-1', 'inner-ok']);
  } finally {
    closeDatabase(db);
  }

  db = openDatabase(dbPath);
  try {
    const values = db
      .prepare('SELECT v FROM test_tx ORDER BY id ASC')
      .all()
      .map((x: any) => x.v);
    assert.deepEqual(values, ['a', 'outer-1', 'inner-ok']);
  } finally {
    closeDatabase(db);
  }
});

test('数据库适配：约束错误码映射与原始错误信息', (t) => {
  const db = openDatabase(':memory:');
  t.after(() => closeDatabase(db));

  db.exec(`
    CREATE TABLE test_parent (
      id TEXT PRIMARY KEY,
      v TEXT NOT NULL UNIQUE,
      n INTEGER NOT NULL CHECK (n > 0)
    );
    CREATE TABLE test_child (
      id INTEGER PRIMARY KEY,
      parent_id TEXT NOT NULL REFERENCES test_parent(id),
      UNIQUE (parent_id)
    )
  `);
  db.prepare('INSERT INTO test_parent (id, v, n) VALUES (?, ?, ?)').run('p1', 'a', 1);

  const cases: Array<{ name: string; code: string; message: RegExp; run: () => void }> = [
    {
      name: 'PRIMARY KEY',
      code: 'SQLITE_CONSTRAINT_PRIMARYKEY',
      message: /UNIQUE constraint failed/,
      run: () => {
        db.prepare('INSERT INTO test_parent (id, v, n) VALUES (?, ?, ?)').run('p1', 'b', 1);
      },
    },
    {
      name: 'UNIQUE',
      code: 'SQLITE_CONSTRAINT_UNIQUE',
      message: /UNIQUE constraint failed/,
      run: () => {
        db.prepare('INSERT INTO test_parent (id, v, n) VALUES (?, ?, ?)').run('p2', 'a', 1);
      },
    },
    {
      name: 'NOT NULL',
      code: 'SQLITE_CONSTRAINT_NOTNULL',
      message: /NOT NULL constraint failed/,
      run: () => {
        db.prepare('INSERT INTO test_parent (id, v, n) VALUES (?, ?, ?)').run('p3', null, 1);
      },
    },
    {
      name: 'CHECK',
      code: 'SQLITE_CONSTRAINT_CHECK',
      message: /CHECK constraint failed/,
      run: () => {
        db.prepare('INSERT INTO test_parent (id, v, n) VALUES (?, ?, ?)').run('p4', 'd', 0);
      },
    },
    {
      name: 'FOREIGN KEY',
      code: 'SQLITE_CONSTRAINT_FOREIGNKEY',
      message: /FOREIGN KEY constraint failed/,
      run: () => {
        db.prepare('INSERT INTO test_child (parent_id) VALUES (?)').run('missing');
      },
    },
  ];

  for (const item of cases) {
    const error = captureError(item.run);
    assert.equal(error.code, item.code, `${item.name} 错误码不匹配：${error.message}`);
    assert.match(String(error.message), item.message);
  }

  db.prepare('INSERT INTO test_child (parent_id) VALUES (?)').run('p1');
  const duplicateChild = captureError(() => {
    db.prepare('INSERT INTO test_child (parent_id) VALUES (?)').run('p1');
  });
  assert.equal(duplicateChild.code, 'SQLITE_CONSTRAINT_UNIQUE');
});

test('数据库适配：VACUUM INTO 备份与完整性', (t) => {
  const dir = tempDir('vacuum');
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  const dbPath = path.join(dir, 'source.db');
  const backupPath = path.join(dir, "back up 'quoted'.db");

  const db = openDatabase(dbPath);
  try {
    db.exec('CREATE TABLE test_backup (id INTEGER PRIMARY KEY, note TEXT NOT NULL)');
    db.prepare('INSERT INTO test_backup (note) VALUES (?)').run('备份内容');
    const escaped = backupPath.replace(/'/g, "''");
    db.exec(`VACUUM INTO '${escaped}'`);
    assert.ok(fs.existsSync(backupPath));
    assert.ok(fs.statSync(backupPath).size > 0);
  } finally {
    closeDatabase(db);
  }

  const backupDb = openSqliteDatabase(backupPath);
  try {
    assert.equal(backupDb.pragma('integrity_check', { simple: true }), 'ok');
    const row = backupDb.prepare('SELECT note FROM test_backup').get();
    assert.equal(row.note, '备份内容');
  } finally {
    backupDb.close();
  }
});

test('数据库适配：驱动选择、非法环境变量与自动模式', (t) => {
  const original = process.env.WORKBENCH_DB_DRIVER;
  t.after(() => {
    if (original === undefined) delete process.env.WORKBENCH_DB_DRIVER;
    else process.env.WORKBENCH_DB_DRIVER = original;
  });

  process.env.WORKBENCH_DB_DRIVER = 'not-a-driver';
  const invalid = captureError(() => openDatabase(':memory:'));
  assert.match(String(invalid.message), /WORKBENCH_DB_DRIVER/);
  assert.match(String(invalid.message), /node:sqlite/);
  assert.match(String(invalid.message), /better-sqlite3/);

  process.env.WORKBENCH_DB_DRIVER = original ?? '';
  const db = openDatabase(':memory:');
  try {
    const requested = (original ?? '').trim().toLowerCase();
    if (requested === 'node:sqlite' || requested === 'node-sqlite' || requested === 'builtin') {
      assert.equal(db.driver, 'node:sqlite');
    } else if (requested === 'better-sqlite3' || requested === 'native') {
      assert.equal(db.driver, 'better-sqlite3');
    } else {
      const [major, minor] = process.versions.node.split('.').map(Number);
      if (major > 22 || (major === 22 && minor >= 5)) {
        assert.equal(db.driver, 'node:sqlite');
      }
    }
  } finally {
    closeDatabase(db);
  }
});

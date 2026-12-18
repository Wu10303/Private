import { z } from 'zod';
import { DEFAULTS } from '../constants.js';
import { Db } from '../db/database.js';
import { ScriptApi } from '../db/mappers.js';
import { getScriptOrThrow } from '../db/queries.js';
import { newId } from '../lib/ids.js';
import { scriptImportItemSchema, normalizeOptionalText } from '../lib/validation.js';
import { nowIso } from '../lib/time.js';

type ScriptImportItem = z.infer<typeof scriptImportItemSchema>;

export interface ScriptsImportResult {
  imported: number;
  topics_created: number;
  topics_matched: number;
  scripts: ScriptApi[];
}

export function importScriptsBatch(db: Db, items: ScriptImportItem[]): ScriptsImportResult {
  const now = nowIso();
  const createScriptIds: string[] = [];
  const createdTopicsInBatch = new Map<string, string>();
  let topicsCreated = 0;
  let topicsMatched = 0;

  const findTopicByTitle = db.prepare(
    'SELECT id FROM topics WHERE title = ? ORDER BY created_at ASC, id ASC LIMIT 1',
  );
  const insertTopic = db.prepare(`
    INSERT INTO topics (id, title, content_type, status, priority, tags_json, hook, notes, created_at, updated_at)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
  `);
  const insertScript = db.prepare(`
    INSERT INTO scripts (id, topic_id, title, status, duration_sec, cover_text, caption, hashtags_json, bgm, shot_list_json, notes, created_at, updated_at)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
  `);

  const run = db.transaction(() => {
    for (const item of items) {
      let topicId: string;
      const batchTopicId = createdTopicsInBatch.get(item.topic_title);
      if (batchTopicId) {
        topicId = batchTopicId;
      } else {
        const existing = findTopicByTitle.get(item.topic_title) as { id: string } | undefined;
        if (existing) {
          topicId = existing.id;
          topicsMatched += 1;
        } else {
          topicId = newId('top');
          insertTopic.run(
            topicId,
            item.topic_title,
            item.topic_content_type ?? '其他',
            '已立项',
            DEFAULTS.priority,
            JSON.stringify(item.topic_tags ?? []),
            null,
            null,
            now,
            now,
          );
          createdTopicsInBatch.set(item.topic_title, topicId);
          topicsCreated += 1;
        }
      }

      const scriptId = newId('scr');
      insertScript.run(
        scriptId,
        topicId,
        item.title,
        item.status ?? DEFAULTS.scriptStatus,
        item.duration_sec ?? 0,
        normalizeOptionalText(item.cover_text),
        normalizeOptionalText(item.caption),
        JSON.stringify(item.hashtags ?? []),
        normalizeOptionalText(item.bgm),
        JSON.stringify(item.shot_list ?? []),
        normalizeOptionalText(item.notes),
        now,
        now,
      );
      createScriptIds.push(scriptId);
    }
  });
  run();

  return {
    imported: createScriptIds.length,
    topics_created: topicsCreated,
    topics_matched: topicsMatched,
    scripts: createScriptIds.map((id) => getScriptOrThrow(db, id)),
  };
}

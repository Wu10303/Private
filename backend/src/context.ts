import { Db } from './db/database.js';

export interface AppContext {
  db: Db;
  dataDir: string;
  dbPath: string;
  frontendDistDir: string;
  frontendAvailable: boolean;
}

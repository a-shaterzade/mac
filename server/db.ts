import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import {
  AppSettings,
  DEFAULT_SETTINGS,
  HistoryRecord,
} from '../src/math_engine/types';

const DATA_DIR = path.resolve(process.cwd(), 'data');
const DB_PATH = path.join(DATA_DIR, 'mac_tensor_history.db');
const SETTINGS_PATH = path.join(DATA_DIR, 'mac_tensor_settings.json');

function ensureDataDir(): void {
  if (!fs.existsSync(DATA_DIR)) {
    fs.mkdirSync(DATA_DIR, { recursive: true });
  }
}

let dbInstance: DatabaseSync | null = null;

export function getDb(): DatabaseSync {
  if (dbInstance) return dbInstance;
  ensureDataDir();
  const db = new DatabaseSync(DB_PATH);
  db.exec(`
    CREATE TABLE IF NOT EXISTS folders (
      id TEXT PRIMARY KEY,
      name TEXT NOT NULL UNIQUE,
      created_at TEXT NOT NULL
    );
    CREATE TABLE IF NOT EXISTS history (
      id TEXT PRIMARY KEY,
      workspace TEXT NOT NULL DEFAULT 'Algebra Session 01',
      subject TEXT NOT NULL DEFAULT 'Algebra',
      original_expression TEXT NOT NULL,
      parsed_expression TEXT NOT NULL,
      display_expression TEXT NOT NULL DEFAULT '',
      latex_expression TEXT NOT NULL,
      structured_json TEXT,
      problem_type TEXT NOT NULL,
      operation TEXT NOT NULL,
      final_answer TEXT NOT NULL,
      final_display TEXT NOT NULL DEFAULT '',
      final_latex TEXT NOT NULL,
      steps_json TEXT NOT NULL,
      concepts_json TEXT NOT NULL DEFAULT '[]',
      warnings_json TEXT NOT NULL,
      graph_json TEXT,
      favorite INTEGER NOT NULL DEFAULT 0,
      folder_name TEXT NOT NULL DEFAULT 'General',
      created_at TEXT NOT NULL
    );
    CREATE INDEX IF NOT EXISTS idx_history_created ON history(created_at DESC);
    CREATE INDEX IF NOT EXISTS idx_history_fav ON history(favorite);
  `);
  db.prepare('INSERT OR IGNORE INTO folders (id, name, created_at) VALUES (?, ?, ?)').run(
    'folder-general',
    'General',
    new Date().toISOString()
  );
  dbInstance = db;
  return db;
}

export function loadSettings(): AppSettings {
  ensureDataDir();
  const cfg = { ...DEFAULT_SETTINGS };
  if (fs.existsSync(SETTINGS_PATH)) {
    try {
      const parsed = JSON.parse(fs.readFileSync(SETTINGS_PATH, 'utf-8'));
      if (parsed && typeof parsed === 'object') {
        Object.assign(cfg, parsed);
      }
    } catch {
      // use defaults
    }
  }
  return cfg;
}

export function saveSettings(updates: Partial<AppSettings>): AppSettings {
  const current = loadSettings();
  const next: AppSettings = {
    ...current,
    ...updates,
    appName: 'Mac Tensor',
    decimalPrecision: Math.max(2, Math.min(12, Number(updates.decimalPrecision ?? current.decimalPrecision) || 6)),
    calculationTimeoutSec: Math.max(1, Math.min(30, Number(updates.calculationTimeoutSec ?? current.calculationTimeoutSec) || 8)),
    maxExpressionLength: Math.max(200, Math.min(5000, Number(updates.maxExpressionLength ?? current.maxExpressionLength) || 2000)),
  };
  ensureDataDir();
  fs.writeFileSync(SETTINGS_PATH, JSON.stringify(next, null, 2), 'utf-8');
  return next;
}

function rowToRecord(row: Record<string, unknown>): HistoryRecord {
  return {
    id: String(row.id),
    workspace: String(row.workspace || 'Algebra Session 01'),
    subject: String(row.subject || 'Algebra'),
    original_expression: String(row.original_expression || ''),
    parsed_expression: String(row.parsed_expression || ''),
    display_expression: String(row.display_expression || row.original_expression || ''),
    latex_expression: String(row.latex_expression || ''),
    structured_json: row.structured_json ? String(row.structured_json) : null,
    problem_type: String(row.problem_type || 'expression'),
    operation: String(row.operation || 'auto'),
    final_answer: String(row.final_answer || ''),
    final_display: String(row.final_display || row.final_answer || ''),
    final_latex: String(row.final_latex || ''),
    steps: JSON.parse(String(row.steps_json || '[]')),
    concepts: JSON.parse(String(row.concepts_json || '[]')),
    warnings: JSON.parse(String(row.warnings_json || '[]')),
    graph: row.graph_json ? JSON.parse(String(row.graph_json)) : null,
    favorite: Boolean(row.favorite),
    folder_name: String(row.folder_name || 'General'),
    created_at: String(row.created_at || new Date().toISOString()),
  };
}

export function saveHistoryRecord(record: Partial<HistoryRecord>): HistoryRecord {
  const db = getDb();
  const folderName = (record.folder_name || 'General').trim() || 'General';
  const nowIso = record.created_at || new Date().toISOString();

  db.prepare('INSERT OR IGNORE INTO folders (id, name, created_at) VALUES (?, ?, ?)').run(
    `folder-${crypto.randomUUID().slice(0, 8)}`,
    folderName,
    nowIso
  );

  // Deduplicate if an entry with same original_expression + operation + folder_name already exists without explicit id
  let recId = record.id;
  let existingFav = Boolean(record.favorite);
  if (!recId && record.original_expression) {
    const dup = db
      .prepare(
        'SELECT id, favorite FROM history WHERE original_expression = ? AND operation = ? AND folder_name = ? LIMIT 1'
      )
      .get(record.original_expression, record.operation || 'auto', folderName) as
      | { id: string; favorite: number }
      | undefined;
    if (dup) {
      recId = dup.id;
      existingFav = Boolean(dup.favorite);
    }
  }
  recId = recId || `prob-${crypto.randomUUID().slice(0, 12)}`;

  db.prepare(
    `INSERT OR REPLACE INTO history (
      id, workspace, subject, original_expression, parsed_expression, display_expression,
      latex_expression, structured_json, problem_type, operation, final_answer,
      final_display, final_latex, steps_json, concepts_json, warnings_json, graph_json,
      favorite, folder_name, created_at
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
  ).run(
    recId,
    record.workspace || 'Algebra Session 01',
    record.subject || 'Algebra',
    record.original_expression || '',
    record.parsed_expression || '',
    record.display_expression || record.original_expression || '',
    record.latex_expression || '',
    record.structured_json ?? null,
    record.problem_type || 'expression',
    record.operation || 'auto',
    record.final_answer || '',
    record.final_display || record.final_answer || '',
    record.final_latex || '',
    JSON.stringify(record.steps || []),
    JSON.stringify(record.concepts || []),
    JSON.stringify(record.warnings || []),
    record.graph ? JSON.stringify(record.graph) : null,
    existingFav ? 1 : 0,
    folderName,
    nowIso
  );

  const saved = getHistoryRecord(recId);
  if (!saved) throw new Error('Failed to retrieve saved history record');
  return saved;
}

export function getHistoryRecord(id: string): HistoryRecord | null {
  const db = getDb();
  const row = db.prepare('SELECT * FROM history WHERE id = ?').get(id) as Record<string, unknown> | undefined;
  return row ? rowToRecord(row) : null;
}

export function listHistory(filters: {
  search?: string;
  favoriteOnly?: boolean;
  folderName?: string;
  limit?: number;
} = {}): { items: HistoryRecord[]; folders: string[] } {
  const db = getDb();
  const clauses: string[] = [];
  const params: Array<string | number> = [];

  if (filters.search?.trim()) {
    const q = `%${filters.search.trim()}%`;
    clauses.push('(original_expression LIKE ? OR display_expression LIKE ? OR final_display LIKE ? OR problem_type LIKE ?)');
    params.push(q, q, q, q);
  }
  if (filters.favoriteOnly) {
    clauses.push('favorite = 1');
  }
  if (filters.folderName?.trim() && filters.folderName.trim().toLowerCase() !== 'all') {
    clauses.push('folder_name = ?');
    params.push(filters.folderName.trim());
  }

  const whereSql = clauses.length ? `WHERE ${clauses.join(' AND ')}` : '';
  const limit = Math.max(1, Math.min(500, filters.limit || 100));
  const rows = db
    .prepare(`SELECT * FROM history ${whereSql} ORDER BY created_at DESC LIMIT ?`)
    .all(...params, limit) as Array<Record<string, unknown>>;

  const folderRows = db.prepare('SELECT name FROM folders ORDER BY name ASC').all() as Array<{ name: string }>;
  return {
    items: rows.map(rowToRecord),
    folders: folderRows.map((f) => f.name),
  };
}

export function updateHistoryRecord(
  id: string,
  updates: { favorite?: boolean; folder_name?: string }
): HistoryRecord | null {
  const existing = getHistoryRecord(id);
  if (!existing) return null;
  const db = getDb();
  const nextFav = updates.favorite !== undefined ? Boolean(updates.favorite) : existing.favorite;
  const nextFolder = updates.folder_name?.trim() ? updates.folder_name.trim() : existing.folder_name;

  db.prepare('INSERT OR IGNORE INTO folders (id, name, created_at) VALUES (?, ?, ?)').run(
    `folder-${crypto.randomUUID().slice(0, 8)}`,
    nextFolder,
    new Date().toISOString()
  );
  db.prepare('UPDATE history SET favorite = ?, folder_name = ? WHERE id = ?').run(
    nextFav ? 1 : 0,
    nextFolder,
    id
  );
  return getHistoryRecord(id);
}

export function deleteHistoryRecord(id?: string, clearAll = false): { deleted: string | null } {
  const db = getDb();
  if (clearAll) {
    db.prepare('DELETE FROM history').run();
    return { deleted: 'all' };
  }
  if (id) {
    db.prepare('DELETE FROM history WHERE id = ?').run(id);
    return { deleted: id };
  }
  return { deleted: null };
}

export function createFolder(name: string): string[] {
  const clean = name.trim();
  if (!clean) throw new Error('Folder name cannot be empty.');
  const db = getDb();
  db.prepare('INSERT OR IGNORE INTO folders (id, name, created_at) VALUES (?, ?, ?)').run(
    `folder-${crypto.randomUUID().slice(0, 8)}`,
    clean,
    new Date().toISOString()
  );
  const rows = db.prepare('SELECT name FROM folders ORDER BY name ASC').all() as Array<{ name: string }>;
  return rows.map((r) => r.name);
}

export function renameFolder(oldName: string, newName: string): string[] {
  const oldClean = oldName.trim();
  const newClean = newName.trim();
  if (!oldClean || !newClean) throw new Error('Folder names cannot be empty.');
  if (oldClean === 'General') throw new Error("Default 'General' folder cannot be renamed.");
  const db = getDb();
  db.prepare('UPDATE folders SET name = ? WHERE name = ?').run(newClean, oldClean);
  db.prepare('UPDATE history SET folder_name = ? WHERE folder_name = ?').run(newClean, oldClean);
  const rows = db.prepare('SELECT name FROM folders ORDER BY name ASC').all() as Array<{ name: string }>;
  return rows.map((r) => r.name);
}

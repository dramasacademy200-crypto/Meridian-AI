import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import type { DatabaseSync } from 'node:sqlite';
import { sanitizeStoragePath, signDownloadToken } from './crypto';
import { getStorageRoot } from './db';

export interface StoredFileRecord {
  id: string;
  userId: string;
  projectId: string | null;
  kind: string;
  filename: string;
  mimeType: string;
  sizeBytes: number;
  storagePath: string;
  durationSec: number | null;
  createdAt: string;
  downloadUrl: string;
}

export function getSignedFileUrl(fileId: string, userId: string): string {
  const token = signDownloadToken(fileId, userId, 3600);
  return `/api/files/${encodeURIComponent(fileId)}/download?token=${encodeURIComponent(token)}`;
}

export function saveUserFile(
  db: DatabaseSync,
  userId: string,
  params: {
    buffer: Buffer;
    filename: string;
    mimeType: string;
    kind: string;
    projectId?: string | null;
    durationSec?: number | null;
  }
): StoredFileRecord {
  const root = getStorageRoot();
  const userDir = sanitizeStoragePath(root, path.join(root, userId));
  if (!fs.existsSync(userDir)) {
    fs.mkdirSync(userDir, { recursive: true });
  }

  const fileId = crypto.randomUUID();
  const safeBase = params.filename.replace(/[^a-zA-Z0-9._-]/g, '_').slice(-80) || 'audio.wav';
  const targetPath = sanitizeStoragePath(root, path.join(userDir, `${fileId}_${safeBase}`));
  fs.writeFileSync(targetPath, params.buffer);

  const createdAt = new Date().toISOString();
  db.prepare(`
    INSERT INTO files (id, user_id, project_id, kind, filename, mime_type, size_bytes, storage_path, duration_sec, created_at)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
  `).run(
    fileId,
    userId,
    params.projectId || null,
    params.kind,
    safeBase,
    params.mimeType,
    params.buffer.length,
    targetPath,
    params.durationSec ?? null,
    createdAt
  );

  return {
    id: fileId,
    userId,
    projectId: params.projectId || null,
    kind: params.kind,
    filename: safeBase,
    mimeType: params.mimeType,
    sizeBytes: params.buffer.length,
    storagePath: targetPath,
    durationSec: params.durationSec ?? null,
    createdAt,
    downloadUrl: getSignedFileUrl(fileId, userId),
  };
}

export function getOwnedFile(db: DatabaseSync, fileId: string, userId: string): StoredFileRecord | null {
  const row = db
    .prepare('SELECT id, user_id, project_id, kind, filename, mime_type, size_bytes, storage_path, duration_sec, created_at FROM files WHERE id = ? AND user_id = ?')
    .get(fileId, userId) as
    | {
        id: string;
        user_id: string;
        project_id: string | null;
        kind: string;
        filename: string;
        mime_type: string;
        size_bytes: number;
        storage_path: string;
        duration_sec: number | null;
        created_at: string;
      }
    | undefined;

  if (!row) return null;
  return {
    id: row.id,
    userId: row.user_id,
    projectId: row.project_id,
    kind: row.kind,
    filename: row.filename,
    mimeType: row.mime_type,
    sizeBytes: row.size_bytes,
    storagePath: row.storage_path,
    durationSec: row.duration_sec,
    createdAt: row.created_at,
    downloadUrl: getSignedFileUrl(row.id, row.user_id),
  };
}

export function deleteOwnedFile(db: DatabaseSync, fileId: string, userId: string): boolean {
  const file = getOwnedFile(db, fileId, userId);
  if (!file) return false;
  try {
    const root = getStorageRoot();
    const safePath = sanitizeStoragePath(root, file.storagePath);
    if (fs.existsSync(safePath)) {
      fs.unlinkSync(safePath);
    }
  } catch {
    // Ignore missing physical file
  }
  db.prepare('DELETE FROM files WHERE id = ? AND user_id = ?').run(fileId, userId);
  return true;
}

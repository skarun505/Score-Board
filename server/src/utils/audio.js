import fs from 'node:fs';
import path from 'node:path';
import { db, uploadsDir } from '../db.js';
import { HttpError } from '../services/events.js';
import { cloudSync } from '../services/cloudSync.js';

export const ALLOWED_BUILTIN_SOUNDS = [
  'bell',
  'applause',
  'gong',
  'chime',
  'soft',
  'cash_register',
  'airhorn',
  'boxing_bell',
  'victory_trumpet',
];

/**
 * Strips audio data-url prefix and returns validated Buffer and file extension.
 */
export function decodeBase64Audio(dataUrl) {
  if (!dataUrl || typeof dataUrl !== 'string') {
    throw new HttpError(400, 'audio field is required');
  }
  const match = dataUrl.match(/^data:(audio\/[a-z0-9\-+.]+);base64,(.+)$/i);
  if (!match) {
    throw new HttpError(400, 'Invalid audio format. Please provide a valid MP3, WAV, OGG, or AAC file.');
  }
  const mime = match[1].toLowerCase();
  let ext = 'mp3';
  if (mime.includes('wav')) ext = 'wav';
  else if (mime.includes('ogg')) ext = 'ogg';
  else if (mime.includes('aac')) ext = 'aac';
  else if (mime.includes('mp4') || mime.includes('m4a')) ext = 'm4a';
  else if (mime.includes('webm')) ext = 'webm';
  else if (mime.includes('mpeg') || mime.includes('mp3')) ext = 'mp3';

  const buf = Buffer.from(match[2], 'base64');
  if (buf.length > 8 * 1024 * 1024) {
    throw new HttpError(400, 'Audio file must be under 8 MB.');
  }
  return { buf, ext, mime };
}

/**
 * Saves an uploaded file (audio or image) to disk AND persists it in uploaded_assets + CloudSync
 * so it survives ephemeral container restarts/deploys.
 */
export function saveUploadedAsset(filename, mime, buf) {
  const filePath = path.join(uploadsDir, filename);
  fs.writeFileSync(filePath, buf);

  const dataBase64 = buf.toString('base64');
  const updatedAt = new Date().toISOString();
  try {
    db.prepare(
      `INSERT INTO uploaded_assets (filename, mime, data_base64, updated_at)
       VALUES (?, ?, ?, ?)
       ON CONFLICT(filename) DO UPDATE SET mime = excluded.mime, data_base64 = excluded.data_base64, updated_at = excluded.updated_at`
    ).run(filename, mime, dataBase64, updatedAt);
    cloudSync.queueMutation('uploaded_assets', 'UPSERT', {
      filename,
      mime,
      data_base64: dataBase64,
      updated_at: updatedAt,
    });
  } catch {
    // Keep disk write even if DB asset cache fails
  }
}

/**
 * Safely deletes a previously uploaded file in uploadsDir, uploaded_assets, and CloudSync.
 */
export function deleteUploadedSoundFile(soundUrl) {
  if (soundUrl && typeof soundUrl === 'string' && soundUrl.startsWith('/uploads/')) {
    const filename = path.basename(soundUrl);
    const filePath = path.join(uploadsDir, filename);
    try {
      if (fs.existsSync(filePath)) fs.unlinkSync(filePath);
    } catch {
      // Ignore cleanup errors
    }
    try {
      db.prepare('DELETE FROM uploaded_assets WHERE filename = ?').run(filename);
      cloudSync.queueMutation('uploaded_assets', 'DELETE', { filename });
    } catch {
      // Ignore
    }
  }
}

/**
 * Upserts a setting key/value in SQLite and queues it for CloudSync.
 */
export function upsertSetting(key, value) {
  const strVal = String(value ?? '');
  db.prepare(
    'INSERT INTO settings (key, value) VALUES (?,?) ON CONFLICT(key) DO UPDATE SET value = excluded.value'
  ).run(key, strVal);
  try {
    cloudSync.queueMutation('settings', 'UPSERT', { key, value: strVal });
  } catch {
    // CloudSync optional
  }
}

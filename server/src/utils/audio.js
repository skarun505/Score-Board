import fs from 'node:fs';
import path from 'node:path';
import { db, uploadsDir } from '../db.js';
import { HttpError } from '../services/events.js';
import { cloudSync } from '../services/cloudSync.js';

export const ALLOWED_BUILTIN_SOUNDS = ['bell', 'applause', 'gong', 'chime', 'soft'];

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
 * Safely deletes a previously uploaded sound file in uploadsDir.
 */
export function deleteUploadedSoundFile(soundUrl) {
  if (soundUrl && typeof soundUrl === 'string' && soundUrl.startsWith('/uploads/')) {
    const filePath = path.join(uploadsDir, path.basename(soundUrl));
    try {
      if (fs.existsSync(filePath)) fs.unlinkSync(filePath);
    } catch {
      // Ignore cleanup errors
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

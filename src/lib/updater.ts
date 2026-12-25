import { collection, getDocs, limit, query, where } from 'firebase/firestore';
import { getDownloadURL, ref as storageRef } from 'firebase/storage';
import { APP_STORAGE_BUCKET, db, storage } from './firebase';
import { compareSemver } from '../game/rules';
import type { ReleaseManifest } from '../game/types';

export const CURRENT_APP_VERSION = '1.0.0';
export const CURRENT_VERSION_CODE = 100;

/**
 * Checks Firestore `/releases` first for cloud-published releases linked to
 * Firebase Storage, falling back to `/api/releases/latest` if `/releases`
 * has not yet been populated by an admin.
 */
export async function checkForCloudUpdate(channel: 'stable' | 'beta' = 'stable'): Promise<{
  latest: ReleaseManifest;
  updateAvailable: boolean;
}> {
  let latest: ReleaseManifest | null = null;

  try {
    const q = query(
      collection(db, 'releases'),
      where('channel', '==', channel),
      limit(5),
    );
    const snap = await getDocs(q);
    if (!snap.empty) {
      const docs = snap.docs.map((d) => d.data());
      docs.sort((a, b) => Number(b.versionCode || 0) - Number(a.versionCode || 0));
      const top = docs[0];
      latest = {
        version: String(top.version || CURRENT_APP_VERSION),
        versionCode: Number(top.versionCode || CURRENT_VERSION_CODE),
        channel: top.channel === 'beta' ? 'beta' : 'stable',
        releaseNotes: String(top.releaseNotes || 'Performance and physics stability improvements.'),
        storagePathApk: String(top.storagePathApk || `releases/${top.version}/tetherbound.apk`),
        storagePathExe: String(top.storagePathExe || `releases/${top.version}/tetherbound-setup.exe`),
        storagePathBundle: String(top.storagePathBundle || `releases/${top.version}/web-bundle.json`),
        fileSizeBytes: Number(top.fileSizeBytes || 0),
        mandatory: Boolean(top.mandatory),
        publishedAt: String(top.publishedAt || new Date().toISOString()),
        source: 'firestore',
      };
    }
  } catch {
    // Graceful fallback to Express release manifest endpoint
  }

  if (!latest) {
    const res = await fetch(`/api/releases/latest?channel=${encodeURIComponent(channel)}`);
    if (!res.ok) {
      throw new Error('Could not reach update service.');
    }
    const data = await res.json();
    latest = {
      ...data,
      source: 'server',
    } as ReleaseManifest;
  }

  const updateAvailable = compareSemver(latest.version, CURRENT_APP_VERSION) > 0;
  return { latest, updateAvailable };
}

/**
 * Resolves a Firebase Storage download URL for a native artifact or bundle.
 */
export async function resolveStorageArtifactUrl(path: string): Promise<string | null> {
  if (!path) return null;
  try {
    return await getDownloadURL(storageRef(storage, path));
  } catch {
    return null;
  }
}

/**
 * Streams a real HTTP download with byte-accurate progress reporting.
 * Uses Firebase Storage URL when uploaded, otherwise streams the real
 * server build manifest / project kit so the progress bar tracks real bytes.
 */
export async function downloadUpdateWithProgress(
  release: ReleaseManifest,
  onProgress: (percent: number, loadedBytes: number, totalBytes: number) => void,
  signal?: AbortSignal,
): Promise<{ blob: Blob; filename: string; usedFirebaseStorage: boolean }> {
  let url = await resolveStorageArtifactUrl(release.storagePathBundle);
  let usedFirebaseStorage = Boolean(url);
  let filename = `tetherbound-update-${release.version}.json`;

  if (!url) {
    url = `/api/releases/bundle?version=${encodeURIComponent(release.version)}`;
    usedFirebaseStorage = false;
  }

  const res = await fetch(url, { signal });
  if (!res.ok) {
    throw new Error(`Update download failed (${res.status}).`);
  }

  const totalHeader = Number(res.headers.get('content-length') || 0);
  const totalBytes = totalHeader > 0 ? totalHeader : Math.max(release.fileSizeBytes, 1024);

  if (!res.body) {
    const blob = await res.blob();
    onProgress(100, blob.size, blob.size);
    return { blob, filename, usedFirebaseStorage };
  }

  const reader = res.body.getReader();
  const chunks: Uint8Array[] = [];
  let loaded = 0;

  while (true) {
    const { done, value } = await reader.read();
    if (done) break;
    if (value) {
      chunks.push(value);
      loaded += value.byteLength;
      const pct = Math.min(99, Math.round((loaded / Math.max(totalBytes, loaded)) * 100));
      onProgress(pct, loaded, Math.max(totalBytes, loaded));
    }
  }

  const blob = new Blob(chunks as BlobPart[], { type: res.headers.get('content-type') || 'application/octet-stream' });
  onProgress(100, blob.size, blob.size);
  return { blob, filename, usedFirebaseStorage };
}

export function triggerFileDownload(urlOrBlob: string | Blob, filename: string): void {
  const href = typeof urlOrBlob === 'string' ? urlOrBlob : URL.createObjectURL(urlOrBlob);
  const a = document.createElement('a');
  a.href = href;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  a.remove();
  if (typeof urlOrBlob !== 'string') {
    window.setTimeout(() => URL.revokeObjectURL(href), 2000);
  }
}

export function getFirebaseStorageBucketLabel(): string {
  return APP_STORAGE_BUCKET;
}

export function formatBytes(bytes: number): string {
  if (bytes <= 0) return '0 KB';
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
}

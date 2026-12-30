import { deleteLocalFile, getLocalFile, saveLocalFile } from './fileStore';
import { safeExternalUrl } from './utils';

export const DEFAULT_LOGIN_IMAGE_SRC = '/src/assets/images/legal_desk_login_1798603699006.jpg';
export const LOGIN_IMAGE_BLOB_KEY = 'login_screen_image';
const LOGIN_IMAGE_PREFS_KEY = 'agenda_login_image_prefs';

export type ImagePosition = 'top' | 'center' | 'bottom';

export interface LoginImagePrefs {
  mode: 'default' | 'local' | 'url';
  url?: string;
  position: ImagePosition;
}

export const LOGIN_POSITION_CLASS: Record<ImagePosition, string> = {
  top: 'object-top',
  center: 'object-center',
  bottom: 'object-bottom',
};

export function readLoginImagePrefs(): LoginImagePrefs {
  try {
    const raw = localStorage.getItem(LOGIN_IMAGE_PREFS_KEY);
    if (!raw) return { mode: 'default', position: 'center' };
    const parsed = JSON.parse(raw) as Partial<LoginImagePrefs>;
    const mode = parsed.mode === 'local' || parsed.mode === 'url' ? parsed.mode : 'default';
    const position =
      parsed.position === 'top' || parsed.position === 'bottom' ? parsed.position : 'center';
    const url = typeof parsed.url === 'string' ? parsed.url : '';
    return { mode, url, position };
  } catch {
    return { mode: 'default', position: 'center' };
  }
}

export function writeLoginImagePrefs(prefs: LoginImagePrefs): void {
  try {
    localStorage.setItem(LOGIN_IMAGE_PREFS_KEY, JSON.stringify(prefs));
  } catch {
    // Ignore storage quota errors
  }
}

export async function loadLoginImageBlob(): Promise<Blob | null> {
  try {
    return await getLocalFile(LOGIN_IMAGE_BLOB_KEY);
  } catch {
    return null;
  }
}

export async function saveLoginImageBlob(file: Blob): Promise<void> {
  await saveLocalFile(LOGIN_IMAGE_BLOB_KEY, file);
}

export async function clearLoginImageBlob(): Promise<void> {
  await deleteLocalFile(LOGIN_IMAGE_BLOB_KEY).catch(() => undefined);
}

export function resolveLoginImageSrc(
  prefs: LoginImagePrefs,
  localObjectUrl: string | null,
  hasError: boolean,
): string {
  if (hasError) return DEFAULT_LOGIN_IMAGE_SRC;
  if (prefs.mode === 'local' && localObjectUrl) return localObjectUrl;
  if (prefs.mode === 'url') {
    const safe = safeExternalUrl(prefs.url);
    if (safe) return safe;
  }
  return DEFAULT_LOGIN_IMAGE_SRC;
}

import { isAllowedUploadName, sourceExtensions, unsupportedFileMessage } from '@ai-chat/contracts';

export type PickedFile = {
  name: string;
  mime: string;
  blob: { size: number; arrayBuffer: () => Promise<ArrayBuffer> };
};

const extensionByMime: Record<string, string> = {
  'image/jpeg': '.jpg',
  'image/png': '.png',
  'image/webp': '.webp',
  'image/gif': '.gif',
  'application/msword': '.doc',
  'application/pdf': '.pdf',
  'text/plain': '.txt',
  'text/markdown': '.md',
  'text/javascript': '.js',
  'application/javascript': '.js',
  'text/html': '.html',
  'text/css': '.css',
  'application/json': '.json',
  'application/xml': '.xml',
  'text/xml': '.xml',
  'application/vnd.openxmlformats-officedocument.wordprocessingml.document': '.docx',
};

export const maxUploadBytes = 20 * 1024 * 1024;
export const chooseFileHint = unsupportedFileMessage;

export const uploadFileTypes = [
  'image/jpeg',
  'image/png',
  'image/webp',
  'image/gif',
  'application/msword',
  'application/pdf',
  'text/plain',
  'text/markdown',
  'text/*',
  'text/javascript',
  'application/javascript',
  'text/html',
  'text/css',
  'application/json',
  'application/xml',
  'text/xml',
  'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
  ...sourceExtensions.map((extension) => `.${extension}`),
];

export function fileNameForUpload(name: string, mime: string): string {
  const cleaned = name.replace(/[\\/\u0000-\u001f\u007f]/g, '_').trim() || 'file';
  if (isAllowedUploadName(cleaned)) return cleaned;
  const ext = extensionByMime[mime];
  return ext ? `${cleaned}${ext}` : cleaned;
}

export function finishPickedFile(name: string, mime: string, blob: PickedFile['blob']): PickedFile {
  if (blob.size > maxUploadBytes) throw new Error('Choose a file smaller than 20 MiB.');
  const filename = fileNameForUpload(name, mime);
  if (!isAllowedUploadName(filename)) throw new Error(chooseFileHint);
  return { name: filename, mime, blob };
}

export function isAllowedBrowserFile(file: File): boolean {
  const mime = file.type || 'application/octet-stream';
  const name = fileNameForUpload(file.name || 'file', mime);
  return isAllowedUploadName(name) && file.size > 0 && file.size <= maxUploadBytes;
}

export function filesFromDataTransfer(data: DataTransfer | null | undefined): File[] {
  if (!data) return [];
  const fromFiles = Array.from(data.files ?? []);
  if (fromFiles.length) return fromFiles.filter(isAllowedBrowserFile);
  return Array.from(data.items ?? [])
    .filter((item) => item.kind === 'file')
    .map((item) => item.getAsFile())
    .filter((file): file is File => !!file && isAllowedBrowserFile(file));
}

export function pickedFromBrowserFile(file: File): PickedFile {
  const mime =
    file.type || (/\.md$/i.test(file.name) ? 'text/markdown' : 'application/octet-stream');
  return finishPickedFile(file.name || `file-${Date.now()}`, mime, file);
}

export function extensionForMime(mime: string): string {
  return extensionByMime[mime] ?? '.jpg';
}

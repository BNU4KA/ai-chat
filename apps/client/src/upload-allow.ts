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
  'application/vnd.openxmlformats-officedocument.wordprocessingml.document': '.docx',
};

const allowedName = /\.(pdf|txt|md|doc|docx|png|jpe?g|webp|gif)$/i;
export const maxUploadBytes = 20 * 1024 * 1024;
export const chooseFileHint =
  'Choose a photo (JPG, PNG, WebP, GIF), Word document (DOC, DOCX), PDF, TXT, or Markdown file.';

export const uploadFileTypes = [
  'image/jpeg',
  'image/png',
  'image/webp',
  'image/gif',
  'application/msword',
  'application/pdf',
  'text/plain',
  'text/markdown',
  'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
];

export function fileNameForUpload(name: string, mime: string): string {
  const cleaned = name.replace(/[\\/\u0000-\u001f\u007f]/g, '_').trim() || 'file';
  if (allowedName.test(cleaned)) return cleaned;
  const ext = extensionByMime[mime];
  return ext ? `${cleaned}${ext}` : cleaned;
}

export function finishPickedFile(name: string, mime: string, blob: PickedFile['blob']): PickedFile {
  if (blob.size > maxUploadBytes) throw new Error('Choose a file smaller than 20 MiB.');
  const filename = fileNameForUpload(name, mime);
  if (!allowedName.test(filename)) throw new Error(chooseFileHint);
  return { name: filename, mime, blob };
}

export function isAllowedBrowserFile(file: File): boolean {
  const mime = file.type || 'application/octet-stream';
  const name = fileNameForUpload(file.name || 'file', mime);
  return allowedName.test(name) && file.size > 0 && file.size <= maxUploadBytes;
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
  const mime = file.type || (/\.md$/i.test(file.name) ? 'text/markdown' : 'application/octet-stream');
  return finishPickedFile(file.name || `file-${Date.now()}`, mime, file);
}

export function extensionForMime(mime: string): string {
  return extensionByMime[mime] ?? '.jpg';
}

import { expect, it } from 'vitest';
import {
  fileNameForUpload,
  filesFromDataTransfer,
  isAllowedBrowserFile,
  pickedFromBrowserFile,
  uploadFileTypes,
} from './upload-allow';

it('keeps allowed extensions and adds a mime extension when missing', () => {
  expect(fileNameForUpload('notes.md', 'text/plain')).toBe('notes.md');
  expect(fileNameForUpload('shot', 'image/png')).toBe('shot.png');
});

it('accepts source and data files as text uploads', () => {
  for (const name of [
    'query.sql',
    'app.js',
    'page.html',
    'styles.css',
    'Program.cs',
    'note.xml',
    'data.json',
  ]) {
    const file = new File([new Uint8Array([1])], name, { type: 'application/octet-stream' });
    expect(isAllowedBrowserFile(file)).toBe(true);
    expect(pickedFromBrowserFile(file).name).toBe(name);
  }
  expect(uploadFileTypes).toEqual(
    expect.arrayContaining(['.sql', '.js', '.html', '.css', '.cs', '.xml', '.json']),
  );
});

it('accepts browser files that match the upload allow-list', () => {
  const ok = new File([new Uint8Array([1, 2, 3])], 'shot.png', { type: 'image/png' });
  const bad = new File([new Uint8Array([1])], 'virus.exe', { type: 'application/octet-stream' });
  expect(isAllowedBrowserFile(ok)).toBe(true);
  expect(isAllowedBrowserFile(bad)).toBe(false);
  expect(pickedFromBrowserFile(ok).name).toBe('shot.png');
  expect(
    filesFromDataTransfer({
      files: [] as unknown as FileList,
      items: [{ kind: 'file', getAsFile: () => ok }] as unknown as DataTransferItemList,
    } as DataTransfer).map((file) => file.name),
  ).toEqual(['shot.png']);
});

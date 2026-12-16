const documentExtensions = ['pdf', 'txt', 'md', 'doc', 'docx', 'png', 'jpg', 'jpeg', 'webp', 'gif'];

export const sourceExtensions = [
  'js',
  'jsx',
  'mjs',
  'cjs',
  'ts',
  'tsx',
  'html',
  'htm',
  'css',
  'scss',
  'sql',
  'cs',
  'xml',
  'json',
  'yaml',
  'yml',
  'py',
  'java',
  'go',
  'rs',
  'php',
  'sh',
  'vue',
];

const allowedUploadName = new RegExp(
  `\\.(${[...documentExtensions, ...sourceExtensions].join('|')})$`,
  'i',
);

export const unsupportedFileMessage =
  'Choose a photo (JPG, PNG, WebP, GIF), a Word document (DOC, DOCX), a PDF, or a text file (TXT, Markdown, JSON, XML, or source code).';

export function isAllowedUploadName(name: string): boolean {
  return allowedUploadName.test(name);
}

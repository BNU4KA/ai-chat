// Keep the assistant's description, dropping only standalone generated image labels.
export function imageCaption(text: string, streaming = false) {
  const lines = text.split('\n');
  return lines
    .filter((line, index) => {
      const plain = line.replace(/[*_`]/g, '').trim();
      if (/^(?:файл|file)\s*:\s*generated-\d+(?:-edited)*\.(?:png|jpe?g|webp|gif)\.?$/i.test(plain))
        return false;
      // Do not flash a filename while the final line is arriving in chunks.
      if (streaming && index === lines.length - 1) {
        const match = /^(?:файл|file)\s*:\s*(\S*)$/i.exec(plain);
        if (match) {
          const name = match[1]!.toLowerCase();
          if (
            'generated-'.startsWith(name) ||
            /^generated-\d+(?:-edited)*(?:\.[a-z]*)?$/.test(name)
          )
            return false;
        }
      }
      return true;
    })
    .join('\n')
    .trim();
}

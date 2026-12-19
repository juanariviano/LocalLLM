const chunkLength = 700;
const overlap = 80;

export function chunkDocument(content: string) {
  const characters = Array.from(content.replace(/\r\n?/g, '\n').trim());
  const chunks: string[] = [];

  for (let start = 0; start < characters.length;) {
    let end = Math.min(characters.length, start + chunkLength);
    if (end < characters.length) {
      const candidates = characters.slice(start + Math.floor(chunkLength * 0.7), end);
      const newline = candidates.lastIndexOf('\n');
      const boundary = newline >= 0 ? newline : candidates.lastIndexOf(' ');
      if (boundary >= 0) end -= candidates.length - boundary - 1;
    }

    const chunk = characters.slice(start, end).join('').trim();
    if (chunk) chunks.push(chunk);
    if (end === characters.length) break;
    start = end - overlap;
  }

  return chunks;
}

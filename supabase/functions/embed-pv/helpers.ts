// Pure helpers used by the embed-pv Edge Function and its Deno tests.

export function chunkText(text: string): string[] {
  const MAX_LEN = 1000;
  const OVERLAP = 120;
  const chunks: string[] = [];
  const pushChunk = (chunk: string) => {
    const trimmed = chunk.trim();
    if (trimmed.length > 50) {
      if (chunks.length >= 200) throw new Error("Document produces more than 200 index chunks");
      chunks.push(trimmed);
    }
  };

  const blocks = text
    .replace(/\r\n?/g, "\n")
    .split(/\n+/)
    .map((s) => s.trim())
    .filter(Boolean);

  let current = "";
  for (const block of blocks) {
    const pieces: string[] = [];
    if (block.length <= MAX_LEN) {
      pieces.push(block);
    } else {
      let rest = block;
      while (rest.length > MAX_LEN) {
        const cut = rest.lastIndexOf(" ", MAX_LEN);
        const at = cut > 200 ? cut : MAX_LEN;
        pieces.push(rest.slice(0, at).trim());
        rest = rest.slice(at).trim();
      }
      if (rest) pieces.push(rest);
    }
    for (const piece of pieces) {
      if (!current) {
        current = piece;
      } else if (current.length + piece.length + 1 <= MAX_LEN) {
        current += "\n" + piece;
      } else {
        pushChunk(current);
        current = current.slice(-OVERLAP) + "\n" + piece;
      }
    }
  }
  pushChunk(current);
  return chunks;
}

export function normalizeSearchQuery(query: string): string {
  return query.replace(/\s+/g, " ").trim().slice(0, 200);
}

export function hasWordAssociation(query: string): boolean {
  return normalizeSearchQuery(query).split(/\s+/).length > 1;
}

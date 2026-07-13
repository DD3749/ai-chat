export interface KnowledgeFileMeta {
  id: string;
  name: string;
  size: number;
  type: string;
  chunkCount: number;
  createdAt: number;
}

export interface KnowledgeChunk {
  id: string;
  fileId: string;
  fileName: string;
  index: number;
  text: string;
  createdAt: number;
}

export interface KnowledgeSearchHit extends KnowledgeChunk {
  score: number;
  matchedTerms: string[];
}

export const KNOWLEDGE_FILE_SIZE_LIMIT = 1024 * 1024;

const SUPPORTED_EXTENSIONS = [
  '.txt',
  '.md',
  '.json',
  '.csv',
  '.ts',
  '.tsx',
  '.js',
  '.jsx',
  '.css',
  '.html',
  '.xml',
  '.yaml',
  '.yml',
];

const STOP_WORDS = new Set([
  'the',
  'and',
  'for',
  'with',
  'this',
  'that',
  'what',
  'why',
  'how',
  'are',
  'is',
  'to',
  'of',
  'in',
  'on',
  'a',
  'an',
  '请',
  '帮',
  '我',
  '一下',
  '什么',
  '怎么',
  '如何',
  '为什么',
  '这个',
  '那个',
]);

export function isSupportedKnowledgeFile(file: Pick<File, 'name' | 'size' | 'type'>): boolean {
  const lowerName = file.name.toLowerCase();
  const supportedByExt = SUPPORTED_EXTENSIONS.some((ext) => lowerName.endsWith(ext));
  const supportedByMime = file.type.startsWith('text/') || file.type === 'application/json';
  return file.size <= KNOWLEDGE_FILE_SIZE_LIMIT && (supportedByExt || supportedByMime);
}

export function getKnowledgeFileSupportMessage(): string {
  return `仅支持 ${SUPPORTED_EXTENSIONS.join(', ')} 等文本文件，单文件不超过 1MB。`;
}

export function splitKnowledgeText(
  fileId: string,
  fileName: string,
  text: string,
  createdAt: number,
  chunkSize = 900,
  overlap = 120,
): KnowledgeChunk[] {
  const normalized = text.replace(/\r\n/g, '\n').trim();
  if (!normalized) return [];

  const chunks: KnowledgeChunk[] = [];
  let cursor = 0;
  let index = 0;

  while (cursor < normalized.length) {
    const end = Math.min(cursor + chunkSize, normalized.length);
    const slice = normalized.slice(cursor, end).trim();

    if (slice) {
      chunks.push({
        id: `${fileId}-${index}`,
        fileId,
        fileName,
        index,
        text: slice,
        createdAt,
      });
      index += 1;
    }

    if (end === normalized.length) break;
    cursor = Math.max(end - overlap, cursor + 1);
  }

  return chunks;
}

export function tokenizeQuery(query: string): string[] {
  const asciiTerms = query
    .toLowerCase()
    .match(/[a-z0-9_.$/-]{2,}/g) ?? [];
  const cjkTerms = query.match(/[\u4e00-\u9fa5]{2,}/g) ?? [];
  const terms = [...asciiTerms, ...cjkTerms]
    .map((term) => term.trim())
    .filter((term) => term.length > 1 && !STOP_WORDS.has(term));

  return [...new Set(terms)];
}

export function searchKnowledgeChunks(
  chunks: KnowledgeChunk[],
  query: string,
  limit = 4,
): KnowledgeSearchHit[] {
  const terms = tokenizeQuery(query);
  if (terms.length === 0) return [];

  return chunks
    .map((chunk): KnowledgeSearchHit => {
      const lowerText = chunk.text.toLowerCase();
      const matchedTerms = terms.filter((term) => lowerText.includes(term.toLowerCase()));
      const densityBonus = matchedTerms.reduce((total, term) => {
        const occurrences = lowerText.split(term.toLowerCase()).length - 1;
        return total + occurrences;
      }, 0);

      return {
        ...chunk,
        score: matchedTerms.length * 10 + densityBonus,
        matchedTerms,
      };
    })
    .filter((hit) => hit.score > 0)
    .sort((a, b) => b.score - a.score)
    .slice(0, limit);
}

export function buildKnowledgeContext(hits: KnowledgeSearchHit[]): string {
  if (hits.length === 0) return '';

  const body = hits
    .map((hit, index) => {
      const quote = hit.text.length > 900 ? `${hit.text.slice(0, 900)}...` : hit.text;
      return `[引用 ${index + 1}] 文件: ${hit.fileName}, 片段: ${hit.index + 1}\n${quote}`;
    })
    .join('\n\n');

  return [
    '你可以参考以下用户上传文件中的检索片段回答问题。',
    '如果片段不足以回答，请明确说明“上传文件中没有找到足够依据”。',
    body,
  ].join('\n\n');
}

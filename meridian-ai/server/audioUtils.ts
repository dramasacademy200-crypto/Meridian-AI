export interface DialogueTurn {
  speaker: string;
  text: string;
}

export interface TranscriptSegment {
  id: number;
  start: number;
  end: number;
  text: string;
  speaker?: string;
}

export function chunkLongFormText(text: string, maxChars = 1200): string[] {
  const normalized = text.replace(/\r\n/g, '\n').trim();
  if (!normalized) return [];
  if (normalized.length <= maxChars) return [normalized];

  const paragraphs = normalized.split(/\n{2,}/);
  const chunks: string[] = [];
  let current = '';

  const pushCurrent = () => {
    if (current.trim()) {
      chunks.push(current.trim());
      current = '';
    }
  };

  for (const para of paragraphs) {
    const trimmedPara = para.trim();
    if (!trimmedPara) continue;

    if (trimmedPara.length <= maxChars) {
      if (current && current.length + 2 + trimmedPara.length > maxChars) {
        pushCurrent();
      }
      current = current ? `${current}\n\n${trimmedPara}` : trimmedPara;
      continue;
    }

    // Split oversized paragraph by sentence boundaries
    const sentences = trimmedPara.match(/[^.!?]+[.!?]+(?:\s+|$)|[^.!?]+$/g) || [trimmedPara];
    for (const sentence of sentences) {
      const s = sentence.trim();
      if (!s) continue;
      if (s.length > maxChars) {
        pushCurrent();
        // Hard split on word boundaries if single sentence exceeds maxChars
        let wordsBuf = '';
        for (const word of s.split(/\s+/)) {
          if (wordsBuf && wordsBuf.length + 1 + word.length > maxChars) {
            chunks.push(wordsBuf.trim());
            wordsBuf = word;
          } else {
            wordsBuf = wordsBuf ? `${wordsBuf} ${word}` : word;
          }
        }
        if (wordsBuf.trim()) chunks.push(wordsBuf.trim());
        continue;
      }

      if (current && current.length + 1 + s.length > maxChars) {
        pushCurrent();
      }
      current = current ? `${current} ${s}` : s;
    }
    pushCurrent();
  }

  pushCurrent();
  return chunks;
}

export function parseMultiSpeakerScript(script: string): DialogueTurn[] {
  const lines = script.replace(/\r\n/g, '\n').split('\n');
  const turns: DialogueTurn[] = [];
  const lineRegex = /^([A-Za-z0-9 _.-]{1,40}):\s*(.+)$/;

  for (const rawLine of lines) {
    const line = rawLine.trim();
    if (!line) continue;
    const match = line.match(lineRegex);
    if (match) {
      turns.push({ speaker: match[1].trim(), text: match[2].trim() });
    } else if (turns.length > 0) {
      turns[turns.length - 1].text += ` ${line}`;
    } else {
      turns.push({ speaker: 'Narrator', text: line });
    }
  }
  return turns;
}

export function extractWavDataChunk(wav: Buffer): { header: Buffer; data: Buffer } {
  if (wav.length < 44 || wav.toString('ascii', 0, 4) !== 'RIFF' || wav.toString('ascii', 8, 12) !== 'WAVE') {
    throw new Error('Invalid WAV buffer');
  }
  let offset = 12;
  while (offset + 8 <= wav.length) {
    const chunkId = wav.toString('ascii', offset, offset + 4);
    const chunkSize = wav.readUInt32LE(offset + 4);
    if (chunkId === 'data') {
      const dataStart = offset + 8;
      const dataEnd = Math.min(wav.length, dataStart + chunkSize);
      return {
        header: wav.subarray(0, dataStart),
        data: wav.subarray(dataStart, dataEnd),
      };
    }
    offset += 8 + chunkSize + (chunkSize % 2);
  }
  // Fallback standard 44-byte header
  return {
    header: wav.subarray(0, 44),
    data: wav.subarray(44),
  };
}

export function concatenateWavBuffers(buffers: Buffer[]): Buffer {
  if (buffers.length === 0) {
    throw new Error('Cannot concatenate empty WAV list');
  }
  if (buffers.length === 1) return buffers[0];

  const first = extractWavDataChunk(buffers[0]);
  const dataParts: Buffer[] = [first.data];
  for (let i = 1; i < buffers.length; i++) {
    const next = extractWavDataChunk(buffers[i]);
    dataParts.push(next.data);
  }

  const combinedData = Buffer.concat(dataParts);
  const header = Buffer.from(first.header);
  const totalFileSizeMinus8 = header.length - 8 + combinedData.length;
  header.writeUInt32LE(totalFileSizeMinus8, 4);
  header.writeUInt32LE(combinedData.length, header.length - 4);
  return Buffer.concat([header, combinedData]);
}

export function estimateWavDurationSeconds(wav: Buffer): number | null {
  try {
    if (wav.length < 44 || wav.toString('ascii', 0, 4) !== 'RIFF') return null;
    const byteRate = wav.readUInt32LE(28);
    if (!byteRate) return null;
    const { data } = extractWavDataChunk(wav);
    return Number((data.length / byteRate).toFixed(2));
  } catch {
    return null;
  }
}

export function formatSrtTime(seconds: number): string {
  const safe = Math.max(0, seconds);
  const hrs = Math.floor(safe / 3600);
  const mins = Math.floor((safe % 3600) / 60);
  const secs = Math.floor(safe % 60);
  const ms = Math.round((safe - Math.floor(safe)) * 1000);
  const pad = (n: number, len = 2) => String(n).padStart(len, '0');
  return `${pad(hrs)}:${pad(mins)}:${pad(secs)},${pad(ms, 3)}`;
}

export function formatVttTime(seconds: number): string {
  return formatSrtTime(seconds).replace(',', '.');
}

export function formatSegmentsToSrt(segments: TranscriptSegment[]): string {
  return segments
    .map((seg, idx) => {
      const prefix = seg.speaker ? `[${seg.speaker}] ` : '';
      return `${idx + 1}\n${formatSrtTime(seg.start)} --> ${formatSrtTime(seg.end)}\n${prefix}${seg.text.trim()}\n`;
    })
    .join('\n');
}

export function formatSegmentsToVtt(segments: TranscriptSegment[]): string {
  const body = segments
    .map((seg) => {
      const prefix = seg.speaker ? `<v ${seg.speaker}>` : '';
      return `${formatVttTime(seg.start)} --> ${formatVttTime(seg.end)}\n${prefix}${seg.text.trim()}\n`;
    })
    .join('\n');
  return `WEBVTT\n\n${body}`;
}

export function applyPronunciationDictionary(
  text: string,
  entries: Array<{ term: string; replacement: string }>
): string {
  let out = text;
  for (const entry of entries) {
    if (!entry.term.trim() || !entry.replacement.trim()) continue;
    const escaped = entry.term.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    out = out.replace(new RegExp(`\\b${escaped}\\b`, 'g'), entry.replacement);
  }
  return out;
}

// 상대와 주고받는 메시지 한 건. 텍스트, 파일, 알림, ping/pong을 이 클래스로 나타낸다. (영상은 Message가 아니라 UdpConnection이 스트림으로 다룬다)
// 큰 메시지는 MessageTransfer가 조각(chunk)으로 나누어 보내고, 받는 쪽에서 다시 합친다.

export type MessageType = "ping" | "pong" | "text" | "file" | "notice";

const MESSAGE_TYPES: readonly MessageType[] = ["ping", "pong", "text", "file", "notice"];

export const MAX_NAME_LENGTH = 255;
export const MAX_MIME_LENGTH = 100;
/** 조각 하나에 담는 내용의 최대 바이트 수 */
export const CHUNK_SIZE = 16 * 1024;
/** 조각 수의 상한 (정수 범위 검사용). 메시지 크기는 제한하지 않는다. */
export const MAX_CHUNK_COUNT = 2 ** 31 - 1;
/** 조각으로 나누지 않고 한 번에 받는 문자열의 최대 길이 */
const MAX_TEXT_LENGTH = 1024 * 1024;
/** 알림 문자열의 최대 길이 */
const MAX_NOTICE_LENGTH = 256;

/** 조각 정보. 같은 메시지의 조각은 id가 같고, index는 0부터 total - 1까지다. */
export interface ChunkInfo {
  id: string;
  index: number;
  total: number;
}

/** ping·pong: 보낸 시각(number) / text, notice: 문자열 / file: 바이너리 */
export type MessageData = number | string | ArrayBuffer;

/** 전송 형식의 머리말. 문자열 메시지는 data까지 담고, 바이너리 메시지는 data를 뒤에 따로 붙인다. */
interface Header {
  t: MessageType;
  s: number;
  n: string | null;
  m: string | null;
  c: ChunkInfo | null;
  d?: number | string | null;
}

export class Message {
  private constructor(
    readonly type: MessageType,
    readonly data: MessageData,
    /** ping·pong: 0 / text, notice: 문자열 길이 / file: 바이트 수 / 조각: 조각 안의 바이트 수 */
    readonly size: number,
    /** file만 값이 있다 */
    readonly name: string | null,
    /** file만 값이 있다 */
    readonly mime: string | null,
    /** 조각이면 조각 정보, 아니면 null */
    readonly chunk: ChunkInfo | null,
  ) {}

  static ping(t: number): Message {
    return new Message("ping", t, 0, null, null, null);
  }

  static pong(t: number): Message {
    return new Message("pong", t, 0, null, null, null);
  }

  static text(data: string): Message {
    return new Message("text", data, data.length, null, null, null);
  }

  static file(data: ArrayBuffer, name: string, mime: string): Message {
    return new Message("file", data, data.byteLength, name.slice(0, MAX_NAME_LENGTH), mime.slice(0, MAX_MIME_LENGTH), null);
  }

  /** 앱 알림 한 건 (예: "screen:off"). 받는 쪽이 문자열을 보고 처리한다. */
  static notice(text: string): Message {
    return new Message("notice", text, text.length, null, null, null);
  }

  /** 큰 text/file 메시지의 조각 하나. 내용(data)은 원래 메시지의 바이트 일부다. */
  static piece(original: Message, data: ArrayBuffer, chunk: ChunkInfo): Message {
    return new Message(original.type, data, data.byteLength, original.name, original.mime, chunk);
  }

  /** 전송용으로 바꾼다. 바이너리 내용이 있으면 ArrayBuffer, 아니면 JSON 문자열이다. */
  serialize(): string | ArrayBuffer {
    const header: Header = { t: this.type, s: this.size, n: this.name, m: this.mime, c: this.chunk };
    if (!(this.data instanceof ArrayBuffer)) {
      header.d = this.data;
      return JSON.stringify(header);
    }
    const head: Uint8Array = new TextEncoder().encode(JSON.stringify(header));
    const out = new Uint8Array(4 + head.byteLength + this.data.byteLength);
    new DataView(out.buffer).setUint32(0, head.byteLength);
    out.set(head, 4);
    out.set(new Uint8Array(this.data), 4 + head.byteLength);
    return out.buffer;
  }

  /** 상대가 보낸 값을 검사하며 Message로 되돌린다. 형식이 맞지 않으면 예외. */
  static deserialize(raw: string | ArrayBuffer): Message {
    if (typeof raw === "string") return fromHeader(parseHeader(raw), null);
    if (raw.byteLength < 4) throw new Error("메시지가 너무 짧음");
    const headLen: number = new DataView(raw).getUint32(0);
    if (headLen > raw.byteLength - 4) throw new Error("머리말 길이가 맞지 않음");
    const header: Header = parseHeader(new TextDecoder().decode(new Uint8Array(raw, 4, headLen)));
    return fromHeader(header, raw.slice(4 + headLen));
  }
}

function parseHeader(text: string): Header {
  let o: unknown;
  try {
    o = JSON.parse(text);
  } catch {
    throw new Error("JSON이 아님");
  }
  if (!o || typeof o !== "object") throw new Error("머리말이 객체가 아님");
  const r = o as Record<string, unknown>;
  const t = r.t;
  if (typeof t !== "string" || !MESSAGE_TYPES.includes(t as MessageType)) throw new Error("알 수 없는 type");
  if (typeof r.s !== "number" || !Number.isSafeInteger(r.s) || r.s < 0) throw new Error("size가 올바르지 않음");
  const n = r.n ?? null;
  const m = r.m ?? null;
  if (n !== null && (typeof n !== "string" || n.length > MAX_NAME_LENGTH)) throw new Error("name이 올바르지 않음");
  if (m !== null && (typeof m !== "string" || m.length > MAX_MIME_LENGTH)) throw new Error("mime이 올바르지 않음");
  return {
    t: t as MessageType,
    s: r.s,
    n,
    m,
    c: toChunk(r.c ?? null),
    d: r.d as number | string | null | undefined,
  };
}

function toChunk(c: unknown): ChunkInfo | null {
  if (c === null) return null;
  if (typeof c !== "object") throw new Error("chunk가 올바르지 않음");
  const { id, index, total } = c as Record<string, unknown>;
  if (typeof id !== "string" || id.length === 0 || id.length > 64) throw new Error("chunk id가 올바르지 않음");
  if (typeof index !== "number" || typeof total !== "number") throw new Error("chunk 번호가 올바르지 않음");
  if (!Number.isSafeInteger(index) || !Number.isSafeInteger(total)) throw new Error("chunk 번호가 올바르지 않음");
  if (total < 1 || total > MAX_CHUNK_COUNT || index < 0 || index >= total) throw new Error("chunk 범위가 올바르지 않음");
  return { id, index, total };
}

/** 검사한 머리말과 (있으면) 바이너리 내용으로 Message를 만든다. 생성자는 private이라 같은 파일의 static으로 만든다. */
function fromHeader(h: Header, binary: ArrayBuffer | null): Message {
  switch (h.t) {
    case "ping":
    case "pong": {
      if (typeof h.d !== "number" || !Number.isFinite(h.d) || binary) throw new Error("ping/pong data가 올바르지 않음");
      return h.t === "ping" ? Message.ping(h.d) : Message.pong(h.d);
    }
    case "text": {
      if (h.c) return pieceFrom(h, binary);
      if (typeof h.d !== "string" || h.d.length > MAX_TEXT_LENGTH || binary) throw new Error("text data가 올바르지 않음");
      return Message.text(h.d);
    }
    case "file": {
      if (!binary || h.n === null || h.n.length === 0) throw new Error("file 정보가 올바르지 않음");
      if (h.c) return pieceFrom(h, binary);
      if (binary.byteLength !== h.s) throw new Error("file 크기가 맞지 않음");
      return Message.file(binary, h.n, h.m ?? "");
    }
    case "notice": {
      if (typeof h.d !== "string" || h.d.length === 0 || h.d.length > MAX_NOTICE_LENGTH || binary || h.c) {
        throw new Error("notice data가 올바르지 않음");
      }
      return Message.notice(h.d);
    }
  }
}

function pieceFrom(h: Header, binary: ArrayBuffer | null): Message {
  if (!binary || !h.c || binary.byteLength !== h.s) throw new Error("조각 크기가 맞지 않음");
  const base: Message = h.t === "text" ? Message.text("") : Message.file(new ArrayBuffer(0), h.n ?? "-", h.m ?? "");
  return Message.piece(base, binary, h.c);
}

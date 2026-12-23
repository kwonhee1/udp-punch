// 큰 메시지를 조각으로 나누어 보내고, 받은 조각을 다시 합친다. TcpConnection 위에서 동작한다.

import type { DataPunchConnection } from "./data-punch-connection";
import { newId } from "./identity";
import { CHUNK_SIZE, Message, type ChunkInfo } from "./message";

/** 동시에 합치는 중인 메시지 수 */
const MAX_ASSEMBLIES = 8;
/** 조각이 이 시간 동안 오지 않으면 합치던 메시지를 버린다 */
const ASSEMBLY_IDLE_MS = 30_000;

interface Assembly {
  type: "text" | "file";
  name: string | null;
  mime: string | null;
  total: number;
  /** 받은 조각. 번호 → 내용 (받은 만큼만 메모리를 쓴다) */
  parts: Map<number, ArrayBuffer>;
  received: number;
  bytes: number;
  timer: ReturnType<typeof setTimeout>;
}

export class MessageTransfer {
  private handler: ((message: Message) => void) | null = null;
  private readonly sending = new Set<Message>();
  private readonly cancelled = new Set<Message>();
  private readonly assemblies = new Map<string, Assembly>();

  constructor(private readonly connection: DataPunchConnection) {
    connection.handle((message: Message): void => this.receive(message));
  }

  /** 메시지를 보낸다. 크면 조각으로 나누어 보내고, 조각을 보낼 때마다 onProgress(보낸 바이트, 전체 바이트)를 부른다. */
  async send(message: Message, onProgress?: (sent: number, total: number) => void): Promise<void> {
    const bytes: Uint8Array | null = toBytes(message);
    if (bytes === null || bytes.byteLength <= CHUNK_SIZE) {
      await this.connection.send(message);
      onProgress?.(bytes?.byteLength ?? 0, bytes?.byteLength ?? 0);
      return;
    }
    const total: number = Math.ceil(bytes.byteLength / CHUNK_SIZE);
    const id: string = newId();
    this.sending.add(message);
    try {
      for (let index = 0; index < total; index++) {
        if (this.cancelled.has(message)) throw new Error("취소됨");
        const part: ArrayBuffer = bytes.slice(index * CHUNK_SIZE, (index + 1) * CHUNK_SIZE).buffer;
        await this.connection.send(Message.piece(message, part, { id, index, total }));
        onProgress?.(Math.min((index + 1) * CHUNK_SIZE, bytes.byteLength), bytes.byteLength);
      }
    } finally {
      this.sending.delete(message);
      this.cancelled.delete(message);
    }
  }

  /** 보내는 중인 메시지를 멈춘다. 남은 조각은 보내지 않고, send는 예외로 끝난다. */
  cancel(message: Message): void {
    if (this.sending.has(message)) this.cancelled.add(message);
  }

  /** 완성된 메시지를 받을 함수를 등록한다 */
  handle(handler: (message: Message) => void): void {
    this.handler = handler;
  }

  /** 합치던 메시지를 모두 버린다 (연결을 닫을 때) */
  dispose(): void {
    for (const a of this.assemblies.values()) clearTimeout(a.timer);
    this.assemblies.clear();
    this.handler = null;
  }

  private receive(message: Message): void {
    if (!message.chunk) {
      this.handler?.(message);
      return;
    }
    const done: Message | null = this.add(message, message.chunk);
    if (done) this.handler?.(done);
  }

  /** 조각 하나를 더한다. 마지막 조각이면 합친 메시지를 돌려준다. */
  private add(piece: Message, chunk: ChunkInfo): Message | null {
    if (!(piece.data instanceof ArrayBuffer) || (piece.type !== "text" && piece.type !== "file")) return null;
    let a: Assembly | undefined = this.assemblies.get(chunk.id);
    if (!a) {
      if (this.assemblies.size >= MAX_ASSEMBLIES) return null;
      a = {
        type: piece.type,
        name: piece.name,
        mime: piece.mime,
        total: chunk.total,
        parts: new Map<number, ArrayBuffer>(),
        received: 0,
        bytes: 0,
        timer: setTimeout(() => this.assemblies.delete(chunk.id), ASSEMBLY_IDLE_MS),
      };
      this.assemblies.set(chunk.id, a);
    }
    // 같은 id의 조각은 처음 받은 조각과 같은 메시지여야 한다
    if (a.type !== piece.type || a.total !== chunk.total || a.parts.has(chunk.index)) return null;
    a.parts.set(chunk.index, piece.data);
    a.received++;
    a.bytes += piece.data.byteLength;
    clearTimeout(a.timer);
    a.timer = setTimeout(() => this.assemblies.delete(chunk.id), ASSEMBLY_IDLE_MS);
    if (a.received < a.total) return null;
    this.drop(chunk.id);
    return join(a);
  }

  private drop(id: string): void {
    const a: Assembly | undefined = this.assemblies.get(id);
    if (a) clearTimeout(a.timer);
    this.assemblies.delete(id);
  }
}

/** 조각으로 나눌 수 있는 메시지(text, file)의 내용을 바이트로 바꾼다. 나눌 수 없는 메시지는 null. */
function toBytes(message: Message): Uint8Array | null {
  if (message.type === "file" && message.data instanceof ArrayBuffer) return new Uint8Array(message.data);
  if (message.type === "text" && typeof message.data === "string") return new TextEncoder().encode(message.data);
  return null;
}

function join(a: Assembly): Message {
  const out = new Uint8Array(a.bytes);
  let offset = 0;
  for (let i = 0; i < a.total; i++) {
    const p = a.parts.get(i);
    if (!p) continue;
    out.set(new Uint8Array(p), offset);
    offset += p.byteLength;
  }
  if (a.type === "text") return Message.text(new TextDecoder().decode(out));
  return Message.file(out.buffer, a.name ?? "이름 없음", a.mime ?? "");
}

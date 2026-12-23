// 상대 한 명과의 연결이 지켜야 할 약속. 어떤 방식(DataChannel, 영상 등)인지는 구현체가 정한다.

import type { Message } from "./message";

export interface Connection<T extends Message> {
  /** 메시지 하나를 보낸다. 보낼 수 없으면(버퍼가 가득 찬 동안) 여유가 생길 때까지 기다린다. 연결이 끊겼으면 예외 */
  send(message: T): Promise<void>;
  /** 받은 메시지를 처리할 함수를 등록한다. 등록 전에 도착한 메시지는 등록할 때 한꺼번에 넘긴다. */
  handle(handler: (message: T) => void): void;
  /** 살아 있는지 */
  isArrive(): boolean;
  /** 연결을 닫고 리소스를 정리한다 */
  close(): void;
}

/** 순서와 전달이 보장되는 연결 (DataChannel) */
export interface TcpConnection extends Connection<Message> {}

/** 순서와 전달을 보장하지 않는 실시간 연결 (영상) */
export interface UdpConnection extends Connection<Message> {}

/** 연결 종류별 인터페이스. 새 종류는 여기에 한 줄을 추가한다. */
export interface ConnectionTypes {
  tcp: TcpConnection;
  udp: UdpConnection;
}

export type ConnectionType = keyof ConnectionTypes;

/** 종류가 빠지면 컴파일 에러가 난다 */
const TYPE_FLAGS: Record<ConnectionType, true> = { tcp: true, udp: true };

/** 런타임에서 쓰는 종류 목록 (상대가 보낸 값 검사용) */
export const CONNECTION_TYPES: readonly ConnectionType[] = Object.keys(TYPE_FLAGS) as ConnectionType[];

export type JsonRpcId = number | string;
export type JsonValue = null | boolean | number | string | JsonValue[] | { [key: string]: JsonValue };

export const REVERSE_REQUEST_DISMISSED = Symbol("reverse-request-dismissed");
export type ReverseRequestResult = JsonValue | typeof REVERSE_REQUEST_DISMISSED;

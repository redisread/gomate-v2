/**
 * Shared local storage layer (task #76): storage abstraction, table/key
 * schema, merge rules, sync algorithms and the send queue. Pure TypeScript —
 * no nsh, DOM or native imports — consumed by the app on every platform.
 */

export * from "./store";
export * from "./memory-store";
export * from "./native-store";
export * from "./idb-store";
export * from "./keys";
export * from "./merge";
export * from "./repository";
export * from "./sync";
export * from "./outbox-model";
export * from "./outbox";
export * from "./client";

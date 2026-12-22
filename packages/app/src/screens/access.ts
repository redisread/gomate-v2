/** Lazy getter passed into extracted screens so JSX reads stay reactive. */
export type Accessor<T> = () => T;

/** Reactive signal passed as a prop when the screen both reads and updates it. */
export interface SignalBox<T> {
  (): T;
  set(value: T): void;
}

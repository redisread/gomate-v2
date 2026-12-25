export interface RequestSequence {
  next(): number;
  isCurrent(value: number): boolean;
  reset(): void;
}

export function createRequestSequence(): RequestSequence {
  let current = 0;
  return {
    next(): number {
      current += 1;
      return current;
    },
    isCurrent(value: number): boolean {
      return value === current;
    },
    reset(): void {
      current += 1;
    },
  };
}

export class DataError extends Error {
  constructor(readonly code: "not_found" | "conflict" | "invalid_input", message: string) {
    super(message);
  }
}

export function required<T>(value: T | undefined, label: string): T {
  if (value === undefined) throw new DataError("not_found", label + " was not found.");
  return value;
}

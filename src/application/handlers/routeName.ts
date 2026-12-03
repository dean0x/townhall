export function constructorName(value: unknown): string | undefined {
  if (typeof value !== 'object' || value === null) {
    return undefined;
  }

  const name = value.constructor?.name;
  return typeof name === 'string' ? name : undefined;
}

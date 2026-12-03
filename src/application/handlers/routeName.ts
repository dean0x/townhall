export function constructorName(value: unknown): string | undefined {
  switch (typeof value) {
    case 'object': {
      const name = value?.constructor?.name;
      return typeof name === 'string' ? name : undefined;
    }
    case 'function':
      return 'Function';
    case 'string':
      return 'String';
    case 'number':
      return 'Number';
    case 'boolean':
      return 'Boolean';
    case 'bigint':
      return 'BigInt';
    case 'symbol':
      return 'Symbol';
    case 'undefined':
      return undefined;
  }
}

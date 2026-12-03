// Call a typed API with raw input to test its run-time validation.
export function callWithUncheckedArgs<TArgs extends unknown[], TResult>(
  method: (...args: TArgs) => TResult,
  receiver: unknown,
  args: readonly unknown[]
): TResult {
  return Reflect.apply(method, receiver, args);
}

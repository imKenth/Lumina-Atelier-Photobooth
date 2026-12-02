export function runSingleFlight(ref, key, operation) {
  if (ref.current?.key === key) return ref.current.promise;

  const promise = Promise.resolve()
    .then(operation)
    .finally(() => {
      if (ref.current?.promise === promise) ref.current = null;
    });
  ref.current = { key, promise };
  return promise;
}

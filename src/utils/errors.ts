/** Message of a caught value. Anything can be thrown, so `catch` gives `unknown`. */
export const errorMessage = (error: unknown, fallback = 'Unknown error'): string => {
  if (typeof error === 'string') return error || fallback;
  const { message, code } = (error ?? {}) as { message?: unknown; code?: unknown };
  return String(message || code || fallback);
};

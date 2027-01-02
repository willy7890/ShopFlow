const startupAt = typeof performance === 'undefined' ? Date.now() : performance.now()

function now() {
  return typeof performance === 'undefined' ? Date.now() : performance.now()
}

export function markStartup(name: string) {
  if (__DEV__) {
    console.info(`[ShopFlow startup] ${name}: ${(now() - startupAt).toFixed(1)} ms`)
  }
}

export async function measureStartup<T>(name: string, operation: () => Promise<T>): Promise<T> {
  if (!__DEV__) return operation()
  const startedAt = now()
  try {
    return await operation()
  } finally {
    console.info(`[ShopFlow startup] ${name}: ${(now() - startedAt).toFixed(1)} ms`)
  }
}

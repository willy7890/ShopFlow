const development = import.meta.env.DEV && import.meta.env.MODE !== 'test'
const startupAt = typeof performance === 'undefined' ? 0 : performance.now()
const longTasks: PerformanceEntry[] = []
let largestContentfulPaint = 0
let reported = false

export function markStartup(name: string) {
  if (!development || typeof performance === 'undefined') return
  console.info(`[ShopFlow startup] ${name}: ${(performance.now() - startupAt).toFixed(1)} ms`)
}

export async function measureStartup<T>(name: string, operation: () => Promise<T>): Promise<T> {
  if (!development || typeof performance === 'undefined') return operation()
  const startedAt = performance.now()
  try {
    return await operation()
  } finally {
    console.info(`[ShopFlow startup] ${name}: ${(performance.now() - startedAt).toFixed(1)} ms`)
  }
}

export function measureStartupSync<T>(name: string, operation: () => T): T {
  if (!development || typeof performance === 'undefined') return operation()
  const startedAt = performance.now()
  try {
    return operation()
  } finally {
    console.info(`[ShopFlow startup] ${name}: ${(performance.now() - startedAt).toFixed(1)} ms`)
  }
}

export function startStartupDiagnostics() {
  if (!development || typeof window === 'undefined' || typeof PerformanceObserver === 'undefined') return

  try {
    new PerformanceObserver((list) => {
      for (const entry of list.getEntries()) largestContentfulPaint = Math.max(largestContentfulPaint, entry.startTime)
    }).observe({ type: 'largest-contentful-paint', buffered: true })
  } catch {
    // The browser may not expose Largest Contentful Paint.
  }

  try {
    new PerformanceObserver((list) => longTasks.push(...list.getEntries())).observe({ type: 'longtask', buffered: true })
  } catch {
    // Long-task timing is optional and is not available in every browser.
  }

  const report = () => {
    if (reported) return
    reported = true
    const navigation = performance.getEntriesByType('navigation')[0] as PerformanceNavigationTiming | undefined
    const paint = performance.getEntriesByType('paint')
    const firstContentfulPaint = paint.find((entry) => entry.name === 'first-contentful-paint')?.startTime
    const localResources = (performance.getEntriesByType('resource') as PerformanceResourceTiming[])
      .filter((entry) => new URL(entry.name, location.href).origin === location.origin)
    const scripts = localResources.filter((entry) => entry.initiatorType === 'script' || new URL(entry.name, location.href).pathname.endsWith('.js'))
    const now = performance.now()
    let quietSince = firstContentfulPaint
    if (quietSince !== undefined) {
      for (const task of longTasks.sort((a, b) => a.startTime - b.startTime)) {
        if (task.startTime > quietSince + 5000) break
        if (task.startTime + task.duration > quietSince) quietSince = task.startTime + task.duration
      }
    }
    const interactiveEstimate = quietSince !== undefined && quietSince + 5000 <= now ? quietSince + 5000 : null
    const scriptBytes = scripts.reduce((sum, entry) => sum + (entry.transferSize || 0), 0)
    const resourceSummary = localResources.reduce<Record<string, PerformanceResourceTiming[]>>((groups, entry) => {
      if (!groups[entry.initiatorType]) groups[entry.initiatorType] = []
      groups[entry.initiatorType].push(entry)
      return groups
    }, {})

    console.info('[ShopFlow startup] browser metrics', {
      documentResponseMs: navigation ? Number((navigation.responseEnd - navigation.responseStart).toFixed(1)) : null,
      documentLoadMs: navigation?.loadEventEnd ? Number(navigation.loadEventEnd.toFixed(1)) : null,
      domInteractiveMs: navigation?.domInteractive ? Number(navigation.domInteractive.toFixed(1)) : null,
      domContentLoadedMs: navigation?.domContentLoadedEventEnd ? Number(navigation.domContentLoadedEventEnd.toFixed(1)) : null,
      javascriptResourceCount: scripts.length,
      javascriptTransferBytes: scriptBytes,
      javascriptLongestDownloadMs: scripts.length ? Number(Math.max(...scripts.map((entry) => entry.duration)).toFixed(1)) : null,
      localResourcesByType: Object.fromEntries(Object.keys(resourceSummary).map((type) => {
        const entries = resourceSummary[type]
        return [type, {
          count: entries.length,
          transferBytes: entries.reduce((sum, entry) => sum + (entry.transferSize || 0), 0),
          longestDurationMs: Number(Math.max(...entries.map((entry) => entry.duration)).toFixed(1)),
        }]
      })),
      firstContentfulPaintMs: firstContentfulPaint === undefined ? null : Number(firstContentfulPaint.toFixed(1)),
      largestContentfulPaintMs: largestContentfulPaint ? Number(largestContentfulPaint.toFixed(1)) : null,
      mainThreadLongTaskCount: longTasks.length,
      mainThreadLongTaskMs: Number(longTasks.reduce((sum, task) => sum + task.duration, 0).toFixed(1)),
      mainThreadQuietTtiEstimateMs: interactiveEstimate === null ? null : Number(interactiveEstimate.toFixed(1)),
    })
  }

  if (document.readyState === 'complete') window.setTimeout(report, 10_000)
  else window.addEventListener('load', () => window.setTimeout(report, 10_000), { once: true })
}

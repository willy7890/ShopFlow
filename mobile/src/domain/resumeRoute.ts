const TAB_ROUTES = [
  '/(tabs)',
  '/(tabs)/pos',
  '/(tabs)/products',
  '/(tabs)/inventory',
  '/(tabs)/management',
  '/(tabs)/accounts',
  '/(tabs)/purchases',
  '/(tabs)/cashbook',
  '/(tabs)/reports',
  '/(tabs)/assistant',
  '/(tabs)/sales',
  '/(tabs)/sync',
] as const

export type ResumeRoute = (typeof TAB_ROUTES)[number]

export function resumeRouteFromSegments(segments: readonly string[]): ResumeRoute | null {
  if (segments[0] !== '(tabs)') return null
  const route = segments.length < 2 || segments[1] === 'index'
    ? '/(tabs)'
    : `/(tabs)/${segments.slice(1).join('/')}`
  return isResumeRoute(route) ? route : null
}

export function isResumeRoute(value: string | null | undefined): value is ResumeRoute {
  return TAB_ROUTES.some((route) => route === value)
}

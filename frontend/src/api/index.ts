import { httpApi } from './http'
import type { Api } from './api'

export const api: Api = httpApi
export type { Api } from './api'
export * from './types'

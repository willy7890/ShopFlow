import type { ComponentProps } from 'react'
import type { LucideIcon } from 'lucide-react-native'

export const APP_ICON_SIZE = 20
export const APP_ICON_STROKE_WIDTH = 2

type AppIconProps = {
  icon: LucideIcon
  size?: number
  color: string
  strokeWidth?: number
} & Omit<ComponentProps<LucideIcon>, 'size' | 'color' | 'strokeWidth' | 'icon'>

/** Single place enforcing consistent Lucide sizing/stroke across the app. */
export function AppIcon({ icon: Icon, size = APP_ICON_SIZE, color, strokeWidth = APP_ICON_STROKE_WIDTH, ...props }: AppIconProps) {
  return <Icon size={size} color={color} strokeWidth={strokeWidth} {...props} />
}

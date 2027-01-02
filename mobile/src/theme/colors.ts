import { createContext, useContext } from 'react'

export interface ThemeColors {
  accent: string
  accentPressed: string
  accentSurface: string
  accentBorder: string
  accentText: string
  background: string
  surface: string
  surfaceMuted: string
  text: string
  muted: string
  border: string
  danger: string
  success: string
  tab: string
}

export const themeColors: Record<'light' | 'dark', ThemeColors> = {
  light: {
    accent: '#FF6A00',
    accentPressed: '#D96312',
    accentSurface: '#FFF5EC',
    accentBorder: '#F9D7BB',
    accentText: '#8E4B19',
    background: '#FFFFFF',
    surface: '#FFFFFF',
    surfaceMuted: '#F6F7F9',
    text: '#17191C',
    muted: '#667085',
    border: '#E4E7EC',
    danger: '#B42318',
    success: '#067647',
    tab: '#667085',
  },
  dark: {
    accent: '#FF6A00',
    accentPressed: '#E05D00',
    accentSurface: '#2A1A0E',
    accentBorder: '#5C2E0B',
    accentText: '#FF9D52',
    background: '#171A1D',
    surface: '#23272B',
    surfaceMuted: '#2D3237',
    text: '#F2F4F7',
    muted: '#ADB4BE',
    border: '#3D444B',
    danger: '#FDA29B',
    success: '#6CE9A6',
    tab: '#A0A8B5',
  },
}

export interface ThemeContextValue {
  mode: 'light' | 'dark'
  colors: ThemeColors
  setMode: (mode: 'light' | 'dark') => void
  toggleMode: () => Promise<void>
}

export const ThemeContext = createContext<ThemeContextValue>({
  mode: 'light',
  colors: themeColors.light,
  setMode: () => undefined,
  toggleMode: async () => undefined,
})

export function useTheme(): ThemeContextValue {
  return useContext(ThemeContext)
}

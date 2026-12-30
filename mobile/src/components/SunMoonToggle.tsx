import { Pressable, StyleSheet } from 'react-native'
import { Moon, Sun } from 'lucide-react-native'
import { useTheme } from '@/src/theme/colors'

export function SunMoonToggle({
  isDark,
  onToggle,
}: {
  isDark: boolean
  onToggle: () => void
}) {
  const { colors } = useTheme()

  return (
    <Pressable
      accessibilityRole="switch"
      accessibilityState={{ checked: isDark }}
      accessibilityLabel={isDark ? 'Badili kwenda mwanga' : 'Badili kwenda giza'}
      hitSlop={6}
      onPress={onToggle}
      style={({ pressed }) => [
        styles.button,
        {
          backgroundColor: colors.surface,
          borderColor: colors.border,
        },
        pressed && styles.pressed,
      ]}
    >
      {isDark ? (
        <Sun size={17} color={colors.accent} strokeWidth={2} />
      ) : (
        <Moon size={17} color={colors.accent} strokeWidth={2} />
      )}
    </Pressable>
  )
}

const styles = StyleSheet.create({
  button: {
    width: 34,
    height: 34,
    borderRadius: 17,
    borderWidth: 1,
    alignItems: 'center',
    justifyContent: 'center',
  },
  pressed: {
    opacity: 0.75,
    transform: [{ scale: 0.96 }],
  },
})

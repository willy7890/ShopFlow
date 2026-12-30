import { useState } from 'react'
import { Modal, Pressable, StyleSheet, Text, View } from 'react-native'
import { Check, ChevronDown, Globe } from 'lucide-react-native'
import { useTheme } from '@/src/theme/colors'

const ORANGE = '#FF6A00'
const ORANGE_SOFT = '#FFF1E6'

export function FlagLanguageToggle({
  language,
  onChange,
}: {
  language: 'en' | 'sw'
  onChange: (next: 'en' | 'sw') => void
}) {
  const { colors } = useTheme()
  const [open, setOpen] = useState(false)
  const isSw = language === 'sw'

  const select = (next: 'en' | 'sw') => {
    setOpen(false)
    if (next !== language) onChange(next)
  }

  return (
    <>
      <Pressable
        accessibilityRole="button"
        accessibilityLabel={isSw ? 'Chagua lugha' : 'Select language'}
        hitSlop={6}
        onPress={() => setOpen(true)}
        style={({ pressed }) => [
          styles.trigger,
          {
            backgroundColor: colors.surface,
            borderColor: colors.border,
          },
          pressed && styles.pressed,
        ]}
      >
        <Globe size={16} color={colors.accent} strokeWidth={2} />
        <Text style={[styles.label, { color: colors.text }]}>
          {isSw ? 'Kiswahili' : 'English'}
        </Text>
        <ChevronDown size={14} color={colors.text} strokeWidth={2} />
      </Pressable>

      <Modal
        visible={open}
        transparent
        animationType="fade"
        onRequestClose={() => setOpen(false)}
      >
        <Pressable style={styles.backdrop} onPress={() => setOpen(false)}>
          <View
            style={[
              styles.menu,
              { backgroundColor: colors.surface, borderColor: colors.border },
            ]}
          >
            {(
              [
                { code: 'en', title: 'English' },
                { code: 'sw', title: 'Kiswahili' },
              ] as const
            ).map((item) => {
              const active = language === item.code
              return (
                <Pressable
                  key={item.code}
                  accessibilityRole="menuitem"
                  onPress={() => select(item.code)}
                  style={[styles.option, active && styles.optionActive]}
                >
                  <Text
                    style={[
                      styles.optionText,
                      { color: active ? ORANGE : colors.text },
                    ]}
                  >
                    {item.title}
                  </Text>
                  {active ? <Check size={16} color={ORANGE} strokeWidth={2} /> : null}
                </Pressable>
              )
            })}
          </View>
        </Pressable>
      </Modal>
    </>
  )
}

const styles = StyleSheet.create({
  trigger: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    height: 34,
    paddingHorizontal: 10,
    borderRadius: 999,
    borderWidth: 1,
  },
  label: {
    fontSize: 13,
    fontWeight: '700',
  },
  backdrop: {
    flex: 1,
    backgroundColor: 'rgba(15, 23, 42, 0.35)',
    alignItems: 'center',
    justifyContent: 'center',
    padding: 24,
  },
  menu: {
    width: 210,
    borderRadius: 16,
    borderWidth: 1,
    padding: 6,
    gap: 4,
  },
  option: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingVertical: 11,
    paddingHorizontal: 14,
    borderRadius: 11,
  },
  optionActive: {
    backgroundColor: ORANGE_SOFT,
  },
  optionText: {
    fontSize: 14,
    fontWeight: '700',
  },
  pressed: {
    opacity: 0.75,
  },
})

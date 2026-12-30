import React, { useEffect, useState } from 'react'
import { StyleSheet, Text, View, type TextStyle } from 'react-native'

interface TypewriterTextProps {
  words: readonly string[]
  typingSpeed?: number
  deletingSpeed?: number
  pauseDuration?: number
  style?: TextStyle | TextStyle[]
  cursorColor?: string
  cursorSymbol?: string
}

export function TypewriterText({
  words,
  typingSpeed = 80,
  deletingSpeed = 40,
  pauseDuration = 1800,
  style,
  cursorColor = '#FF6A00',
  cursorSymbol = '|',
}: TypewriterTextProps) {
  const [wordIndex, setWordIndex] = useState(0)
  const [currentText, setCurrentText] = useState('')
  const [isDeleting, setIsDeleting] = useState(false)
  const [cursorVisible, setCursorVisible] = useState(true)

  // Cursor blinking interval
  useEffect(() => {
    const cursorInterval = setInterval(() => {
      setCursorVisible((prev) => !prev)
    }, 450)
    return () => clearInterval(cursorInterval)
  }, [])

  // Typewriter typing logic
  useEffect(() => {
    if (!words || words.length === 0) return

    const targetWord = words[wordIndex % words.length]
    let timeout: NodeJS.Timeout

    if (!isDeleting) {
      if (currentText.length < targetWord.length) {
        timeout = setTimeout(() => {
          setCurrentText(targetWord.slice(0, currentText.length + 1))
        }, typingSpeed)
      } else {
        timeout = setTimeout(() => {
          setIsDeleting(true)
        }, pauseDuration)
      }
    } else {
      if (currentText.length > 0) {
        timeout = setTimeout(() => {
          setCurrentText(targetWord.slice(0, currentText.length - 1))
        }, deletingSpeed)
      } else {
        setIsDeleting(false)
        setWordIndex((prev) => (prev + 1) % words.length)
      }
    }

    return () => clearTimeout(timeout)
  }, [currentText, isDeleting, wordIndex, words, typingSpeed, deletingSpeed, pauseDuration])

  return (
    <View style={styles.container}>
      <Text style={style}>
        {currentText}
        <Text style={[style, { color: cursorColor, opacity: cursorVisible ? 1 : 0 }]}>
          {cursorSymbol}
        </Text>
      </Text>
    </View>
  )
}

const styles = StyleSheet.create({
  container: {
    flexDirection: 'row',
    alignItems: 'center',
  },
})

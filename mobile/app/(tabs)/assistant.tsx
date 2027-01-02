import { useState } from 'react'
import { useFocusEffect } from 'expo-router'
import { useSQLiteContext } from 'expo-sqlite'
import { useCallback } from 'react'
import { StyleSheet, Text, View } from 'react-native'
import { Button, Card, Field, LoadingState, PageTitle, Screen } from '@/src/components/NativeUi'
import { getActiveWorkspace, type Workspace } from '@/src/repositories/workspace'
import {
  answerBusinessQuestion,
  clearAssistantConversation,
  getOfflineAiStatus,
  loadAssistantConversation,
  saveAssistantConversation,
} from '@/src/services/assistant'
import { useI18n } from '@/src/i18n/I18nProvider'
import { useTheme, type ThemeColors } from '@/src/theme/colors'

interface ConversationMessage {
  id: number
  question: string
  answer: string
}

export default function AssistantScreen() {
  const { colors } = useTheme()
  const styles = createStyles(colors)
  const { language, t, error: localizeError } = useI18n()
  const database = useSQLiteContext()
  const [workspace, setWorkspace] = useState<Workspace | null>(null)
  const [question, setQuestion] = useState('')
  const [messages, setMessages] = useState<ConversationMessage[]>([])
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [loading, setLoading] = useState(true)
  const [aiStatus, setAiStatus] = useState<{ available: boolean; model: string; endpoint: string } | null>(null)

  const loadWorkspace = useCallback(async () => {
    try {
      const active = await getActiveWorkspace(database)
      setWorkspace(active)
      if (!active) {
        setMessages([])
        setAiStatus(await getOfflineAiStatus(database))
        return
      }
      const [history, status] = await Promise.all([
        loadAssistantConversation(database, active),
        getOfflineAiStatus(database),
      ])
      setMessages(history.map((row, index) => ({
        id: index + 1,
        question: row.question,
        answer: row.answer,
      })))
      setAiStatus(status)
    } catch (reason) {
      setError(localizeError(reason, 'assistant.loadError'))
    } finally {
      setLoading(false)
    }
  }, [database, localizeError])

  useFocusEffect(useCallback(() => { void loadWorkspace() }, [loadWorkspace]))

  const ask = async () => {
    if (!workspace || !question.trim() || busy) return
    const prompt = question.trim()
    setBusy(true)
    setError(null)
    try {
      const answer = await answerBusinessQuestion(database, workspace, prompt, language)
      await saveAssistantConversation(database, workspace, prompt, answer)
      setMessages((current) => [...current, { id: Date.now(), question: prompt, answer }])
      setQuestion('')
    } catch (reason) {
      setError(localizeError(reason, 'assistant.answerError'))
    } finally {
      setBusy(false)
    }
  }

  const clearHistory = async () => {
    if (!workspace || busy) return
    try {
      await clearAssistantConversation(database, workspace)
      setMessages([])
      setError(null)
    } catch (reason) {
      setError(localizeError(reason, 'assistant.answerError'))
    }
  }

  if (loading) return <Screen><LoadingState label={t('dashboard.loading')} /></Screen>
  if (!workspace) {
    return (
      <Screen>
        <PageTitle title={t('assistant.title')} />
        <Card><Text style={styles.muted}>{t('assistant.loadError')}</Text></Card>
      </Screen>
    )
  }

  return (
    <Screen>
      <PageTitle title={t('assistant.title')} subtitle={t('assistant.subtitle', { store: workspace.storeName })} />
      <Card>
        <Text style={styles.notice}>
          {language === 'sw'
            ? 'Kazi nje ya mtandao: majibu hutumia taarifa za duka zilizopo kwenye kifaa, bila kutuma data kwenye mtandao.'
            : 'Offline mode: answers use this store’s local data and do not send business data over the internet.'}
        </Text>
        <Text style={aiStatus?.available ? styles.available : styles.unavailable}>
          {aiStatus?.available
            ? (language === 'sw' ? `Model ya AI ya ndani: ${aiStatus.model}` : `Local AI model: ${aiStatus.model}`)
            : (language === 'sw'
              ? 'Model ya AI ya ndani haipatikani. Msaidizi wa taarifa za kifaa bado anafanya kazi.'
              : 'Local AI model unavailable. The accurate local facts assistant remains available.')}
        </Text>
      </Card>
      <Card>
        <Text style={styles.messageLabel}>{language === 'sw' ? 'Maswali mapendekezwa' : 'Suggested questions'}</Text>
        <View style={styles.suggestions}>
          {[
            language === 'sw' ? 'Nimeuza kiasi gani leo?' : 'How much have I sold today?',
            language === 'sw' ? 'Bidhaa gani zimebaki chache?' : 'Which products are low on stock?',
            language === 'sw' ? 'Nani ana deni?' : 'Which customers have outstanding balances?',
            language === 'sw' ? 'Matumizi ya mwezi huu ni kiasi gani?' : 'How much did I spend this month?',
          ].map((suggestion) => (
            <Button
              key={suggestion}
              label={suggestion}
              secondary
              onPress={() => setQuestion(suggestion)}
              disabled={busy}
            />
          ))}
        </View>
      </Card>
      {messages.map((message) => (
        <View key={message.id} style={styles.messageGroup}>
          <Card style={styles.questionCard}>
            <Text style={styles.messageLabel}>{t('assistant.you')}</Text>
            <Text style={styles.messageText}>{message.question}</Text>
          </Card>
          <Card>
            <Text style={styles.messageLabel}>{t('assistant.helper')}</Text>
            <Text style={styles.messageText}>{message.answer}</Text>
          </Card>
        </View>
      ))}
      <Card>
        <Field
          label={t('assistant.question')}
          value={question}
          onChangeText={setQuestion}
          placeholder={t('assistant.placeholder')}
          multiline
        />
        <Button
          label={busy ? t('assistant.asking') : t('assistant.ask')}
          onPress={() => void ask()}
          disabled={busy || !question.trim()}
        />
        <Button
          label={language === 'sw' ? 'Futa mazungumzo' : 'Clear conversation'}
          secondary
          onPress={() => void clearHistory()}
          disabled={busy || messages.length === 0}
        />
        {error ? <Text style={styles.error}>{error}</Text> : null}
      </Card>
    </Screen>
  )
}

function createStyles(colors: ThemeColors) {
  return StyleSheet.create({
    messageGroup: { gap: 8 },
    questionCard: { backgroundColor: colors.accentSurface, borderColor: colors.accentBorder },
    messageLabel: { color: colors.accentText, fontSize: 12, fontWeight: '700' },
    messageText: { color: colors.text, fontSize: 15, lineHeight: 22 },
    notice: { color: colors.muted, fontSize: 13, lineHeight: 19 },
    available: { color: colors.accent, fontSize: 12, lineHeight: 18, fontWeight: '700', marginTop: 6 },
    unavailable: { color: colors.muted, fontSize: 12, lineHeight: 18, marginTop: 6 },
    suggestions: { gap: 6, marginTop: 8 },
    muted: { color: colors.muted, fontSize: 14, lineHeight: 20 },
    error: { color: colors.danger, fontSize: 13 },
  })
}

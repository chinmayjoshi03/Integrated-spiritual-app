import { Ionicons } from '@expo/vector-icons';
import { useCallback, useEffect, useRef, useState, type ReactNode } from 'react';
import {
  ActivityIndicator,
  KeyboardAvoidingView,
  Linking,
  Modal,
  Platform,
  Pressable,
  ScrollView,
  type ScrollViewInstance,
  StyleSheet,
  Text,
  TextInput,
  View,
} from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { AppHeader, Notice, Screen, ui } from '@/components/karma-ui';
import { BrandFonts, Palette } from '@/constants/theme';
import { useSession } from '@/context/auth-context';
import {
  type CompanionConversation,
  type CompanionMessage,
  type CompanionSource,
  apiCreateCompanionConversation,
  apiDeleteCompanionConversation,
  apiListCompanionConversations,
  apiListCompanionMessages,
  apiSendCompanionMessage,
} from '@/services/api';

type DisplayMessage = CompanionMessage & { sources?: CompanionSource[] };

const SUGGESTIONS = [
  'Help me begin a simple meditation practice.',
  'What can I do when my mind feels restless?',
  'How can I bring more mindfulness into my day?',
];

const formatTime = (value: string) => {
  const date = new Date(value);
  return Number.isNaN(date.getTime())
    ? ''
    : date.toLocaleTimeString(undefined, { hour: 'numeric', minute: '2-digit' });
};

export default function CompanionScreen() {
  const { session } = useSession();
  const insets = useSafeAreaInsets();
  const scrollRef = useRef<ScrollViewInstance>(null);

  const [conversations, setConversations] = useState<CompanionConversation[]>([]);
  const [activeId, setActiveId] = useState<number | null>(null);
  const [messages, setMessages] = useState<DisplayMessage[]>([]);
  const [draft, setDraft] = useState('');
  const [loadingConversations, setLoadingConversations] = useState(true);
  // Id of the conversation whose messages are in `messages`; while it differs
  // from activeId the selected conversation is still loading.
  const [loadedId, setLoadedId] = useState<number | null>(null);
  const [sending, setSending] = useState(false);
  const [creating, setCreating] = useState(false);
  const [deletingId, setDeletingId] = useState<number | null>(null);
  const [confirmDeleteId, setConfirmDeleteId] = useState<number | null>(null);
  const [historyOpen, setHistoryOpen] = useState(false);
  const [error, setError] = useState('');

  const refreshConversations = useCallback(() => {
    if (!session) return Promise.resolve();
    return apiListCompanionConversations(session).then((res) => {
      if (res.data) {
        const list = res.data.conversations;
        setConversations(list);
        setActiveId((current) =>
          current && list.some((c) => c.id === current) ? current : list[0]?.id ?? null);
        setError('');
      } else {
        setError(res.error ?? 'Your conversations could not be loaded. Please try again.');
      }
      setLoadingConversations(false);
    });
  }, [session]);

  useEffect(() => { void refreshConversations(); }, [refreshConversations]);

  // Load the selected conversation (skipped while a send is in flight so the
  // optimistic message isn't overwritten).
  useEffect(() => {
    if (!session || activeId === null || sending) return;
    let current = true;
    apiListCompanionMessages(session, activeId).then((res) => {
      if (!current) return;
      if (res.data) {
        setMessages(res.data.messages);
        setLoadedId(activeId);
      } else {
        setError(res.error ?? 'This conversation could not be loaded. Please try again.');
      }
    });
    return () => { current = false; };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [activeId, session]);

  const loadingMessages = activeId !== null && loadedId !== activeId && !sending;
  const shownMessages = activeId === null ? [] : messages;

  useEffect(() => {
    const t = setTimeout(() => scrollRef.current?.scrollToEnd({ animated: true }), 50);
    return () => clearTimeout(t);
  }, [messages, sending]);

  const handleNewConversation = async () => {
    if (!session || creating || sending) return;
    setCreating(true);
    setError('');
    const res = await apiCreateCompanionConversation(session);
    if (res.data) {
      const conversation = res.data.conversation;
      setConversations((cur) => [conversation, ...cur.filter((c) => c.id !== conversation.id)]);
      setActiveId(conversation.id);
      setMessages([]);
      setLoadedId(conversation.id);
      setHistoryOpen(false);
    } else {
      setError(res.error ?? 'A new conversation could not be created. Please try again.');
    }
    setCreating(false);
  };

  const handleDelete = async (conversation: CompanionConversation) => {
    if (!session || sending) return;
    setConfirmDeleteId(null);
    setDeletingId(conversation.id);
    setError('');
    const res = await apiDeleteCompanionConversation(session, conversation.id);
    if (res.error) {
      setError(res.error);
    } else {
      const remaining = conversations.filter((c) => c.id !== conversation.id);
      setConversations(remaining);
      if (activeId === conversation.id) {
        setActiveId(remaining[0]?.id ?? null);
        setMessages([]);
      }
    }
    setDeletingId(null);
  };

  const handleSend = async () => {
    const content = draft.trim();
    if (!session || !content || sending || loadingMessages) return;
    setSending(true);
    setError('');

    let conversationId = activeId;
    if (conversationId === null) {
      const created = await apiCreateCompanionConversation(session);
      if (!created.data) {
        setError(created.error ?? 'A new conversation could not be created. Please try again.');
        setSending(false);
        return;
      }
      const conversation = created.data.conversation;
      conversationId = conversation.id;
      setConversations((cur) => [conversation, ...cur.filter((c) => c.id !== conversation.id)]);
      setActiveId(conversation.id);
      setMessages([]);
      setLoadedId(conversation.id);
    }

    setDraft('');
    const optimisticId = -Date.now();
    setMessages((cur) => [...cur, {
      id: optimisticId,
      conversation_id: conversationId!,
      role: 'user',
      content,
      created_at: new Date().toISOString(),
    }]);

    const res = await apiSendCompanionMessage(session, conversationId, content);
    if (res.data) {
      const { userMessage, assistantMessage, institutionalSources } = res.data;
      setMessages((cur) => {
        const next: DisplayMessage[] = cur.filter((m) => m.id !== optimisticId);
        if (!next.some((m) => m.id === userMessage.id)) next.push(userMessage);
        if (!next.some((m) => m.id === assistantMessage.id)) {
          next.push({ ...assistantMessage, sources: institutionalSources });
        }
        return next;
      });
      void refreshConversations();
    } else {
      // Restore the draft and re-sync with what the server actually saved.
      setDraft(content);
      const history = await apiListCompanionMessages(session, conversationId);
      setMessages(history.data?.messages ?? ((cur) => cur.filter((m) => m.id !== optimisticId)));
      setLoadedId(conversationId);
      setError(res.error ?? 'Your message could not be sent. Please try again.');
    }
    setSending(false);
  };

  const activeConversation = conversations.find((c) => c.id === activeId);

  return (
    <Screen scroll={false} style={styles.screen}>
      <AppHeader
        title="Spiritual Companion"
        subtitle={activeConversation?.title || 'A space for reflection and practice'}
        back
        action={
          <View style={styles.headerActions}>
            <Pressable style={styles.headerBtn} onPress={() => setHistoryOpen(true)} accessibilityLabel="Open conversation history" hitSlop={6}>
              <Ionicons name="chatbubbles-outline" size={20} color={Palette.goldDark} />
            </Pressable>
            <Pressable style={styles.headerBtn} onPress={() => void handleNewConversation()} disabled={creating || sending} accessibilityLabel="Start a new conversation" hitSlop={6}>
              {creating ? <ActivityIndicator size="small" color={Palette.goldDark} /> : <Ionicons name="add" size={22} color={Palette.goldDark} />}
            </Pressable>
          </View>
        }
      />

      <KeyboardAvoidingView
        style={{ flex: 1 }}
        behavior={Platform.OS === 'ios' ? 'padding' : 'height'}
        keyboardVerticalOffset={Platform.OS === 'ios' ? insets.top + 60 : 0}
      >
        {error ? (
          <View style={styles.errorWrap}>
            <Notice tone="error">{error}</Notice>
            <Pressable onPress={() => { setError(''); setLoadedId(null); void refreshConversations(); }} hitSlop={6}>
              <Text style={ui.link}>Retry</Text>
            </Pressable>
          </View>
        ) : null}

        <ScrollView
          ref={scrollRef}
          style={{ flex: 1 }}
          contentContainerStyle={styles.messages}
          keyboardShouldPersistTaps="handled"
          showsVerticalScrollIndicator={false}
        >
          {loadingConversations || loadingMessages ? (
            <View style={styles.centered}>
              <ActivityIndicator color={Palette.gold} size="large" />
              <Text style={ui.small}>{loadingConversations ? 'Loading conversations…' : 'Opening your conversation…'}</Text>
            </View>
          ) : shownMessages.length === 0 ? (
            <View style={styles.welcome}>
              <View style={styles.welcomeIcon}><Ionicons name="sparkles" size={24} color={Palette.goldDark} /></View>
              <Text style={styles.eyebrow}>A MOMENT FOR YOU</Text>
              <Text style={styles.welcomeTitle}>What would you like to explore?</Text>
              <Text style={[ui.body, { textAlign: 'center' }]}>
                Ask about meditation, mindfulness, Sadhana, personal growth, or what is available on Karm Vajra.
              </Text>
              <View style={styles.suggestions}>
                {SUGGESTIONS.map((s) => (
                  <Pressable key={s} style={styles.suggestion} onPress={() => setDraft(s)}>
                    <Text style={styles.suggestionText}>{s}</Text>
                  </Pressable>
                ))}
              </View>
            </View>
          ) : (
            shownMessages.map((m) => <MessageBubble key={m.id} message={m} />)
          )}

          {sending ? (
            <View style={[styles.row, styles.rowAssistant]}>
              <View style={styles.avatar}><Ionicons name="sparkles" size={14} color={Palette.goldDark} /></View>
              <View style={[styles.bubble, styles.bubbleAssistant, styles.typing]}>
                <ActivityIndicator size="small" color={Palette.goldDark} />
                <Text style={ui.small}>Reflecting…</Text>
              </View>
            </View>
          ) : null}
        </ScrollView>

        <View style={[styles.composer, { paddingBottom: Math.max(insets.bottom, 10) }]}>
          <TextInput
            style={styles.input}
            value={draft}
            onChangeText={setDraft}
            placeholder="Share what is on your mind…"
            placeholderTextColor={Palette.stoneLight}
            multiline
            maxLength={4000}
            editable={!sending}
          />
          <Pressable
            style={[styles.sendBtn, (!draft.trim() || sending || loadingMessages) && styles.sendBtnDisabled]}
            onPress={() => void handleSend()}
            disabled={!draft.trim() || sending || loadingMessages}
            accessibilityLabel="Send message"
          >
            {sending ? <ActivityIndicator size="small" color={Palette.onAccent} /> : <Ionicons name="arrow-up" size={20} color={Palette.onAccent} />}
          </Pressable>
        </View>
      </KeyboardAvoidingView>

      {/* ── Conversation history ── */}
      <Modal visible={historyOpen} animationType="slide" transparent onRequestClose={() => setHistoryOpen(false)}>
        <Pressable style={styles.backdrop} onPress={() => setHistoryOpen(false)} />
        <View style={[styles.sheet, { paddingBottom: Math.max(insets.bottom, 16) }]}>
          <View style={styles.sheetHeader}>
            <View>
              <Text style={styles.eyebrow}>YOUR SPACE</Text>
              <Text style={styles.sheetTitle}>Conversations</Text>
            </View>
            <Pressable style={styles.headerBtn} onPress={() => setHistoryOpen(false)} accessibilityLabel="Close conversation history" hitSlop={6}>
              <Ionicons name="close" size={20} color={Palette.goldDark} />
            </Pressable>
          </View>

          <Pressable style={styles.newConvBtn} onPress={() => void handleNewConversation()} disabled={creating || sending}>
            {creating ? <ActivityIndicator size="small" color={Palette.onAccent} /> : <Ionicons name="add" size={18} color={Palette.onAccent} />}
            <Text style={styles.newConvText}>New conversation</Text>
          </Pressable>

          <ScrollView style={{ maxHeight: 420 }} contentContainerStyle={{ gap: 8 }}>
            {conversations.length === 0 ? (
              <Text style={[ui.small, { textAlign: 'center', paddingVertical: 24 }]}>
                Your saved conversations will appear here.
              </Text>
            ) : conversations.map((c) => {
              const active = c.id === activeId;
              return (
                <View key={c.id} style={[styles.convRow, active && styles.convRowActive]}>
                  <Pressable
                    style={styles.convSelect}
                    disabled={sending}
                    onPress={() => { setActiveId(c.id); setHistoryOpen(false); setConfirmDeleteId(null); }}
                  >
                    <Ionicons name="chatbubble-outline" size={16} color={Palette.goldDark} />
                    <Text style={styles.convTitle} numberOfLines={1}>{c.title || 'New conversation'}</Text>
                  </Pressable>
                  {confirmDeleteId === c.id ? (
                    <View style={styles.confirmRow}>
                      <Pressable style={styles.keepBtn} onPress={() => setConfirmDeleteId(null)} hitSlop={6}>
                        <Text style={styles.keepText}>Keep</Text>
                      </Pressable>
                      <Pressable style={styles.deleteBtn} onPress={() => void handleDelete(c)} hitSlop={6} accessibilityLabel={`Confirm delete ${c.title}`}>
                        <Text style={styles.deleteText}>Delete</Text>
                      </Pressable>
                    </View>
                  ) : (
                    <Pressable
                      style={styles.deleteBtn}
                      onPress={() => setConfirmDeleteId(c.id)}
                      disabled={sending || deletingId === c.id}
                      hitSlop={6}
                      accessibilityLabel={`Delete conversation ${c.title}`}
                    >
                      {deletingId === c.id
                        ? <ActivityIndicator size="small" color={Palette.danger} />
                        : <Ionicons name="trash-outline" size={16} color={Palette.danger} />}
                    </Pressable>
                  )}
                </View>
              );
            })}
          </ScrollView>

          <View style={styles.savedNote}>
            <Ionicons name="checkmark" size={14} color={Palette.success} />
            <Text style={ui.small}>Your conversation history is saved to your account.</Text>
          </View>
        </View>
      </Modal>
    </Screen>
  );
}

function MessageBubble({ message }: { message: DisplayMessage }) {
  const isUser = message.role === 'user';
  return (
    <View style={[styles.row, isUser ? styles.rowUser : styles.rowAssistant]}>
      {!isUser ? <View style={styles.avatar}><Ionicons name="sparkles" size={14} color={Palette.goldDark} /></View> : null}
      <View style={[styles.bubbleWrap, isUser && { alignItems: 'flex-end' }]}>
        <View style={[styles.bubble, isUser ? styles.bubbleUser : styles.bubbleAssistant]}>
          {isUser
            ? <Text style={styles.userText} selectable>{message.content}</Text>
            : <Markdown content={message.content} />}
        </View>
        <Text style={styles.time}>{formatTime(message.created_at)}</Text>
        {message.sources?.length ? (
          <View style={styles.sources}>
            <View style={styles.sourcesLabel}>
              <Ionicons name="book-outline" size={12} color={Palette.stone} />
              <Text style={styles.sourcesLabelText}>Platform references</Text>
            </View>
            {message.sources.map((s, i) => (
              <View key={`${s.sourceType}-${s.sourceId}-${i}`} style={styles.sourceChip}>
                <Text style={styles.sourceChipText}>{s.title}</Text>
              </View>
            ))}
          </View>
        ) : null}
      </View>
    </View>
  );
}

// ── Minimal markdown for assistant replies ────────────────────────────────────
// Handles headings, bullet / numbered lists, quotes, code blocks, rules, and
// inline **bold**, *italic*, `code` and [links](url). No lookbehind regex, to stay Hermes-safe.

const INLINE = /(`[^`\n]+`|\[[^\]]+\]\([^)]+\)|\*\*[^*]+\*\*|__[^_]+__|\*(?!\s)[^*\n]+?\*)/g;

function safeHref(value: string): string | null {
  const href = value.trim();
  return /^(https?:\/\/|mailto:)/i.test(href) ? href : null;
}

function renderInline(text: string, keyPrefix: string): ReactNode[] {
  const out: ReactNode[] = [];
  let cursor = 0;
  let match: RegExpExecArray | null;
  const re = new RegExp(INLINE.source, 'g');
  while ((match = re.exec(text)) !== null) {
    if (match.index > cursor) out.push(text.slice(cursor, match.index));
    const token = match[0];
    const key = `${keyPrefix}-${match.index}`;
    if (token.startsWith('`')) {
      out.push(<Text key={key} style={md.code}>{token.slice(1, -1)}</Text>);
    } else if (token.startsWith('[')) {
      const link = token.match(/^\[([^\]]+)\]\(([^)]+)\)$/);
      const href = link ? safeHref(link[2]) : null;
      out.push(href
        ? <Text key={key} style={md.link} onPress={() => void Linking.openURL(href)}>{link![1]}</Text>
        : link?.[1] ?? token);
    } else if (token.startsWith('**') || token.startsWith('__')) {
      out.push(<Text key={key} style={md.bold}>{renderInline(token.slice(2, -2), key)}</Text>);
    } else {
      out.push(<Text key={key} style={md.italic}>{renderInline(token.slice(1, -1), key)}</Text>);
    }
    cursor = match.index + token.length;
  }
  if (cursor < text.length) out.push(text.slice(cursor));
  return out;
}

const LIST_ITEM = /^\s{0,3}(?:[-+*]|\d+[.)])\s+/;
const isBlockStart = (line: string) =>
  /^\s{0,3}(#{1,6}\s|>|```|~~~)/.test(line) || LIST_ITEM.test(line) || /^\s{0,3}(?:-{3,}|_{3,}|\*{3,})\s*$/.test(line);

function Markdown({ content }: { content: string }) {
  const lines = content.replace(/\r\n?/g, '\n').split('\n');
  const blocks: ReactNode[] = [];
  let i = 0;
  while (i < lines.length) {
    const line = lines[i];
    const key = `b-${i}`;
    if (!line.trim()) { i += 1; continue; }

    const fence = line.match(/^\s{0,3}(```|~~~)/);
    if (fence) {
      const code: string[] = [];
      i += 1;
      while (i < lines.length && !lines[i].trim().startsWith(fence[1])) { code.push(lines[i]); i += 1; }
      i += 1;
      blocks.push(<View key={key} style={md.pre}><Text style={md.preText}>{code.join('\n')}</Text></View>);
      continue;
    }

    const heading = line.match(/^\s{0,3}(#{1,6})\s+(.+?)\s*#*\s*$/);
    if (heading) {
      blocks.push(<Text key={key} style={heading[1].length <= 2 ? md.h1 : md.h3}>{renderInline(heading[2], key)}</Text>);
      i += 1;
      continue;
    }

    if (/^\s{0,3}(?:-{3,}|_{3,}|\*{3,})\s*$/.test(line)) {
      blocks.push(<View key={key} style={md.hr} />);
      i += 1;
      continue;
    }

    if (/^\s{0,3}>/.test(line)) {
      const quote: string[] = [];
      while (i < lines.length && /^\s{0,3}>/.test(lines[i])) { quote.push(lines[i].replace(/^\s{0,3}>\s?/, '')); i += 1; }
      blocks.push(<View key={key} style={md.quote}><Text style={md.p}>{renderInline(quote.join(' '), key)}</Text></View>);
      continue;
    }

    if (LIST_ITEM.test(line)) {
      const ordered = /^\s{0,3}\d+[.)]\s+/.test(line);
      const items: string[] = [];
      while (i < lines.length && LIST_ITEM.test(lines[i]) && /^\s{0,3}\d+[.)]\s+/.test(lines[i]) === ordered) {
        items.push(lines[i].replace(LIST_ITEM, ''));
        i += 1;
      }
      blocks.push(
        <View key={key} style={md.list}>
          {items.map((item, n) => (
            <View key={n} style={md.li}>
              <Text style={md.bullet}>{ordered ? `${n + 1}.` : '•'}</Text>
              <Text style={[md.p, { flex: 1 }]}>{renderInline(item, `${key}-${n}`)}</Text>
            </View>
          ))}
        </View>,
      );
      continue;
    }

    const para = [line.trim()];
    i += 1;
    while (i < lines.length && lines[i].trim() && !isBlockStart(lines[i])) { para.push(lines[i].trim()); i += 1; }
    blocks.push(<Text key={key} style={md.p} selectable>{renderInline(para.join(' '), key)}</Text>);
  }
  return <View style={{ gap: 8 }}>{blocks}</View>;
}

const md = StyleSheet.create({
  p: { fontFamily: BrandFonts.body, color: Palette.charcoal, fontSize: 15, lineHeight: 22 },
  h1: { fontFamily: BrandFonts.heading, color: Palette.charcoal, fontSize: 18, lineHeight: 24 },
  h3: { fontFamily: BrandFonts.bodyBold, color: Palette.charcoal, fontSize: 15, lineHeight: 22 },
  bold: { fontFamily: BrandFonts.bodyBold },
  italic: { fontStyle: 'italic' },
  code: { fontFamily: Platform.select({ ios: 'Menlo', default: 'monospace' }), backgroundColor: Palette.goldSoft, fontSize: 13 },
  link: { color: Palette.goldDark, textDecorationLine: 'underline' },
  pre: { backgroundColor: Palette.goldSoft, borderRadius: 10, padding: 10 },
  preText: { fontFamily: Platform.select({ ios: 'Menlo', default: 'monospace' }), fontSize: 12, color: Palette.charcoal },
  hr: { height: 1, backgroundColor: Palette.line, marginVertical: 4 },
  quote: { borderLeftWidth: 3, borderLeftColor: Palette.gold, paddingLeft: 10 },
  list: { gap: 4 },
  li: { flexDirection: 'row', gap: 8 },
  bullet: { fontFamily: BrandFonts.bodySemi, color: Palette.goldDark, fontSize: 15, lineHeight: 22, minWidth: 16 },
});

const styles = StyleSheet.create({
  screen: { flex: 1, paddingBottom: 0 },
  headerActions: { flexDirection: 'row', gap: 6 },
  headerBtn: {
    width: 38, height: 38, borderRadius: 19, backgroundColor: Palette.goldSoft,
    alignItems: 'center', justifyContent: 'center',
  },
  errorWrap: { flexDirection: 'row', alignItems: 'center', gap: 10, marginBottom: 8 },

  messages: { paddingVertical: 12, gap: 14, flexGrow: 1 },
  centered: { flex: 1, alignItems: 'center', justifyContent: 'center', gap: 10, paddingVertical: 48 },

  welcome: { alignItems: 'center', gap: 10, paddingVertical: 24, paddingHorizontal: 8 },
  welcomeIcon: { width: 52, height: 52, borderRadius: 26, backgroundColor: Palette.goldSoft, alignItems: 'center', justifyContent: 'center' },
  eyebrow: { fontFamily: BrandFonts.bodySemi, fontSize: 11, letterSpacing: 1.2, color: Palette.goldDark },
  welcomeTitle: { fontFamily: BrandFonts.heading, fontSize: 22, color: Palette.charcoal, textAlign: 'center' },
  suggestions: { gap: 8, alignSelf: 'stretch', marginTop: 8 },
  suggestion: { borderWidth: 1, borderColor: Palette.line, backgroundColor: Palette.surface, borderRadius: 14, paddingHorizontal: 14, paddingVertical: 12 },
  suggestionText: { fontFamily: BrandFonts.bodyMedium, color: Palette.charcoal, fontSize: 14 },

  row: { flexDirection: 'row', gap: 8, alignItems: 'flex-start' },
  rowUser: { justifyContent: 'flex-end' },
  rowAssistant: { justifyContent: 'flex-start' },
  avatar: { width: 28, height: 28, borderRadius: 14, backgroundColor: Palette.goldSoft, alignItems: 'center', justifyContent: 'center', marginTop: 2 },
  bubbleWrap: { maxWidth: '86%', gap: 4 },
  bubble: { borderRadius: 18, paddingHorizontal: 14, paddingVertical: 10 },
  bubbleUser: { backgroundColor: Palette.goldDark, borderBottomRightRadius: 6 },
  bubbleAssistant: { backgroundColor: Palette.surface, borderWidth: 1, borderColor: Palette.line, borderTopLeftRadius: 6 },
  userText: { fontFamily: BrandFonts.body, color: Palette.onAccent, fontSize: 15, lineHeight: 21 },
  typing: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  time: { fontFamily: BrandFonts.body, color: Palette.stoneLight, fontSize: 11, paddingHorizontal: 4 },
  sources: { flexDirection: 'row', flexWrap: 'wrap', gap: 6, alignItems: 'center' },
  sourcesLabel: { flexDirection: 'row', alignItems: 'center', gap: 4 },
  sourcesLabelText: { fontFamily: BrandFonts.bodySemi, color: Palette.stone, fontSize: 11 },
  sourceChip: { backgroundColor: Palette.highlight, borderRadius: 999, borderWidth: 1, borderColor: Palette.line, paddingHorizontal: 10, paddingVertical: 4 },
  sourceChipText: { fontFamily: BrandFonts.bodyMedium, color: Palette.goldDark, fontSize: 11 },

  composer: {
    flexDirection: 'row', alignItems: 'flex-end', gap: 8, paddingTop: 10,
    borderTopWidth: 1, borderTopColor: Palette.line, backgroundColor: Palette.ivory,
  },
  input: {
    flex: 1, minHeight: 44, maxHeight: 140, backgroundColor: Palette.surface,
    borderRadius: 22, borderWidth: 1, borderColor: Palette.line,
    paddingHorizontal: 16, paddingTop: 12, paddingBottom: 12,
    fontFamily: BrandFonts.body, fontSize: 15, color: Palette.charcoal,
  },
  sendBtn: { width: 44, height: 44, borderRadius: 22, backgroundColor: Palette.goldDark, alignItems: 'center', justifyContent: 'center' },
  sendBtnDisabled: { opacity: 0.45 },

  backdrop: { flex: 1, backgroundColor: 'rgba(63, 51, 40, 0.35)' },
  sheet: {
    backgroundColor: Palette.ivory, borderTopLeftRadius: 24, borderTopRightRadius: 24,
    paddingHorizontal: 20, paddingTop: 18, gap: 14,
  },
  sheetHeader: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' },
  sheetTitle: { fontFamily: BrandFonts.heading, fontSize: 22, color: Palette.charcoal },
  newConvBtn: {
    flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 6,
    backgroundColor: Palette.goldDark, borderRadius: 14, paddingVertical: 12,
  },
  newConvText: { fontFamily: BrandFonts.bodySemi, color: Palette.onAccent, fontSize: 14 },
  convRow: {
    flexDirection: 'row', alignItems: 'center', gap: 8, backgroundColor: Palette.surface,
    borderRadius: 14, borderWidth: 1, borderColor: Palette.line, paddingLeft: 12, paddingRight: 8, paddingVertical: 8,
  },
  convRowActive: { borderColor: Palette.gold, backgroundColor: Palette.highlight },
  convSelect: { flex: 1, flexDirection: 'row', alignItems: 'center', gap: 8, minHeight: 36 },
  convTitle: { flex: 1, fontFamily: BrandFonts.bodyMedium, color: Palette.charcoal, fontSize: 14 },
  confirmRow: { flexDirection: 'row', gap: 6 },
  keepBtn: { minHeight: 34, paddingHorizontal: 10, borderRadius: 10, borderWidth: 1, borderColor: Palette.line, alignItems: 'center', justifyContent: 'center' },
  keepText: { fontFamily: BrandFonts.bodySemi, fontSize: 13, color: Palette.stone },
  deleteBtn: { minWidth: 34, minHeight: 34, paddingHorizontal: 8, borderRadius: 10, backgroundColor: Palette.dangerSoft, alignItems: 'center', justifyContent: 'center' },
  deleteText: { fontFamily: BrandFonts.bodySemi, fontSize: 13, color: Palette.danger },
  savedNote: { flexDirection: 'row', alignItems: 'center', gap: 6, justifyContent: 'center' },
});

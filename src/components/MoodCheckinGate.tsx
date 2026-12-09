import { useCallback, useEffect, useState } from 'react';
import { AppState, Modal, Platform, Pressable, StyleSheet, Text, TextInput, View } from 'react-native';
import * as Notifications from 'expo-notifications';
import { AndroidImportance } from 'expo-notifications';
import { BrandFonts, Palette } from '@/constants/theme';
import { useSession } from '@/context/auth-context';
import { apiGetMoodHistory, apiGetMoodPrompt, apiSubmitMoodCheckin, type MoodPrompt } from '@/services/api';

const todayIndia = () => new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Kolkata', year: 'numeric', month: '2-digit', day: '2-digit' }).format(new Date());
Notifications.setNotificationHandler({ handleNotification: async () => ({ shouldShowBanner: true, shouldShowList: true, shouldPlaySound: false, shouldSetBadge: false }) });

export default function MoodCheckinGate() {
  const { session, user } = useSession();
  const [visible, setVisible] = useState(false);
  const [prompt, setPrompt] = useState<MoodPrompt | null>(null);
  const [language, setLanguage] = useState<'en' | 'hi'>('en');
  const [answer, setAnswer] = useState('');
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState('');

  const refresh = useCallback(async () => {
    if (Platform.OS === 'web' || !session || user?.role !== 'user') return;
    const date = todayIndia();
    const history = await apiGetMoodHistory(session);
    if (history.data?.checkins.some((entry) => entry.checkin_date === date)) return;
    const promptResult = await apiGetMoodPrompt(session);
    if (promptResult.data?.prompt) { setPrompt(promptResult.data.prompt); setVisible(true); }
  }, [session, user?.role]);

  useEffect(() => {
    if (Platform.OS === 'web' || !session || user?.role !== 'user') return;
    void (async () => {
      try {
        if (Platform.OS === 'android') await Notifications.setNotificationChannelAsync('mood-checkin', { name: 'Morning mood check-in', importance: AndroidImportance.DEFAULT });
        const current = await Notifications.getPermissionsAsync();
        const permission = current.granted ? current : await Notifications.requestPermissionsAsync();
        if (permission.granted) {
          await Notifications.cancelScheduledNotificationAsync('daily-mood-reminder').catch(() => undefined);
          await Notifications.scheduleNotificationAsync({
            identifier: 'daily-mood-reminder',
            content: { title: 'A gentle start to your day', body: 'Check in with how you feel and find a practice for today.', data: { route: '/mood-history' }, ...(Platform.OS === 'android' ? { channelId: 'mood-checkin' } : {}) },
            trigger: { type: Notifications.SchedulableTriggerInputTypes.DAILY, hour: 8, minute: 0, ...(Platform.OS === 'android' ? { channelId: 'mood-checkin' } : {}) },
          });
        }
      } catch { /* The check-in still appears when the app is opened. */ }
      await refresh();
    })();
    const subscription = AppState.addEventListener('change', (state) => { if (state === 'active') void refresh(); });
    return () => subscription.remove();
  }, [refresh, session, user?.role]);

  const submit = async () => {
    if (!session || answer.trim().length < 20) { setMessage('Please write a few sentences (at least 20 characters).'); return; }
    setBusy(true); setMessage('');
    const result = await apiSubmitMoodCheckin(session, { response: answer.trim(), prompt: prompt?.[language] || '', language });
    setBusy(false);
    if (result.error) { setMessage(result.error); return; }
    setVisible(false); setAnswer('');
  };

  if (Platform.OS === 'web' || user?.role !== 'user') return null;
  return <Modal visible={visible} transparent animationType="fade" onRequestClose={() => undefined}>
    <View style={styles.overlay}><View style={styles.card}>
      <Text style={styles.eyebrow}>A PRIVATE MORNING PAUSE</Text><Text style={styles.title}>How are you feeling today?</Text>
      <View style={styles.languages}>{(['en', 'hi'] as const).map((code) => <Pressable key={code} onPress={() => setLanguage(code)} style={[styles.language, language === code && styles.selected]}><Text style={[styles.languageText, language === code && styles.selectedText]}>{code === 'en' ? 'English' : 'हिन्दी'}</Text></Pressable>)}</View>
      <Text style={styles.prompt}>{prompt?.[language] || 'How are you feeling as you begin today? Share what might help you feel supported.'}</Text>
      <TextInput value={answer} onChangeText={setAnswer} multiline maxLength={1200} textAlignVertical="top" placeholder={language === 'hi' ? 'Yahan kuch vaakya likhein…' : 'Write a few sentences…'} style={styles.input} />
      <Text style={styles.privacy}>Your written response is analyzed to create a private, non-clinical reflection. It is not shown to administrators.</Text>
      {!!message && <Text accessibilityRole="alert" style={styles.error}>{message}</Text>}
      <Pressable disabled={busy} onPress={() => void submit()} style={[styles.primary, busy && { opacity: 0.6 }]}><Text style={styles.primaryText}>{busy ? 'Reflecting…' : 'Save check-in'}</Text></Pressable>
    </View></View>
  </Modal>;
}

const styles = StyleSheet.create({ overlay: { flex: 1, justifyContent: 'center', backgroundColor: '#24190DB8', padding: 20 }, card: { backgroundColor: Palette.surface, borderRadius: 24, padding: 24, gap: 14, maxHeight: '90%' }, eyebrow: { color: Palette.goldDark, fontFamily: BrandFonts.bodyBold, letterSpacing: 1, fontSize: 11 }, title: { color: Palette.charcoal, fontFamily: BrandFonts.heading, fontSize: 28 }, languages: { flexDirection: 'row', gap: 8 }, language: { paddingVertical: 8, paddingHorizontal: 14, borderRadius: 18, borderWidth: 1, borderColor: Palette.line }, selected: { backgroundColor: Palette.goldSoft, borderColor: Palette.gold }, languageText: { color: Palette.stone, fontFamily: BrandFonts.bodySemi }, selectedText: { color: Palette.goldDark }, prompt: { color: Palette.charcoal, fontFamily: BrandFonts.bodySemi, lineHeight: 23 }, input: { minHeight: 130, maxHeight: 240, borderRadius: 14, borderWidth: 1, borderColor: Palette.line, padding: 14, color: Palette.charcoal, fontFamily: BrandFonts.body, backgroundColor: '#fff' }, privacy: { color: Palette.stoneLight, fontSize: 12, lineHeight: 17 }, error: { color: Palette.danger, fontFamily: BrandFonts.bodySemi }, primary: { borderRadius: 14, backgroundColor: Palette.gold, padding: 15, alignItems: 'center' }, primaryText: { color: Palette.onAccent, fontFamily: BrandFonts.bodyBold, fontSize: 15 } });

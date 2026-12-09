import { useCallback, useEffect, useState } from 'react';
import { useFocusEffect, useLocalSearchParams } from 'expo-router';
import { Alert, Platform, Pressable, StyleSheet, Text, TextInput, View } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import * as Notifications from 'expo-notifications';
import { AndroidImportance } from 'expo-notifications';
import { AppHeader, Card, Screen, SectionTitle, ui } from '@/components/karma-ui';
import { BrandFonts, Palette } from '@/constants/theme';
import { useSession } from '@/context/auth-context';
import { apiCompleteRoutine, apiCreateRoutine, apiGetMyRoutines, apiSetRoutineActive, type MoodRoutine } from '@/services/api';

const isoDay = (date: Date) => new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Kolkata', year: 'numeric', month: '2-digit', day: '2-digit' }).format(date);
const daysBefore = (days: number) => { const date = new Date(); date.setDate(date.getDate() - days); return isoDay(date); };

export default function RoutinesScreen() {
  const { session } = useSession();
  const params = useLocalSearchParams<{ create?: string }>();
  const [routines, setRoutines] = useState<MoodRoutine[]>([]);
  const [title, setTitle] = useState(''); const [description, setDescription] = useState('');
  const [minutes, setMinutes] = useState('30'); const [time, setTime] = useState('19:00'); const [days, setDays] = useState('21');
  const [showCreate, setShowCreate] = useState(params.create === '1'); const [busy, setBusy] = useState(false);
  const refresh = useCallback(async () => { if (!session) return; const result = await apiGetMyRoutines(session); setRoutines(result.data?.routines || []); }, [session]);
  useFocusEffect(useCallback(() => { void refresh(); }, [refresh]));
  useEffect(() => {
    if (params.create !== '1') return;
    const timer = setTimeout(() => setShowCreate(true), 0);
    return () => clearTimeout(timer);
  }, [params.create]);
  const create = async () => {
    if (!session || !title.trim()) return Alert.alert('Add a routine name', 'For example: Evening meditation.');
    setBusy(true); const result = await apiCreateRoutine(session, { title: title.trim(), description: description.trim(), durationMinutes: Number(minutes), reminderTime: time, days: Number(days) }); setBusy(false);
    if (result.error || !result.data) return Alert.alert('Could not create routine', result.error || 'Please try again.');
    if (Platform.OS !== 'web') try { const permission = await Notifications.getPermissionsAsync(); if (permission.granted) { if (Platform.OS === 'android') await Notifications.setNotificationChannelAsync('routine-reminders', { name: 'Practice reminders', importance: AndroidImportance.DEFAULT }); const [hour, minute] = time.split(':').map(Number); await Notifications.scheduleNotificationAsync({ identifier: `routine-${result.data.routine.id}`, content: { title: result.data.routine.title, body: `Your ${minutes}-minute practice is ready.` }, trigger: { type: Notifications.SchedulableTriggerInputTypes.DAILY, hour, minute, ...(Platform.OS === 'android' ? { channelId: 'routine-reminders' } : {}) } }); } } catch { /* Reminders are optional; progress is still tracked. */ }
    setTitle(''); setDescription(''); setShowCreate(false); await refresh();
  };
  const markDone = async (routine: MoodRoutine) => { if (!session) return; const result = await apiCompleteRoutine(session, routine.id); if (result.error) return Alert.alert('Could not save', result.error); await refresh(); };
  const toggle = async (routine: MoodRoutine) => { if (!session) return; await apiSetRoutineActive(session, routine.id, !routine.is_active); if (!routine.is_active) { const permission = await Notifications.getPermissionsAsync(); if (permission.granted) { const [hour, minute] = routine.reminder_time.split(':').map(Number); await Notifications.scheduleNotificationAsync({ identifier: `routine-${routine.id}`, content: { title: routine.title, body: `Your ${routine.duration_minutes}-minute practice is ready.` }, trigger: { type: Notifications.SchedulableTriggerInputTypes.DAILY, hour, minute } }); } } else await Notifications.cancelScheduledNotificationAsync(`routine-${routine.id}`).catch(() => undefined); await refresh(); };
  return <Screen>
    <AppHeader title="Personal routines" subtitle="Your practice and progress" back action={<Pressable onPress={() => setShowCreate((open) => !open)} style={styles.addButton} accessibilityRole="button" accessibilityLabel={showCreate ? 'Close routine form' : 'Add a routine'}><Ionicons name={showCreate ? 'close' : 'add'} size={24} color={Palette.goldDark} /></Pressable>} />
    <Text style={ui.small}>Build a practice, keep your personal streak, and see how consistently you show up.</Text>
    {showCreate && <Card style={styles.form}>
      <View style={styles.sectionRow}><SectionTitle>Create a routine</SectionTitle><Pressable onPress={() => setShowCreate(false)}><Text style={styles.link}>Cancel</Text></Pressable></View>
      <TextInput value={title} onChangeText={setTitle} placeholder="e.g. Evening meditation" style={styles.input} />
      <TextInput value={description} onChangeText={setDescription} placeholder="Optional note" style={styles.input} />
      <View style={styles.fields}><Field label="Minutes" value={minutes} set={setMinutes} keyboardType="number-pad" /><Field label="Reminder (24-hour)" value={time} set={setTime} /><Field label="Days" value={days} set={setDays} keyboardType="number-pad" /></View>
      <Pressable disabled={busy} onPress={() => void create()} style={styles.button}><Text style={styles.buttonText}>{busy ? 'Saving…' : 'Start routine'}</Text></Pressable>
    </Card>}
    <SectionTitle>Your routines</SectionTitle>
    {routines.length ? routines.map((routine) => {
      const days14 = Array.from({ length: 14 }, (_, index) => { const date = daysBefore(13 - index); return { date, complete: routine.recent_completion_dates?.includes(date) || false, label: new Intl.DateTimeFormat('en', { timeZone: 'Asia/Kolkata', weekday: 'narrow' }).format(new Date(`${date}T12:00:00+05:30`)) }; });
      const adherence = Math.round(days14.filter((day) => day.complete).length / 14 * 100);
      return <Card key={routine.id} style={styles.routine}>
        <View style={styles.row}><Text style={styles.routineTitle}>{routine.title}</Text><Text style={styles.status}>{routine.is_active ? 'Active' : 'Paused'}</Text></View>
        <Text style={ui.small}>{routine.duration_minutes} minutes · {routine.reminder_time} · {routine.completed_days} total practice days</Text>
        {!!routine.description && <Text style={ui.small}>{routine.description}</Text>}
        <View style={styles.analysisBox}>
          <Text style={styles.analysisTitle}>YOUR ROUTINE STREAK</Text>
          <View style={styles.streakRow}><Metric value={routine.current_streak} label="current days" /><View style={styles.divider} /><Metric value={routine.best_streak} label="best streak" /><View style={styles.divider} /><Metric value={`${adherence}%`} label="last 14 days" /></View>
          <View style={styles.chart} accessibilityLabel="Fourteen day routine completion chart">{days14.map((day) => <View key={day.date} style={styles.chartColumn}><View style={[styles.chartBar, day.complete && styles.chartBarDone]} /><Text style={styles.chartLabel}>{day.label}</Text></View>)}</View>
        </View>
        <View style={styles.actions}><Pressable disabled={routine.completed_today || !routine.is_active} onPress={() => void markDone(routine)} style={[styles.outline, (routine.completed_today || !routine.is_active) && { opacity: 0.5 }]}><Text style={styles.outlineText}>{routine.completed_today ? 'Done today' : 'Mark today done'}</Text></Pressable><Pressable onPress={() => void toggle(routine)}><Text style={styles.link}>{routine.is_active ? 'Pause' : 'Resume'}</Text></Pressable></View>
      </Card>;
    }) : <Card><Text style={ui.small}>No routines yet. Tap the + button above to set up your first practice.</Text></Card>}
  </Screen>;
}
function Metric({ value, label }: { value: number | string; label: string }) { return <View style={styles.metric}><Text style={styles.metricValue}>{value}</Text><Text style={styles.metricLabel}>{label}</Text></View>; }
function Field({ label, value, set, keyboardType }: { label: string; value: string; set: (v: string) => void; keyboardType?: 'number-pad' }) { return <View style={{ flex: 1, gap: 5 }}><Text style={styles.label}>{label}</Text><TextInput value={value} onChangeText={set} keyboardType={keyboardType} style={styles.input} /></View>; }
const styles = StyleSheet.create({
  addButton: { width: 40, height: 40, borderRadius: 20, backgroundColor: Palette.goldSoft, alignItems: 'center', justifyContent: 'center' },
  form: { gap: 12, marginBottom: 16 }, sectionRow: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' },
  input: { borderWidth: 1, borderColor: Palette.line, borderRadius: 12, backgroundColor: '#fff', color: Palette.charcoal, padding: 12, fontFamily: BrandFonts.body },
  fields: { flexDirection: 'row', gap: 8 }, label: { color: Palette.stone, fontSize: 12, fontFamily: BrandFonts.bodySemi },
  button: { padding: 14, borderRadius: 12, backgroundColor: Palette.gold, alignItems: 'center' }, buttonText: { color: Palette.onAccent, fontFamily: BrandFonts.bodyBold },
  routine: { gap: 12, marginBottom: 12 }, row: { flexDirection: 'row', justifyContent: 'space-between', gap: 10 },
  routineTitle: { color: Palette.charcoal, fontFamily: BrandFonts.heading, fontSize: 18, flex: 1 }, status: { color: Palette.goldDark, fontFamily: BrandFonts.bodySemi },
  analysisBox: { gap: 10, padding: 12, borderRadius: 14, backgroundColor: Palette.goldSoft }, analysisTitle: { color: Palette.goldDark, fontSize: 9, fontWeight: '800', letterSpacing: 0.7 },
  streakRow: { flexDirection: 'row', alignItems: 'center' }, metric: { flex: 1, alignItems: 'center', gap: 2 }, metricValue: { color: Palette.charcoal, fontFamily: BrandFonts.heading, fontSize: 20, fontWeight: '700' }, metricLabel: { color: Palette.stone, textAlign: 'center', fontSize: 10 }, divider: { width: 1, height: 28, backgroundColor: Palette.line },
  chart: { height: 44, flexDirection: 'row', alignItems: 'flex-end', justifyContent: 'space-between', gap: 3, borderTopWidth: 1, borderTopColor: Palette.line, paddingTop: 6 }, chartColumn: { flex: 1, height: '100%', alignItems: 'center', justifyContent: 'flex-end', gap: 3 }, chartBar: { width: '72%', flex: 1, borderRadius: 4, backgroundColor: '#fff', minHeight: 5 }, chartBarDone: { backgroundColor: Palette.gold }, chartLabel: { color: Palette.stoneLight, fontSize: 8 },
  actions: { flexDirection: 'row', gap: 16, alignItems: 'center', marginTop: 2 }, outline: { borderWidth: 1, borderColor: Palette.line, paddingVertical: 9, paddingHorizontal: 12, borderRadius: 10 }, outlineText: { color: Palette.charcoal, fontFamily: BrandFonts.bodySemi }, link: { color: Palette.goldDark, fontFamily: BrandFonts.bodyBold },
});

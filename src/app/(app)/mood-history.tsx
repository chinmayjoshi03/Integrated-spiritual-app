import { useCallback, useMemo, useState } from 'react';
import { useFocusEffect, router } from 'expo-router';
import { ActivityIndicator, Pressable, StyleSheet, Text, View } from 'react-native';
import { AppHeader, Card, Screen, SectionTitle, ui } from '@/components/karma-ui';
import { BrandFonts, Palette } from '@/constants/theme';
import { useSession } from '@/context/auth-context';
import { apiGetMoodHistory, type MoodCheckin } from '@/services/api';

const isoDay = (date: Date) => new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Kolkata', year: 'numeric', month: '2-digit', day: '2-digit' }).format(date);
const daysBefore = (days: number) => { const date = new Date(); date.setDate(date.getDate() - days); return isoDay(date); };

export default function MoodHistoryScreen() {
  const { session } = useSession();
  const [items, setItems] = useState<MoodCheckin[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  useFocusEffect(useCallback(() => {
    if (!session) return;
    setLoading(true);
    void apiGetMoodHistory(session).then((result) => { setItems(result.data?.checkins || []); setError(result.error || ''); }).finally(() => setLoading(false));
  }, [session]));
  const past30Days = useMemo(() => items.filter((item) => item.checkin_date >= daysBefore(29)), [items]);
  const moodCounts = useMemo(() => Object.entries(past30Days.reduce<Record<string, number>>((counts, item) => { const mood = item.mood_name || 'Other'; counts[mood] = (counts[mood] || 0) + 1; return counts; }, {})).sort((a, b) => b[1] - a[1]), [past30Days]);
  const maxCount = Math.max(1, ...moodCounts.map(([, count]) => count));
  const activityDays = useMemo(() => Array.from({ length: 14 }, (_, index) => {
    const date = daysBefore(13 - index);
    const entry = items.find((item) => item.checkin_date === date);
    return { date, entry, label: new Intl.DateTimeFormat('en', { timeZone: 'Asia/Kolkata', weekday: 'narrow' }).format(new Date(`${date}T12:00:00+05:30`)) };
  }), [items]);
  return <Screen>
    <AppHeader title="Mood analysis" subtitle="Your private check-in patterns" back />
    <Text style={ui.small}>A reflection on your check-ins, not a diagnosis. Your original written responses are not shown to administrators.</Text>
    {loading ? <ActivityIndicator color={Palette.goldDark} /> : error ? <Text style={styles.error}>{error}</Text> : <>
      <Card style={styles.chartCard}>
        <SectionTitle>Check-in activity</SectionTitle>
        <Text style={ui.small}>Last 14 days · {activityDays.filter((day) => day.entry).length} check-ins</Text>
        <View style={styles.activityChart} accessibilityLabel="Bar chart of check-ins during the last 14 days">
          {activityDays.map((day) => <View key={day.date} style={styles.activityColumn}><View style={styles.activityTrack}><View style={[styles.activityBar, day.entry && styles.activityBarFilled]} /></View><Text style={styles.dayLabel}>{day.label}</Text></View>)}
        </View>
      </Card>
      <Card style={styles.chartCard}>
        <SectionTitle>Mood patterns</SectionTitle>
        <Text style={ui.small}>Check-ins by mood in the last 30 days.</Text>
        {moodCounts.length ? moodCounts.slice(0, 7).map(([mood, count]) => <View key={mood} style={styles.moodBarRow}><Text style={styles.moodBarName} numberOfLines={1}>{mood}</Text><View style={styles.moodBarTrack}><View style={[styles.moodBar, { width: `${Math.max(8, count / maxCount * 100)}%` }]} /></View><Text style={styles.moodBarCount}>{count}</Text></View>) : <Text style={styles.empty}>Complete an evening check-in to start seeing patterns here.</Text>}
      </Card>
      <SectionTitle>Recent reflections</SectionTitle>
      {items.length ? items.slice(0, 30).map((entry) => <Card key={entry.id} style={styles.entry}>
        <View style={styles.row}><Text style={styles.mood}>{entry.mood_name || 'Reflection'}</Text><Text style={styles.date}>{entry.checkin_date}</Text></View>
        <Text style={styles.summary}>{entry.summary}</Text>
        <View style={styles.suggestion}><Text style={styles.suggestionLabel}>SUGGESTED ACTIVITY</Text><Text style={styles.suggestionText}>{entry.activity_suggestion}</Text></View>
        {[...(entry.recommendations?.courses || []).map((course) => ({ title: course.title, route: `/courses/${course.id}`, price: course.price })), ...(entry.recommendations?.meditations || []).map((meditation) => ({ title: meditation.title, route: `/meditation/${meditation.id}`, price: meditation.price }))].map((item) => <Pressable key={item.route} onPress={() => router.push(item.route as any)}><Text style={styles.link}>Optional: {item.title} · {Number(item.price || 0) > 0 ? `₹${Number(item.price).toLocaleString('en-IN')}` : 'Free'} ›</Text></Pressable>)}
      </Card>) : <Card><Text style={styles.empty}>Your daily reflections and mood patterns will appear here.</Text></Card>}
    </>}
  </Screen>;
}
const styles = StyleSheet.create({
  chartCard: { gap: 12, marginBottom: 12 },
  activityChart: { height: 102, flexDirection: 'row', alignItems: 'flex-end', justifyContent: 'space-between', gap: 4, paddingTop: 14 },
  activityColumn: { flex: 1, alignItems: 'center', justifyContent: 'flex-end', gap: 6, height: '100%' },
  activityTrack: { width: '70%', flex: 1, maxHeight: 62, borderRadius: 6, backgroundColor: Palette.goldSoft, justifyContent: 'flex-end', overflow: 'hidden' },
  activityBar: { height: 5, width: '100%', backgroundColor: 'transparent' },
  activityBarFilled: { height: '100%', backgroundColor: Palette.gold },
  dayLabel: { color: Palette.stoneLight, fontSize: 10 },
  moodBarRow: { flexDirection: 'row', alignItems: 'center', gap: 10 },
  moodBarName: { width: 82, color: Palette.charcoal, fontFamily: BrandFonts.bodySemi, fontSize: 12 },
  moodBarTrack: { flex: 1, height: 10, backgroundColor: Palette.goldSoft, borderRadius: 8, overflow: 'hidden' },
  moodBar: { height: '100%', backgroundColor: Palette.gold, borderRadius: 8 },
  moodBarCount: { width: 22, textAlign: 'right', color: Palette.stone, fontSize: 12, fontWeight: '700' },
  row: { flexDirection: 'row', justifyContent: 'space-between', gap: 12 },
  mood: { color: Palette.charcoal, fontFamily: BrandFonts.bodyBold },
  date: { color: Palette.stoneLight, fontSize: 12 },
  entry: { gap: 10, marginBottom: 10 },
  summary: { color: Palette.charcoal, lineHeight: 22 },
  suggestion: { gap: 4, padding: 10, backgroundColor: Palette.goldSoft, borderRadius: 10 },
  suggestionLabel: { color: Palette.goldDark, fontSize: 9, fontWeight: '800', letterSpacing: 0.7 },
  suggestionText: { color: Palette.charcoal, fontSize: 13, lineHeight: 18 },
  link: { color: Palette.goldDark, fontFamily: BrandFonts.bodySemi, paddingTop: 3 },
  empty: { color: Palette.stone, lineHeight: 20 },
  error: { color: Palette.danger },
});

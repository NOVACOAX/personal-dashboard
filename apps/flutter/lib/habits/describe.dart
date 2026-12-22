import '../app/format.dart';
import 'models.dart';
import 'texts.dart';

/// "day" or "days", "week" or "weeks", for a streak of `n`.
String streakUnitText(int n, String unit) => unit == 'weeks' ? (n == 1 ? 'week' : 'weeks') : (n == 1 ? 'day' : 'days');

/// Words about a habit for the Habits tab and the detail screen.
String streakText(Streak s) => '${s.current} ${streakUnitText(s.current, s.unit)} · best ${s.best}';

/// The Habits tab's second line: what the habit asks for (where that isn't obvious), then the streak.
String habitSubtitle(HabitCard h, {int plants = 0}) {
  final streak = streakText(h.streak);
  if (h.kind == 'doom') return 'Under ${minutes(h.goal.target)} · $streak';
  if (h.kind == 'plants') return plants == 0 ? streak : '$streak · ${plural(plants, 'plant')}';
  if (h.isCustom && h.perWeek) return '${scheduleText(h.schedule)} · ${h.progressText}';
  if (h.isCustom) return '${scheduleText(h.schedule)} · $streak';
  return streak;
}

/// What the Journaling habit counts.
const journalDescription = 'Days you write in Chirp. Book entries and vault entries don\'t count.';

/// The detail screen's goal line.
String goalLine(HabitCard h, int glassMl) => switch (h.kind) {
      'water' => 'Goal ${grouped(h.goal.target)} ml a day · glass $glassMl ml',
      'steps' => 'Goal ${grouped(h.goal.target)} steps a day',
      'reading' => 'Goal ${h.goal.target.round()} min a day',
      'doom' => 'At most ${minutes(h.goal.target)} a day',
      'plants' => 'Each plant on its own days',
      'workouts' => 'Follows your openGym plan',
      'journal' => journalDescription,
      _ => scheduleText(h.schedule),
    };

/// A day's value against that day's goal, for the list view.
String dayValueText(HabitCard h, HabitDay d) => switch (h.kind) {
      'water' => '${grouped(d.value)} of ${grouped(d.goal)} ml',
      'steps' => '${grouped(d.value)} of ${grouped(d.goal)}',
      'reading' => '${d.value.round()} of ${d.goal.round()} min',
      'doom' => '${minutes(d.value)} of ${minutes(d.goal)}',
      'plants' => d.value > 0 ? 'Watered ${plural(d.value.toInt(), 'plant')}' : '—',
      'journal' => d.value > 0 ? plural(d.value.toInt(), 'entry', 'entries') : '—',
      _ => d.value > 0 ? 'Done' : '—',
    };

String statusWord(DayStatus s) => switch (s) {
      DayStatus.met => 'Met',
      DayStatus.missed => 'Missed',
      DayStatus.notDue => 'Not due',
      DayStatus.open => 'Today',
    };

const _wd = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'];

/// "Mon 23 Nov"
String dayLabel(String ymd) {
  final d = DateTime(int.parse(ymd.substring(0, 4)), int.parse(ymd.substring(5, 7)), int.parse(ymd.substring(8, 10)));
  return '${_wd[d.weekday - 1]} ${shortDate(d)}';
}

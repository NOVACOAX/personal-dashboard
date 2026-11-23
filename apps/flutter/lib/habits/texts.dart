import '../app/format.dart';

/// The dashboard's progress lines (`dashboard/server/habits/view.ts`), for the phone's own taps on top of them.
String plural(int n, String one, [String? many]) => '$n ${n == 1 ? one : many ?? '${one}s'}';

String waterText(num ml, num goal, int glassMl) => '${(ml / glassMl).round()} of ${plural((goal / glassMl).round(), 'glass', 'glasses')}';

String plantsText(int due, {required bool any}) => !any ? 'No plants yet' : due == 0 ? 'All watered' : '${plural(due, 'plant')} due';

const _days = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'];

String scheduleText(Map<String, dynamic> s) {
  switch (s['type']) {
    case 'perWeek':
      return '${plural((s['n'] as num).toInt(), 'time')} a week';
    case 'weekdays':
      final days = [for (final d in s['days'] as List) (d as num).toInt()];
      return days.length == 7 ? 'Every day' : days.map((d) => _days[d - 1]).join(', ');
    default:
      return 'Every day';
  }
}

/// Is an own habit asked for on this day (1 = Monday … 7 = Sunday)?
bool dueOnWeekday(Map<String, dynamic> s, int weekday) => switch (s['type']) {
      'daily' => true,
      'weekdays' => (s['days'] as List).contains(weekday),
      _ => false,
    };

String stepsText(num v, num goal) => '${grouped(v)} of ${grouped(goal)}';
String readingText(num v, num goal) => '${v.round()} of ${goal.round()} min';
String doomText(num v, num goal) => '${minutes(v)} of ${minutes(goal)}';

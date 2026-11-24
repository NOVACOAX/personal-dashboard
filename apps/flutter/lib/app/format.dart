const _weekdays = ['Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday', 'Sunday'];
const _months = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];
const _shortMonths = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];

String two(int n) => n.toString().padLeft(2, '0');

/// "Monday 23 November"
String longDate(DateTime d) => '${_weekdays[d.weekday - 1]} ${d.day} ${_months[d.month - 1]}';

/// "24 Sep"
String shortDate(DateTime d) => '${d.day} ${_shortMonths[d.month - 1]}';

/// "Mon 30 Nov"
String shortDayDate(DateTime d) => '${_weekdays[d.weekday - 1].substring(0, 3)} ${shortDate(d)}';

/// "09:12" in the phone's time.
String clock(DateTime d) {
  final l = d.toLocal();
  return '${two(l.hour)}:${two(l.minute)}';
}

/// "10:42" today, "yesterday 21:40", or "24 Sep 21:40".
String when(DateTime d, DateTime now) {
  final l = d.toLocal(), n = now.toLocal();
  final day = DateTime(l.year, l.month, l.day), today = DateTime(n.year, n.month, n.day);
  final diff = today.difference(day).inDays;
  if (diff == 0) return clock(l);
  if (diff == 1) return 'yesterday ${clock(l)}';
  return '${shortDate(l)} ${clock(l)}';
}

/// 192 → "3h 12m", 42 → "42m", 60 → "1h".
String minutes(num m) {
  final total = m.round().clamp(0, 1 << 31);
  final h = total ~/ 60, r = total % 60;
  if (h == 0) return '${r}m';
  return r == 0 ? '${h}h' : '${h}h ${r}m';
}

final _thousands = RegExp(r'\B(?=(\d{3})+(?!\d))');
String grouped(num n) => n.round().toString().replaceAllMapped(_thousands, (_) => ',');

/// The address's name for people: Tailscale or the home network.
String viaName(String? base) {
  if (base == null) return 'nowhere';
  final host = Uri.tryParse(base)?.host ?? '';
  return host.endsWith('.ts.net') ? 'Tailscale' : 'home Wi-Fi';
}

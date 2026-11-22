// "When you use screens": hours of the week for a range up to a month, week columns of days for a longer one.
export function heatMode(from: string, to: string): 'hours' | 'weeks' {
  const days = Math.round((Date.parse(`${to}T00:00:00Z`) - Date.parse(`${from}T00:00:00Z`)) / 86_400_000) + 1
  return days > 31 ? 'weeks' : 'hours'
}

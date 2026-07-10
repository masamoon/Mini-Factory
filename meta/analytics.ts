export interface AnalyticsEvent { name: string; levelId: string; value?: string; at: number }

const KEY = 'mini-factory:analytics:v1'

export function logEvent(name: string, levelId: string, value?: string): void {
  let events: AnalyticsEvent[] = []
  try { events = JSON.parse(localStorage.getItem(KEY) ?? '[]') as AnalyticsEvent[] } catch { /* local telemetry stays best-effort */ }
  events.push({ name, levelId, value, at: Date.now() })
  localStorage.setItem(KEY, JSON.stringify(events.slice(-200)))
}

export function inSchedule(start?: string, end?: string, now = new Date()) {
  if (!start || !end || start === end) return true;
  const time = new Date(+now + 330 * 60000).toISOString().slice(11, 16);
  return start < end ? time >= start && time < end : time >= start || time < end;
}
export function schedule<T extends { ordering: boolean; support: boolean }>(
  cfg: T,
  x: any,
  now = new Date(),
): T {
  return {
    ...cfg,
    ordering: cfg.ordering && inSchedule(x?.opens, x?.closes, now),
    support: cfg.support && inSchedule(x?.supportFrom, x?.supportUntil, now),
  };
}

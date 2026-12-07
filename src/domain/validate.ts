export function parseStudentNumber(input: string): string | null {
  const trimmed = input.trim();
  if (!/^[0-9]{1,6}$/.test(trimmed)) return null;
  return trimmed;
}

export function parseClassCode(input: string): string | null {
  const trimmed = input.trim();
  if (!/^[A-Za-z0-9-]{4,40}$/.test(trimmed)) return null;
  return trimmed;
}

export function parseEditWindow(minutes: number): number | null {
  if (!Number.isInteger(minutes) || minutes < 15 || minutes > 480) return null;
  return minutes;
}

export function parseSkillName(input: string): string | null {
  const trimmed = input.trim();
  if (trimmed.length < 1 || trimmed.length > 80) return null;
  return trimmed;
}

export function parseStep(input: string): string | null {
  const trimmed = input.trim();
  if (trimmed.length < 1 || trimmed.length > 400) return null;
  return trimmed;
}

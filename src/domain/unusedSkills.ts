/** A skill can be deleted only when it, and every sub-skill under it, has never been scored. */

export type SkillNode = {
  id: number;
  parentId: number | null;
};

export type ScoredSkill = {
  skillId: number;
};

export function skillFamilyIds(skillId: number, skills: readonly SkillNode[]): number[] {
  const ids = [skillId];
  for (const skill of skills) {
    if (skill.parentId === skillId) ids.push(skill.id);
  }
  return ids;
}

export function skillHasAttempts(
  skillId: number,
  skills: readonly SkillNode[],
  practices: readonly ScoredSkill[],
): boolean {
  const family = new Set(skillFamilyIds(skillId, skills));
  return practices.some((row) => family.has(row.skillId));
}

export function canDeleteSkill(
  skillId: number,
  skills: readonly SkillNode[],
  practices: readonly ScoredSkill[],
): boolean {
  return !skillHasAttempts(skillId, skills, practices);
}

export function messageFrom(error: unknown): string {
  const raw =
    error instanceof Error
      ? error.message
      : error && typeof error === "object" && "message" in error && typeof error.message === "string"
        ? error.message
        : "Something went wrong. Try again.";

  if (/students_number_unique/i.test(raw)) return "That number is already on the list.";
  if (/skills_name_length|Give the skill a name/i.test(raw)) {
    return "Give the skill a name up to 80 characters.";
  }

  const line = raw.replace(/^.*ERROR:\s+/s, "").split("\n")[0]?.trim();
  return line || "Something went wrong. Try again.";
}

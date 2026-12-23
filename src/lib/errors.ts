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
  if (/has been scored/i.test(raw)) {
    return "This skill has been scored. Hide it instead so past practices stay in the data.";
  }
  if (/instructor_delete_unused_skill|Could not find the function/i.test(raw)) {
    return "Deleting an unused skill needs the latest database update. Hide it for now, or ask for the update to be applied.";
  }

  const line = raw.replace(/^.*ERROR:\s+/s, "").split("\n")[0]?.trim();
  return line || "Something went wrong. Try again.";
}

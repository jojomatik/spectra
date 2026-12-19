export function githubRepository(value: string): RegExpExecArray | null {
  const parts = /^([a-zA-Z0-9_.-]{1,100})\/([a-zA-Z0-9_.-]{1,100})$/.exec(
    value,
  );
  if (
    !parts ||
    [".", ".."].includes(parts[1]!) ||
    [".", ".."].includes(parts[2]!)
  )
    return null;
  return parts;
}

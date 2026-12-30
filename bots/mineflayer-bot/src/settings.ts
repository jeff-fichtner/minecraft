/** A required setting. There are no defaults: one that is missing or blank stops the program. */
export function setting(name: string): string {
  const value = process.env[name];
  if (value === undefined || value.trim() === "") {
    throw new Error(`${name} is not set`);
  }
  return value.trim();
}

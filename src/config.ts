export function required(name: string): string {
  const value = process.env[name]?.trim();
  if (!value) throw new Error("Missing required configuration: " + name);
  return value;
}

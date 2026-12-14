import { timingSafeEqual } from "node:crypto";
export function validWebhookSecret(received: string | null, expected: string): boolean {
  if (!received || !/^[A-Za-z0-9_-]{32,256}$/.test(expected)) return false;
  const a = Buffer.from(received), b = Buffer.from(expected);
  return a.length === b.length && timingSafeEqual(a, b);
}

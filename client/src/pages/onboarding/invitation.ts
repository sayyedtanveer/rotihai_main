// Admin copies an absolute URL with the private invitation in its fragment.
export function invitationCode(input: string, origin: string): string {
  const value = input.trim();
  const prefix = origin + "/business-application#";
  const code = value.startsWith(prefix) ? value.slice(prefix.length) : value;
  return /^[0-9a-f]{64}$/.test(code) ? code : "";
}

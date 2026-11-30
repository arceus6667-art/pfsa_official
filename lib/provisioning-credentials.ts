// Browser cryptographic randomness; existing manually assigned IDs remain supported.
function randomText(alphabet: string, length: number) {
  const limit = 256 - (256 % alphabet.length);
  let value = '';
  while (value.length < length) {
    for (const byte of crypto.getRandomValues(new Uint8Array(length * 2))) {
      if (byte < limit) value += alphabet[byte % alphabet.length];
      if (value.length === length) break;
    }
  }
  return value;
}
export function generateCandidateId() {
  return randomText('ABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789', 6);
}
export function generateTemporaryPassword() {
  // Guaranteed character classes plus 20 cryptographically random characters.
  return 'Aa7!' + randomText('ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789!@#$%&*', 20);
}

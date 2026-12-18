/** Replace ASCII control characters with spaces without altering other text. */
export function stripControlCharacters(value) {
  return Array.from(String(value), character => {
    const code = character.charCodeAt(0)
    return code <= 0x1f || code === 0x7f ? ' ' : character
  }).join('')
}

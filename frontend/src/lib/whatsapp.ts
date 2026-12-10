/**
 * Build a WhatsApp "click to chat" link (https://wa.me/<number>?text=...).
 * Local numbers starting with 0 (e.g. 050-1234567) are converted to
 * international format using the given country code (e.g. 972).
 * Returns null when the phone number has no usable digits.
 */
export function whatsappUrl(phone: string, text: string, countryCode = "972"): string | null {
  const trimmed = phone.trim();
  let digits = trimmed.replace(/\D/g, "");
  if (!digits) return null;
  if (trimmed.startsWith("+")) {
    // already international
  } else if (digits.startsWith("00")) {
    digits = digits.slice(2);
  } else if (digits.startsWith("0")) {
    digits = `${countryCode.replace(/\D/g, "")}${digits.slice(1)}`;
  }
  return `https://wa.me/${digits}?text=${encodeURIComponent(text)}`;
}

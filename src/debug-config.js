// Allowlist for the Firebase debug panel (ui/debug.js).
//
// Put SHA-256 hex hashes of allowed account emails here. Emails are trimmed
// and lowercased before hashing. Generate a hash with:
//
//   node -e "const c=require('crypto');console.log(c.createHash('sha256').update(process.argv[1].trim().toLowerCase()).digest('hex'))" "you@example.com"
//
// Only accounts whose normalized email hash is listed here see the panel.
export const DEBUG_EMAIL_HASHES = [
  "3f258ffcf13c9bdb0eb40374bd08c30e861ba4f8eb64a6d460c33d0b6071d3fe",
  "7e6ea62ad413e64265919670246b2992f4d15ca38b994c27298b63a588dd8ba8",
];

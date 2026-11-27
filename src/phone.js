'use strict';

// Shared by the contact store and the desktop form so validation stays identical.
function phoneError(input) {
  const phone = String(input ?? '');
  if (/[^0-9]/.test(phone)) return 'Use numbers only (0–9), without spaces or a country code.';
  if (phone.length !== 10) return 'Enter exactly 10 digits (for example, 0771234567).';
  if (!phone.startsWith('07')) return 'Sri Lankan mobile numbers must start with 07.';
  return '';
}

function normalizePhone(input) {
  const error = phoneError(input);
  if (error) throw new Error(error);
  return String(input);
}

if (typeof module !== 'undefined' && module.exports) module.exports = { phoneError, normalizePhone };
else window.phoneValidation = Object.freeze({ phoneError });

'use strict';

// Shared by the contact store and the desktop form so validation stays identical.
function cleanPhone(input) {
  const phone = String(input ?? '').replace(/\s/g, '');
  return /^\+947[0-9]{8}$/.test(phone) ? '0' + phone.slice(3) : phone;
}
function phoneError(input) {
  const phone = cleanPhone(input);
  if (phone.startsWith('+')) return 'Enter a Sri Lankan mobile number such as +94771234567 or 0771234567.';
  if (/[^0-9]/.test(phone)) return 'Use numbers only (0–9), with an optional +94 prefix.';
  if (phone.length !== 10) return 'Enter exactly 10 digits (for example, 0771234567).';
  if (!phone.startsWith('07')) return 'Sri Lankan mobile numbers must start with 07.';
  return '';
}

function normalizePhone(input) {
  const error = phoneError(input);
  if (error) throw new Error(error);
  return cleanPhone(input);
}

if (typeof module !== 'undefined' && module.exports) module.exports = { phoneError, normalizePhone, cleanPhone };
else window.phoneValidation = Object.freeze({ phoneError, cleanPhone });

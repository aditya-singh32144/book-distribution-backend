export const FULL_NAME_REGEX = /^[\p{L}\p{M}][\p{L}\p{M} .'\-]{1,59}$/u;

export const PASSWORD_REGEX = /^(?=.*[a-z])(?=.*[A-Z])(?=.*\d).{8,64}$/;

export const PIN_CODE_REGEX = /^[1-9][0-9]{5}$/;

export const CENTRE_CODE_REGEX = /^[A-HJ-NP-Z2-9]{6}$/;

export const CENTRE_CODE_ALPHABET = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';

export const OTP_REGEX = /^\d{6}$/;

export const INDIAN_STATES_AND_UTS = [
  // 28 States
  'Andhra Pradesh',
  'Arunachal Pradesh',
  'Assam',
  'Bihar',
  'Chhattisgarh',
  'Goa',
  'Gujarat',
  'Haryana',
  'Himachal Pradesh',
  'Jharkhand',
  'Karnataka',
  'Kerala',
  'Madhya Pradesh',
  'Maharashtra',
  'Manipur',
  'Meghalaya',
  'Mizoram',
  'Nagaland',
  'Odisha',
  'Punjab',
  'Rajasthan',
  'Sikkim',
  'Tamil Nadu',
  'Telangana',
  'Tripura',
  'Uttar Pradesh',
  'Uttarakhand',
  'West Bengal',
  // 8 Union Territories
  'Andaman and Nicobar Islands',
  'Chandigarh',
  'Dadra and Nagar Haveli and Daman and Diu',
  'Delhi',
  'Jammu and Kashmir',
  'Ladakh',
  'Lakshadweep',
  'Puducherry',
] as const;

export function normalizeEmail(email: string): string {
  return email.trim().toLowerCase();
}

export function normalizeIndianMobile(raw: string): string | null {
  const digitsOnly = raw.replace(/[\s\-()]/g, '');
  let tenDigits = digitsOnly;

  if (tenDigits.startsWith('+91')) {
    tenDigits = tenDigits.slice(3);
  } else if (tenDigits.startsWith('91') && tenDigits.length === 12) {
    tenDigits = tenDigits.slice(2);
  } else if (tenDigits.startsWith('0') && tenDigits.length === 11) {
    tenDigits = tenDigits.slice(1);
  }

  if (!/^[6-9]\d{9}$/.test(tenDigits)) {
    return null;
  }
  return `+91${tenDigits}`;
}

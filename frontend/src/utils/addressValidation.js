import { GST_STATES, detectPlaceOfSupply } from "./gstStates.js";

const FAKE_SEQUENTIAL_PHONES = new Set([
  "1234567890",
  "0123456789",
  "9876543210",
  "6789012345",
  "7890123456",
  "8901234567",
]);

const FAKE_PINCODES = new Set([
  "123456",
  "654321",
  "111111",
  "222222",
  "333333",
  "444444",
  "555555",
  "666666",
  "777777",
  "888888",
  "999999",
]);

export function normalizeIndianPhone(rawPhone = "") {
  let digits = String(rawPhone || "").replace(/\D/g, "");
  if (digits.length === 12 && digits.startsWith("91")) {
    digits = digits.slice(2);
  } else if (digits.length === 11 && digits.startsWith("0")) {
    digits = digits.slice(1);
  }
  return digits;
}

export function validateIndianPhone(rawPhone = "") {
  const digits = normalizeIndianPhone(rawPhone);
  if (!/^[6-9]\d{9}$/.test(digits) || /^(\d)\1{9}$/.test(digits) || FAKE_SEQUENTIAL_PHONES.has(digits)) {
    return {
      valid: false,
      message: "Please enter a valid 10 digit phone number",
    };
  }
  return { valid: true, phone: digits };
}

export function validatePostalCode(rawPin = "") {
  const pin = String(rawPin || "").trim();
  if (!/^[1-9]\d{5}$/.test(pin)) {
    return {
      valid: false,
      message: "Please enter a valid 6-digit Indian PIN code.",
    };
  }
  if (/^(\d)\1{5}$/.test(pin) || FAKE_PINCODES.has(pin)) {
    return {
      valid: false,
      message: "Please enter a genuine Indian postal PIN code.",
    };
  }
  return { valid: true, postalCode: pin };
}

export function findValidIndianState(rawState = "") {
  const clean = String(rawState || "").trim().toLowerCase();
  if (!clean) return null;
  return (
    GST_STATES.find((st) => {
      const lowerName = st.name.toLowerCase();
      return (
        clean === lowerName ||
        clean === st.code ||
        clean === `${st.code} - ${lowerName}` ||
        clean === `${st.code}-${lowerName}`
      );
    }) || null
  );
}

export function validateAddressDetails(info = {}, label = "Shipping", { requireLocality = true } = {}) {
  const firstName = String(info.firstName || "").trim();
  if (firstName.length < 2 || !/[a-zA-Z]{2,}/.test(firstName)) {
    return { valid: false, message: `Please enter a valid ${label.toLowerCase()} first name.` };
  }

  if (info.email !== undefined && String(info.email || "").trim() !== "") {
    const email = String(info.email).trim();
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
      return { valid: false, message: `Please enter a valid ${label.toLowerCase()} email address.` };
    }
  }

  const phoneCheck = validateIndianPhone(info.phone);
  if (!phoneCheck.valid) {
    return { valid: false, message: phoneCheck.message };
  }

  const street = String(info.address || "").trim();
  const streetLetters = (street.match(/[a-zA-Z]/g) || []).length;
  if (street.length < 5 || streetLetters < 3 || /(.)\1{4,}/.test(street)) {
    return {
      valid: false,
      message: `${label}: Please enter a complete, valid street address (at least 5 characters, e.g. house/flat no. & street name).`,
    };
  }

  const locality = String(info.locality || "").trim();
  if (requireLocality || locality.length > 0) {
    const locLetters = (locality.match(/[a-zA-Z]/g) || []).length;
    if (locality.length < 3 || locLetters < 2 || /(.)\1{4,}/.test(locality)) {
      return {
        valid: false,
        message: `${label}: Please enter a valid locality / area (at least 3 characters).`,
      };
    }
  }

  const city = String(info.city || "").trim();
  if (city.length < 2 || !/^[a-zA-Z\s.\-]{2,}$/.test(city) || /(.)\1{4,}/.test(city)) {
    return {
      valid: false,
      message: `${label}: Please enter a valid city / town name.`,
    };
  }

  const matchedState = findValidIndianState(info.state);
  if (!matchedState) {
    return {
      valid: false,
      message: `${label}: Please enter a valid Indian State / Union Territory (e.g. Tamil Nadu, Karnataka, Maharashtra).`,
    };
  }

  const pinCheck = validatePostalCode(info.postalCode);
  if (!pinCheck.valid) {
    return { valid: false, message: `${label}: ${pinCheck.message}` };
  }

  const pinPos = detectPlaceOfSupply({ pincode: pinCheck.postalCode });
  if (pinPos?.source === "pincode" && pinPos.code !== matchedState.code) {
    return {
      valid: false,
      message: `${label}: PIN code ${pinCheck.postalCode} belongs to ${pinPos.name}, not ${matchedState.name}.`,
    };
  }

  return {
    valid: true,
    normalizedPhone: phoneCheck.phone,
    normalizedPin: pinCheck.postalCode,
    matchedState,
  };
}

export async function verifyIndianPincodeOnline(postalCode, expectedStateName = "") {
  const pinCheck = validatePostalCode(postalCode);
  if (!pinCheck.valid) {
    return { valid: false, message: pinCheck.message };
  }

  try {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 5000);
    const res = await fetch(`https://api.postalpincode.in/pincode/${pinCheck.postalCode}`, {
      signal: controller.signal,
    });
    clearTimeout(timer);

    if (!res.ok) {
      return { valid: true, offlineFallback: true };
    }
    const data = await res.json();
    const first = Array.isArray(data) ? data[0] : null;
    if (!first) {
      return { valid: true, offlineFallback: true };
    }
    if (first.Status !== "Success" || !Array.isArray(first.PostOffice) || first.PostOffice.length === 0) {
      return {
        valid: false,
        message: `PIN code ${pinCheck.postalCode} was not found in India Post. Please enter a valid PIN code.`,
      };
    }

    const po = first.PostOffice[0];
    const officialState = String(po.State || "").trim();
    const officialDistrict = String(po.District || "").trim();

    if (expectedStateName) {
      const matchedExpected = findValidIndianState(expectedStateName);
      const matchedOfficial = findValidIndianState(officialState);
      if (matchedExpected && matchedOfficial && matchedExpected.code !== matchedOfficial.code) {
        return {
          valid: false,
          message: `PIN code ${pinCheck.postalCode} belongs to ${officialState} (${officialDistrict}), not ${matchedExpected.name}.`,
        };
      }
    }

    return {
      valid: true,
      postalCode: pinCheck.postalCode,
      state: officialState,
      district: officialDistrict,
    };
  } catch {
    // If India Post API times out / is unreachable, fall back to offline validation
    return { valid: true, offlineFallback: true };
  }
}

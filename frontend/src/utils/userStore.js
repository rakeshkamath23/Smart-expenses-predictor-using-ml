/**
 * userStore.js
 * Central utility for reading/writing the current user's profile
 * data to localStorage, so name/email/phone flow from Register → Profile → Navbar.
 */

import api from '../api/axios';

const USER_KEY = 'smart_expenses_user';

/** Returns initials (up to 2 chars) from a username or full name */
export function getInitials(name = '') {
  const parts = name.trim().split(/\s+/).filter(Boolean);
  if (parts.length === 0) return '?';
  if (parts.length === 1) return parts[0].slice(0, 2).toUpperCase();
  return (parts[0][0] + parts[parts.length - 1][0]).toUpperCase();
}

/** Read the stored user object. Returns {} if nothing saved. */
export function getStoredUser() {
  try {
    const raw = localStorage.getItem(USER_KEY);
    if (raw) return JSON.parse(raw);
  } catch {
    // ignore
  }
  return {};
}

/**
 * Merge new fields into the stored user object and save.
 * Dispatches 'smart_expenses_user_updated' so components can react.
 */
export function saveUserFields(fields = {}) {
  const current = getStoredUser();
  const updated = { ...current, ...fields };
  try {
    localStorage.setItem(USER_KEY, JSON.stringify(updated));
    window.dispatchEvent(new Event('smart_expenses_user_updated'));
  } catch {
    // ignore
  }
  return updated;
}

/* ------------------------------------------------------------------------------------------
 * Local accounts (this app has no auth server: accounts live in this browser's localStorage).
 * Passwords are never stored: only a per-account random salt and SHA-256(salt + password).
 * ---------------------------------------------------------------------------------------- */
const ACCOUNTS_KEY = 'smart_expenses_accounts';
export const MIN_PASSWORD_LENGTH = 8;
const SERVER_TIMEOUT_MS = 5000;

/** POST to the Django auth API. Returns { status, data } or null when the server cannot be reached. */
async function callAuthApi(path, body) {
  try {
    const res = await api.post(path, body, { timeout: SERVER_TIMEOUT_MS });
    return { status: res.status, data: res.data };
  } catch (err) {
    if (err?.response) return { status: err.response.status, data: err.response.data };
    return null; // offline / backend not running
  }
}

function startSession(profile) {
  const current = getStoredUser();
  // Same person signing in again keeps their saved profile extras; a different account starts clean
  const next = normalize(current.username) === normalize(profile.username) ? { ...current, ...profile } : profile;
  localStorage.setItem(USER_KEY, JSON.stringify(next));
  window.dispatchEvent(new Event('smart_expenses_user_updated'));
  return next;
}
export const DEMO_ACCOUNT = {
  username: 'rakesh',
  password: 'password123',
  email: 'rakesh@example.com',
  phone_number: '+91 9876543210'
};

function readAccounts() {
  try {
    const parsed = JSON.parse(localStorage.getItem(ACCOUNTS_KEY) || '[]');
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
}

function writeAccounts(accounts) {
  localStorage.setItem(ACCOUNTS_KEY, JSON.stringify(accounts));
}

/* Pure-JS SHA-256, used only where crypto.subtle is unavailable (plain-http on a LAN address) */
function sha256Fallback(message) {
  const K = [
    0x428a2f98, 0x71374491, 0xb5c0fbcf, 0xe9b5dba5, 0x3956c25b, 0x59f111f1, 0x923f82a4, 0xab1c5ed5,
    0xd807aa98, 0x12835b01, 0x243185be, 0x550c7dc3, 0x72be5d74, 0x80deb1fe, 0x9bdc06a7, 0xc19bf174,
    0xe49b69c1, 0xefbe4786, 0x0fc19dc6, 0x240ca1cc, 0x2de92c6f, 0x4a7484aa, 0x5cb0a9dc, 0x76f988da,
    0x983e5152, 0xa831c66d, 0xb00327c8, 0xbf597fc7, 0xc6e00bf3, 0xd5a79147, 0x06ca6351, 0x14292967,
    0x27b70a85, 0x2e1b2138, 0x4d2c6dfc, 0x53380d13, 0x650a7354, 0x766a0abb, 0x81c2c92e, 0x92722c85,
    0xa2bfe8a1, 0xa81a664b, 0xc24b8b70, 0xc76c51a3, 0xd192e819, 0xd6990624, 0xf40e3585, 0x106aa070,
    0x19a4c116, 0x1e376c08, 0x2748774c, 0x34b0bcb5, 0x391c0cb3, 0x4ed8aa4a, 0x5b9cca4f, 0x682e6ff3,
    0x748f82ee, 0x78a5636f, 0x84c87814, 0x8cc70208, 0x90befffa, 0xa4506ceb, 0xbef9a3f7, 0xc67178f2
  ];
  const bytes = new TextEncoder().encode(message);
  const bitLength = bytes.length * 8;
  const padded = new Uint8Array(((bytes.length + 9 + 63) >> 6) << 6);
  padded.set(bytes);
  padded[bytes.length] = 0x80;
  const view = new DataView(padded.buffer);
  view.setUint32(padded.length - 8, Math.floor(bitLength / 0x100000000));
  view.setUint32(padded.length - 4, bitLength >>> 0);

  const H = [0x6a09e667, 0xbb67ae85, 0x3c6ef372, 0xa54ff53a, 0x510e527f, 0x9b05688c, 0x1f83d9ab, 0x5be0cd19];
  const W = new Uint32Array(64);
  const rotr = (x, n) => (x >>> n) | (x << (32 - n));
  for (let offset = 0; offset < padded.length; offset += 64) {
    for (let i = 0; i < 16; i++) W[i] = view.getUint32(offset + i * 4);
    for (let i = 16; i < 64; i++) {
      const s0 = rotr(W[i - 15], 7) ^ rotr(W[i - 15], 18) ^ (W[i - 15] >>> 3);
      const s1 = rotr(W[i - 2], 17) ^ rotr(W[i - 2], 19) ^ (W[i - 2] >>> 10);
      W[i] = (W[i - 16] + s0 + W[i - 7] + s1) >>> 0;
    }
    let [a, b, c, d, e, f, g, h] = H;
    for (let i = 0; i < 64; i++) {
      const S1 = rotr(e, 6) ^ rotr(e, 11) ^ rotr(e, 25);
      const ch = (e & f) ^ (~e & g);
      const t1 = (h + S1 + ch + K[i] + W[i]) >>> 0;
      const S0 = rotr(a, 2) ^ rotr(a, 13) ^ rotr(a, 22);
      const maj = (a & b) ^ (a & c) ^ (b & c);
      const t2 = (S0 + maj) >>> 0;
      h = g; g = f; f = e; e = (d + t1) >>> 0; d = c; c = b; b = a; a = (t1 + t2) >>> 0;
    }
    H[0] = (H[0] + a) >>> 0; H[1] = (H[1] + b) >>> 0; H[2] = (H[2] + c) >>> 0; H[3] = (H[3] + d) >>> 0;
    H[4] = (H[4] + e) >>> 0; H[5] = (H[5] + f) >>> 0; H[6] = (H[6] + g) >>> 0; H[7] = (H[7] + h) >>> 0;
  }
  return H.map((x) => x.toString(16).padStart(8, '0')).join('');
}

export async function hashPassword(password, salt) {
  const message = `${salt}:${password}`;
  if (globalThis.crypto?.subtle) {
    const digest = await globalThis.crypto.subtle.digest('SHA-256', new TextEncoder().encode(message));
    return [...new Uint8Array(digest)].map((b) => b.toString(16).padStart(2, '0')).join('');
  }
  return sha256Fallback(message);
}

function newSalt() {
  const bytes = new Uint8Array(16);
  if (globalThis.crypto?.getRandomValues) globalThis.crypto.getRandomValues(bytes);
  else for (let i = 0; i < bytes.length; i++) bytes[i] = Math.floor(Math.random() * 256);
  return [...bytes].map((b) => b.toString(16).padStart(2, '0')).join('');
}

const normalize = (value) => String(value || '').trim().toLowerCase();

function findAccount(identifier, accounts = readAccounts()) {
  const key = normalize(identifier);
  if (!key) return null;
  return accounts.find((a) => normalize(a.username) === key || normalize(a.email) === key) || null;
}

/** Validates and creates an account. Returns { ok: true } or { ok: false, error } */
export async function registerAccount({ username, email, phone_number = '', password }) {
  await ensureDemoAccount();
  const cleanName = String(username || '').trim();
  const cleanEmail = String(email || '').trim();
  if (!/^[A-Za-z0-9_.-]{3,30}$/.test(cleanName)) {
    return { ok: false, error: 'Username must be 3-30 characters: letters, numbers, dot, dash or underscore.' };
  }
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(cleanEmail)) {
    return { ok: false, error: 'Please enter a valid email address.' };
  }
  if (phone_number && !/^\+?[\d\s-]{7,20}$/.test(String(phone_number).trim())) {
    return { ok: false, error: 'Please enter a valid phone number.' };
  }
  if (String(password || '').length < MIN_PASSWORD_LENGTH) {
    return { ok: false, error: `Password must be at least ${MIN_PASSWORD_LENGTH} characters long.` };
  }
  const accounts = readAccounts();
  if (findAccount(cleanName, accounts) || findAccount(cleanEmail, accounts)) {
    return { ok: false, error: 'An account with this username or email already exists.' };
  }

  // Prefer a real server account (the same user table as Django /admin/)
  const server = await callAuthApi('/auth/register/', {
    username: cleanName, email: cleanEmail, phone_number: String(phone_number || '').trim(), password
  });
  if (server && server.status === 201) return { ok: true, server: true };
  if (server && server.status < 500 && server.status !== 404) {
    return { ok: false, error: server.data?.error || 'Registration failed. Please check your details.' };
  }

  // Backend offline: keep the account in this browser only
  const salt = newSalt();
  accounts.push({
    username: cleanName,
    email: cleanEmail,
    phone_number: String(phone_number || '').trim(),
    salt,
    passwordHash: await hashPassword(password, salt),
    createdAt: new Date().toISOString()
  });
  writeAccounts(accounts);
  return { ok: true };
}

/** Creates the demo account used by "Quick Demo Sign-In" if it does not exist yet */
export async function ensureDemoAccount() {
  const accounts = readAccounts();
  if (findAccount(DEMO_ACCOUNT.username, accounts)) return;
  const salt = newSalt();
  accounts.push({
    username: DEMO_ACCOUNT.username,
    email: DEMO_ACCOUNT.email,
    phone_number: DEMO_ACCOUNT.phone_number,
    salt,
    passwordHash: await hashPassword(DEMO_ACCOUNT.password, salt),
    createdAt: new Date().toISOString(),
    demo: true
  });
  writeAccounts(accounts);
}

/**
 * Checks a username/email + password. On success the account becomes the signed-in user.
 * Returns { ok: true, user } or { ok: false, error }.
 */
export async function authenticate(identifier, password) {
  await ensureDemoAccount();

  // 1. Server accounts (Django users, including admins created with createsuperuser)
  const server = await callAuthApi('/auth/login/', { username: String(identifier || '').trim(), password });
  if (server && server.status === 200 && server.data?.user) {
    const u = server.data.user;
    const user = startSession({
      username: u.username,
      email: u.email || '',
      phone_number: u.phone_number || '',
      isAdmin: Boolean(u.is_staff || u.is_superuser),
      authSource: 'server',
      isLoggedIn: true
    });
    return { ok: true, user };
  }
  if (server && server.status === 429) {
    return { ok: false, error: 'Too many sign-in attempts. Please wait a minute and try again.' };
  }

  // 2. Accounts kept in this browser (demo account, or created while the backend was offline)
  const account = findAccount(identifier);
  if (!account || (await hashPassword(password, account.salt)) !== account.passwordHash) {
    return {
      ok: false,
      error: server ? 'Incorrect username/email or password.' : 'Incorrect username/email or password. (The server is offline, so only accounts saved in this browser can sign in.)'
    };
  }
  const user = startSession({ username: account.username, email: account.email, phone_number: account.phone_number, isAdmin: false, authSource: 'local', isLoggedIn: true });
  return { ok: true, user };
}

export function isAuthenticated() {
  return getStoredUser().isLoggedIn === true;
}

/** Signs the current user out. Profile data stays on this device; protected pages require signing in again. */
export function logout() {
  const current = getStoredUser();
  localStorage.setItem(USER_KEY, JSON.stringify({ ...current, isLoggedIn: false }));
  window.dispatchEvent(new Event('smart_expenses_user_updated'));
}

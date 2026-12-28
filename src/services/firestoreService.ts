import {
  EmailAuthProvider,
  User,
  createUserWithEmailAndPassword,
  deleteUser,
  getAuth,
  reauthenticateWithCredential,
  sendPasswordResetEmail,
  signInWithEmailAndPassword,
  signInWithPopup,
  signOut,
  updatePassword,
} from 'firebase/auth';
import {
  Timestamp,
  collection,
  deleteDoc,
  doc,
  getDoc,
  getDocs,
  limit,
  onSnapshot,
  orderBy,
  query,
  runTransaction,
  serverTimestamp,
  setDoc,
  updateDoc,
  where,
  writeBatch,
} from 'firebase/firestore';
import {
  BOOTSTRAPPED_ADMIN_EMAIL,
  auth,
  createSecondaryAuthApp,
  db,
  disposeSecondaryAuthApp,
  googleProvider,
} from '../firebase';
import {
  AuthUser,
  DEFAULT_HOSPITAL_UNITS,
  DEFAULT_SYNC_CONFIG,
  DEFAULT_TRIAL_EMAIL_DOMAIN,
  DatabaseSyncConfig,
  EvaluationStatus,
  HospitalUnit,
  MAX_RISK_YEAR,
  MIN_RISK_YEAR,
  PreviewLogRecord,
  PreviewTarget,
  RISK_CATEGORIES,
  RiskActiveSemesters,
  RiskAuditAction,
  RiskAuditLogRecord,
  RiskCategoryName,
  RiskItem,
  RiskOriginSemester,
  RiskTombstoneRecord,
  RiskYear,
  SemesterEvaluation,
  UserAccountRecord,
  UserRole,
  addDaysToIsoDate,
  addSeqToList,
  doesRiskMatchUnitAndCategory,
  expandUnitNameVariants,
  findSmallestAvailableSeq,
  getCanonicalUnitName,
  getCategoryDef,
  getIsoDateYear,
  getMaxSeqOrZero,
  getMhgCounterId,
  getTodayWibIsoDate,
  getUnitByName,
  getUnitCounterId,
  isSameUnitName,
  isValidCalendarIsoDate,
  isoDateToTrialEndUtc,
  monthFromIsoDate,
  normalizeDueMonthName,
  normalizeUsedSeqs,
  pad3,
  parseRiskCodeSeq,
  removeOneSeqFromList,
  resolveLoginEmailFromIdentifier,
} from '../types/risk';
import { INITIAL_RISK_DATA } from '../data/seedData';
import { OperationType, handleFirestoreError } from '../utils/firestoreErrors';

// ============================================================================
// Helpers & Sanitizers (Blueprint Synchronized)
// ============================================================================
function toIsoString(val: unknown): string {
  if (val instanceof Timestamp) {
    return val.toDate().toISOString();
  }
  if (typeof val === 'string') return val;
  return new Date().toISOString();
}

function sanitizeId(raw: string): string {
  return raw.replace(/[^a-zA-Z0-9_-]/g, '_').slice(0, 128);
}

export function normalizeUsername(raw: string): string {
  return raw
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9._@+-]/g, '')
    .slice(0, 150);
}

export function normalizeUnitCode(raw: string): string {
  return raw
    .trim()
    .toUpperCase()
    .replace(/[^A-Z0-9_-]/g, '')
    .slice(0, 20);
}

function clampScore(val: number): number {
  const n = Math.round(Number(val));
  if (Number.isNaN(n) || n < 1) return 1;
  if (n > 5) return 5;
  return n;
}

function sanitizeSemesterEval(ev?: Partial<SemesterEvaluation> | null): {
  severity: number | null;
  likelihood: number | null;
  status: EvaluationStatus;
  notes: string;
} {
  const allowed: EvaluationStatus[] = ['Done', 'On Progress', 'Not Yet', 'Belum Dievaluasi', 'Closed'];
  const status = ev?.status && allowed.includes(ev.status) ? ev.status : 'Belum Dievaluasi';
  const parseNullableScore = (raw: unknown): number | null => {
    if (raw === undefined || raw === null || raw === '') return null;
    const n = Number(raw);
    if (!Number.isFinite(n) || n < 1) return null;
    return clampScore(n);
  };
  return {
    severity: parseNullableScore(ev?.severity),
    likelihood: parseNullableScore(ev?.likelihood),
    status,
    notes: String(ev?.notes ?? '').trim().slice(0, 500),
  };
}

function mapRiskDoc(id: string, data: Record<string, unknown>): RiskItem {
  const s1 = (data.semester1 as Partial<SemesterEvaluation> | undefined) ?? {};
  const s2 = (data.semester2 as Partial<SemesterEvaluation> | undefined) ?? {};
  const rawYear = Number(data.year);
  const year =
    Number.isInteger(rawYear) && rawYear >= 2026 && rawYear <= MAX_RISK_YEAR
      ? rawYear
      : MIN_RISK_YEAR;
  return {
    id,
    year,
    riskCodeMhg: String(data.riskCodeMhg ?? ''),
    riskCodeUnit: String(data.riskCodeUnit ?? ''),
    category: (data.category as RiskCategoryName) ?? 'Operational',
    description: String(data.description ?? ''),
    impactDescription: Array.isArray(data.impactDescription)
      ? data.impactDescription.map((s) => String(s))
      : [],
    reporter: String(data.reporter ?? ''),
    ownerPrimary: getCanonicalUnitName(String(data.ownerPrimary ?? '')),
    ownerUnitId: String(data.ownerUnitId ?? ''),
    ownerAdditional: String(data.ownerAdditional ?? ''),
    severity:
      data.originSemester === 'S2' || data.severity === null || data.severity === undefined
        ? null
        : clampScore(Number(data.severity)),
    likelihood:
      data.originSemester === 'S2' || data.likelihood === null || data.likelihood === undefined
        ? null
        : clampScore(Number(data.likelihood)),
    mitigationPlan: Array.isArray(data.mitigationPlan)
      ? data.mitigationPlan.map((s) => String(s))
      : [],
    dueDate: String(data.dueDate ?? ''),
    dueDateMonth: normalizeDueMonthName(String(data.dueDateMonth ?? '')) || 'Juni',
    isPriority: Boolean(data.isPriority),
    originSemester: data.originSemester === 'S2' ? 'S2' : 'S1',
    activeSemesters:
      data.activeSemesters === 'S1_ONLY' ||
      data.activeSemesters === 'S2_ONLY' ||
      data.activeSemesters === 'BOTH'
        ? data.activeSemesters
        : data.originSemester === 'S2'
        ? 'S2_ONLY'
        : 'BOTH',
    semester1: sanitizeSemesterEval(s1),
    semester2: sanitizeSemesterEval(s2),
    createdByUid: String(data.createdByUid ?? ''),
    createdAt: toIsoString(data.createdAt),
    updatedAt: toIsoString(data.updatedAt),
  };
}

function mapUnitDoc(id: string, data: Record<string, unknown>): HospitalUnit {
  return {
    id,
    code: String(data.code ?? ''),
    name: getCanonicalUnitName(String(data.name ?? '')),
    order: Number(data.order ?? 999),
    isDefault: Boolean(data.isDefault),
    active: data.active !== false,
    createdAt: toIsoString(data.createdAt),
    updatedAt: toIsoString(data.updatedAt),
  };
}

function mapAccountDoc(id: string, data: Record<string, unknown>): UserAccountRecord {
  const role: UserRole = data.role === 'admin_qr' ? 'admin_qr' : 'unit';
  const unitId = role === 'admin_qr' ? 'unit_29_qr' : String(data.unitId ?? '');
  const unitName = role === 'admin_qr' ? 'QR' : getCanonicalUnitName(String(data.unitName ?? ''));
  const allowedUnitIds = Array.isArray(data.allowedUnitIds)
    ? data.allowedUnitIds.map((v) => String(v)).filter(Boolean)
    : unitId
    ? [unitId]
    : [];
  const allowedUnitNames = Array.isArray(data.allowedUnitNames)
    ? Array.from(
        new Set(data.allowedUnitNames.map((v) => getCanonicalUnitName(String(v))).filter(Boolean))
      )
    : unitName
    ? [unitName]
    : [];
  const derivedUnitCodes = [
    ...(Array.isArray(data.allowedUnitCodes)
      ? data.allowedUnitCodes.map((v) => String(v).trim().toUpperCase())
      : []),
    ...(data.unitCode && String(data.unitCode) !== 'ALL'
      ? [String(data.unitCode).trim().toUpperCase()]
      : []),
    ...allowedUnitIds
      .map((uidKey) => DEFAULT_HOSPITAL_UNITS.find((u) => u.id === uidKey)?.code?.trim().toUpperCase() ?? '')
      .filter(Boolean),
    ...allowedUnitNames
      .map((uName) => getUnitByName(uName, DEFAULT_HOSPITAL_UNITS)?.code?.trim().toUpperCase() ?? '')
      .filter(Boolean),
  ].filter((c) => Boolean(c) && c !== 'ALL');
  const allowedUnitCodes = Array.from(new Set(derivedUnitCodes));
  return {
    uid: String(data.uid ?? id),
    name: String(data.name ?? ''),
    username: String(data.username ?? ''),
    email: String(data.email ?? ''),
    role,
    unitId,
    unitName,
    unitCode: String(data.unitCode ?? ''),
    active: data.active !== false,
    jobRole: typeof data.jobRole === 'string' ? data.jobRole : '',
    jobLevel: typeof data.jobLevel === 'string' ? data.jobLevel : '',
    fullJobTitle: typeof data.fullJobTitle === 'string' ? data.fullJobTitle : '',
    allowedUnitIds,
    allowedUnitNames,
    allowedUnitCodes,
    isTrial: Boolean(data.isTrial),
    trialStartDate: typeof data.trialStartDate === 'string' ? data.trialStartDate : '',
    trialEndDate: typeof data.trialEndDate === 'string' ? data.trialEndDate : '',
    lastLoginAt: data.lastLoginAt ? toIsoString(data.lastLoginAt) : '',
    createdAt: toIsoString(data.createdAt),
    updatedAt: toIsoString(data.updatedAt),
  };
}

function buildTrialFirestoreFields(input: {
  isTrial?: boolean;
  trialStartDate?: string;
  trialEndDate?: string;
}): {
  isTrial: boolean;
  trialStartDate: string;
  trialEndDate: string;
  trialEndAt: Timestamp | null;
} {
  const isTrial = Boolean(input.isTrial);
  if (!isTrial) {
    return {
      isTrial: false,
      trialStartDate: '',
      trialEndDate: '',
      trialEndAt: null,
    };
  }
  const start =
    input.trialStartDate && /^\d{4}-\d{2}-\d{2}$/.test(input.trialStartDate)
      ? input.trialStartDate
      : getTodayWibIsoDate();
  const end =
    input.trialEndDate && /^\d{4}-\d{2}-\d{2}$/.test(input.trialEndDate)
      ? input.trialEndDate
      : addDaysToIsoDate(start, 30);
  if (end < start) {
    throw new Error('Tanggal berakhir trial tidak boleh sebelum tanggal mulai trial.');
  }
  return {
    isTrial: true,
    trialStartDate: start,
    trialEndDate: end,
    trialEndAt: Timestamp.fromDate(isoDateToTrialEndUtc(end)),
  };
}

// ============================================================================
// Authentication Actions
// ============================================================================
export async function loginWithEmailPassword(
  identifierOrEmail: string,
  password: string,
  emailDomain: string = DEFAULT_TRIAL_EMAIL_DOMAIN
): Promise<User> {
  const cleanEmail = resolveLoginEmailFromIdentifier(identifierOrEmail, emailDomain);
  if (!cleanEmail || !password) {
    throw new Error('Username/email dan kata sandi wajib diisi.');
  }
  const cred = await signInWithEmailAndPassword(auth, cleanEmail, password);
  return cred.user;
}

export async function loginWithGooglePopup(): Promise<User> {
  const cred = await signInWithPopup(auth, googleProvider);
  return cred.user;
}

export async function requestPasswordReset(
  identifierOrEmail: string,
  emailDomain: string = DEFAULT_TRIAL_EMAIL_DOMAIN
): Promise<string> {
  const cleanEmail = resolveLoginEmailFromIdentifier(identifierOrEmail, emailDomain);
  if (!cleanEmail || !cleanEmail.includes('@')) {
    throw new Error('Masukkan username atau alamat email yang valid untuk reset kata sandi.');
  }
  await sendPasswordResetEmail(auth, cleanEmail);
  return cleanEmail;
}

export async function changeOwnPassword(
  currentPassword: string,
  newPassword: string
): Promise<void> {
  const currentUser = auth.currentUser;
  if (!currentUser || !currentUser.email) {
    throw new Error('Sesi akun tidak ditemukan. Silakan masuk kembali.');
  }
  if (!currentPassword) {
    throw new Error('Masukkan kata sandi saat ini terlebih dahulu.');
  }
  if (newPassword.length < 12) {
    throw new Error('Kata sandi baru minimal 12 karakter.');
  }
  const usesPasswordProvider = currentUser.providerData.some(
    (p) => p.providerId === 'password'
  );
  if (!usesPasswordProvider) {
    throw new Error(
      'Akun Anda menggunakan login Google. Ubah kata sandi langsung melalui pengaturan akun Google Anda.'
    );
  }
  const cred = EmailAuthProvider.credential(currentUser.email, currentPassword);
  await reauthenticateWithCredential(currentUser, cred);
  await updatePassword(currentUser, newPassword);
}

export async function logoutFirebase(): Promise<void> {
  await signOut(auth);
}

/**
 * Resolves the authenticated Firebase user against /users/{uid}.
 * Bootstraps the owner Admin QR account automatically on first Google sign-in.
 */
export async function resolveAuthenticatedProfile(firebaseUser: User): Promise<AuthUser> {
  const userPath = `users/${firebaseUser.uid}`;
  try {
    const snap = await getDoc(doc(db, 'users', firebaseUser.uid));
    if (snap.exists()) {
      const data = snap.data() as Record<string, unknown>;
      if (data.active === false) {
        throw new Error('Akun Anda sedang dinonaktifkan oleh Admin QR.');
      }
      const role: UserRole = data.role === 'admin_qr' ? 'admin_qr' : 'unit';

      // Record server lastLoginAt timestamp (non-blocking if offline/transient)
      try {
        await updateDoc(doc(db, 'users', firebaseUser.uid), {
          lastLoginAt: serverTimestamp(),
          updatedAt: serverTimestamp(),
        });
      } catch {
        // Non-blocking audit update
      }

      const primaryUnitId = String(data.unitId ?? '');
      const primaryUnitName = getCanonicalUnitName(String(data.unitName ?? ''));
      const allowedUnitIds = Array.isArray(data.allowedUnitIds)
        ? data.allowedUnitIds.map((v) => String(v)).filter(Boolean)
        : primaryUnitId
        ? [primaryUnitId]
        : [];
      const allowedUnitNames = Array.isArray(data.allowedUnitNames)
        ? Array.from(
            new Set(data.allowedUnitNames.map((v) => getCanonicalUnitName(String(v))).filter(Boolean))
          )
        : primaryUnitName
        ? [primaryUnitName]
        : [];
      const allowedUnitCodes = Array.from(
        new Set(
          [
            ...(Array.isArray(data.allowedUnitCodes)
              ? data.allowedUnitCodes.map((v) => String(v).trim().toUpperCase())
              : []),
            ...(data.unitCode && String(data.unitCode) !== 'ALL'
              ? [String(data.unitCode).trim().toUpperCase()]
              : []),
            ...allowedUnitIds
              .map((uidKey) => DEFAULT_HOSPITAL_UNITS.find((u) => u.id === uidKey)?.code?.trim().toUpperCase() ?? '')
              .filter(Boolean),
            ...allowedUnitNames
              .map((uName) => getUnitByName(uName, DEFAULT_HOSPITAL_UNITS)?.code?.trim().toUpperCase() ?? '')
              .filter(Boolean),
          ].filter((c) => Boolean(c) && c !== 'ALL')
        )
      );

      return {
        uid: firebaseUser.uid,
        role,
        name: String(data.name ?? firebaseUser.displayName ?? 'Pengguna MHKN'),
        username: String(data.username ?? ''),
        email: String(data.email ?? firebaseUser.email ?? ''),
        unitId: primaryUnitId,
        unitName: role === 'admin_qr' ? null : primaryUnitName,
        unitCode: role === 'admin_qr' ? 'ALL' : String(data.unitCode ?? ''),
        active: true,
        jobRole: typeof data.jobRole === 'string' ? data.jobRole : '',
        jobLevel: typeof data.jobLevel === 'string' ? data.jobLevel : '',
        fullJobTitle: typeof data.fullJobTitle === 'string' ? data.fullJobTitle : '',
        allowedUnitIds: role === 'admin_qr' ? [] : allowedUnitIds,
        allowedUnitNames: role === 'admin_qr' ? [] : allowedUnitNames,
        allowedUnitCodes: role === 'admin_qr' ? [] : allowedUnitCodes,
        isTrial: Boolean(data.isTrial),
        trialStartDate: typeof data.trialStartDate === 'string' ? data.trialStartDate : '',
        trialEndDate: typeof data.trialEndDate === 'string' ? data.trialEndDate : '',
        lastLoginAt: new Date().toISOString(),
      };
    }

    // Bootstrap owner Admin QR on first verified login
    if (
      firebaseUser.email?.toLowerCase() === BOOTSTRAPPED_ADMIN_EMAIL.toLowerCase() &&
      firebaseUser.emailVerified
    ) {
      const username = 'admin.qr';
      const displayName = (firebaseUser.displayName || 'Admin Quality & Risk').trim().slice(0, 100);
      const profilePayload = {
        uid: firebaseUser.uid,
        name: displayName.length >= 2 ? displayName : 'Admin QR MHKN',
        username,
        email: firebaseUser.email.toLowerCase(),
        role: 'admin_qr' as const,
        unitId: 'unit_29_qr',
        unitName: 'QR',
        unitCode: 'ALL',
        active: true,
        lastLoginAt: serverTimestamp(),
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      };
      await setDoc(doc(db, 'users', firebaseUser.uid), profilePayload);
      await setDoc(doc(db, 'usernames', username), {
        uid: firebaseUser.uid,
        username,
        unitId: 'unit_29_qr',
        createdAt: serverTimestamp(),
      });

      // Ensure the 32 preserved MHKN units are initialized once
      await ensureDefaultUnitsInitialized(firebaseUser.uid);

      return {
        uid: firebaseUser.uid,
        role: 'admin_qr',
        name: profilePayload.name,
        username,
        email: profilePayload.email,
        unitId: 'unit_29_qr',
        unitName: null,
        unitCode: 'ALL',
        active: true,
        lastLoginAt: new Date().toISOString(),
      };
    }

    throw new Error(
      'Akun Anda belum terdaftar pada Risk Register MHKN. Hubungi Admin QR untuk aktivasi akun unit.'
    );
  } catch (error) {
    if (error instanceof Error && !error.message.includes('Missing or insufficient permissions')) {
      throw error;
    }
    handleFirestoreError(error, OperationType.GET, userPath);
  }
}

// ============================================================================
// System Initialization & Default 32 MHKN Units
// ============================================================================
export async function getSystemMeta(): Promise<{
  unitsInitialized: boolean;
  risksSeeded: boolean;
}> {
  const path = 'system_meta/init';
  try {
    const snap = await getDoc(doc(db, 'system_meta', 'init'));
    if (!snap.exists()) {
      return { unitsInitialized: false, risksSeeded: false };
    }
    const data = snap.data();
    return {
      unitsInitialized: Boolean(data.unitsInitialized),
      risksSeeded: Boolean(data.risksSeeded),
    };
  } catch (error) {
    handleFirestoreError(error, OperationType.GET, path);
  }
}

/**
 * Idempotently syncs renamed official MHKN unit display names
 * (Lab -> LABORATORIUM, PR -> PATIENT RELATION, HC -> HUMAN CAPITAL)
 * in Firestore without changing unit IDs, codes, or risk codes.
 */
async function syncRenamedOfficialUnits(): Promise<void> {
  const RENAMED_TARGETS: Array<{ docId: string; newName: string; legacyNames: string[] }> = [
    { docId: 'unit_06_pr', newName: 'PATIENT RELATION', legacyNames: ['PR'] },
    { docId: 'unit_28_hc', newName: 'HUMAN CAPITAL', legacyNames: ['HC'] },
    { docId: 'unit_31_lab', newName: 'LABORATORIUM', legacyNames: ['Lab', 'LAB'] },
  ];

  const unitSnaps = await Promise.all(
    RENAMED_TARGETS.map((t) => getDoc(doc(db, 'units', t.docId)))
  );

  const unitsToRename = RENAMED_TARGETS.filter((t, idx) => {
    const snap = unitSnaps[idx];
    return snap.exists() && String(snap.data().name ?? '') !== t.newName;
  });

  if (unitsToRename.length === 0) return;

  const batch = writeBatch(db);
  for (const t of unitsToRename) {
    batch.update(doc(db, 'units', t.docId), {
      name: t.newName,
      updatedAt: serverTimestamp(),
    });
  }

  // Sync 1-unit-1-account lock docs for the renamed units
  const lockSnaps = await Promise.all(
    unitsToRename.map((t) => getDoc(doc(db, 'unit_accounts', t.docId)))
  );
  lockSnaps.forEach((snap, idx) => {
    const t = unitsToRename[idx];
    if (snap.exists() && String(snap.data().unitName ?? '') !== t.newName) {
      batch.update(doc(db, 'unit_accounts', t.docId), {
        unitName: t.newName,
        updatedAt: serverTimestamp(),
      });
    }
  });

  // Sync user accounts referencing legacy unit names
  const usersSnap = await getDocs(query(collection(db, 'users'), limit(300)));
  for (const userDoc of usersSnap.docs) {
    const u = userDoc.data();
    const rawUnitName = String(u.unitName ?? '');
    const nextUnitName = getCanonicalUnitName(rawUnitName);
    const rawAllowed = Array.isArray(u.allowedUnitNames)
      ? u.allowedUnitNames.map((v) => String(v))
      : null;
    const nextAllowed = rawAllowed
      ? Array.from(new Set(rawAllowed.map((v) => getCanonicalUnitName(v)).filter(Boolean)))
      : null;
    const unitNameChanged = rawUnitName !== nextUnitName;
    const allowedChanged =
      rawAllowed !== null &&
      nextAllowed !== null &&
      (rawAllowed.length !== nextAllowed.length ||
        rawAllowed.some((v, i) => v !== nextAllowed[i]));
    if (unitNameChanged || allowedChanged) {
      const payload: Record<string, unknown> = {
        unitName: nextUnitName,
        updatedAt: serverTimestamp(),
      };
      if (nextAllowed !== null) {
        payload.allowedUnitNames = nextAllowed;
      }
      batch.update(userDoc.ref, payload);
    }
  }

  // Sync existing risks whose ownerPrimary still holds a legacy name
  const allLegacyNames = unitsToRename.flatMap((t) => t.legacyNames);
  if (allLegacyNames.length > 0) {
    const legacyRisksSnap = await getDocs(
      query(collection(db, 'risks'), where('ownerPrimary', 'in', allLegacyNames.slice(0, 10)), limit(300))
    );
    for (const rDoc of legacyRisksSnap.docs) {
      const nextOwner = getCanonicalUnitName(String(rDoc.data().ownerPrimary ?? ''));
      if (nextOwner && nextOwner !== String(rDoc.data().ownerPrimary ?? '')) {
        batch.update(rDoc.ref, {
          ownerPrimary: nextOwner,
          updatedAt: serverTimestamp(),
        });
      }
    }
  }

  await batch.commit();
}

/**
 * Idempotently sets origin unit to QR (unit_29_qr) for all Admin QR accounts
 * in Firestore while preserving their All Access privileges (role: 'admin_qr', unitCode: 'ALL').
 */
async function syncAdminQrOriginUnits(): Promise<void> {
  const adminsSnap = await getDocs(
    query(collection(db, 'users'), where('role', '==', 'admin_qr'), limit(100))
  );
  const docsToUpdate = adminsSnap.docs.filter((d) => {
    const u = d.data();
    return (
      String(u.unitId ?? '') !== 'unit_29_qr' ||
      String(u.unitName ?? '') !== 'QR' ||
      String(u.unitCode ?? '') !== 'ALL'
    );
  });
  if (docsToUpdate.length === 0) return;

  for (const adminDoc of docsToUpdate) {
    try {
      await updateDoc(adminDoc.ref, {
        unitId: 'unit_29_qr',
        unitName: 'QR',
        unitCode: 'ALL',
        updatedAt: serverTimestamp(),
      });
    } catch {
      // Skip legacy malformed admin doc without interrupting startup
    }
  }
}

/**
 * Idempotently backfills missing/incomplete allowedUnitCodes, allowedUnitIds,
 * and canonical allowedUnitNames on all existing unit accounts in /users
 * so multi-unit and single-unit accounts always pass Firestore security rules cleanly.
 */
async function syncUnitAccountsAllowedCodes(): Promise<void> {
  const [unitAccountsSnap, unitsSnap] = await Promise.all([
    getDocs(query(collection(db, 'users'), where('role', '==', 'unit'), limit(300))),
    getDocs(query(collection(db, 'units'), limit(200))),
  ]);
  if (unitAccountsSnap.empty) return;

  const masterUnits: HospitalUnit[] =
    unitsSnap.empty
      ? DEFAULT_HOSPITAL_UNITS
      : unitsSnap.docs.map((d) => mapUnitDoc(d.id, d.data() as Record<string, unknown>));
  const unitById = new Map<string, HospitalUnit>(
    [...DEFAULT_HOSPITAL_UNITS, ...masterUnits].map((u) => [u.id, u])
  );

  for (const userDoc of unitAccountsSnap.docs) {
    const u = userDoc.data();
    const rawUnitId = String(u.unitId ?? '');
    const rawUnitName = getCanonicalUnitName(String(u.unitName ?? ''));
    const rawUnitCode = String(u.unitCode ?? '').trim().toUpperCase();
    const rawAllowedIds = Array.isArray(u.allowedUnitIds)
      ? u.allowedUnitIds.map((v) => String(v)).filter(Boolean)
      : [];
    const rawAllowedNames = Array.isArray(u.allowedUnitNames)
      ? u.allowedUnitNames.map((v) => String(v)).filter(Boolean)
      : [];
    const rawAllowedCodes = Array.isArray(u.allowedUnitCodes)
      ? u.allowedUnitCodes.map((v) => String(v).trim().toUpperCase()).filter(Boolean)
      : [];

    const nextAllowedIds = Array.from(
      new Set([
        ...(rawUnitId ? [rawUnitId] : []),
        ...rawAllowedIds,
        ...rawAllowedNames
          .map((n) => getUnitByName(n, [...masterUnits, ...DEFAULT_HOSPITAL_UNITS])?.id ?? '')
          .filter(Boolean),
      ])
    ).slice(0, 40);

    const nextAllowedNames = Array.from(
      new Set([
        ...(rawUnitName ? [rawUnitName] : []),
        ...rawAllowedNames.map((n) => getCanonicalUnitName(n)),
        ...nextAllowedIds.map((id) => unitById.get(id)?.name ?? '').filter(Boolean),
      ])
    ).slice(0, 40);

    const nextAllowedCodes = Array.from(
      new Set([
        ...(rawUnitCode && rawUnitCode !== 'ALL' ? [rawUnitCode] : []),
        ...rawAllowedCodes,
        ...nextAllowedIds.map((id) => unitById.get(id)?.code?.trim().toUpperCase() ?? '').filter(Boolean),
        ...nextAllowedNames
          .map((n) => getUnitByName(n, [...masterUnits, ...DEFAULT_HOSPITAL_UNITS])?.code?.trim().toUpperCase() ?? '')
          .filter(Boolean),
      ])
    )
      .filter((c) => c.length > 0 && c !== 'ALL')
      .slice(0, 40);

    const codesDiff =
      !Array.isArray(u.allowedUnitCodes) ||
      nextAllowedCodes.length !== rawAllowedCodes.length ||
      nextAllowedCodes.some((c, i) => c !== rawAllowedCodes[i]);
    const namesDiff =
      !Array.isArray(u.allowedUnitNames) ||
      nextAllowedNames.length !== rawAllowedNames.length ||
      nextAllowedNames.some((n, i) => n !== rawAllowedNames[i]);
    const idsDiff =
      !Array.isArray(u.allowedUnitIds) ||
      nextAllowedIds.length !== rawAllowedIds.length ||
      nextAllowedIds.some((id, i) => id !== rawAllowedIds[i]);
    const primaryNameDiff = String(u.unitName ?? '') !== rawUnitName && rawUnitName.length >= 2;

    if (codesDiff || namesDiff || idsDiff || primaryNameDiff) {
      try {
        await updateDoc(userDoc.ref, {
          ...(primaryNameDiff ? { unitName: rawUnitName } : {}),
          allowedUnitIds: nextAllowedIds,
          allowedUnitNames: nextAllowedNames,
          allowedUnitCodes: nextAllowedCodes,
          updatedAt: serverTimestamp(),
        });
      } catch {
        // Skip individual legacy doc if it fails validation rather than blocking other unit accounts
      }
    }
  }
}

async function runSafeAdminBackgroundSyncs(): Promise<void> {
  try {
    await syncRenamedOfficialUnits();
  } catch {
    // Non-blocking background sync
  }
  try {
    await syncAdminQrOriginUnits();
  } catch {
    // Non-blocking background sync
  }
  try {
    await syncUnitAccountsAllowedCodes();
  } catch {
    // Non-blocking background sync
  }
}

/**
 * Ensures all 32 existing MHKN units exist in /units and keeps official unit display names
 * synchronized without modifying unit IDs, codes, or deleting any existing unit.
 */
export async function ensureDefaultUnitsInitialized(adminUid: string): Promise<void> {
  const metaRef = doc(db, 'system_meta', 'init');
  try {
    const metaSnap = await getDoc(metaRef);
    if (metaSnap.exists() && metaSnap.data().unitsInitialized === true) {
      await runSafeAdminBackgroundSyncs();
      return;
    }

    const existingUnitsSnap = await getDocs(query(collection(db, 'units'), limit(200)));
    const existingIds = new Set(existingUnitsSnap.docs.map((d) => d.id));

    const batch = writeBatch(db);
    for (const u of DEFAULT_HOSPITAL_UNITS) {
      if (!existingIds.has(u.id)) {
        batch.set(doc(db, 'units', u.id), {
          id: u.id,
          code: u.code,
          name: u.name,
          order: u.order,
          isDefault: true,
          active: true,
          createdAt: serverTimestamp(),
          updatedAt: serverTimestamp(),
        });
      }
    }

    batch.set(
      metaRef,
      {
        unitsInitialized: true,
        risksSeeded: metaSnap.exists() ? Boolean(metaSnap.data().risksSeeded) : false,
        seededByUid: adminUid,
        updatedAt: serverTimestamp(),
      },
      { merge: true }
    );

    await batch.commit();
    await runSafeAdminBackgroundSyncs();
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, 'units');
  }
}

/**
 * Explicit Admin QR one-time action to load initial 2027 & 2028 Risk Register data
 * and synchronize atomic risk_counters so subsequent auto-codes continue seamlessly.
 */
export async function seedInitialRisksExplicit(
  adminUid: string,
  units: HospitalUnit[]
): Promise<number> {
  try {
    const existingRisks = await getDocs(query(collection(db, 'risks'), limit(500)));
    const existingIds = new Set(existingRisks.docs.map((d) => d.id));

    const batch = writeBatch(db);
    let inserted = 0;

    // Combine already-existing risks + newly seeded items so per-category global MHG and per-unit-per-category registries are exact
    const mhgSeqsByKey = new Map<
      string,
      { year: RiskYear; categoryCode: string; seqs: number[] }
    >();
    const unitSeqsByKey = new Map<
      string,
      { year: RiskYear; unitCode: string; categoryCode: string; seqs: number[] }
    >();

    const recordSeqs = (
      year: number,
      unitCode: string,
      categoryName: RiskCategoryName,
      mhgCode: string,
      unitRiskCode: string
    ) => {
      const catDef = getCategoryDef(categoryName);
      const mhgSeq = parseRiskCodeSeq(mhgCode);
      if (mhgSeq !== null) {
        const mhgCategoryCode = catDef.mhgCode.trim().toUpperCase();
        const mhgKey = `${year}__${mhgCategoryCode}`;
        const mhgEntry = mhgSeqsByKey.get(mhgKey) ?? {
          year,
          categoryCode: mhgCategoryCode,
          seqs: [],
        };
        mhgEntry.seqs.push(mhgSeq);
        mhgSeqsByKey.set(mhgKey, mhgEntry);
      }
      const unitSeq = parseRiskCodeSeq(unitRiskCode);
      if (unitSeq !== null) {
        const categoryCode = catDef.unitCode.trim().toUpperCase();
        const key = `${year}__${unitCode}__${categoryCode}`;
        const entry = unitSeqsByKey.get(key) ?? { year, unitCode, categoryCode, seqs: [] };
        entry.seqs.push(unitSeq);
        unitSeqsByKey.set(key, entry);
      }
    };

    for (const d of existingRisks.docs) {
      const data = d.data();
      const y = Number(data.year);
      if (!Number.isInteger(y) || y < 2026) continue;
      const u =
        units.find((x) => x.id === data.ownerUnitId || isSameUnitName(x.name, String(data.ownerPrimary ?? ''))) ??
        getUnitByName(String(data.ownerPrimary ?? ''), units);
      const catName = (String(data.category ?? 'Operational') as RiskCategoryName);
      recordSeqs(
        y,
        (u?.code ?? 'GEN').trim().toUpperCase(),
        catName,
        String(data.riskCodeMhg ?? ''),
        String(data.riskCodeUnit ?? '')
      );
    }

    for (const item of INITIAL_RISK_DATA) {
      const unitObj = getUnitByName(item.ownerPrimary, units) ?? DEFAULT_HOSPITAL_UNITS[0];

      if (!existingIds.has(item.id)) {
        inserted++;
        recordSeqs(
          item.year,
          unitObj.code.trim().toUpperCase(),
          item.category,
          item.riskCodeMhg,
          item.riskCodeUnit
        );
        batch.set(doc(db, 'risks', item.id), {
          id: item.id,
          year: item.year,
          riskCodeMhg: item.riskCodeMhg,
          riskCodeUnit: item.riskCodeUnit,
          category: item.category,
          description: item.description.slice(0, 1000),
          impactDescription: item.impactDescription.slice(0, 15),
          reporter: item.reporter.slice(0, 120),
          ownerPrimary: item.ownerPrimary,
          ownerUnitId: unitObj.id,
          ownerAdditional: item.ownerAdditional.slice(0, 200),
          severity: item.severity === null ? null : clampScore(item.severity),
          likelihood: item.likelihood === null ? null : clampScore(item.likelihood),
          mitigationPlan: item.mitigationPlan.slice(0, 20),
          dueDate: item.dueDate ?? '',
          dueDateMonth: item.dueDateMonth,
          isPriority: item.isPriority,
          semester1: sanitizeSemesterEval(item.semester1),
          semester2: sanitizeSemesterEval(item.semester2),
          createdByUid: adminUid,
          createdAt: serverTimestamp(),
          updatedAt: serverTimestamp(),
        });
      }
    }

    // Write global MHG counters per year AND per 8 risk categories
    for (const entry of mhgSeqsByKey.values()) {
      const sorted = normalizeUsedSeqs(entry.seqs);
      batch.set(doc(db, 'risk_counters', getMhgCounterId(entry.year, entry.categoryCode)), {
        scope: 'mhg',
        year: entry.year,
        categoryCode: entry.categoryCode,
        unitCode: 'MHG',
        lastSeq: getMaxSeqOrZero(sorted),
        usedSeqs: sorted,
        updatedAt: serverTimestamp(),
      });
    }

    // Write independent per-unit AND per-category counters per year
    for (const entry of unitSeqsByKey.values()) {
      const sorted = normalizeUsedSeqs(entry.seqs);
      batch.set(
        doc(db, 'risk_counters', getUnitCounterId(entry.year, entry.unitCode, entry.categoryCode)),
        {
          scope: 'unit',
          year: entry.year,
          categoryCode: entry.categoryCode,
          unitCode: entry.unitCode,
          lastSeq: getMaxSeqOrZero(sorted),
          usedSeqs: sorted,
          updatedAt: serverTimestamp(),
        }
      );
    }

    batch.set(
      doc(db, 'system_meta', 'init'),
      {
        unitsInitialized: true,
        risksSeeded: true,
        seededByUid: adminUid,
        updatedAt: serverTimestamp(),
      },
      { merge: true }
    );

    await batch.commit();
    return inserted;
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, 'risks');
  }
}

// ============================================================================
// Units CRUD (Preserving all 32 existing MHKN units)
// ============================================================================
export function subscribeUnits(
  user: AuthUser,
  onData: (units: HospitalUnit[]) => void,
  onError?: (err: unknown) => void
): () => void {
  const path = 'units';
  const unitNamesForUser =
    user.allowedUnitNames && user.allowedUnitNames.length > 0
      ? expandUnitNameVariants(user.allowedUnitNames)
      : user.unitName
      ? expandUnitNameVariants([user.unitName])
      : [];
  const q =
    user.role === 'admin_qr'
      ? query(collection(db, path), orderBy('order', 'asc'), limit(200))
      : unitNamesForUser.length > 1
      ? query(collection(db, path), where('name', 'in', unitNamesForUser.slice(0, 30)), limit(40))
      : query(collection(db, path), where('name', '==', unitNamesForUser[0] ?? ''), limit(5));

  return onSnapshot(
    q,
    (snap) => {
      const list = snap.docs
        .map((d) => mapUnitDoc(d.id, d.data() as Record<string, unknown>))
        .sort((a, b) => a.order - b.order || a.name.localeCompare(b.name));
      onData(list);
    },
    (error) => {
      if (onError) onError(error);
      try {
        handleFirestoreError(error, OperationType.LIST, path);
      } catch {
        // Logged by handleFirestoreError
      }
    }
  );
}

/**
 * Subscribe to the complete Master Data Unit list (used for cross-unit selectors
 * such as Risk Owner Tambahan for both Admin and Unit accounts).
 */
export function subscribeAllMasterUnits(
  onData: (units: HospitalUnit[]) => void,
  onError?: (err: unknown) => void
): () => void {
  const path = 'units';
  const q = query(collection(db, path), orderBy('order', 'asc'), limit(200));
  return onSnapshot(
    q,
    (snap) => {
      const list = snap.docs
        .map((d) => mapUnitDoc(d.id, d.data() as Record<string, unknown>))
        .sort((a, b) => a.order - b.order || a.name.localeCompare(b.name));
      onData(list);
    },
    (error) => {
      if (onError) onError(error);
      try {
        handleFirestoreError(error, OperationType.LIST, path);
      } catch {
        // Logged by handleFirestoreError
      }
    }
  );
}

export async function createHospitalUnit(
  input: { name: string; code: string },
  existingUnits: HospitalUnit[]
): Promise<HospitalUnit> {
  const cleanName = getCanonicalUnitName(input.name).slice(0, 80);
  const cleanCode = normalizeUnitCode(input.code);

  if (cleanName.length < 2) throw new Error('Nama unit minimal 2 karakter.');
  if (cleanCode.length < 2) throw new Error('Kode unit minimal 2 karakter (huruf/angka).');

  if (existingUnits.some((u) => isSameUnitName(u.name, cleanName))) {
    throw new Error(`Unit "${cleanName}" sudah terdaftar.`);
  }
  if (existingUnits.some((u) => u.code.toUpperCase() === cleanCode)) {
    throw new Error(`Kode unit "${cleanCode}" sudah digunakan unit lain.`);
  }

  const maxOrder = existingUnits.reduce((m, u) => Math.max(m, u.order), 32);
  const docId = sanitizeId(`unit_${Date.now()}_${cleanCode.toLowerCase()}`);

  const payload = {
    id: docId,
    code: cleanCode,
    name: cleanName,
    order: maxOrder + 1,
    isDefault: false,
    active: true,
    createdAt: serverTimestamp(),
    updatedAt: serverTimestamp(),
  };

  try {
    await setDoc(doc(db, 'units', docId), payload);
    return {
      id: docId,
      code: cleanCode,
      name: cleanName,
      order: maxOrder + 1,
      isDefault: false,
      active: true,
    };
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, `units/${docId}`);
  }
}

export async function updateHospitalUnitName(
  unit: HospitalUnit,
  nextNameRaw: string,
  existingUnits: HospitalUnit[]
): Promise<void> {
  const cleanName = getCanonicalUnitName(nextNameRaw).slice(0, 80);
  if (cleanName.length < 2) throw new Error('Nama unit minimal 2 karakter.');
  if (cleanName === unit.name) return;

  if (existingUnits.some((u) => u.id !== unit.id && isSameUnitName(u.name, cleanName))) {
    throw new Error(`Nama unit "${cleanName}" sudah digunakan.`);
  }

  try {
    const ops: Array<(batch: ReturnType<typeof writeBatch>) => void> = [];

    ops.push((b) =>
      b.update(doc(db, 'units', unit.id), {
        name: cleanName,
        updatedAt: serverTimestamp(),
      })
    );

    // 1. Keep unit_accounts lock synchronized
    const lockRef = doc(db, 'unit_accounts', unit.id);
    const lockSnap = await getDoc(lockRef);
    const updatedUserIds = new Set<string>();
    if (lockSnap.exists()) {
      ops.push((b) =>
        b.update(lockRef, {
          unitName: cleanName,
          updatedAt: serverTimestamp(),
        })
      );
      const assignedUid = String(lockSnap.data().uid ?? '');
      if (assignedUid) {
        updatedUserIds.add(assignedUid);
      }
    }

    // 2. Keep ALL linked /users profiles synchronized (primary & multi-unit allowedUnitIds/Names)
    const usersSnap = await getDocs(query(collection(db, 'users'), limit(200)));
    for (const uDoc of usersSnap.docs) {
      const data = uDoc.data() as Record<string, unknown>;
      const docUnitId = String(data.unitId ?? '');
      const docUnitName = String(data.unitName ?? '');
      const allowedIds = Array.isArray(data.allowedUnitIds)
        ? data.allowedUnitIds.map((x) => String(x))
        : [];
      const allowedNames = Array.isArray(data.allowedUnitNames)
        ? data.allowedUnitNames.map((x) => String(x))
        : [];

      const matchesPrimary =
        docUnitId === unit.id || isSameUnitName(docUnitName, unit.name) || updatedUserIds.has(uDoc.id);
      const matchesAllowed =
        allowedIds.includes(unit.id) ||
        allowedNames.some((n) => isSameUnitName(n, unit.name));

      if (!matchesPrimary && !matchesAllowed) continue;

      const patch: Record<string, unknown> = { updatedAt: serverTimestamp() };
      if (matchesPrimary) {
        patch.unitName = cleanName;
      }
      if (allowedNames.length > 0 && matchesAllowed) {
        patch.allowedUnitNames = allowedNames.map((n) =>
          isSameUnitName(n, unit.name) ? cleanName : n
        );
      }
      ops.push((b) => b.update(uDoc.ref, patch));
    }

    // 3. Keep ALL linked /risks synchronized (by ownerUnitId AND ownerPrimary)
    const riskDocsById = new Map<string, (typeof usersSnap.docs)[number]['ref']>();
    const [byOwnerName, byOwnerId] = await Promise.all([
      getDocs(query(collection(db, 'risks'), where('ownerPrimary', '==', unit.name), limit(400))),
      getDocs(query(collection(db, 'risks'), where('ownerUnitId', '==', unit.id), limit(400))),
    ]);
    for (const rDoc of [...byOwnerName.docs, ...byOwnerId.docs]) {
      riskDocsById.set(rDoc.id, rDoc.ref);
    }
    for (const ref of riskDocsById.values()) {
      ops.push((b) =>
        b.update(ref, {
          ownerPrimary: cleanName,
          updatedAt: serverTimestamp(),
        })
      );
    }

    // Commit in safe Firestore batch chunks (max 400 writes per batch)
    const CHUNK = 400;
    for (let i = 0; i < ops.length; i += CHUNK) {
      const batch = writeBatch(db);
      for (const apply of ops.slice(i, i + CHUNK)) {
        apply(batch);
      }
      await batch.commit();
    }
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, `units/${unit.id}`);
  }
}

export async function toggleHospitalUnitActive(
  unit: HospitalUnit,
  nextActive: boolean
): Promise<void> {
  try {
    await updateDoc(doc(db, 'units', unit.id), {
      active: nextActive,
      updatedAt: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, `units/${unit.id}`);
  }
}

export async function deleteHospitalUnit(unit: HospitalUnit): Promise<void> {
  if (unit.isDefault) {
    throw new Error(
      `Unit resmi MHKN "${unit.name}" tidak dapat dihapus permanen. Gunakan tombol "Nonaktifkan" jika unit sedang tidak aktif.`
    );
  }
  try {
    const lockSnap = await getDoc(doc(db, 'unit_accounts', unit.id));
    if (lockSnap.exists()) {
      throw new Error(
        `Unit "${unit.name}" masih memiliki akun terhubung. Nonaktifkan unit atau pindahkan akunnya terlebih dahulu.`
      );
    }
    const usersSnap = await getDocs(query(collection(db, 'users'), limit(200)));
    const hasAssignedUser = usersSnap.docs.some((d) => {
      const data = d.data() as Record<string, unknown>;
      const allowedIds = Array.isArray(data.allowedUnitIds)
        ? data.allowedUnitIds.map((x) => String(x))
        : [];
      const allowedNames = Array.isArray(data.allowedUnitNames)
        ? data.allowedUnitNames.map((x) => String(x))
        : [];
      return (
        String(data.unitId ?? '') === unit.id ||
        isSameUnitName(String(data.unitName ?? ''), unit.name) ||
        allowedIds.includes(unit.id) ||
        allowedNames.some((n) => isSameUnitName(n, unit.name))
      );
    });
    if (hasAssignedUser) {
      throw new Error(
        `Unit "${unit.name}" masih terdaftar pada hak akses akun pengguna. Gunakan "Nonaktifkan" agar riwayat akses tetap aman.`
      );
    }
    const [risksByName, risksById] = await Promise.all([
      getDocs(query(collection(db, 'risks'), where('ownerPrimary', '==', unit.name), limit(1))),
      getDocs(query(collection(db, 'risks'), where('ownerUnitId', '==', unit.id), limit(1))),
    ]);
    if (!risksByName.empty || !risksById.empty) {
      throw new Error(
        `Unit "${unit.name}" masih memiliki data Risk Register tercatat. Gunakan "Nonaktifkan" agar riwayat risiko tidak hilang.`
      );
    }
    await deleteDoc(doc(db, 'units', unit.id));
  } catch (error) {
    if (error instanceof Error && !error.message.includes('Missing or insufficient permissions')) {
      throw error;
    }
    handleFirestoreError(error, OperationType.DELETE, `units/${unit.id}`);
  }
}

// ============================================================================
// Accounts CRUD (Admin QR Only — Strict 1 Unit = 1 Account, Firebase Auth)
// ============================================================================
export function subscribeAccounts(
  onData: (accounts: UserAccountRecord[]) => void,
  onError?: (err: unknown) => void
): () => void {
  const path = 'users';
  const q = query(collection(db, path), orderBy('createdAt', 'desc'), limit(200));
  return onSnapshot(
    q,
    (snap) => {
      const list = snap.docs.map((d) => mapAccountDoc(d.id, d.data() as Record<string, unknown>));
      onData(list);
    },
    (error) => {
      if (onError) onError(error);
      try {
        handleFirestoreError(error, OperationType.LIST, path);
      } catch {
        // Logged
      }
    }
  );
}

export interface CreateAccountInput {
  name: string;
  username: string;
  email: string;
  password: string;
  role: UserRole;
  unit: HospitalUnit | null;
  jobRole?: string;
  jobLevel?: string;
  fullJobTitle?: string;
  allowedUnitIds?: string[];
  allowedUnitNames?: string[];
  allowedUnitCodes?: string[];
  isTrial?: boolean;
  trialStartDate?: string;
  trialEndDate?: string;
}

export async function createManagedAccount(
  input: CreateAccountInput
): Promise<UserAccountRecord & { recoveredFromAuth?: boolean }> {
  const cleanName = input.name.trim().slice(0, 100);
  const cleanEmail = input.email.trim().toLowerCase().slice(0, 150);
  // Username always synchronized with employee email
  const cleanUsername = normalizeUsername(cleanEmail);
  const password = input.password;

  if (cleanName.length < 2) throw new Error('Nama pengguna minimal 2 karakter.');
  if (!cleanEmail || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(cleanEmail)) {
    throw new Error('Alamat email karyawan tidak valid.');
  }
  if (cleanUsername.length < 3) {
    throw new Error('Email / username minimal 3 karakter.');
  }
  if (password.length < 12) {
    throw new Error('Password minimal 12 karakter.');
  }
  if (input.role === 'unit' && !input.unit) {
    throw new Error('Pilih minimal 1 unit kerja pada daftar unit.');
  }

  // 1. Validate unique email/username in Firestore BEFORE touching Auth
  const usernameRef = doc(db, 'usernames', cleanUsername);
  const usernameSnap = await getDoc(usernameRef);
  if (usernameSnap.exists()) {
    throw new Error(`Email "${cleanEmail}" sudah terdaftar pada akun lain di daftar akun.`);
  }
  const dupEmailSnap = await getDocs(
    query(collection(db, 'users'), where('email', '==', cleanEmail), limit(1))
  );
  if (!dupEmailSnap.empty) {
    throw new Error(`Email "${cleanEmail}" sudah digunakan oleh akun lain di daftar akun.`);
  }

  // 2. Create Firebase Auth user using an isolated secondary app instance
  //    so Admin remains signed in without interruption.
  //    Keep secondaryAuth alive until Firestore commit finishes so we can roll back
  //    if Firestore fails, preventing orphan Auth accounts.
  const secondaryApp = createSecondaryAuthApp(`account-creator-${Date.now()}`);
  const secondaryAuth = getAuth(secondaryApp);
  let authUser: User | null = null;
  let isNewAuthUser = false;
  let recoveredFromAuth = false;

  try {
    try {
      const cred = await createUserWithEmailAndPassword(secondaryAuth, cleanEmail, password);
      authUser = cred.user;
      isNewAuthUser = true;
    } catch (authError) {
      const code =
        typeof authError === 'object' && authError !== null && 'code' in authError
          ? String((authError as { code: unknown }).code)
          : authError instanceof Error
          ? authError.message
          : '';

      if (code.includes('auth/email-already-in-use')) {
        // Email exists in Firebase Authentication but NOT in Firestore /users (orphan account).
        // Attempt automatic reconnection if the supplied password matches the existing Auth account.
        try {
          const recovered = await signInWithEmailAndPassword(secondaryAuth, cleanEmail, password);
          authUser = recovered.user;
          recoveredFromAuth = true;
        } catch (signInError) {
          const signInCode =
            typeof signInError === 'object' && signInError !== null && 'code' in signInError
              ? String((signInError as { code: unknown }).code)
              : signInError instanceof Error
              ? signInError.message
              : '';
          if (signInCode.includes('auth/too-many-requests')) {
            throw new Error(
              'Terlalu banyak percobaan. Tunggu beberapa saat lalu coba lagi, atau hapus akun tersebut di Firebase Console → Authentication → Users.'
            );
          }
          throw new Error(
            `Email "${cleanEmail}" sudah ada di Firebase Authentication tetapi belum tercatat di daftar akun aplikasi, dan kata sandi yang dimasukkan tidak cocok dengan kata sandi lama di Firebase Auth. Masukkan kata sandi lamanya agar otomatis tersambung kembali, atau hapus user tersebut di Firebase Console → Authentication → Users lalu buat ulang di sini.`
          );
        }
      } else {
        throw authError;
      }
    }

    const createdUid = authUser.uid;

    // 3. Persist metadata in Firestore (NEVER store password in Firestore!)
    const unitId = input.role === 'admin_qr' ? 'unit_29_qr' : input.unit ? input.unit.id : '';
    const unitName = input.role === 'admin_qr' ? 'QR' : input.unit ? input.unit.name : '';
    const unitCode = input.role === 'unit' && input.unit ? input.unit.code : 'ALL';
    const trialFields =
      input.role === 'unit'
        ? buildTrialFirestoreFields({
            isTrial: input.isTrial,
            trialStartDate: input.trialStartDate,
            trialEndDate: input.trialEndDate,
          })
        : { isTrial: false, trialStartDate: '', trialEndDate: '', trialEndAt: null };

    try {
      const allowedIds = Array.from(
        new Set([
          ...(unitId ? [unitId] : []),
          ...(input.allowedUnitIds ?? []),
        ])
      ).slice(0, 40);
      const allowedNames = Array.from(
        new Set([
          ...(unitName ? [unitName] : []),
          ...(input.allowedUnitNames ?? []),
        ])
      ).slice(0, 40);
      const allowedCodes = Array.from(
        new Set([
          ...(input.unit ? [input.unit.code.trim().toUpperCase()] : []),
          ...(input.allowedUnitCodes ?? []).map((c) => c.trim().toUpperCase()),
          ...allowedNames
            .map((name) => getUnitByName(name, DEFAULT_HOSPITAL_UNITS)?.code?.trim().toUpperCase() ?? '')
            .filter(Boolean),
        ])
      )
        .filter((c) => c.length > 0 && c !== 'ALL')
        .slice(0, 40);
      const jobRole = (input.jobRole ?? '').trim().slice(0, 80);
      const fullJobTitle = (input.fullJobTitle ?? '').trim().slice(0, 150);

      const primaryLockRef =
        input.role === 'unit' && input.unit ? doc(db, 'unit_accounts', input.unit.id) : null;
      const primaryLockSnap = primaryLockRef ? await getDoc(primaryLockRef) : null;

      const batch = writeBatch(db);
      const userDocData: Record<string, unknown> = {
        uid: createdUid,
        name: cleanName,
        username: cleanUsername,
        email: cleanEmail,
        role: input.role,
        unitId,
        unitName,
        unitCode,
        active: true,
        jobRole,
        fullJobTitle,
        allowedUnitIds: allowedIds,
        allowedUnitNames: allowedNames,
        allowedUnitCodes: allowedCodes,
        isTrial: trialFields.isTrial,
        trialStartDate: trialFields.trialStartDate,
        trialEndDate: trialFields.trialEndDate,
        trialEndAt: trialFields.trialEndAt,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      };
      batch.set(doc(db, 'users', createdUid), userDocData);

      batch.set(usernameRef, {
        uid: createdUid,
        username: cleanUsername,
        unitId,
        createdAt: serverTimestamp(),
      });

      // Reserve unit_accounts index only for regular unit accounts if unoccupied
      if (input.role === 'unit' && input.unit && primaryLockRef && !primaryLockSnap?.exists()) {
        batch.set(primaryLockRef, {
          unitId: input.unit.id,
          unitName: input.unit.name,
          unitCode: input.unit.code,
          uid: createdUid,
          username: cleanUsername,
          createdAt: serverTimestamp(),
          updatedAt: serverTimestamp(),
        });
      }

      await batch.commit();

      return {
        uid: createdUid,
        name: cleanName,
        username: cleanUsername,
        email: cleanEmail,
        role: input.role,
        unitId,
        unitName,
        unitCode,
        active: true,
        jobRole,
        fullJobTitle,
        allowedUnitIds: allowedIds,
        allowedUnitNames: allowedNames,
        allowedUnitCodes: allowedCodes,
        isTrial: trialFields.isTrial,
        trialStartDate: trialFields.trialStartDate,
        trialEndDate: trialFields.trialEndDate,
        recoveredFromAuth,
      };
    } catch (error) {
      // Roll back newly created Firebase Auth user so no orphan account is left behind
      if (isNewAuthUser && authUser) {
        try {
          await deleteUser(authUser);
        } catch {
          // Best-effort rollback
        }
      }
      return handleFirestoreError(error, OperationType.CREATE, `users/${createdUid}`);
    }
  } finally {
    try {
      await signOut(secondaryAuth);
    } catch {
      // Ignore sign-out cleanup errors
    }
    await disposeSecondaryAuthApp(secondaryApp);
  }
}

export async function updateManagedAccount(
  existing: UserAccountRecord,
  updates: {
    name: string;
    email?: string;
    username?: string;
    role?: UserRole;
    currentAdminUid?: string;
    unit: HospitalUnit | null;
    active: boolean;
    jobRole?: string;
    fullJobTitle?: string;
    allowedUnitIds?: string[];
    allowedUnitNames?: string[];
    allowedUnitCodes?: string[];
    isTrial?: boolean;
    trialStartDate?: string;
    trialEndDate?: string;
  }
): Promise<{ emailChanged: boolean; roleChanged: boolean }> {
  const cleanName = updates.name.trim().slice(0, 100);
  const cleanEmail = (updates.email ?? existing.email).trim().toLowerCase().slice(0, 150);
  // Username automatically stays synchronized with employee email
  const cleanUsername = normalizeUsername(cleanEmail);
  const nextRole: UserRole = updates.role ?? existing.role;
  const roleChanged = nextRole !== existing.role;

  if (cleanName.length < 2) throw new Error('Nama pengguna minimal 2 karakter.');
  if (!cleanEmail || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(cleanEmail)) {
    throw new Error('Alamat email karyawan tidak valid.');
  }
  if (cleanUsername.length < 3) throw new Error('Email / username minimal 3 karakter.');
  if (
    updates.currentAdminUid &&
    existing.uid === updates.currentAdminUid &&
    nextRole !== 'admin_qr'
  ) {
    throw new Error('Anda tidak dapat mencabut hak akses Admin dari akun yang sedang digunakan.');
  }
  if (
    existing.email.trim().toLowerCase() === BOOTSTRAPPED_ADMIN_EMAIL.toLowerCase() &&
    nextRole !== 'admin_qr'
  ) {
    throw new Error('Akun Admin utama tidak dapat diturunkan menjadi akun unit biasa.');
  }
  if (nextRole === 'unit' && !updates.unit) {
    throw new Error('Pilih minimal 1 unit kerja pada daftar 32 unit MHKN.');
  }

  const emailChanged = cleanEmail !== existing.email.trim().toLowerCase();
  const usernameChanged = cleanUsername !== existing.username;

  if (emailChanged || usernameChanged) {
    const newUsernameSnap = await getDoc(doc(db, 'usernames', cleanUsername));
    if (newUsernameSnap.exists() && newUsernameSnap.data().uid !== existing.uid) {
      throw new Error(`Email "${cleanEmail}" sudah digunakan oleh akun lain.`);
    }
    const dupUsers = await getDocs(
      query(collection(db, 'users'), where('email', '==', cleanEmail), limit(5))
    );
    const conflictingUser = dupUsers.docs.find((d) => d.id !== existing.uid);
    if (conflictingUser) {
      throw new Error(`Email "${cleanEmail}" sudah digunakan oleh akun lain.`);
    }
  }

  // Admin QR accounts always use QR (unit_29_qr) as their origin unit while retaining All Access (unitCode: 'ALL').
  const nextUnitId =
    nextRole === 'admin_qr' ? 'unit_29_qr' : updates.unit ? updates.unit.id : '';
  const nextUnitName =
    nextRole === 'admin_qr' ? 'QR' : updates.unit ? updates.unit.name : '';
  const nextUnitCode = nextRole === 'unit' && updates.unit ? updates.unit.code : 'ALL';
  const unitChanged = nextUnitId !== existing.unitId;

  const targetUnitLockRef =
    nextRole === 'unit' && updates.unit ? doc(db, 'unit_accounts', updates.unit.id) : null;
  const targetUnitLockSnap = targetUnitLockRef ? await getDoc(targetUnitLockRef) : null;

  const trialPatch =
    nextRole === 'admin_qr'
      ? { isTrial: false, trialStartDate: '', trialEndDate: '', trialEndAt: null }
      : updates.isTrial !== undefined
      ? buildTrialFirestoreFields({
          isTrial: updates.isTrial,
          trialStartDate: updates.trialStartDate,
          trialEndDate: updates.trialEndDate,
        })
      : null;

  try {
    const batch = writeBatch(db);
    const userPatch: Record<string, unknown> = {
      name: cleanName,
      email: cleanEmail,
      username: cleanUsername,
      role: nextRole,
      unitId: nextUnitId,
      unitName: nextUnitName,
      unitCode: nextUnitCode,
      active: updates.active,
      updatedAt: serverTimestamp(),
    };

    if (updates.jobRole !== undefined) userPatch.jobRole = updates.jobRole.trim().slice(0, 80);
    if (updates.fullJobTitle !== undefined)
      userPatch.fullJobTitle = updates.fullJobTitle.trim().slice(0, 150);
    if (updates.allowedUnitIds !== undefined) {
      userPatch.allowedUnitIds = Array.from(
        new Set([nextUnitId, ...updates.allowedUnitIds].filter(Boolean))
      ).slice(0, 40);
    }
    if (updates.allowedUnitNames !== undefined) {
      userPatch.allowedUnitNames = Array.from(
        new Set([nextUnitName, ...updates.allowedUnitNames].filter(Boolean))
      ).slice(0, 40);
    }
    if (updates.allowedUnitCodes !== undefined || updates.allowedUnitNames !== undefined || updates.unit) {
      const sourceNames = Array.from(
        new Set([nextUnitName, ...(updates.allowedUnitNames ?? existing.allowedUnitNames ?? [])].filter(Boolean))
      );
      userPatch.allowedUnitCodes = Array.from(
        new Set([
          ...(updates.unit ? [updates.unit.code.trim().toUpperCase()] : []),
          ...(updates.allowedUnitCodes ?? []).map((c) => c.trim().toUpperCase()),
          ...sourceNames
            .map((name) => getUnitByName(name, DEFAULT_HOSPITAL_UNITS)?.code?.trim().toUpperCase() ?? '')
            .filter(Boolean),
        ])
      )
        .filter((c) => c.length > 0 && c !== 'ALL')
        .slice(0, 40);
    }

    if (trialPatch) {
      userPatch.isTrial = trialPatch.isTrial;
      userPatch.trialStartDate = trialPatch.trialStartDate;
      userPatch.trialEndDate = trialPatch.trialEndDate;
      userPatch.trialEndAt = trialPatch.trialEndAt;
    }

    batch.update(doc(db, 'users', existing.uid), userPatch);

    if (usernameChanged) {
      if (existing.username) {
        const oldLockRef = doc(db, 'usernames', existing.username);
        const oldLockSnap = await getDoc(oldLockRef);
        if (oldLockSnap.exists() && oldLockSnap.data().uid === existing.uid) {
          batch.delete(oldLockRef);
        }
      }
      batch.set(doc(db, 'usernames', cleanUsername), {
        uid: existing.uid,
        username: cleanUsername,
        unitId: nextUnitId,
        createdAt: serverTimestamp(),
      });
    }

    // Release previous unit_accounts lock if demoting/promoting to admin_qr or switching primary unit
    if (existing.unitId && (nextRole === 'admin_qr' || unitChanged)) {
      const oldUnitLockRef = doc(db, 'unit_accounts', existing.unitId);
      const oldUnitLockSnap = await getDoc(oldUnitLockRef);
      if (oldUnitLockSnap.exists() && oldUnitLockSnap.data().uid === existing.uid) {
        batch.delete(oldUnitLockRef);
      }
    }

    if (nextRole === 'unit' && updates.unit && targetUnitLockRef) {
      if (!targetUnitLockSnap?.exists()) {
        batch.set(targetUnitLockRef, {
          unitId: updates.unit.id,
          unitName: updates.unit.name,
          unitCode: updates.unit.code,
          uid: existing.uid,
          username: cleanUsername,
          createdAt: serverTimestamp(),
          updatedAt: serverTimestamp(),
        });
      } else if (targetUnitLockSnap.data().uid === existing.uid) {
        // Update existing lock owned by this account WITHOUT overwriting immutable createdAt
        batch.update(targetUnitLockRef, {
          unitName: updates.unit.name,
          unitCode: updates.unit.code,
          uid: existing.uid,
          username: cleanUsername,
          updatedAt: serverTimestamp(),
        });
      }
    }

    await batch.commit();
    return { emailChanged, roleChanged };
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, `users/${existing.uid}`);
  }
}

export async function toggleManagedAccountActive(
  account: UserAccountRecord,
  nextActive: boolean,
  currentAdminUid: string
): Promise<void> {
  if (account.uid === currentAdminUid && !nextActive) {
    throw new Error('Anda tidak dapat menonaktifkan akun Admin QR yang sedang digunakan.');
  }
  try {
    await updateDoc(doc(db, 'users', account.uid), {
      active: nextActive,
      updatedAt: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, `users/${account.uid}`);
  }
}

export async function extendManagedAccountTrial(
  account: UserAccountRecord,
  nextEndDate: string,
  nextStartDate?: string
): Promise<void> {
  const start =
    nextStartDate && /^\d{4}-\d{2}-\d{2}$/.test(nextStartDate)
      ? nextStartDate
      : account.trialStartDate && /^\d{4}-\d{2}-\d{2}$/.test(account.trialStartDate)
      ? account.trialStartDate
      : getTodayWibIsoDate();
  if (!/^\d{4}-\d{2}-\d{2}$/.test(nextEndDate)) {
    throw new Error('Format tanggal berakhir trial tidak valid.');
  }
  if (nextEndDate < start) {
    throw new Error('Tanggal berakhir trial harus sama atau setelah tanggal mulai trial.');
  }
  try {
    await updateDoc(doc(db, 'users', account.uid), {
      isTrial: true,
      trialStartDate: start,
      trialEndDate: nextEndDate,
      trialEndAt: Timestamp.fromDate(isoDateToTrialEndUtc(nextEndDate)),
      active: true,
      updatedAt: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, `users/${account.uid}`);
  }
}

export async function deleteManagedAccount(
  account: UserAccountRecord,
  currentAdminUid: string
): Promise<void> {
  if (account.uid === currentAdminUid) {
    throw new Error('Anda tidak dapat menghapus akun Admin QR yang sedang digunakan.');
  }

  try {
    const batch = writeBatch(db);
    batch.delete(doc(db, 'users', account.uid));
    if (account.username) {
      batch.delete(doc(db, 'usernames', account.username));
    }
    if (account.role === 'unit' && account.unitId) {
      batch.delete(doc(db, 'unit_accounts', account.unitId));
    }
    await batch.commit();
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, `users/${account.uid}`);
  }
}

/**
 * Generates a cryptographically random password per trial account.
 * Shown ONCE to the administrator right after provisioning and NEVER persisted in Firestore.
 */
export function generateRandomTrialPassword(length = 12): string {
  const upper = 'ABCDEFGHJKLMNPQRSTUVWXYZ';
  const lower = 'abcdefghijkmnpqrstuvwxyz';
  const digits = '23456789';
  const symbols = '@#$!*';
  const all = upper + lower + digits + symbols;
  const bytes = new Uint32Array(length);
  window.crypto.getRandomValues(bytes);

  const chars = [
    upper[bytes[0] % upper.length],
    lower[bytes[1] % lower.length],
    digits[bytes[2] % digits.length],
    symbols[bytes[3] % symbols.length],
  ];
  for (let i = 4; i < length; i++) {
    chars.push(all[bytes[i] % all.length]);
  }
  return chars.join('');
}

export interface ProvisionedTrialCredential {
  order: number;
  label: string;
  unitId: string;
  unitName: string;
  unitCode: string;
  username: string;
  email: string;
  oneTimePassword: string;
  uid: string;
  status: 'created' | 'skipped' | 'error';
  message?: string;
}

export type TrialPasswordMode = 'random' | 'pattern' | 'custom_map';

/**
 * Batch provisions Firebase Authentication & Firestore trial accounts for
 * units that do not yet have an assigned account (up to all 32 MHKN units).
 * Uses deterministic username -> internal email mapping (`unit01@domain`)
 * so unit users can sign in directly with username + password without any
 * unauthenticated user lookup. Never stores plaintext passwords in Firestore.
 */
export async function provisionTrialAccountsBatch(
  units: HospitalUnit[],
  existingAccounts: UserAccountRecord[],
  options: {
    emailDomain: string;
    trialStartDate: string;
    trialEndDate: string;
    passwordMode?: TrialPasswordMode;
    passwordPrefix?: string;
    customPasswordMap?: Record<string, string>;
  },
  onProgress?: (current: number, total: number, unitName: string) => void
): Promise<ProvisionedTrialCredential[]> {
  const cleanDomain = options.emailDomain
    .trim()
    .toLowerCase()
    .replace(/^@+/, '')
    .replace(/[^a-z0-9.-]/g, '');
  if (!cleanDomain || !cleanDomain.includes('.')) {
    throw new Error('Masukkan domain email internal yang valid (misal: mhkn-trial.mayapadahospital.com).');
  }
  if (
    !/^\d{4}-\d{2}-\d{2}$/.test(options.trialStartDate) ||
    !/^\d{4}-\d{2}-\d{2}$/.test(options.trialEndDate)
  ) {
    throw new Error('Pilih tanggal mulai dan berakhir trial yang valid.');
  }
  if (options.trialEndDate < options.trialStartDate) {
    throw new Error('Tanggal berakhir trial tidak boleh sebelum tanggal mulai.');
  }

  const passwordMode: TrialPasswordMode = options.passwordMode ?? 'random';
  const passwordPrefix = (options.passwordPrefix ?? '').trim();
  if (passwordMode === 'pattern' && passwordPrefix.length < 10) {
    throw new Error('Prefiks pola password minimal 10 karakter (total password minimal 12 karakter). Mode random lebih disarankan.');
  }

  const occupiedUnitIds = new Set(
    existingAccounts.filter((a) => a.role === 'unit' && a.unitId).map((a) => a.unitId)
  );
  const targetUnits = [...units]
    .sort((a, b) => a.order - b.order || a.name.localeCompare(b.name))
    .slice(0, 32);

  const results: ProvisionedTrialCredential[] = [];

  for (let i = 0; i < targetUnits.length; i++) {
    const unit = targetUnits[i];
    const numStr = String(i + 1).padStart(2, '0');
    const label = `Unit ${numStr}`;
    const username = normalizeUsername(`unit${numStr}`);
    const email = resolveLoginEmailFromIdentifier(username, cleanDomain).slice(0, 150);

    onProgress?.(i + 1, targetUnits.length, `${label} (${unit.name})`);

    if (unit.id === 'unit_29_qr') {
      results.push({
        order: i + 1,
        label,
        unitId: unit.id,
        unitName: unit.name,
        unitCode: unit.code,
        username,
        email,
        oneTimePassword: '',
        uid: '',
        status: 'skipped',
        message: 'Unit 29 (QR) ditetapkan sebagai akun ADMIN QR utama (All Access).',
      });
      continue;
    }

    if (occupiedUnitIds.has(unit.id)) {
      results.push({
        order: i + 1,
        label,
        unitId: unit.id,
        unitName: unit.name,
        unitCode: unit.code,
        username,
        email,
        oneTimePassword: '',
        uid: '',
        status: 'skipped',
        message: 'Unit sudah memiliki akun aktif',
      });
      continue;
    }

    let oneTimePassword = '';
    if (passwordMode === 'pattern') {
      oneTimePassword = `${passwordPrefix}${numStr}`;
    } else if (passwordMode === 'custom_map') {
      const mapped = options.customPasswordMap?.[username]?.trim() ?? '';
      if (mapped.length < 12) {
        results.push({
          order: i + 1,
          label,
          unitId: unit.id,
          unitName: unit.name,
          unitCode: unit.code,
          username,
          email,
          oneTimePassword: '',
          uid: '',
          status: 'error',
          message: `Password kustom untuk ${username} belum diisi atau kurang dari 12 karakter.`,
        });
        continue;
      }
      oneTimePassword = mapped;
    } else {
      oneTimePassword = generateRandomTrialPassword(12);
    }

    try {
      const created = await createManagedAccount({
        name: `${label} — ${unit.name}`.slice(0, 100),
        username,
        email,
        password: oneTimePassword,
        role: 'unit',
        unit,
        isTrial: true,
        trialStartDate: options.trialStartDate,
        trialEndDate: options.trialEndDate,
      });
      occupiedUnitIds.add(unit.id);
      results.push({
        order: i + 1,
        label,
        unitId: unit.id,
        unitName: unit.name,
        unitCode: unit.code,
        username: created.username,
        email: created.email,
        oneTimePassword,
        uid: created.uid,
        status: 'created',
      });
    } catch (err) {
      const rawMsg = err instanceof Error ? err.message : String(err);
      results.push({
        order: i + 1,
        label,
        unitId: unit.id,
        unitName: unit.name,
        unitCode: unit.code,
        username,
        email,
        oneTimePassword: '',
        uid: '',
        status: 'error',
        message: rawMsg,
      });
      // Stop early if Email/Password Auth provider is disabled in Firebase Console
      if (rawMsg.includes('operation-not-allowed')) {
        break;
      }
    }
  }

  return results;
}

// ============================================================================
// Preview Mode Immutable Audit Logs (/preview_logs — Admin QR Only)
// ============================================================================
export async function recordPreviewLog(
  adminUser: AuthUser,
  target: Pick<PreviewTarget, 'uid' | 'name' | 'unitId' | 'unitName'>,
  action: 'start' | 'end' | 'simulation_input'
): Promise<void> {
  if (adminUser.role !== 'admin_qr') return;
  const logId = sanitizeId(`plog_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`);
  try {
    await setDoc(doc(db, 'preview_logs', logId), {
      adminUid: auth.currentUser?.uid || adminUser.uid,
      adminEmail: (adminUser.email || 'admin@mhkn').slice(0, 150),
      targetUid: (target.uid || '').slice(0, 128),
      targetName: (target.name || target.unitName).slice(0, 100),
      unitId: (target.unitId || 'unit').slice(0, 64),
      unitName: (target.unitName || 'UNIT').slice(0, 80),
      action,
      createdAt: serverTimestamp(),
    });
  } catch (error) {
    // Non-blocking audit log write
    console.warn(`Non-blocking preview log warning (preview_logs/${logId}):`, error);
  }
}

export function subscribePreviewLogs(
  onData: (logs: PreviewLogRecord[]) => void,
  onError?: (err: unknown) => void
): () => void {
  const path = 'preview_logs';
  const q = query(collection(db, path), orderBy('createdAt', 'desc'), limit(50));
  return onSnapshot(
    q,
    (snap) => {
      const list: PreviewLogRecord[] = snap.docs.map((d) => {
        const data = d.data() as Record<string, unknown>;
        return {
          id: d.id,
          adminUid: String(data.adminUid ?? ''),
          adminEmail: String(data.adminEmail ?? ''),
          targetUid: String(data.targetUid ?? ''),
          targetName: String(data.targetName ?? ''),
          unitId: String(data.unitId ?? ''),
          unitName: String(data.unitName ?? ''),
          action:
            data.action === 'end'
              ? 'end'
              : data.action === 'simulation_input'
              ? 'simulation_input'
              : 'start',
          createdAt: toIsoString(data.createdAt),
        };
      });
      onData(list);
    },
    (error) => {
      if (onError) onError(error);
    }
  );
}

// ============================================================================
// Risks CRUD & Atomic Risk Code Generation (Firestore Transactions)
// ============================================================================
export function subscribeRisks(
  user: AuthUser,
  onData: (risks: RiskItem[]) => void,
  onError?: (err: unknown) => void
): () => void {
  const path = 'risks';
  const allowedNames =
    user.allowedUnitNames && user.allowedUnitNames.length > 0
      ? expandUnitNameVariants(user.allowedUnitNames)
      : user.unitName
      ? expandUnitNameVariants([user.unitName])
      : [];
  const q =
    user.role === 'admin_qr'
      ? query(collection(db, path), orderBy('createdAt', 'desc'), limit(500))
      : allowedNames.length > 1
      ? query(
          collection(db, path),
          where('ownerPrimary', 'in', allowedNames.slice(0, 30)),
          limit(500)
        )
      : query(collection(db, path), where('ownerPrimary', '==', allowedNames[0] ?? ''), limit(500));

  return onSnapshot(
    q,
    (snap) => {
      const items = snap.docs
        .map((d) => mapRiskDoc(d.id, d.data() as Record<string, unknown>))
        .sort((a, b) => b.createdAt.localeCompare(a.createdAt));
      onData(items);
    },
    (error) => {
      if (onError) onError(error);
      try {
        handleFirestoreError(error, OperationType.LIST, path);
      } catch {
        // Logged
      }
    }
  );
}

/**
 * Rebuilds global MHG (`mhg_{year}`) and per-unit per-category (`unit_{year}_{unitCode}_{catCode}`)
 * active sequence registries strictly from currently active `/risks` documents.
 * Admin QR only. Ensures deleted legacy risk codes are freed immediately and each
 * (unit, category) combination counts independently starting from 001.
 */
export async function reconcileRiskCodeCountersForYear(
  year: RiskYear,
  units: HospitalUnit[] = DEFAULT_HOSPITAL_UNITS,
  activeRisksOverride?: RiskItem[]
): Promise<void> {
  if (!Number.isInteger(year) || year < 2026 || year > 2100) return;

  try {
    let yearRisks: Array<{
      year: number;
      category: string;
      ownerPrimary: string;
      ownerUnitId?: string;
      riskCodeMhg: string;
      riskCodeUnit: string;
    }> = [];

    if (activeRisksOverride) {
      yearRisks = activeRisksOverride.filter((r) => Number(r.year) === Number(year));
    } else {
      const snap = await getDocs(
        query(collection(db, 'risks'), where('year', '==', year), limit(1000))
      );
      yearRisks = snap.docs.map((d) => {
        const data = d.data();
        return {
          year: Number(data.year),
          category: String(data.category ?? 'Operational'),
          ownerPrimary: String(data.ownerPrimary ?? ''),
          ownerUnitId: typeof data.ownerUnitId === 'string' ? data.ownerUnitId : undefined,
          riskCodeMhg: String(data.riskCodeMhg ?? ''),
          riskCodeUnit: String(data.riskCodeUnit ?? ''),
        };
      });
    }

    const mhgSeqsByCat = new Map<string, number[]>();
    for (const cat of RISK_CATEGORIES) {
      mhgSeqsByCat.set(cat.mhgCode.trim().toUpperCase(), []);
    }

    const unitCatSeqsMap = new Map<
      string,
      { unitCode: string; categoryCode: string; seqs: number[] }
    >();

    for (const r of yearRisks) {
      const catDef = getCategoryDef(r.category as RiskCategoryName);
      const mhgCatCode = catDef.mhgCode.trim().toUpperCase();
      const mhgSeq = parseRiskCodeSeq(r.riskCodeMhg);
      if (mhgSeq !== null) {
        const list = mhgSeqsByCat.get(mhgCatCode) ?? [];
        list.push(mhgSeq);
        mhgSeqsByCat.set(mhgCatCode, list);
      }

      const resolvedUnit =
        units.find(
          (u) => (r.ownerUnitId && u.id === r.ownerUnitId) || isSameUnitName(u.name, r.ownerPrimary)
        ) ?? getUnitByName(r.ownerPrimary, units);
      const unitCode = resolvedUnit?.code?.trim().toUpperCase();
      if (unitCode) {
        const catCode = catDef.unitCode.trim().toUpperCase();
        const unitSeq = parseRiskCodeSeq(r.riskCodeUnit);
        if (unitSeq !== null) {
          const key = `${unitCode}__${catCode}`;
          const entry = unitCatSeqsMap.get(key) ?? { unitCode, categoryCode: catCode, seqs: [] };
          entry.seqs.push(unitSeq);
          unitCatSeqsMap.set(key, entry);
        }
      }
    }

    const batch = writeBatch(db);

    // Always write all 8 per-category global MHG counters so both Admin and Unit accounts
    // read/update exact hospital-wide per-category registries immediately.
    for (const [mhgCatCode, seqs] of mhgSeqsByCat.entries()) {
      const sortedMhg = normalizeUsedSeqs(seqs);
      batch.set(doc(db, 'risk_counters', getMhgCounterId(year, mhgCatCode)), {
        scope: 'mhg',
        year,
        categoryCode: mhgCatCode,
        unitCode: 'MHG',
        lastSeq: getMaxSeqOrZero(sortedMhg),
        usedSeqs: sortedMhg,
        updatedAt: serverTimestamp(),
      });
    }

    for (const entry of unitCatSeqsMap.values()) {
      const sortedUnit = normalizeUsedSeqs(entry.seqs);
      batch.set(
        doc(db, 'risk_counters', getUnitCounterId(year, entry.unitCode, entry.categoryCode)),
        {
          scope: 'unit',
          year,
          categoryCode: entry.categoryCode,
          unitCode: entry.unitCode,
          lastSeq: getMaxSeqOrZero(sortedUnit),
          usedSeqs: sortedUnit,
          updatedAt: serverTimestamp(),
        }
      );
    }

    await batch.commit();
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, `risk_counters/mhg_${year}`);
  }
}

/**
 * Ensures all 8 per-category global MHG counters (`mhg_{year}_{catMhgCode}`) and per-unit
 * per-category registries (`unit_{year}_{unitCode}_{catUnitCode}`) exist for the given years.
 * Automatically reconciles active risks into per-category counters without modifying any risk doc.
 */
export async function ensureRiskCountersInitializedForYears(
  years: number[],
  activeRisks: RiskItem[],
  units: HospitalUnit[] = DEFAULT_HOSPITAL_UNITS
): Promise<void> {
  const uniqueYears = Array.from(
    new Set(years.filter((y) => Number.isInteger(y) && y >= 2026 && y <= 2100))
  );
  for (const year of uniqueYears) {
    try {
      const mhgSnaps = await Promise.all(
        RISK_CATEGORIES.map((cat) =>
          getDoc(doc(db, 'risk_counters', getMhgCounterId(year, cat.mhgCode)))
        )
      );
      let needsReconcile = mhgSnaps.some(
        (snap) => !snap.exists() || !Array.isArray(snap.data().usedSeqs)
      );

      if (!needsReconcile) {
        const sampleRisk = activeRisks.find((r) => Number(r.year) === Number(year));
        if (sampleRisk) {
          const u =
            units.find(
              (x) =>
                (sampleRisk.ownerUnitId && x.id === sampleRisk.ownerUnitId) ||
                isSameUnitName(x.name, sampleRisk.ownerPrimary)
            ) ?? getUnitByName(sampleRisk.ownerPrimary, units);
          if (u) {
            const catCode = getCategoryDef(sampleRisk.category).unitCode.trim().toUpperCase();
            const sampleUnitCatRef = doc(
              db,
              'risk_counters',
              getUnitCounterId(year, u.code, catCode)
            );
            const sampleUnitSnap = await getDoc(sampleUnitCatRef);
            if (!sampleUnitSnap.exists() || !Array.isArray(sampleUnitSnap.data().usedSeqs)) {
              needsReconcile = true;
            }
          }
        }
      }

      if (needsReconcile) {
        await reconcileRiskCodeCountersForYear(year, units, activeRisks);
      }
    } catch {
      // Non-fatal background initialization; transaction will also reconcile on write
    }
  }
}

/**
 * Preview next reusable MHG (global hospital-wide per year AND per 8 risk categories)
 * and Unit (independent per unit AND per 8 risk categories) Risk Codes starting from 001.
 */
export async function previewAtomicRiskCodes(
  year: RiskYear,
  unitName: string,
  category: RiskCategoryName,
  units: HospitalUnit[],
  fallbackRisks?: RiskItem[]
): Promise<{ riskCodeMhg: string; riskCodeUnit: string }> {
  const cat = getCategoryDef(category);
  const unit = getUnitByName(unitName, units) ?? DEFAULT_HOSPITAL_UNITS[0];

  const mhgCounterId = getMhgCounterId(year, cat.mhgCode);
  const unitCounterId = getUnitCounterId(year, unit.code, cat.unitCode);

  const computeFallbackMhgSeq = (): number => {
    if (!fallbackRisks) return 1;
    const yearMhgSeqs: number[] = [];
    for (const r of fallbackRisks) {
      if (r.year === year && r.category === category) {
        const s = parseRiskCodeSeq(r.riskCodeMhg);
        if (s !== null) yearMhgSeqs.push(s);
      }
    }
    return findSmallestAvailableSeq(yearMhgSeqs);
  };

  const computeFallbackUnitSeq = (): number => {
    if (!fallbackRisks) return 1;
    const yearUnitCatSeqs: number[] = [];
    for (const r of fallbackRisks) {
      if (r.year === year && doesRiskMatchUnitAndCategory(r, unit, category)) {
        const s = parseRiskCodeSeq(r.riskCodeUnit);
        if (s !== null) yearUnitCatSeqs.push(s);
      }
    }
    return findSmallestAvailableSeq(yearUnitCatSeqs);
  };

  try {
    const [mhgSnap, unitSnap] = await Promise.all([
      getDoc(doc(db, 'risk_counters', mhgCounterId)),
      getDoc(doc(db, 'risk_counters', unitCounterId)),
    ]);

    const nextMhgSeq =
      mhgSnap.exists() && Array.isArray(mhgSnap.data().usedSeqs)
        ? findSmallestAvailableSeq(normalizeUsedSeqs(mhgSnap.data().usedSeqs))
        : computeFallbackMhgSeq();

    const nextUnitSeq =
      unitSnap.exists() && Array.isArray(unitSnap.data().usedSeqs)
        ? findSmallestAvailableSeq(normalizeUsedSeqs(unitSnap.data().usedSeqs))
        : computeFallbackUnitSeq();

    return {
      riskCodeMhg: `MHG/KN.${cat.mhgCode}.${pad3(nextMhgSeq)}`,
      riskCodeUnit: `${unit.code}.KN.${cat.unitCode}.${pad3(nextUnitSeq)}`,
    };
  } catch (error) {
    if (fallbackRisks) {
      return {
        riskCodeMhg: `MHG/KN.${cat.mhgCode}.${pad3(computeFallbackMhgSeq())}`,
        riskCodeUnit: `${unit.code}.KN.${cat.unitCode}.${pad3(computeFallbackUnitSeq())}`,
      };
    }
    handleFirestoreError(error, OperationType.GET, `risk_counters/${mhgCounterId}`);
  }
}

export interface SaveRiskInput {
  year: RiskYear;
  category: RiskCategoryName;
  description: string;
  impactDescription: string[];
  reporter: string;
  ownerPrimary: string;
  ownerAdditional: string;
  severity: number | null;
  likelihood: number | null;
  mitigationPlan: string[];
  dueDate: string;
  dueDateMonth: string;
  isPriority: boolean;
  originSemester?: RiskOriginSemester;
  activeSemesters?: RiskActiveSemesters;
  customRiskCodeMhg?: string;
  customRiskCodeUnit?: string;
  initialSemester1?: SemesterEvaluation;
  initialSemester2?: SemesterEvaluation;
}

/**
 * Atomically allocates the smallest available MHG (global per year) and Unit
 * (per unit per year) sequence numbers starting from 001 inside a Firestore Transaction,
 * reusing any sequence freed when a Risk Register is deleted.
 * Also supports New Risk - Semester 2 (without requiring Semester 1 evaluation)
 * and optional validated manual Risk Code / MHG Code input.
 */
export async function createRiskAtomic(
  user: AuthUser,
  input: SaveRiskInput,
  units: HospitalUnit[]
): Promise<{ riskCodeMhg: string; riskCodeUnit: string; id: string }> {
  const allowedNamesForUser = Array.from(
    new Set([
      ...(user.allowedUnitNames ?? []),
      ...(user.unitName ? [user.unitName] : []),
    ])
  );
  const allowedIdsForUser = Array.from(
    new Set([
      ...(user.allowedUnitIds ?? []),
      ...(user.unitId ? [user.unitId] : []),
    ])
  );
  const effectiveOwnerName = input.ownerPrimary;
  const unitObj = getUnitByName(effectiveOwnerName, units);
  if (!unitObj) {
    throw new Error(`Unit kerja "${effectiveOwnerName}" tidak ditemukan.`);
  }
  if (user.role === 'unit') {
    const isAllowedTarget =
      allowedNamesForUser.some(
        (n) => isSameUnitName(n, unitObj.name) || isSameUnitName(n, input.ownerPrimary)
      ) || allowedIdsForUser.includes(unitObj.id);
    if (!isAllowedTarget) {
      throw new Error(
        `Akses ditolak: Anda hanya berwenang menginput risiko untuk unit ${allowedNamesForUser.join(', ') || user.unitName || '-'}.`
      );
    }
  }

  const safeYear = Math.round(Number(input.year));
  if (!Number.isInteger(safeYear) || safeYear < MIN_RISK_YEAR || safeYear > MAX_RISK_YEAR) {
    throw new Error(`Tahun risiko tidak valid (minimal ${MIN_RISK_YEAR}).`);
  }
  const effectiveActorUid = auth.currentUser?.uid || user.uid;

  const normalizedUnitCode = unitObj.code.trim().toUpperCase();
  const cat = getCategoryDef(input.category);
  const normalizedCatMhgCode = cat.mhgCode.trim().toUpperCase();
  const normalizedCatUnitCode = cat.unitCode.trim().toUpperCase();
  const mhgCounterId = getMhgCounterId(safeYear, normalizedCatMhgCode);
  const unitCounterId = getUnitCounterId(safeYear, normalizedUnitCode, normalizedCatUnitCode);
  const riskId = sanitizeId(`risk_${safeYear}_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`);

  const mhgCounterRef = doc(db, 'risk_counters', mhgCounterId);
  const unitCounterRef = doc(db, 'risk_counters', unitCounterId);
  const riskRef = doc(db, 'risks', riskId);

  const cleanImpacts = input.impactDescription
    .map((s) => s.replace(/\s+$/g, '').slice(0, 1000))
    .filter((s) => s.trim().length > 0)
    .slice(0, 25);
  const cleanMitigations = input.mitigationPlan
    .map((s) => s.replace(/\s+$/g, '').slice(0, 1000))
    .filter((s) => s.trim().length > 0)
    .slice(0, 30);

  if (cleanImpacts.length === 0) throw new Error('Isi minimal 1 dampak risiko.');
  if (cleanMitigations.length === 0) throw new Error('Isi minimal 1 langkah mitigasi.');
  if (!input.ownerAdditional.trim()) throw new Error('Risk Owner Tambahan wajib diisi (isi "Tidak Berlaku" jika tidak ada).');
  const trimmedDueDate = input.dueDate.trim();
  if (!trimmedDueDate) throw new Error('Due Date wajib dipilih.');
  if (!isValidCalendarIsoDate(trimmedDueDate)) {
    throw new Error('Format atau tanggal Due Date tidak valid sesuai kalender.');
  }
  const dueDateYear = getIsoDateYear(trimmedDueDate);
  if (dueDateYear === null || dueDateYear < MIN_RISK_YEAR || dueDateYear > MAX_RISK_YEAR) {
    throw new Error(`Tanggal Due Date harus dimulai dari tahun ${MIN_RISK_YEAR} dan seterusnya.`);
  }

  const resolvedMonth =
    normalizeDueMonthName(input.dueDateMonth) || monthFromIsoDate(trimmedDueDate) || 'Juni';
  const originSemester: RiskOriginSemester = input.originSemester === 'S2' ? 'S2' : 'S1';
  const activeSemesters: RiskActiveSemesters =
    originSemester === 'S2'
      ? 'S2_ONLY'
      : input.activeSemesters === 'S1_ONLY'
      ? 'S1_ONLY'
      : 'BOTH';

  const manualMhg = (input.customRiskCodeMhg ?? '').trim().slice(0, 40);
  const manualUnit = (input.customRiskCodeUnit ?? '').trim().slice(0, 40);
  const useCustomCodes = manualMhg.length >= 3 || manualUnit.length >= 3;

  if (useCustomCodes && (manualMhg.length < 3 || manualUnit.length < 3)) {
    throw new Error('Jika mengisi kode manual, lengkapi Kode MHG dan Kode Risiko Unit.');
  }

  // Prevent duplicate custom codes in the same year (scoped by allowed units for unit accounts to respect Firestore rules)
  if (useCustomCodes) {
    const allowedVariants =
      user.role === 'unit'
        ? expandUnitNameVariants(allowedNamesForUser)
        : [];
    const dupQuery = await getDocs(
      user.role === 'admin_qr'
        ? query(collection(db, 'risks'), where('year', '==', input.year), limit(500))
        : allowedVariants.length > 1
        ? query(
            collection(db, 'risks'),
            where('ownerPrimary', 'in', allowedVariants.slice(0, 30)),
            limit(500)
          )
        : query(
            collection(db, 'risks'),
            where('ownerPrimary', '==', allowedVariants[0] ?? effectiveOwnerName),
            limit(500)
          )
    );
    const sameYearDocs = dupQuery.docs.filter(
      (d) => Number(d.data().year) === Number(input.year)
    );
    const dupMhg = sameYearDocs.some(
      (d) => String(d.data().riskCodeMhg ?? '').trim().toUpperCase() === manualMhg.toUpperCase()
    );
    if (dupMhg) {
      throw new Error(`Kode MHG "${manualMhg}" sudah terdaftar pada tahun ${input.year}.`);
    }
    const dupUnit = sameYearDocs.some(
      (d) => String(d.data().riskCodeUnit ?? '').trim().toUpperCase() === manualUnit.toUpperCase()
    );
    if (dupUnit) {
      throw new Error(`Kode Risiko Unit "${manualUnit}" sudah terdaftar pada tahun ${input.year}.`);
    }
  }

  const semester1Payload =
    originSemester === 'S2'
      ? {
          severity: null,
          likelihood: null,
          status: 'Belum Dievaluasi' as EvaluationStatus,
          notes: 'N/A — Risiko Baru Semester 2',
        }
      : {
          severity: null,
          likelihood: null,
          status: 'Belum Dievaluasi' as EvaluationStatus,
          notes: '',
        };

  const semester2Payload =
    originSemester === 'S2' && input.initialSemester2
      ? sanitizeSemesterEval(input.initialSemester2)
      : {
          severity: null,
          likelihood: null,
          status: 'Belum Dievaluasi' as EvaluationStatus,
          notes: '',
        };

  // Seed missing per-category counters strictly from existing active risks so neither Admin nor Unit
  // ever collides with pre-existing risks on first write to a (year, category) or (year, unit, category) counter.
  let mhgPreSeededSeqs: number[] = [];
  let unitPreSeededSeqs: number[] = [];
  if (user.role === 'admin_qr') {
    const [preMhgSnap, preUnitSnap] = await Promise.all([
      getDoc(mhgCounterRef),
      getDoc(unitCounterRef),
    ]);
    if (
      !preMhgSnap.exists() ||
      !Array.isArray(preMhgSnap.data().usedSeqs) ||
      !preUnitSnap.exists() ||
      !Array.isArray(preUnitSnap.data().usedSeqs)
    ) {
      await reconcileRiskCodeCountersForYear(input.year, units);
    }
  } else {
    try {
      const [preMhgSnap, preUnitSnap] = await Promise.all([
        getDoc(mhgCounterRef),
        getDoc(unitCounterRef),
      ]);
      const hasMhgUsed = preMhgSnap.exists() && Array.isArray(preMhgSnap.data().usedSeqs);
      const hasUnitUsed = preUnitSnap.exists() && Array.isArray(preUnitSnap.data().usedSeqs);
      if (hasMhgUsed) {
        mhgPreSeededSeqs = normalizeUsedSeqs(preMhgSnap.data().usedSeqs);
      }
      if (hasUnitUsed) {
        unitPreSeededSeqs = normalizeUsedSeqs(preUnitSnap.data().usedSeqs);
      }
      const needMhgSeed = !hasMhgUsed;
      const needUnitSeed = !hasUnitUsed;
      if (needMhgSeed || needUnitSeed) {
        const unitVariants = expandUnitNameVariants([unitObj.name]);
        const unitRisksSnap = await getDocs(
          unitVariants.length > 1
            ? query(collection(db, 'risks'), where('ownerPrimary', 'in', unitVariants.slice(0, 30)), limit(500))
            : query(collection(db, 'risks'), where('ownerPrimary', '==', unitVariants[0] ?? unitObj.name), limit(500))
        );
        const foundMhg: number[] = [];
        const foundUnit: number[] = [];
        for (const d of unitRisksSnap.docs) {
          const rd = d.data();
          if (Number(rd.year) === Number(input.year) && String(rd.category ?? '') === input.category) {
            if (needMhgSeed) {
              const ms = parseRiskCodeSeq(String(rd.riskCodeMhg ?? ''));
              if (ms !== null) foundMhg.push(ms);
            }
            if (needUnitSeed) {
              const us = parseRiskCodeSeq(String(rd.riskCodeUnit ?? ''));
              if (us !== null) foundUnit.push(us);
            }
          }
        }
        if (needMhgSeed) mhgPreSeededSeqs = normalizeUsedSeqs(foundMhg);
        if (needUnitSeed) unitPreSeededSeqs = normalizeUsedSeqs(foundUnit);
      }
    } catch {
      // Non-fatal pre-seed fallback; transaction below will read/create counters atomically
    }
  }

  let failedOp: OperationType = OperationType.CREATE;
  let failedPath = `risks/${riskId}`;

  const buildRiskDocPayload = (riskCodeMhg: string, riskCodeUnit: string) => ({
    id: riskId,
    year: safeYear,
    riskCodeMhg,
    riskCodeUnit,
    category: input.category,
    description: input.description.replace(/\s+$/g, '').slice(0, 2500),
    impactDescription: cleanImpacts,
    reporter: input.reporter.trim().slice(0, 120),
    ownerPrimary: unitObj.name,
    ownerUnitId: unitObj.id,
    ownerAdditional: input.ownerAdditional.trim().slice(0, 500),
    severity:
      originSemester === 'S2'
        ? null
        : clampScore(input.severity ?? 1),
    likelihood:
      originSemester === 'S2'
        ? null
        : clampScore(input.likelihood ?? 1),
    mitigationPlan: cleanMitigations,
    dueDate: input.dueDate.trim().slice(0, 20),
    dueDateMonth: resolvedMonth.slice(0, 20),
    isPriority: Boolean(input.isPriority),
    originSemester,
    activeSemesters,
    semester1: semester1Payload,
    semester2: semester2Payload,
    createdByUid: effectiveActorUid,
    createdAt: serverTimestamp(),
    updatedAt: serverTimestamp(),
  });

  // Pre-compute non-colliding fallback codes so even if a counter read fails inside
  // the transaction, fallback still holds valid codes and strictly validates /risks writes.
  const preFallbackMhgSeq = !useCustomCodes
    ? findSmallestAvailableSeq(mhgPreSeededSeqs)
    : parseRiskCodeSeq(manualMhg);
  const preFallbackUnitSeq = !useCustomCodes
    ? findSmallestAvailableSeq(unitPreSeededSeqs)
    : parseRiskCodeSeq(manualUnit);
  let lastComputedMhgCode = useCustomCodes
    ? manualMhg
    : `MHG/KN.${normalizedCatMhgCode}.${pad3(preFallbackMhgSeq ?? 1)}`;
  let lastComputedUnitCode = useCustomCodes
    ? manualUnit
    : `${normalizedUnitCode}.KN.${normalizedCatUnitCode}.${pad3(preFallbackUnitSeq ?? 1)}`;
  let lastComputedMhgUsed: number[] = mhgPreSeededSeqs;
  let lastComputedUnitUsed: number[] = unitPreSeededSeqs;
  let lastAllocatedMhgSeq: number | null = preFallbackMhgSeq;
  let lastAllocatedUnitSeq: number | null = preFallbackUnitSeq;
  let lastMhgExisted = false;
  let lastUnitExisted = false;

  try {
    const result = await runTransaction(db, async (tx) => {
      // ALL reads first inside Firestore transaction
      failedOp = OperationType.GET;
      failedPath = `risk_counters/${mhgCounterId}`;
      const mhgSnap = await tx.get(mhgCounterRef);

      failedPath = `risk_counters/${unitCounterId}`;
      const unitSnap = await tx.get(unitCounterRef);

      lastMhgExisted = mhgSnap.exists();
      lastUnitExisted = unitSnap.exists();

      const mhgUsedSeqs =
        mhgSnap.exists() && Array.isArray(mhgSnap.data().usedSeqs)
          ? normalizeUsedSeqs(mhgSnap.data().usedSeqs)
          : mhgPreSeededSeqs;
      const unitUsedSeqs =
        unitSnap.exists() && Array.isArray(unitSnap.data().usedSeqs)
          ? normalizeUsedSeqs(unitSnap.data().usedSeqs)
          : unitPreSeededSeqs;

      let riskCodeMhg = manualMhg;
      let riskCodeUnit = manualUnit;
      let allocatedMhgSeq: number | null = null;
      let allocatedUnitSeq: number | null = null;

      if (!useCustomCodes) {
        allocatedMhgSeq = findSmallestAvailableSeq(mhgUsedSeqs);
        allocatedUnitSeq = findSmallestAvailableSeq(unitUsedSeqs);
        riskCodeMhg = `MHG/KN.${normalizedCatMhgCode}.${pad3(allocatedMhgSeq)}`;
        riskCodeUnit = `${normalizedUnitCode}.KN.${normalizedCatUnitCode}.${pad3(allocatedUnitSeq)}`;
      } else {
        const parsedMhg = parseRiskCodeSeq(manualMhg);
        if (parsedMhg !== null) {
          if (mhgUsedSeqs.includes(parsedMhg)) {
            throw new Error(
              `Nomor urut MHG "${pad3(parsedMhg)}" sudah dipakai pada kategori ${cat.name} tahun ${safeYear}.`
            );
          }
          allocatedMhgSeq = parsedMhg;
        }
        const parsedUnit = parseRiskCodeSeq(manualUnit);
        if (parsedUnit !== null) {
          if (unitUsedSeqs.includes(parsedUnit)) {
            throw new Error(
              `Nomor urut unit "${pad3(parsedUnit)}" sudah dipakai pada unit ${unitObj.name} kategori ${cat.name} tahun ${safeYear}.`
            );
          }
          allocatedUnitSeq = parsedUnit;
        }
      }

      lastComputedMhgCode = riskCodeMhg;
      lastComputedUnitCode = riskCodeUnit;
      lastComputedMhgUsed = mhgUsedSeqs;
      lastComputedUnitUsed = unitUsedSeqs;
      lastAllocatedMhgSeq = allocatedMhgSeq;
      lastAllocatedUnitSeq = allocatedUnitSeq;

      if (allocatedMhgSeq !== null) {
        const nextMhgUsed = addSeqToList(mhgUsedSeqs, allocatedMhgSeq);
        const nextMhgLast = getMaxSeqOrZero(nextMhgUsed);
        if (mhgSnap.exists()) {
          failedOp = OperationType.UPDATE;
          failedPath = `risk_counters/${mhgCounterId}`;
          tx.update(mhgCounterRef, {
            lastSeq: nextMhgLast,
            usedSeqs: nextMhgUsed,
            updatedAt: serverTimestamp(),
          });
        } else {
          failedOp = OperationType.CREATE;
          failedPath = `risk_counters/${mhgCounterId}`;
          tx.set(mhgCounterRef, {
            scope: 'mhg',
            year: safeYear,
            categoryCode: normalizedCatMhgCode,
            unitCode: 'MHG',
            lastSeq: nextMhgLast,
            usedSeqs: nextMhgUsed,
            updatedAt: serverTimestamp(),
          });
        }
      }

      if (allocatedUnitSeq !== null) {
        const nextUnitUsed = addSeqToList(unitUsedSeqs, allocatedUnitSeq);
        const nextUnitLast = getMaxSeqOrZero(nextUnitUsed);
        if (unitSnap.exists()) {
          failedOp = OperationType.UPDATE;
          failedPath = `risk_counters/${unitCounterId}`;
          tx.update(unitCounterRef, {
            lastSeq: nextUnitLast,
            usedSeqs: nextUnitUsed,
            updatedAt: serverTimestamp(),
          });
        } else {
          failedOp = OperationType.CREATE;
          failedPath = `risk_counters/${unitCounterId}`;
          tx.set(unitCounterRef, {
            scope: 'unit',
            year: safeYear,
            categoryCode: normalizedCatUnitCode,
            unitCode: normalizedUnitCode,
            lastSeq: nextUnitLast,
            usedSeqs: nextUnitUsed,
            updatedAt: serverTimestamp(),
          });
        }
      }

      failedOp = OperationType.CREATE;
      failedPath = `risks/${riskId}`;
      tx.set(riskRef, buildRiskDocPayload(riskCodeMhg, riskCodeUnit));

      return { riskCodeMhg, riskCodeUnit, id: riskId };
    });

    return result;
  } catch (error) {
    const errCode =
      typeof error === 'object' && error !== null && 'code' in error
        ? String((error as { code?: unknown }).code ?? '')
        : '';
    const rawMsg = error instanceof Error ? error.message : String(error);
    const isPermDenied =
      errCode.includes('permission-denied') ||
      rawMsg.includes('permission-denied') ||
      rawMsg.includes('Missing or insufficient permissions');

    // If the multi-doc transaction hit a permission edge case on one of the counter docs
    // (e.g., custom unit code not yet synced on /users or legacy counter doc),
    // save the /risks/{riskId} document directly (still strictly validated by /risks Firestore rules)
    // and sync counters best-effort individually.
    if (isPermDenied && lastComputedMhgCode && lastComputedUnitCode) {
      const fallbackPayload = buildRiskDocPayload(lastComputedMhgCode, lastComputedUnitCode);
      let savedFallback = false;
      let lastRiskCreateError: unknown = null;

      try {
        await setDoc(riskRef, fallbackPayload);
        savedFallback = true;
      } catch (riskCreateError) {
        lastRiskCreateError = riskCreateError;
        // Compatibility fallback for New Risk - Semester 2:
        // If rules reject nullable top-level severity/likelihood on S2 creation, retry once with
        // valid 1..5 integers while preserving originSemester='S2' & activeSemesters='S2_ONLY'.
        // mapRiskDoc always exposes S2-origin risks as severity=null / likelihood=null (N/A).
        if (originSemester === 'S2') {
          try {
            const compatS2Payload = {
              ...fallbackPayload,
              severity: clampScore(semester2Payload.severity ?? 1),
              likelihood: clampScore(semester2Payload.likelihood ?? 1),
            };
            await setDoc(riskRef, compatS2Payload);
            savedFallback = true;
          } catch (compatError) {
            lastRiskCreateError = compatError;
          }
        }
      }

      if (!savedFallback) {
        let rawUserDiag: Record<string, unknown> = {};
        try {
          const uSnap = await getDoc(doc(db, 'users', effectiveActorUid));
          if (uSnap.exists()) {
            const ud = uSnap.data() as Record<string, unknown>;
            const rIds = Array.isArray(ud.allowedUnitIds) ? ud.allowedUnitIds.map(String) : [];
            const rNames = Array.isArray(ud.allowedUnitNames) ? ud.allowedUnitNames.map(String) : [];
            const rCodes = Array.isArray(ud.allowedUnitCodes) ? ud.allowedUnitCodes.map(String) : [];
            rawUserDiag = {
              rawRole: ud.role ?? null,
              rawActive: ud.active ?? null,
              rawUnitId: ud.unitId ?? null,
              rawUnitName: ud.unitName ?? null,
              rawUnitCode: ud.unitCode ?? null,
              rawHasTargetId: rIds.includes(fallbackPayload.ownerUnitId),
              rawHasTargetName: rNames.includes(fallbackPayload.ownerPrimary),
              rawHasTargetCode: rCodes.includes(normalizedUnitCode),
              rawIsTrial: ud.isTrial ?? null,
              rawTrialEndDate: ud.trialEndDate ?? null,
              rawHasTrialEndAt: ud.trialEndAt !== undefined && ud.trialEndAt !== null,
            };
          } else {
            rawUserDiag = { rawUserExists: false };
          }
        } catch {
          rawUserDiag = { rawUserReadErr: true };
        }

        const diag = {
          txFailedOp: failedOp,
          txFailedPath: failedPath,
          originSemester: fallbackPayload.originSemester,
          activeSemesters: fallbackPayload.activeSemesters,
          severity: fallbackPayload.severity,
          likelihood: fallbackPayload.likelihood,
          ownerPrimary: fallbackPayload.ownerPrimary,
          ownerUnitId: fallbackPayload.ownerUnitId,
          riskCodeMhg: fallbackPayload.riskCodeMhg,
          riskCodeUnit: fallbackPayload.riskCodeUnit,
          year: fallbackPayload.year,
          category: fallbackPayload.category,
          reporterLen: fallbackPayload.reporter.length,
          impactCount: fallbackPayload.impactDescription.length,
          impact0Len: fallbackPayload.impactDescription[0]?.length ?? 0,
          mitCount: fallbackPayload.mitigationPlan.length,
          mit0Len: fallbackPayload.mitigationPlan[0]?.length ?? 0,
          dueDateLen: fallbackPayload.dueDate.length,
          dueDateMonth: fallbackPayload.dueDateMonth,
          descLen: fallbackPayload.description.length,
          ownerAddLen: fallbackPayload.ownerAdditional.length,
          createdByMatchesAuth: fallbackPayload.createdByUid === auth.currentUser?.uid,
          sem1Status: fallbackPayload.semester1.status,
          sem2Status: fallbackPayload.semester2.status,
          sem2Sev: fallbackPayload.semester2.severity,
          sem2Lik: fallbackPayload.semester2.likelihood,
          ...rawUserDiag,
        };
        const baseMsg =
          lastRiskCreateError instanceof Error
            ? lastRiskCreateError.message
            : String(lastRiskCreateError);
        handleFirestoreError(
          new Error(`${baseMsg} | diag=${JSON.stringify(diag)}`),
          OperationType.CREATE,
          `risks/${riskId}`
        );
      }

      if (lastAllocatedMhgSeq !== null) {
        const nextMhgUsed = addSeqToList(lastComputedMhgUsed, lastAllocatedMhgSeq);
        const nextMhgLast = getMaxSeqOrZero(nextMhgUsed);
        try {
          if (lastMhgExisted) {
            await updateDoc(mhgCounterRef, {
              lastSeq: nextMhgLast,
              usedSeqs: nextMhgUsed,
              updatedAt: serverTimestamp(),
            });
          } else {
            await setDoc(mhgCounterRef, {
              scope: 'mhg',
              year: safeYear,
              categoryCode: normalizedCatMhgCode,
              unitCode: 'MHG',
              lastSeq: nextMhgLast,
              usedSeqs: nextMhgUsed,
              updatedAt: serverTimestamp(),
            });
          }
        } catch (mhgErr) {
          console.warn(`Non-blocking MHG counter sync warning (${mhgCounterId}):`, mhgErr);
        }
      }

      if (lastAllocatedUnitSeq !== null) {
        const nextUnitUsed = addSeqToList(lastComputedUnitUsed, lastAllocatedUnitSeq);
        const nextUnitLast = getMaxSeqOrZero(nextUnitUsed);
        try {
          if (lastUnitExisted) {
            await updateDoc(unitCounterRef, {
              lastSeq: nextUnitLast,
              usedSeqs: nextUnitUsed,
              updatedAt: serverTimestamp(),
            });
          } else {
            await setDoc(unitCounterRef, {
              scope: 'unit',
              year: safeYear,
              categoryCode: normalizedCatUnitCode,
              unitCode: normalizedUnitCode,
              lastSeq: nextUnitLast,
              usedSeqs: nextUnitUsed,
              updatedAt: serverTimestamp(),
            });
          }
        } catch (unitErr) {
          console.warn(`Non-blocking unit counter sync warning (${unitCounterId}):`, unitErr);
        }
      }

      return {
        riskCodeMhg: lastComputedMhgCode,
        riskCodeUnit: lastComputedUnitCode,
        id: riskId,
      };
    }

    handleFirestoreError(error, failedOp, failedPath);
  }
}

export async function updateRiskDetails(
  riskId: string,
  input: Pick<
    SaveRiskInput,
    | 'description'
    | 'impactDescription'
    | 'reporter'
    | 'ownerAdditional'
    | 'severity'
    | 'likelihood'
    | 'mitigationPlan'
    | 'dueDate'
    | 'dueDateMonth'
    | 'isPriority'
    | 'activeSemesters'
  >
): Promise<void> {
  const cleanImpacts = input.impactDescription
    .map((s) => s.replace(/\s+$/g, '').slice(0, 1000))
    .filter((s) => s.trim().length > 0)
    .slice(0, 25);
  const cleanMitigations = input.mitigationPlan
    .map((s) => s.replace(/\s+$/g, '').slice(0, 1000))
    .filter((s) => s.trim().length > 0)
    .slice(0, 30);

  const trimmedDueDate = input.dueDate.trim();
  if (trimmedDueDate && !isValidCalendarIsoDate(trimmedDueDate)) {
    throw new Error('Format atau tanggal Due Date tidak valid sesuai kalender.');
  }

  const patch: Record<string, unknown> = {
    description: input.description.replace(/\s+$/g, '').slice(0, 2500),
    impactDescription: cleanImpacts,
    reporter: input.reporter.trim().slice(0, 120),
    ownerAdditional: input.ownerAdditional.trim().slice(0, 500),
    severity: input.severity === null ? null : clampScore(input.severity),
    likelihood: input.likelihood === null ? null : clampScore(input.likelihood),
    mitigationPlan: cleanMitigations,
    dueDate: input.dueDate.trim().slice(0, 20),
    dueDateMonth: (
      normalizeDueMonthName(input.dueDateMonth) ||
      monthFromIsoDate(input.dueDate) ||
      'Juni'
    ).slice(0, 20),
    isPriority: Boolean(input.isPriority),
    updatedAt: serverTimestamp(),
  };

  if (
    input.activeSemesters === 'BOTH' ||
    input.activeSemesters === 'S1_ONLY' ||
    input.activeSemesters === 'S2_ONLY'
  ) {
    patch.activeSemesters = input.activeSemesters;
  }

  try {
    await updateDoc(doc(db, 'risks', riskId), patch);
  } catch (error) {
    const rawMsg = error instanceof Error ? error.message : String(error);
    if (
      (input.severity === null || input.likelihood === null) &&
      (rawMsg.includes('permission-denied') || rawMsg.includes('Missing or insufficient permissions'))
    ) {
      const compatPatch = { ...patch };
      if (input.severity === null) delete compatPatch.severity;
      if (input.likelihood === null) delete compatPatch.likelihood;
      try {
        await updateDoc(doc(db, 'risks', riskId), compatPatch);
        return;
      } catch (retryError) {
        handleFirestoreError(retryError, OperationType.UPDATE, `risks/${riskId}`);
      }
    }
    handleFirestoreError(error, OperationType.UPDATE, `risks/${riskId}`);
  }
}

export async function toggleRiskPriority(riskId: string, nextPriority: boolean): Promise<void> {
  try {
    await updateDoc(doc(db, 'risks', riskId), {
      isPriority: nextPriority,
      updatedAt: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, `risks/${riskId}`);
  }
}

export async function updateRiskActiveSemesters(
  riskId: string,
  activeSemesters: RiskActiveSemesters
): Promise<void> {
  try {
    await updateDoc(doc(db, 'risks', riskId), {
      activeSemesters,
      updatedAt: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, `risks/${riskId}`);
  }
}

export async function updateRiskSemesterEvaluation(
  riskId: string,
  semester: 'semester1' | 'semester2',
  nextEval: SemesterEvaluation
): Promise<void> {
  try {
    await updateDoc(doc(db, 'risks', riskId), {
      [semester]: sanitizeSemesterEval(nextEval),
      updatedAt: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, `risks/${riskId}`);
  }
}

/**
 * Deletes a Risk Register document atomically inside a Firestore Transaction
 * and releases both its global MHG sequence and per-unit sequence number
 * so deleted codes can be immediately reused by future Risk Registers.
 */
export async function deleteRiskRecord(
  riskId: string,
  units: HospitalUnit[] = DEFAULT_HOSPITAL_UNITS
): Promise<void> {
  const riskRef = doc(db, 'risks', riskId);
  let failedOp: OperationType = OperationType.DELETE;
  let failedPath = `risks/${riskId}`;

  try {
    await runTransaction(db, async (tx) => {
      failedOp = OperationType.GET;
      failedPath = `risks/${riskId}`;
      const riskSnap = await tx.get(riskRef);
      if (!riskSnap.exists()) {
        return;
      }

      const data = riskSnap.data();
      const year = Number(data.year);
      const mhgCode = String(data.riskCodeMhg ?? '');
      const unitRiskCode = String(data.riskCodeUnit ?? '');
      const categoryName = String(data.category ?? 'Operational') as RiskCategoryName;
      const ownerPrimary = String(data.ownerPrimary ?? '');
      const ownerUnitId = typeof data.ownerUnitId === 'string' ? data.ownerUnitId : '';

      const mhgSeq = parseRiskCodeSeq(mhgCode);
      const unitSeq = parseRiskCodeSeq(unitRiskCode);

      const unitObj =
        units.find((u) => (ownerUnitId && u.id === ownerUnitId) || isSameUnitName(u.name, ownerPrimary)) ??
        getUnitByName(ownerPrimary, units);
      const normalizedUnitCode = unitObj?.code?.trim().toUpperCase() ?? '';
      const catDef = getCategoryDef(categoryName);
      const catMhgCode = catDef.mhgCode.trim().toUpperCase();
      const catUnitCode = catDef.unitCode.trim().toUpperCase();

      const validYear = Number.isInteger(year) && year >= 2026 && year <= 2100;
      const mhgCounterId = validYear ? getMhgCounterId(year, catMhgCode) : '';
      const unitCounterId =
        validYear && normalizedUnitCode
          ? getUnitCounterId(year, normalizedUnitCode, catUnitCode)
          : '';

      const mhgCounterRef = mhgCounterId && mhgSeq !== null ? doc(db, 'risk_counters', mhgCounterId) : null;
      const unitCounterRef = unitCounterId && unitSeq !== null ? doc(db, 'risk_counters', unitCounterId) : null;

      // ALL reads before ANY writes in Firestore transaction
      let mhgSnap = null;
      if (mhgCounterRef) {
        failedOp = OperationType.GET;
        failedPath = `risk_counters/${mhgCounterId}`;
        mhgSnap = await tx.get(mhgCounterRef);
      }
      let unitSnap = null;
      if (unitCounterRef) {
        failedOp = OperationType.GET;
        failedPath = `risk_counters/${unitCounterId}`;
        unitSnap = await tx.get(unitCounterRef);
      }

      failedOp = OperationType.DELETE;
      failedPath = `risks/${riskId}`;
      tx.delete(riskRef);

      if (mhgCounterRef && mhgSnap && mhgSnap.exists() && mhgSeq !== null && Array.isArray(mhgSnap.data().usedSeqs)) {
        const currentMhg = normalizeUsedSeqs(mhgSnap.data().usedSeqs);
        const nextMhg = removeOneSeqFromList(currentMhg, mhgSeq);
        if (nextMhg.length !== currentMhg.length) {
          failedOp = OperationType.UPDATE;
          failedPath = `risk_counters/${mhgCounterId}`;
          tx.update(mhgCounterRef, {
            lastSeq: getMaxSeqOrZero(nextMhg),
            usedSeqs: nextMhg,
            updatedAt: serverTimestamp(),
          });
        }
      }

      if (unitCounterRef && unitSnap && unitSnap.exists() && unitSeq !== null && Array.isArray(unitSnap.data().usedSeqs)) {
        const currentUnit = normalizeUsedSeqs(unitSnap.data().usedSeqs);
        const nextUnit = removeOneSeqFromList(currentUnit, unitSeq);
        if (nextUnit.length !== currentUnit.length) {
          failedOp = OperationType.UPDATE;
          failedPath = `risk_counters/${unitCounterId}`;
          tx.update(unitCounterRef, {
            lastSeq: getMaxSeqOrZero(nextUnit),
            usedSeqs: nextUnit,
            updatedAt: serverTimestamp(),
          });
        }
      }
    });
  } catch (error) {
    const rawMsg = error instanceof Error ? error.message : String(error);
    const isPermDenied =
      rawMsg.includes('permission-denied') || rawMsg.includes('Missing or insufficient permissions');
    if (isPermDenied) {
      try {
        await deleteDoc(riskRef);
        return;
      } catch (deleteErr) {
        handleFirestoreError(deleteErr, OperationType.DELETE, `risks/${riskId}`);
      }
    }
    handleFirestoreError(error, failedOp, failedPath);
  }
}

// ============================================================================
// Database Sync & Admin Settings (/sync_config/default — Admin QR Only)
// ============================================================================
const GAS_URL_REGEX = /^https:\/\/script\.google\.com\/macros\/s\/[a-zA-Z0-9_\-/]+$/;

export function isValidGasWebAppUrl(url: string): boolean {
  const clean = url.trim();
  return clean === '' || GAS_URL_REGEX.test(clean);
}

export function subscribeSyncConfig(
  onData: (config: DatabaseSyncConfig) => void,
  onError?: (err: unknown) => void
): () => void {
  const path = 'sync_config/default';
  return onSnapshot(
    doc(db, 'sync_config', 'default'),
    (snap) => {
      if (!snap.exists()) {
        onData({ ...DEFAULT_SYNC_CONFIG });
        return;
      }
      const d = snap.data() as Record<string, unknown>;
      onData({
        gasWebAppUrl: String(d.gasWebAppUrl ?? ''),
        syncSecret: String(d.syncSecret ?? ''),
        spreadsheetId: String(d.spreadsheetId ?? ''),
        driveFolderId: String(d.driveFolderId ?? ''),
        syncEnabled: Boolean(d.syncEnabled),
        dueWarningDays:
          typeof d.dueWarningDays === 'number' && d.dueWarningDays >= 1 && d.dueWarningDays <= 365
            ? Math.round(d.dueWarningDays)
            : 90,
        lastSyncedAt: String(d.lastSyncedAt ?? ''),
        lastSyncStatus: String(d.lastSyncStatus ?? 'Belum Sinkron'),
        syncHistoryCount:
          typeof d.syncHistoryCount === 'number' && d.syncHistoryCount >= 0
            ? Math.round(d.syncHistoryCount)
            : 0,
      });
    },
    (error) => {
      if (onError) onError(error);
      try {
        handleFirestoreError(error, OperationType.GET, path);
      } catch {
        // Logged
      }
    }
  );
}

export async function saveSyncConfig(
  adminUid: string,
  config: DatabaseSyncConfig
): Promise<void> {
  const cleanUrl = config.gasWebAppUrl.trim().slice(0, 500);
  if (!isValidGasWebAppUrl(cleanUrl)) {
    throw new Error(
      'URL Web App harus menggunakan domain resmi Google Apps Script (https://script.google.com/macros/s/...).'
    );
  }
  const cleanDays = Math.min(365, Math.max(1, Math.round(Number(config.dueWarningDays) || 90)));
  const cleanSecret = String(config.syncSecret ?? '').trim().slice(0, 128);

  try {
    await setDoc(doc(db, 'sync_config', 'default'), {
      gasWebAppUrl: cleanUrl,
      // Omit an empty secret so saving still works before the updated
      // Firestore Rules (which allow syncSecret) are deployed.
      ...(cleanSecret ? { syncSecret: cleanSecret } : {}),
      spreadsheetId: config.spreadsheetId.trim().slice(0, 160),
      driveFolderId: config.driveFolderId.trim().slice(0, 160),
      syncEnabled: Boolean(config.syncEnabled),
      dueWarningDays: cleanDays,
      lastSyncedAt: String(config.lastSyncedAt ?? '').slice(0, 64),
      lastSyncStatus: String(config.lastSyncStatus ?? 'Belum Sinkron').slice(0, 80),
      syncHistoryCount: Math.max(0, Math.round(Number(config.syncHistoryCount) || 0)),
      updatedByUid: adminUid,
      updatedAt: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, 'sync_config/default');
  }
}

// ============================================================================
// Risk Audit Trail (/risk_audit_logs/{logId} — Immutable, RBAC Scoped)
// ============================================================================
export interface RecordRiskAuditInput {
  riskId: string;
  year: RiskYear;
  riskCodeMhg: string;
  riskCodeUnit: string;
  category: RiskCategoryName;
  ownerPrimary: string;
  action: RiskAuditAction;
  semester?: 'S1' | 'S2' | 'ALL';
  summary: string;
  beforeGrading?: string;
  afterGrading?: string;
  beforeStatus?: string;
  afterStatus?: string;
}

export async function recordRiskAuditLog(
  actor: AuthUser,
  entry: RecordRiskAuditInput
): Promise<void> {
  const logId = sanitizeId(`audit_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`);
  try {
    const payload: Record<string, unknown> = {
      id: logId,
      riskId: String(entry.riskId || 'unknown').slice(0, 128),
      year:
        Number.isInteger(entry.year) && entry.year >= 2026 && entry.year <= MAX_RISK_YEAR
          ? entry.year
          : MIN_RISK_YEAR,
      riskCodeMhg: String(entry.riskCodeMhg || '-').slice(0, 40),
      riskCodeUnit: String(entry.riskCodeUnit || '-').slice(0, 40),
      category: entry.category,
      ownerPrimary: String(entry.ownerPrimary || actor.unitName || 'QR').slice(0, 80),
      action: entry.action,
      summary: String(entry.summary || entry.action).slice(0, 600),
      actorUid: auth.currentUser?.uid || actor.uid,
      actorName: String(actor.name || actor.email || 'Pengguna').slice(0, 120),
      actorRole: actor.role === 'admin_qr' ? 'admin_qr' : 'unit',
      createdAt: serverTimestamp(),
    };
    if (entry.semester) payload.semester = entry.semester;
    if (entry.beforeGrading) payload.beforeGrading = entry.beforeGrading.slice(0, 30);
    if (entry.afterGrading) payload.afterGrading = entry.afterGrading.slice(0, 30);
    if (entry.beforeStatus) payload.beforeStatus = entry.beforeStatus.slice(0, 30);
    if (entry.afterStatus) payload.afterStatus = entry.afterStatus.slice(0, 30);

    await setDoc(doc(db, 'risk_audit_logs', logId), payload);
  } catch {
    // Audit logging is best-effort and must never interrupt core Risk Register writes
  }
}

export function subscribeRiskAuditLogs(
  user: AuthUser,
  onData: (logs: RiskAuditLogRecord[]) => void,
  onError?: (err: unknown) => void
): () => void {
  const colRef = collection(db, 'risk_audit_logs');
  const mapSnap = (snap: { docs: Array<{ id: string; data: () => Record<string, unknown> }> }) => {
    const items: RiskAuditLogRecord[] = snap.docs.map((d) => {
      const data = d.data();
      return {
        id: d.id,
        riskId: String(data.riskId ?? ''),
        year: Number(data.year) || MIN_RISK_YEAR,
        riskCodeMhg: String(data.riskCodeMhg ?? ''),
        riskCodeUnit: String(data.riskCodeUnit ?? ''),
        category: String(data.category ?? 'Operational') as RiskCategoryName,
        ownerPrimary: String(data.ownerPrimary ?? ''),
        action: String(data.action ?? 'update') as RiskAuditAction,
        semester:
          data.semester === 'S1' || data.semester === 'S2' || data.semester === 'ALL'
            ? data.semester
            : undefined,
        summary: String(data.summary ?? ''),
        beforeGrading: typeof data.beforeGrading === 'string' ? data.beforeGrading : undefined,
        afterGrading: typeof data.afterGrading === 'string' ? data.afterGrading : undefined,
        beforeStatus: typeof data.beforeStatus === 'string' ? data.beforeStatus : undefined,
        afterStatus: typeof data.afterStatus === 'string' ? data.afterStatus : undefined,
        actorUid: String(data.actorUid ?? ''),
        actorName: String(data.actorName ?? ''),
        actorRole: data.actorRole === 'admin_qr' ? 'admin_qr' : 'unit',
        createdAt: toIsoString(data.createdAt),
      };
    });
    items.sort((a, b) => b.createdAt.localeCompare(a.createdAt));
    onData(items);
  };

  if (user.role === 'admin_qr') {
    const q = query(colRef, orderBy('createdAt', 'desc'), limit(200));
    return onSnapshot(q, mapSnap, (err) => {
      if (onError) onError(err);
    });
  }

  const assignedNames = Array.from(
    new Set([...(user.allowedUnitNames ?? []), ...(user.unitName ? [user.unitName] : [])])
  );
  const variants = expandUnitNameVariants(assignedNames).slice(0, 30);
  if (variants.length === 0) {
    onData([]);
    return () => {};
  }
  const q =
    variants.length > 1
      ? query(colRef, where('ownerPrimary', 'in', variants), limit(150))
      : query(colRef, where('ownerPrimary', '==', variants[0]), limit(150));

  return onSnapshot(q, mapSnap, (err) => {
    if (onError) onError(err);
  });
}

// ============================================================================
// Deletion Tombstones (/risk_tombstones/{riskId}) & Two-Way Sheets Upsert
// ============================================================================
export async function recordRiskTombstone(
  actor: AuthUser,
  risk: Pick<RiskItem, 'id' | 'year' | 'riskCodeMhg' | 'riskCodeUnit' | 'ownerPrimary' | 'ownerUnitId'>,
  txId: string
): Promise<void> {
  const safeId = sanitizeId(risk.id);
  if (!safeId) return;
  const safeTxId = sanitizeId(txId || `tx_del_${Date.now()}`);
  const safeYear =
    Number.isInteger(risk.year) && risk.year >= 2026 && risk.year <= MAX_RISK_YEAR
      ? risk.year
      : MIN_RISK_YEAR;
  const payload = {
    riskId: safeId,
    year: safeYear,
    riskCodeMhg: String(risk.riskCodeMhg || '-').trim().slice(0, 40) || '-',
    riskCodeUnit: String(risk.riskCodeUnit || '-').trim().slice(0, 40) || '-',
    ownerPrimary: String(risk.ownerPrimary || actor.unitName || 'QR').trim().slice(0, 80) || 'QR',
    ownerUnitId: String(risk.ownerUnitId || '').trim().slice(0, 64),
    txId: safeTxId,
    deletedByUid: auth.currentUser?.uid || actor.uid,
    deletedByName: String(actor.name || actor.email || 'Pengguna').trim().slice(0, 120) || 'Pengguna',
    deletedAt: serverTimestamp(),
  };

  try {
    await setDoc(doc(db, 'risk_tombstones', safeId), payload);
  } catch {
    // Tombstone write is best-effort alongside local tombstone cache and must never break delete
  }
}

export async function fetchRiskTombstones(user: AuthUser): Promise<RiskTombstoneRecord[]> {
  try {
    const colRef = collection(db, 'risk_tombstones');
    const q =
      user.role === 'admin_qr'
        ? query(colRef, limit(2000))
        : (() => {
            const assignedNames = Array.from(
              new Set([...(user.allowedUnitNames ?? []), ...(user.unitName ? [user.unitName] : [])])
            );
            const variants = expandUnitNameVariants(assignedNames).slice(0, 30);
            if (variants.length === 0) return null;
            return variants.length > 1
              ? query(colRef, where('ownerPrimary', 'in', variants), limit(500))
              : query(colRef, where('ownerPrimary', '==', variants[0]), limit(500));
          })();

    if (!q) return [];
    const snap = await getDocs(q);
    return snap.docs.map((d) => {
      const data = d.data();
      return {
        riskId: String(data.riskId ?? d.id),
        year: Number(data.year) || MIN_RISK_YEAR,
        riskCodeMhg: String(data.riskCodeMhg ?? ''),
        riskCodeUnit: String(data.riskCodeUnit ?? ''),
        ownerPrimary: String(data.ownerPrimary ?? ''),
        ownerUnitId: String(data.ownerUnitId ?? ''),
        txId: String(data.txId ?? ''),
        deletedByUid: String(data.deletedByUid ?? ''),
        deletedByName: String(data.deletedByName ?? ''),
        deletedAt: toIsoString(data.deletedAt),
      };
    });
  } catch {
    return [];
  }
}

export async function upsertRiskFromGoogleSheets(
  actor: AuthUser,
  candidate: RiskItem,
  existingRisk: RiskItem | null,
  units: HospitalUnit[] = DEFAULT_HOSPITAL_UNITS
): Promise<'created' | 'updated' | 'skipped'> {
  if (actor.role !== 'admin_qr') {
    throw new Error('Hanya Admin QR yang dapat menjalankan rekonsiliasi penuh dari Google Sheets.');
  }

  const safeId = sanitizeId(candidate.id);
  if (!safeId) return 'skipped';

  const safeYear =
    Number.isInteger(candidate.year) && candidate.year >= 2026 && candidate.year <= MAX_RISK_YEAR
      ? candidate.year
      : MIN_RISK_YEAR;

  const canonicalOwner = getCanonicalUnitName(candidate.ownerPrimary || 'IT') || 'IT';
  const unitObj =
    units.find((u) => isSameUnitName(u.name, canonicalOwner)) ??
    getUnitByName(canonicalOwner, units) ??
    units[0] ??
    DEFAULT_HOSPITAL_UNITS[0];

  const validCategories = new Set(RISK_CATEGORIES.map((c) => c.name));
  const safeCategory: RiskCategoryName = validCategories.has(candidate.category)
    ? candidate.category
    : 'Operational';

  const cleanDesc = String(candidate.description ?? '').trim().slice(0, 2500);
  if (cleanDesc.length < 3) return 'skipped';

  const cleanImpacts = (candidate.impactDescription ?? [])
    .map((s) => String(s ?? '').trim().slice(0, 1000))
    .filter((s) => s.length > 0)
    .slice(0, 25);
  if (cleanImpacts.length === 0) cleanImpacts.push('Dampak risiko tercatat dari Google Sheets.');

  const cleanMitigations = (candidate.mitigationPlan ?? [])
    .map((s) => String(s ?? '').trim().slice(0, 1000))
    .filter((s) => s.length > 0)
    .slice(0, 30);
  if (cleanMitigations.length === 0) {
    cleanMitigations.push('Monitoring dan tindak lanjut mitigasi oleh unit terkait.');
  }

  const originSemester: RiskOriginSemester = candidate.originSemester === 'S2' ? 'S2' : 'S1';
  const activeSemesters: RiskActiveSemesters =
    originSemester === 'S2'
      ? 'S2_ONLY'
      : candidate.activeSemesters === 'S1_ONLY'
      ? 'S1_ONLY'
      : 'BOTH';

  const rawDueDate = String(candidate.dueDate ?? '').trim().slice(0, 20);
  const safeDueDate =
    rawDueDate.length >= 4
      ? rawDueDate
      : originSemester === 'S2'
      ? `${safeYear}-12-15`
      : `${safeYear}-06-30`;
  const safeDueMonth = (
    normalizeDueMonthName(candidate.dueDateMonth) ||
    monthFromIsoDate(safeDueDate) ||
    'Juni'
  ).slice(0, 20);

  const safeOwnerAdditional = (
    String(candidate.ownerAdditional ?? '').trim() || 'Tidak Berlaku'
  ).slice(0, 500);
  const safeReporter = (
    String(candidate.reporter ?? '').trim().length >= 2
      ? String(candidate.reporter ?? '').trim()
      : unitObj.name
  ).slice(0, 120);

  const safeSem1 = sanitizeSemesterEval(
    originSemester === 'S2'
      ? { severity: null, likelihood: null, status: 'Belum Dievaluasi', notes: '' }
      : candidate.semester1
  );
  const safeSem2 = sanitizeSemesterEval(candidate.semester2);

  const safeSev = originSemester === 'S2' ? null : clampScore(candidate.severity ?? 3);
  const safeLik = originSemester === 'S2' ? null : clampScore(candidate.likelihood ?? 2);

  const riskRef = doc(db, 'risks', safeId);

  if (!existingRisk) {
    const safeMhg =
      String(candidate.riskCodeMhg ?? '').trim().length >= 3
        ? String(candidate.riskCodeMhg).trim().slice(0, 40)
        : `MHG/KN.${getCategoryDef(safeCategory).mhgCode}.001`;
    const safeUnitCode =
      String(candidate.riskCodeUnit ?? '').trim().length >= 3
        ? String(candidate.riskCodeUnit).trim().slice(0, 40)
        : `${unitObj.code}.KN.${getCategoryDef(safeCategory).unitCode}.001`;

    const createPayload = {
      id: safeId,
      year: safeYear,
      riskCodeMhg: safeMhg,
      riskCodeUnit: safeUnitCode,
      category: safeCategory,
      description: cleanDesc,
      impactDescription: cleanImpacts,
      reporter: safeReporter,
      ownerPrimary: unitObj.name.slice(0, 80),
      ownerUnitId: unitObj.id.slice(0, 64),
      ownerAdditional: safeOwnerAdditional,
      severity: safeSev,
      likelihood: safeLik,
      mitigationPlan: cleanMitigations,
      dueDate: safeDueDate,
      dueDateMonth: safeDueMonth,
      isPriority: Boolean(candidate.isPriority),
      originSemester,
      activeSemesters,
      semester1: safeSem1,
      semester2: safeSem2,
      createdByUid: auth.currentUser?.uid || actor.uid,
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    };

    try {
      await setDoc(riskRef, createPayload);
      return 'created';
    } catch (error) {
      handleFirestoreError(error, OperationType.CREATE, `risks/${safeId}`);
    }
  }

  // Update existing document in-place by exact ID without altering immutable key fields
  const updatePatch: Record<string, unknown> = {
    description: cleanDesc,
    impactDescription: cleanImpacts,
    reporter: safeReporter,
    ownerPrimary: unitObj.name.slice(0, 80),
    ownerUnitId: unitObj.id.slice(0, 64),
    ownerAdditional: safeOwnerAdditional,
    severity: safeSev,
    likelihood: safeLik,
    mitigationPlan: cleanMitigations,
    dueDate: safeDueDate,
    dueDateMonth: safeDueMonth,
    isPriority: Boolean(candidate.isPriority),
    originSemester,
    activeSemesters,
    semester1: safeSem1,
    semester2: safeSem2,
    updatedAt: serverTimestamp(),
  };

  try {
    await updateDoc(riskRef, updatePatch);
    return 'updated';
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, `risks/${safeId}`);
  }
}

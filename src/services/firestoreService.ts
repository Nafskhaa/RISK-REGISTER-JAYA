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
  PreviewLogRecord,
  PreviewTarget,
  RiskActiveSemesters,
  RiskCategoryName,
  RiskItem,
  RiskOriginSemester,
  RiskYear,
  SemesterEvaluation,
  UserAccountRecord,
  UserRole,
  addDaysToIsoDate,
  expandUnitNameVariants,
  getCanonicalUnitName,
  getCategoryDef,
  getTodayWibIsoDate,
  getUnitByName,
  isSameUnitName,
  isoDateToTrialEndUtc,
  monthFromIsoDate,
  normalizeDueMonthName,
  pad3,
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
  const allowed: EvaluationStatus[] = ['Done', 'On Progress', 'Belum Dievaluasi', 'Closed'];
  const status = ev?.status && allowed.includes(ev.status) ? ev.status : 'Belum Dievaluasi';
  return {
    severity: ev?.severity !== undefined && ev?.severity !== null ? clampScore(ev.severity) : null,
    likelihood:
      ev?.likelihood !== undefined && ev?.likelihood !== null ? clampScore(ev.likelihood) : null,
    status,
    notes: String(ev?.notes ?? '').trim().slice(0, 500),
  };
}

function mapRiskDoc(id: string, data: Record<string, unknown>): RiskItem {
  const s1 = (data.semester1 as Partial<SemesterEvaluation> | undefined) ?? {};
  const s2 = (data.semester2 as Partial<SemesterEvaluation> | undefined) ?? {};
  const rawYear = Number(data.year);
  const year = Number.isInteger(rawYear) && rawYear >= 2026 && rawYear <= 2100 ? rawYear : 2026;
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
    ownerPrimary: String(data.ownerPrimary ?? ''),
    ownerUnitId: String(data.ownerUnitId ?? ''),
    ownerAdditional: String(data.ownerAdditional ?? ''),
    severity: clampScore(Number(data.severity ?? 1)),
    likelihood: clampScore(Number(data.likelihood ?? 1)),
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
    name: String(data.name ?? ''),
    order: Number(data.order ?? 999),
    isDefault: Boolean(data.isDefault),
    active: data.active !== false,
    createdAt: toIsoString(data.createdAt),
    updatedAt: toIsoString(data.updatedAt),
  };
}

function mapAccountDoc(id: string, data: Record<string, unknown>): UserAccountRecord {
  const unitId = String(data.unitId ?? '');
  const unitName = String(data.unitName ?? '');
  const allowedUnitIds = Array.isArray(data.allowedUnitIds)
    ? data.allowedUnitIds.map((v) => String(v)).filter(Boolean)
    : unitId
    ? [unitId]
    : [];
  const allowedUnitNames = Array.isArray(data.allowedUnitNames)
    ? data.allowedUnitNames.map((v) => String(v)).filter(Boolean)
    : unitName
    ? [unitName]
    : [];
  return {
    uid: String(data.uid ?? id),
    name: String(data.name ?? ''),
    username: String(data.username ?? ''),
    email: String(data.email ?? ''),
    role: data.role === 'admin_qr' ? 'admin_qr' : 'unit',
    unitId,
    unitName,
    unitCode: String(data.unitCode ?? ''),
    active: data.active !== false,
    jobRole: typeof data.jobRole === 'string' ? data.jobRole : '',
    jobLevel: typeof data.jobLevel === 'string' ? data.jobLevel : '',
    fullJobTitle: typeof data.fullJobTitle === 'string' ? data.fullJobTitle : '',
    allowedUnitIds,
    allowedUnitNames,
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
  if (newPassword.length < 6) {
    throw new Error('Kata sandi baru minimal 6 karakter.');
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
      const primaryUnitName = String(data.unitName ?? '');
      const allowedUnitIds = Array.isArray(data.allowedUnitIds)
        ? data.allowedUnitIds.map((v) => String(v)).filter(Boolean)
        : primaryUnitId
        ? [primaryUnitId]
        : [];
      const allowedUnitNames = Array.isArray(data.allowedUnitNames)
        ? data.allowedUnitNames.map((v) => String(v)).filter(Boolean)
        : primaryUnitName
        ? [primaryUnitName]
        : [];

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
        unitId: '',
        unitName: '',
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
        unitId: '',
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
        unitId: '',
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
 * Ensures all 32 existing MHKN units exist in /units without modifying,
 * renaming, or deleting any existing unit. Guarded by system_meta/init.
 */
export async function ensureDefaultUnitsInitialized(adminUid: string): Promise<void> {
  const metaRef = doc(db, 'system_meta', 'init');
  try {
    const metaSnap = await getDoc(metaRef);
    if (metaSnap.exists() && metaSnap.data().unitsInitialized === true) {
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
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, 'units');
  }
}

/**
 * Explicit Admin QR one-time action to load initial 2026 & 2027 Risk Register data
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

    // Track max counters across all seeded items
    const counterMax = new Map<
      string,
      { scope: 'mhg' | 'unit'; year: RiskYear; categoryCode: string; unitCode: string; seq: number }
    >();

    for (const item of INITIAL_RISK_DATA) {
      const cat = getCategoryDef(item.category);
      const unitObj = getUnitByName(item.ownerPrimary, units) ?? DEFAULT_HOSPITAL_UNITS[0];

      // Parse seq numbers from seeded codes
      const mhgSeq = Number.parseInt(item.riskCodeMhg.split('.').pop() ?? '0', 10) || 0;
      const unitSeq = Number.parseInt(item.riskCodeUnit.split('.').pop() ?? '0', 10) || 0;

      const mhgCounterId = `mhg_${item.year}_${cat.mhgCode}`;
      const prevMhg = counterMax.get(mhgCounterId);
      if (!prevMhg || mhgSeq > prevMhg.seq) {
        counterMax.set(mhgCounterId, {
          scope: 'mhg',
          year: item.year,
          categoryCode: cat.mhgCode,
          unitCode: 'MHG',
          seq: mhgSeq,
        });
      }

      const unitCounterId = `unit_${item.year}_${unitObj.code}_${cat.unitCode}`;
      const prevUnit = counterMax.get(unitCounterId);
      if (!prevUnit || unitSeq > prevUnit.seq) {
        counterMax.set(unitCounterId, {
          scope: 'unit',
          year: item.year,
          categoryCode: cat.unitCode,
          unitCode: unitObj.code,
          seq: unitSeq,
        });
      }

      if (!existingIds.has(item.id)) {
        inserted++;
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
          severity: clampScore(item.severity),
          likelihood: clampScore(item.likelihood),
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

    // Write/update atomic counters so auto-numbering continues after seeded items
    for (const [counterId, meta] of counterMax.entries()) {
      const existingCounter = await getDoc(doc(db, 'risk_counters', counterId));
      const currentSeq = existingCounter.exists() ? Number(existingCounter.data().lastSeq ?? 0) : 0;
      const nextSeq = Math.max(currentSeq, meta.seq);
      batch.set(doc(db, 'risk_counters', counterId), {
        scope: meta.scope,
        year: meta.year,
        categoryCode: meta.categoryCode,
        unitCode: meta.unitCode,
        lastSeq: nextSeq,
        updatedAt: serverTimestamp(),
      });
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
  if (password.length < 6) {
    throw new Error('Password minimal 6 karakter.');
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
    const unitId = input.unit ? input.unit.id : '';
    const unitName = input.unit ? input.unit.name : '';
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

  // Keep unit metadata even when elevated to admin_qr so demoting later restores their units cleanly.
  const nextUnitId = updates.unit ? updates.unit.id : nextRole === 'admin_qr' ? existing.unitId : '';
  const nextUnitName = updates.unit ? updates.unit.name : nextRole === 'admin_qr' ? existing.unitName : '';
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
  if (passwordMode === 'pattern' && passwordPrefix.length < 4) {
    throw new Error('Prefiks pola password minimal 4 karakter (total password minimal 6 karakter).');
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
      if (mapped.length < 6) {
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
          message: `Password kustom untuk ${username} belum diisi atau kurang dari 6 karakter.`,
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
      adminUid: adminUser.uid,
      adminEmail: (adminUser.email || 'admin@mhkn').slice(0, 150),
      targetUid: (target.uid || '').slice(0, 128),
      targetName: (target.name || target.unitName).slice(0, 100),
      unitId: (target.unitId || 'unit').slice(0, 64),
      unitName: (target.unitName || 'UNIT').slice(0, 80),
      action,
      createdAt: serverTimestamp(),
    });
  } catch (error) {
    // Non-blocking audit write log (still logs via handleFirestoreError in console)
    try {
      handleFirestoreError(error, OperationType.CREATE, `preview_logs/${logId}`);
    } catch {
      // Do not break user flow if audit write fails transiently
    }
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
 * Preview next atomic MHG and Unit Risk Codes directly from Firestore risk_counters.
 */
export async function previewAtomicRiskCodes(
  year: RiskYear,
  unitName: string,
  category: RiskCategoryName,
  units: HospitalUnit[]
): Promise<{ riskCodeMhg: string; riskCodeUnit: string }> {
  const cat = getCategoryDef(category);
  const unit = getUnitByName(unitName, units) ?? DEFAULT_HOSPITAL_UNITS[0];

  const mhgCounterId = `mhg_${year}_${cat.mhgCode}`;
  const unitCounterId = `unit_${year}_${unit.code}_${cat.unitCode}`;

  try {
    const [mhgSnap, unitSnap] = await Promise.all([
      getDoc(doc(db, 'risk_counters', mhgCounterId)),
      getDoc(doc(db, 'risk_counters', unitCounterId)),
    ]);

    const nextMhgSeq = (mhgSnap.exists() ? Number(mhgSnap.data().lastSeq ?? 0) : 0) + 1;
    const nextUnitSeq = (unitSnap.exists() ? Number(unitSnap.data().lastSeq ?? 0) : 0) + 1;

    return {
      riskCodeMhg: `MHG/KN.${cat.mhgCode}.${pad3(nextMhgSeq)}`,
      riskCodeUnit: `${unit.code}.KN.${cat.unitCode}.${pad3(nextUnitSeq)}`,
    };
  } catch (error) {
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
  severity: number;
  likelihood: number;
  mitigationPlan: string[];
  dueDate: string;
  dueDateMonth: string;
  isPriority: boolean;
  originSemester?: RiskOriginSemester;
  activeSemesters?: RiskActiveSemesters;
  customRiskCodeMhg?: string;
  customRiskCodeUnit?: string;
  initialSemester2?: SemesterEvaluation;
}

/**
 * Atomically increments MHG and Unit Risk Code counters inside a Firestore Transaction
 * and persists the new Risk Register document. Deleted risks NEVER reset counters.
 * Also supports New Risk - Semester 2 (without requiring Semester 1 evaluation)
 * and optional validated manual Risk Code / MHG Code input.
 */
export async function createRiskAtomic(
  user: AuthUser,
  input: SaveRiskInput,
  units: HospitalUnit[]
): Promise<{ riskCodeMhg: string; riskCodeUnit: string; id: string }> {
  const allowedNamesForUser =
    user.allowedUnitNames && user.allowedUnitNames.length > 0
      ? user.allowedUnitNames
      : user.unitName
      ? [user.unitName]
      : [];
  const effectiveOwnerName =
    user.role === 'unit'
      ? allowedNamesForUser.some((n) => isSameUnitName(n, input.ownerPrimary))
        ? input.ownerPrimary
        : user.unitName ?? input.ownerPrimary
      : input.ownerPrimary;
  const unitObj = getUnitByName(effectiveOwnerName, units);
  if (!unitObj) {
    throw new Error(`Unit kerja "${effectiveOwnerName}" tidak ditemukan.`);
  }

  const cat = getCategoryDef(input.category);
  const mhgCounterId = `mhg_${input.year}_${cat.mhgCode}`;
  const unitCounterId = `unit_${input.year}_${unitObj.code}_${cat.unitCode}`;
  const riskId = sanitizeId(`risk_${input.year}_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`);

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
  if (!input.dueDate.trim()) throw new Error('Due Date wajib dipilih.');

  const resolvedMonth =
    normalizeDueMonthName(input.dueDateMonth) || monthFromIsoDate(input.dueDate) || 'Juni';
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

  // Prevent duplicate custom codes in the same year
  if (useCustomCodes) {
    const dupQuery = await getDocs(
      query(collection(db, 'risks'), where('year', '==', input.year), limit(500))
    );
    const dupMhg = dupQuery.docs.some(
      (d) => String(d.data().riskCodeMhg ?? '').trim().toUpperCase() === manualMhg.toUpperCase()
    );
    if (dupMhg) {
      throw new Error(`Kode MHG "${manualMhg}" sudah terdaftar pada tahun ${input.year}.`);
    }
    const dupUnit = dupQuery.docs.some(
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

  try {
    const result = await runTransaction(db, async (tx) => {
      let riskCodeMhg = manualMhg;
      let riskCodeUnit = manualUnit;

      if (!useCustomCodes) {
        const mhgSnap = await tx.get(mhgCounterRef);
        const unitSnap = await tx.get(unitCounterRef);

        const nextMhgSeq = (mhgSnap.exists() ? Number(mhgSnap.data().lastSeq ?? 0) : 0) + 1;
        const nextUnitSeq = (unitSnap.exists() ? Number(unitSnap.data().lastSeq ?? 0) : 0) + 1;

        riskCodeMhg = `MHG/KN.${cat.mhgCode}.${pad3(nextMhgSeq)}`;
        riskCodeUnit = `${unitObj.code}.KN.${cat.unitCode}.${pad3(nextUnitSeq)}`;

        if (mhgSnap.exists()) {
          tx.update(mhgCounterRef, {
            lastSeq: nextMhgSeq,
            updatedAt: serverTimestamp(),
          });
        } else {
          tx.set(mhgCounterRef, {
            scope: 'mhg',
            year: input.year,
            categoryCode: cat.mhgCode,
            unitCode: 'MHG',
            lastSeq: nextMhgSeq,
            updatedAt: serverTimestamp(),
          });
        }

        if (unitSnap.exists()) {
          tx.update(unitCounterRef, {
            lastSeq: nextUnitSeq,
            updatedAt: serverTimestamp(),
          });
        } else {
          tx.set(unitCounterRef, {
            scope: 'unit',
            year: input.year,
            categoryCode: cat.unitCode,
            unitCode: unitObj.code,
            lastSeq: nextUnitSeq,
            updatedAt: serverTimestamp(),
          });
        }
      }

      tx.set(riskRef, {
        id: riskId,
        year: input.year,
        riskCodeMhg,
        riskCodeUnit,
        category: input.category,
        description: input.description.replace(/\s+$/g, '').slice(0, 2500),
        impactDescription: cleanImpacts,
        reporter: input.reporter.trim().slice(0, 120),
        ownerPrimary: unitObj.name,
        ownerUnitId: unitObj.id,
        ownerAdditional: input.ownerAdditional.trim().slice(0, 500),
        severity: clampScore(input.severity),
        likelihood: clampScore(input.likelihood),
        mitigationPlan: cleanMitigations,
        dueDate: input.dueDate.trim().slice(0, 20),
        dueDateMonth: resolvedMonth.slice(0, 20),
        isPriority: Boolean(input.isPriority),
        originSemester,
        activeSemesters,
        semester1: semester1Payload,
        semester2: semester2Payload,
        createdByUid: user.uid,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });

      return { riskCodeMhg, riskCodeUnit, id: riskId };
    });

    return result;
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, `risks/${riskId}`);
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

  const patch: Record<string, unknown> = {
    description: input.description.replace(/\s+$/g, '').slice(0, 2500),
    impactDescription: cleanImpacts,
    reporter: input.reporter.trim().slice(0, 120),
    ownerAdditional: input.ownerAdditional.trim().slice(0, 500),
    severity: clampScore(input.severity),
    likelihood: clampScore(input.likelihood),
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

export async function deleteRiskRecord(riskId: string): Promise<void> {
  try {
    await deleteDoc(doc(db, 'risks', riskId));
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, `risks/${riskId}`);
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

  try {
    await setDoc(doc(db, 'sync_config', 'default'), {
      gasWebAppUrl: cleanUrl,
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

import { auth } from '../firebase';

export enum OperationType {
  CREATE = 'create',
  UPDATE = 'update',
  DELETE = 'delete',
  LIST = 'list',
  GET = 'get',
  WRITE = 'write',
}

export interface FirestoreErrorInfo {
  error: string;
  operationType: OperationType;
  path: string | null;
  authInfo: {
    userId?: string | null;
    email?: string | null;
    emailVerified?: boolean | null;
    isAnonymous?: boolean | null;
    tenantId?: string | null;
    providerInfo?: {
      providerId?: string | null;
      email?: string | null;
    }[];
  };
}

export function handleFirestoreError(
  error: unknown,
  operationType: OperationType,
  path: string | null
): never {
  const errInfo: FirestoreErrorInfo = {
    error: error instanceof Error ? error.message : String(error),
    authInfo: {
      userId: auth.currentUser?.uid,
      email: auth.currentUser?.email,
      emailVerified: auth.currentUser?.emailVerified,
      isAnonymous: auth.currentUser?.isAnonymous,
      tenantId: auth.currentUser?.tenantId,
      providerInfo:
        auth.currentUser?.providerData?.map((provider) => ({
          providerId: provider.providerId,
          email: provider.email,
        })) || [],
    },
    operationType,
    path,
  };
  console.error('Firestore Error: ', JSON.stringify(errInfo));
  throw new Error(JSON.stringify(errInfo));
}

export function formatFriendlyError(
  error: unknown,
  fallback = 'Terjadi kesalahan saat memproses permintaan. Silakan coba lagi.'
): string {
  if (!(error instanceof Error)) return fallback;
  const msg = error.message || '';

  // Try parsing structured FirestoreErrorInfo JSON
  if (msg.startsWith('{') && msg.includes('"operationType"')) {
    try {
      const parsed = JSON.parse(msg) as FirestoreErrorInfo;
      if (parsed.error.includes('permission-denied') || parsed.error.includes('Missing or insufficient permissions')) {
        return 'Akses ditolak oleh aturan keamanan database. Pastikan peran dan unit akun Anda sesuai.';
      }
      if (parsed.error.includes('Quota exceeded')) {
        return 'Kuota harian Firestore tercapai. Kuota akan direset otomatis keesokan hari.';
      }
      return parsed.error || fallback;
    } catch {
      return fallback;
    }
  }

  if (msg.includes('auth/invalid-credential') || msg.includes('auth/wrong-password') || msg.includes('auth/user-not-found')) {
    return 'Username/email atau kata sandi tidak sesuai. Pastikan akun sudah dibuat di Firebase Authentication.';
  }
  if (msg.includes('auth/requires-recent-login')) {
    return 'Untuk keamanan, silakan keluar dan masuk kembali sebelum mengganti kata sandi.';
  }
  if (msg.includes('auth/invalid-email')) {
    return 'Format email internal tidak valid.';
  }
  if (msg.includes('auth/email-already-in-use')) {
    return 'Email atau username tersebut sudah terdaftar pada Firebase Authentication.';
  }
  if (msg.includes('auth/weak-password')) {
    return 'Kata sandi terlalu lemah. Gunakan minimal 12 karakter.';
  }
  if (msg.includes('auth/operation-not-allowed')) {
    return 'Metode login Email/Password belum diaktifkan di Firebase Console. Aktifkan di Authentication > Sign-in method.';
  }
  if (msg.includes('auth/too-many-requests')) {
    return 'Terlalu banyak percobaan login. Silakan tunggu beberapa saat lalu coba lagi.';
  }
  if (msg.includes('auth/popup-closed-by-user')) {
    return 'Jendela login Google ditutup sebelum selesai.';
  }
  if (msg.includes('auth/network-request-failed')) {
    return 'Koneksi jaringan bermasalah. Periksa koneksi internet Anda.';
  }

  return msg || fallback;
}

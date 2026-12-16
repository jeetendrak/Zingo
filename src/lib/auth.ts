import {
  createUserWithEmailAndPassword,
  GoogleAuthProvider,
  sendEmailVerification,
  signInWithEmailAndPassword,
  signInWithPopup,
  signOut as firebaseSignOut,
  updateProfile,
  type User,
} from 'firebase/auth';
import { doc, getDoc, serverTimestamp, setDoc } from 'firebase/firestore';
import { auth, db, handleFirestoreError, OperationType } from './firebase';
import type { DeliveryPartnerProfile, MerchantProfile, UserProfile, UserRole } from '../types';

const googleProvider = new GoogleAuthProvider();
googleProvider.setCustomParameters({ prompt: 'select_account' });

export type RoleHomeRoute = '/admin' | '/store' | '/delivery' | '/customer';

export function resolveRoleHomeRoute(params: {
  isAdmin?: boolean;
  profile?: UserProfile | null;
  merchantProfile?: MerchantProfile | null;
  partnerProfile?: DeliveryPartnerProfile | null;
}): RoleHomeRoute {
  if (params.isAdmin || params.profile?.role === 'super_admin') {
    return '/admin';
  }
  if (params.merchantProfile?.approvalStatus === 'approved') {
    return '/store';
  }
  if (params.partnerProfile?.approvalStatus === 'approved') {
    return '/delivery';
  }
  return '/customer';
}

export async function signInWithGoogle(): Promise<User> {
  const result = await signInWithPopup(auth, googleProvider);
  await ensureUserProfile(result.user);
  return result.user;
}

export async function signInWithEmail(email: string, password: string): Promise<User> {
  const result = await signInWithEmailAndPassword(auth, email.trim(), password);
  if (result.user.emailVerified) {
    await ensureUserProfile(result.user);
  }
  return result.user;
}

export async function signUpWithEmail(
  email: string,
  password: string,
  displayName: string
): Promise<User> {
  const result = await createUserWithEmailAndPassword(auth, email.trim(), password);
  await updateProfile(result.user, { displayName: displayName.trim() });
  await sendEmailVerification(result.user);
  return result.user;
}

export async function resendVerificationEmail(user: User): Promise<void> {
  await sendEmailVerification(user);
}

export async function signOutUser(): Promise<void> {
  await firebaseSignOut(auth);
}

export const DESIGNATED_SUPER_ADMIN_EMAIL = 'jeetendrakulkarni1@gmail.com';

export function isDesignatedSuperAdminEmail(email?: string | null): boolean {
  return (email || '').trim().toLowerCase() === DESIGNATED_SUPER_ADMIN_EMAIL;
}

export async function ensureUserProfile(user: User): Promise<UserProfile | null> {
  if (!user.emailVerified) {
    return null;
  }
  const userPath = `users/${user.uid}`;
  try {
    const userRef = doc(db, 'users', user.uid);
    const snap = await getDoc(userRef);
    const adminRef = doc(db, 'admins', user.uid);
    let isAdminDoc = false;
    try {
      const adminSnap = await getDoc(adminRef);
      isAdminDoc = adminSnap.exists();
    } catch {
      isAdminDoc = false;
    }

    const designatedAdmin = isDesignatedSuperAdminEmail(user.email) && user.emailVerified;

    if (designatedAdmin && !isAdminDoc) {
      try {
        await setDoc(adminRef, {
          uid: user.uid,
          email: user.email || DESIGNATED_SUPER_ADMIN_EMAIL,
          role: 'super_admin',
          createdAt: serverTimestamp(),
        });
        isAdminDoc = true;
      } catch {
        // Non-designated emails are strictly rejected by Firestore rules
      }
    }

    if (snap.exists()) {
      const data = snap.data() as UserProfile;
      if ((designatedAdmin || isAdminDoc) && data.role !== 'super_admin') {
        try {
          await setDoc(
            userRef,
            {
              role: 'super_admin',
              updatedAt: serverTimestamp(),
            },
            { merge: true }
          );
          return { ...data, role: 'super_admin' };
        } catch {
          return { ...data, role: 'super_admin' };
        }
      }
      return data;
    }

    const initialRole: UserRole = designatedAdmin || isAdminDoc ? 'super_admin' : 'customer';

    const newProfile: Record<string, unknown> = {
      uid: user.uid,
      email: user.email || '',
      displayName: user.displayName || user.email?.split('@')[0] || 'ZINGO User',
      role: initialRole,
      status: 'active',
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    };
    if (user.photoURL) {
      newProfile.photoURL = user.photoURL;
    }
    await setDoc(userRef, newProfile);
    return newProfile as unknown as UserProfile;
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, userPath);
  }
}

export function formatAuthError(error: unknown): string {
  const code = (error as { code?: string })?.code || '';
  if (code === 'auth/popup-closed-by-user') {
    return 'Sign-in window was closed before completing authentication.';
  }
  if (code === 'auth/operation-not-allowed') {
    return 'Email/Password sign-in is not yet enabled in Firebase Console (zingo-app-007 -> Authentication -> Sign-in method). Please use Google Sign-In or enable Email/Password.';
  }
  if (code === 'auth/invalid-credential' || code === 'auth/wrong-password' || code === 'auth/user-not-found') {
    return 'Invalid email or password. Please verify your credentials.';
  }
  if (code === 'auth/email-already-in-use') {
    return 'An account with this email already exists. Please sign in instead.';
  }
  if (code === 'auth/weak-password') {
    return 'Password should be at least 6 characters.';
  }
  return error instanceof Error ? error.message : 'Authentication failed. Please try again.';
}

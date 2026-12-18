import {
  createUserWithEmailAndPassword,
  GoogleAuthProvider,
  sendEmailVerification,
  sendPasswordResetEmail,
  signInWithEmailAndPassword,
  signInWithPopup,
  signOut as firebaseSignOut,
  updateProfile,
  type User,
} from 'firebase/auth';
import {
  collection,
  doc,
  getDoc,
  getDocs,
  limit,
  query,
  serverTimestamp,
  setDoc,
  updateDoc,
  where,
  writeBatch,
} from 'firebase/firestore';
import { auth, db, handleFirestoreError, OperationType } from './firebase';
import type {
  AdminInvite,
  AdminPermission,
  AdminRecord,
  DeliveryPartnerProfile,
  MerchantProfile,
  Shop,
  UserProfile,
  UserRole,
} from '../types';

const googleProvider = new GoogleAuthProvider();
googleProvider.setCustomParameters({ prompt: 'select_account' });

export type RoleHomeRoute = '/admin' | '/store' | '/delivery' | '/customer';

export interface AuthorizedPortal {
  role: 'super_admin' | 'admin' | 'merchant' | 'delivery_partner' | 'customer';
  label: string;
  description: string;
  path: RoleHomeRoute;
}

export function resolveAuthorizedPortals(params: {
  isAdmin?: boolean;
  isSuperAdmin?: boolean;
  profile?: UserProfile | null;
  merchantProfile?: MerchantProfile | null;
  partnerProfile?: DeliveryPartnerProfile | null;
}): AuthorizedPortal[] {
  const portals: AuthorizedPortal[] = [];

  if (
    params.isSuperAdmin ||
    params.isAdmin ||
    params.profile?.role === 'super_admin' ||
    params.profile?.role === 'admin'
  ) {
    portals.push({
      role: params.isSuperAdmin ? 'super_admin' : 'admin',
      label: params.isSuperAdmin ? 'Super Admin Control Room' : 'Admin Corner',
      description: 'Manage users, orders, shops, partners, permissions, and security.',
      path: '/admin',
    });
  }

  if (
    params.merchantProfile?.approvalStatus === 'approved' ||
    params.profile?.role === 'merchant'
  ) {
    portals.push({
      role: 'merchant',
      label: 'Merchant Store Dashboard',
      description: 'Manage orders, catalogue, pickup PINs, and partner assignments.',
      path: '/store',
    });
  }

  if (
    params.partnerProfile?.approvalStatus === 'approved' ||
    params.profile?.role === 'delivery_partner'
  ) {
    portals.push({
      role: 'delivery_partner',
      label: 'Delivery Partner App',
      description: 'View available orders, assigned pickups, active drops, and earnings.',
      path: '/delivery',
    });
  }

  // Customers (or multi-role admins) always have customer storefront option if customer or admin
  if (
    portals.length === 0 ||
    params.isAdmin ||
    params.isSuperAdmin ||
    params.profile?.role === 'customer'
  ) {
    portals.push({
      role: 'customer',
      label: 'Customer Storefront',
      description: 'Browse Pune stores, place orders, and track live deliveries.',
      path: '/customer',
    });
  }

  return portals;
}

export function resolveRoleHomeRoute(params: {
  isAdmin?: boolean;
  profile?: UserProfile | null;
  merchantProfile?: MerchantProfile | null;
  partnerProfile?: DeliveryPartnerProfile | null;
}): RoleHomeRoute {
  if (
    params.isAdmin ||
    params.profile?.role === 'super_admin' ||
    params.profile?.role === 'admin'
  ) {
    return '/admin';
  }
  if (
    params.merchantProfile?.approvalStatus === 'approved' ||
    params.profile?.role === 'merchant'
  ) {
    return '/store';
  }
  if (
    params.partnerProfile?.approvalStatus === 'approved' ||
    params.profile?.role === 'delivery_partner'
  ) {
    return '/delivery';
  }
  return '/customer';
}

export function getRoleHomeLabel(route: RoleHomeRoute): string {
  switch (route) {
    case '/admin':
      return 'Go to Admin Dashboard';
    case '/store':
      return 'Go to Merchant Dashboard';
    case '/delivery':
      return 'Go to Delivery Dashboard';
    default:
      return 'Go to Customer Store';
  }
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

export async function sendPasswordReset(email: string): Promise<void> {
  const cleanEmail = email.trim();
  if (!cleanEmail) {
    throw new Error('Please enter a valid email address.');
  }
  await sendPasswordResetEmail(auth, cleanEmail);
}

export async function resendVerificationEmail(user: User): Promise<void> {
  await sendEmailVerification(user);
}

export async function signOutUser(): Promise<void> {
  await firebaseSignOut(auth);
}

export const DESIGNATED_SUPER_ADMIN_EMAIL = 'jeetendrakulkarni1@gmail.com';

export const ALL_ADMIN_PERMISSIONS: AdminPermission[] = [
  'user_management',
  'role_management',
  'order_monitoring',
  'merchant_management',
  'delivery_management',
  'security_control',
  'audit_logs',
];

export function isDesignatedSuperAdminEmail(email?: string | null): boolean {
  return (email || '').trim().toLowerCase() === DESIGNATED_SUPER_ADMIN_EMAIL;
}

export async function claimPrecreatedRoleRecords(user: User): Promise<{
  merchantProfile: MerchantProfile | null;
  partnerProfile: DeliveryPartnerProfile | null;
}> {
  const emailLower = (user.email || '').trim().toLowerCase();
  let merchantProfile: MerchantProfile | null = null;
  let partnerProfile: DeliveryPartnerProfile | null = null;

  // 1. Load & claim Merchants owned by UID or matching verified email with usr_adm_* placeholder
  try {
    const byOwnerSnap = await getDocs(
      query(collection(db, 'merchants'), where('ownerId', '==', user.uid), limit(10))
    );
    const ownedMerchants = byOwnerSnap.docs.map((d) => d.data() as MerchantProfile);

    let emailMerchants: MerchantProfile[] = [];
    if (emailLower) {
      const candidates = Array.from(new Set([user.email || '', emailLower].filter(Boolean)));
      for (const candidateEmail of candidates) {
        try {
          const byEmailSnap = await getDocs(
            query(collection(db, 'merchants'), where('email', '==', candidateEmail), limit(10))
          );
          emailMerchants.push(...byEmailSnap.docs.map((d) => d.data() as MerchantProfile));
        } catch {
          // Ignore case variant query issues
        }
      }
    }

    const combinedMap = new Map<string, MerchantProfile>();
    for (const m of [...ownedMerchants, ...emailMerchants]) {
      combinedMap.set(m.merchantId, m);
    }

    for (const m of combinedMap.values()) {
      if (m.ownerId.startsWith('usr_adm_') && m.email.trim().toLowerCase() === emailLower) {
        try {
          const batch = writeBatch(db);
          batch.update(doc(db, 'merchants', m.merchantId), {
            ownerId: user.uid,
            updatedAt: serverTimestamp(),
          });

          const shopSnap = await getDocs(
            query(collection(db, 'shops'), where('merchantId', '==', m.merchantId), limit(10))
          );
          for (const sDoc of shopSnap.docs) {
            const sData = sDoc.data() as Shop;
            if (sData.ownerId.startsWith('usr_adm_')) {
              batch.update(doc(db, 'shops', sData.shopId), {
                ownerId: user.uid,
                updatedAt: serverTimestamp(),
              });
            }
          }

          if (m.approvalStatus === 'approved') {
            batch.update(doc(db, 'users', user.uid), {
              role: 'merchant',
              claimedMerchantId: m.merchantId,
              updatedAt: serverTimestamp(),
            });
          }

          await batch.commit();
          m.ownerId = user.uid;
        } catch {
          // Rule check failed or already claimed
        }
      }
    }

    const allOwned = Array.from(combinedMap.values()).filter((m) => m.ownerId === user.uid);
    merchantProfile =
      allOwned.find((m) => m.approvalStatus === 'approved' && !m.isDemo) ||
      allOwned.find((m) => m.approvalStatus === 'approved') ||
      allOwned[0] ||
      null;

    // Heal existing approved merchant whose users/{uid}.role remained 'customer'
    if (merchantProfile?.approvalStatus === 'approved') {
      try {
        const userSnap = await getDoc(doc(db, 'users', user.uid));
        const uData = userSnap.data() as UserProfile | undefined;
        if (uData && uData.role === 'customer') {
          await updateDoc(doc(db, 'users', user.uid), {
            role: 'merchant',
            claimedMerchantId: merchantProfile.merchantId,
            updatedAt: serverTimestamp(),
          });
        }
      } catch {
        // Non-blocking sync
      }
    }
  } catch {
    merchantProfile = null;
  }

  // 2. Load & claim Delivery Partners owned by UID or matching verified email with usr_adm_* placeholder
  try {
    const byOwnerSnap = await getDocs(
      query(collection(db, 'deliveryPartners'), where('ownerId', '==', user.uid), limit(5))
    );
    const ownedPartners = byOwnerSnap.docs.map((d) => d.data() as DeliveryPartnerProfile);

    let emailPartners: DeliveryPartnerProfile[] = [];
    if (emailLower) {
      const candidates = Array.from(new Set([user.email || '', emailLower].filter(Boolean)));
      for (const candidateEmail of candidates) {
        try {
          const byEmailSnap = await getDocs(
            query(collection(db, 'deliveryPartners'), where('email', '==', candidateEmail), limit(5))
          );
          emailPartners.push(...byEmailSnap.docs.map((d) => d.data() as DeliveryPartnerProfile));
        } catch {
          // Ignore
        }
      }
    }

    const partnerMap = new Map<string, DeliveryPartnerProfile>();
    for (const p of [...ownedPartners, ...emailPartners]) {
      partnerMap.set(p.partnerId, p);
    }

    for (const p of partnerMap.values()) {
      if (p.ownerId.startsWith('usr_adm_') && p.email.trim().toLowerCase() === emailLower) {
        try {
          await updateDoc(doc(db, 'deliveryPartners', p.partnerId), {
            ownerId: user.uid,
            updatedAt: serverTimestamp(),
          });
          p.ownerId = user.uid;
        } catch {
          // Ignore
        }
      }
    }

    const ownedList = Array.from(partnerMap.values()).filter((p) => p.ownerId === user.uid);
    partnerProfile =
      ownedList.find((p) => p.partnerId === user.uid) ||
      ownedList.find((p) => p.approvalStatus === 'approved') ||
      ownedList[0] ||
      null;
  } catch {
    partnerProfile = null;
  }

  return { merchantProfile, partnerProfile };
}

export async function ensureUserProfile(user: User): Promise<UserProfile | null> {
  if (!user.emailVerified) {
    return null;
  }
  const userPath = `users/${user.uid}`;
  const emailLower = (user.email || '').trim().toLowerCase();
  try {
    const userRef = doc(db, 'users', user.uid);
    const snap = await getDoc(userRef);
    const adminRef = doc(db, 'admins', user.uid);

    let adminRecord: AdminRecord | null = null;
    try {
      const adminSnap = await getDoc(adminRef);
      if (adminSnap.exists()) {
        adminRecord = adminSnap.data() as AdminRecord;
      }
    } catch {
      adminRecord = null;
    }

    const designatedAdmin = isDesignatedSuperAdminEmail(user.email) && user.emailVerified;

    if (designatedAdmin && !adminRecord) {
      try {
        const superRec: AdminRecord = {
          uid: user.uid,
          email: user.email || DESIGNATED_SUPER_ADMIN_EMAIL,
          displayName: user.displayName || 'Super Admin',
          role: 'super_admin',
          permissions: ALL_ADMIN_PERMISSIONS,
          status: 'active',
          createdAt: serverTimestamp(),
          updatedAt: serverTimestamp(),
        };
        await setDoc(adminRef, superRec);
        adminRecord = superRec;
      } catch {
        // Strictly enforced by Firestore rules
      }
    }

    // Check pending Super-Admin invite by verified email
    if (!adminRecord && emailLower) {
      try {
        const inviteRef = doc(db, 'adminInvites', emailLower);
        const inviteSnap = await getDoc(inviteRef);
        if (inviteSnap.exists()) {
          const invite = inviteSnap.data() as AdminInvite;
          if (invite.status === 'pending') {
            const newAdmin: AdminRecord = {
              uid: user.uid,
              email: emailLower,
              displayName: user.displayName || invite.displayName || emailLower.split('@')[0],
              role: invite.role,
              permissions: invite.permissions || [],
              status: 'active',
              createdBy: invite.invitedBy,
              createdAt: serverTimestamp(),
              updatedAt: serverTimestamp(),
            };
            await setDoc(adminRef, newAdmin);
            await updateDoc(inviteRef, {
              status: 'accepted',
              acceptedUid: user.uid,
              updatedAt: serverTimestamp(),
            });
            adminRecord = newAdmin;
          }
        }
      } catch {
        // No invite or unauthorized
      }
    }

    const activeAdminRole: UserRole | null =
      designatedAdmin
        ? 'super_admin'
        : adminRecord && adminRecord.status !== 'suspended'
        ? adminRecord.role
        : null;

    if (snap.exists()) {
      const data = snap.data() as UserProfile;
      if (activeAdminRole && data.role !== activeAdminRole) {
        try {
          await setDoc(
            userRef,
            {
              role: activeAdminRole,
              updatedAt: serverTimestamp(),
            },
            { merge: true }
          );
          return { ...data, role: activeAdminRole };
        } catch {
          return { ...data, role: activeAdminRole };
        }
      }
      return data;
    }

    // All new standard signups strictly default to 'customer' (no subscriptions or elevated roles)
    const initialRole: UserRole = activeAdminRole || 'customer';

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

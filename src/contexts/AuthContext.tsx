import React, { createContext, useCallback, useContext, useEffect, useMemo, useState } from 'react';
import { onAuthStateChanged, type User } from 'firebase/auth';
import { doc, getDoc, onSnapshot } from 'firebase/firestore';
import { auth, db } from '../lib/firebase';
import {
  ALL_ADMIN_PERMISSIONS,
  claimPrecreatedRoleRecords,
  ensureUserProfile,
  isDesignatedSuperAdminEmail,
  resendVerificationEmail,
  resolveAuthorizedPortals,
  resolveRoleHomeRoute,
  sendPasswordReset,
  signInWithEmail,
  signInWithGoogle,
  signOutUser,
  signUpWithEmail,
  type AuthorizedPortal,
  type RoleHomeRoute,
} from '../lib/auth';
import type {
  AdminPermission,
  AdminRecord,
  DeliveryPartnerProfile,
  MerchantProfile,
  UserProfile,
} from '../types';

interface AuthContextValue {
  user: User | null;
  profile: UserProfile | null;
  adminRecord: AdminRecord | null;
  merchantProfile: MerchantProfile | null;
  partnerProfile: DeliveryPartnerProfile | null;
  isAdmin: boolean;
  isSuperAdmin: boolean;
  adminPermissions: AdminPermission[];
  hasPermission: (permission: AdminPermission) => boolean;
  availablePortals: AuthorizedPortal[];
  roleHomeRoute: RoleHomeRoute;
  authReady: boolean;
  needsEmailVerification: boolean;
  refreshProfiles: () => Promise<void>;
  loginWithGoogle: () => Promise<User>;
  loginWithEmail: (email: string, password: string) => Promise<User>;
  registerWithEmail: (email: string, password: string, displayName: string) => Promise<User>;
  sendResetEmail: (email: string) => Promise<void>;
  resendVerification: () => Promise<void>;
  reloadUser: () => Promise<boolean>;
  logout: () => Promise<void>;
}

const AuthContext = createContext<AuthContextValue | null>(null);

export const AuthProvider: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const [user, setUser] = useState<User | null>(null);
  const [profile, setProfile] = useState<UserProfile | null>(null);
  const [adminRecord, setAdminRecord] = useState<AdminRecord | null>(null);
  const [merchantProfile, setMerchantProfile] = useState<MerchantProfile | null>(null);
  const [partnerProfile, setPartnerProfile] = useState<DeliveryPartnerProfile | null>(null);
  const [authReady, setAuthReady] = useState(false);

  const loadRoleProfiles = useCallback(async (firebaseUser: User) => {
    if (!firebaseUser.emailVerified) {
      setProfile(null);
      setAdminRecord(null);
      setMerchantProfile(null);
      setPartnerProfile(null);
      return;
    }

    try {
      const ensured = await ensureUserProfile(firebaseUser);
      if (ensured) setProfile(ensured);
    } catch {
      // Continue role checks even if profile sync encounters transient issues
    }

    try {
      const adminSnap = await getDoc(doc(db, 'admins', firebaseUser.uid));
      if (adminSnap.exists()) {
        setAdminRecord(adminSnap.data() as AdminRecord);
      } else {
        setAdminRecord(null);
      }
    } catch {
      setAdminRecord(null);
    }

    try {
      const claimed = await claimPrecreatedRoleRecords(firebaseUser);
      setMerchantProfile(claimed.merchantProfile);
      setPartnerProfile(claimed.partnerProfile);
      // Re-fetch user profile if role was healed during claim
      const refreshedSnap = await getDoc(doc(db, 'users', firebaseUser.uid));
      if (refreshedSnap.exists()) {
        setProfile(refreshedSnap.data() as UserProfile);
      }
    } catch {
      setMerchantProfile(null);
      setPartnerProfile(null);
    }
  }, []);

  useEffect(() => {
    let unsubUserDoc: (() => void) | undefined;
    let unsubAdminDoc: (() => void) | undefined;

    const unsubAuth = onAuthStateChanged(auth, async (firebaseUser) => {
      if (unsubUserDoc) {
        unsubUserDoc();
        unsubUserDoc = undefined;
      }
      if (unsubAdminDoc) {
        unsubAdminDoc();
        unsubAdminDoc = undefined;
      }

      setUser(firebaseUser);

      if (!firebaseUser || !firebaseUser.emailVerified) {
        setProfile(null);
        setAdminRecord(null);
        setMerchantProfile(null);
        setPartnerProfile(null);
        setAuthReady(true);
        return;
      }

      try {
        await loadRoleProfiles(firebaseUser);
        unsubUserDoc = onSnapshot(
          doc(db, 'users', firebaseUser.uid),
          (snap) => {
            if (snap.exists()) {
              setProfile(snap.data() as UserProfile);
            }
          },
          () => {
            // Handled via auth refresh
          }
        );
        unsubAdminDoc = onSnapshot(
          doc(db, 'admins', firebaseUser.uid),
          (snap) => {
            setAdminRecord(snap.exists() ? (snap.data() as AdminRecord) : null);
          },
          () => {
            // Ignore non-admin permission errors
          }
        );
      } finally {
        setAuthReady(true);
      }
    });

    return () => {
      unsubAuth();
      if (unsubUserDoc) unsubUserDoc();
      if (unsubAdminDoc) unsubAdminDoc();
    };
  }, [loadRoleProfiles]);

  const refreshProfiles = useCallback(async () => {
    if (auth.currentUser) {
      await loadRoleProfiles(auth.currentUser);
    }
  }, [loadRoleProfiles]);

  const loginWithGoogle = useCallback(async () => {
    const u = await signInWithGoogle();
    await loadRoleProfiles(u);
    return u;
  }, [loadRoleProfiles]);

  const loginWithEmail = useCallback(
    async (email: string, password: string) => {
      const u = await signInWithEmail(email, password);
      await loadRoleProfiles(u);
      return u;
    },
    [loadRoleProfiles]
  );

  const registerWithEmail = useCallback(async (email: string, password: string, displayName: string) => {
    return signUpWithEmail(email, password, displayName);
  }, []);

  const sendResetEmail = useCallback(async (email: string) => {
    await sendPasswordReset(email);
  }, []);

  const resendVerification = useCallback(async () => {
    if (auth.currentUser) {
      await resendVerificationEmail(auth.currentUser);
    }
  }, []);

  const reloadUser = useCallback(async () => {
    if (!auth.currentUser) return false;
    await auth.currentUser.reload();
    const refreshed = auth.currentUser;
    setUser({ ...refreshed } as User);
    if (refreshed.emailVerified) {
      await loadRoleProfiles(refreshed);
      return true;
    }
    return false;
  }, [loadRoleProfiles]);

  const logout = useCallback(async () => {
    await signOutUser();
  }, []);

  const isSuperAdmin = useMemo(() => {
    if (!user?.emailVerified) return false;
    if (isDesignatedSuperAdminEmail(user.email)) return true;
    return (
      adminRecord?.role === 'super_admin' &&
      adminRecord.status !== 'suspended'
    );
  }, [user, adminRecord]);

  const isAdmin = useMemo(() => {
    if (!user?.emailVerified) return false;
    if (isSuperAdmin) return true;
    return Boolean(adminRecord && adminRecord.status !== 'suspended');
  }, [user, isSuperAdmin, adminRecord]);

  const adminPermissions = useMemo<AdminPermission[]>(() => {
    if (isSuperAdmin) return ALL_ADMIN_PERMISSIONS;
    if (isAdmin && Array.isArray(adminRecord?.permissions)) {
      return adminRecord.permissions;
    }
    return [];
  }, [isSuperAdmin, isAdmin, adminRecord]);

  const hasPermission = useCallback(
    (permission: AdminPermission) => isSuperAdmin || adminPermissions.includes(permission),
    [isSuperAdmin, adminPermissions]
  );

  const availablePortals = useMemo(
    () =>
      resolveAuthorizedPortals({
        isAdmin,
        isSuperAdmin,
        profile,
        merchantProfile,
        partnerProfile,
      }),
    [isAdmin, isSuperAdmin, profile, merchantProfile, partnerProfile]
  );

  const roleHomeRoute = useMemo(
    () => resolveRoleHomeRoute({ isAdmin, profile, merchantProfile, partnerProfile }),
    [isAdmin, profile, merchantProfile, partnerProfile]
  );

  return (
    <AuthContext.Provider
      value={{
        user,
        profile,
        adminRecord,
        merchantProfile,
        partnerProfile,
        isAdmin,
        isSuperAdmin,
        adminPermissions,
        hasPermission,
        availablePortals,
        roleHomeRoute,
        authReady,
        needsEmailVerification: Boolean(user && !user.emailVerified),
        refreshProfiles,
        loginWithGoogle,
        loginWithEmail,
        registerWithEmail,
        sendResetEmail,
        resendVerification,
        reloadUser,
        logout,
      }}
    >
      {children}
    </AuthContext.Provider>
  );
};

export function useAuth() {
  const ctx = useContext(AuthContext);
  if (!ctx) throw new Error('useAuth must be used within AuthProvider');
  return ctx;
}

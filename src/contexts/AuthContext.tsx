import React, { createContext, useCallback, useContext, useEffect, useMemo, useState } from 'react';
import { onAuthStateChanged, type User } from 'firebase/auth';
import { collection, doc, getDoc, getDocs, limit, onSnapshot, query, where } from 'firebase/firestore';
import { auth, db } from '../lib/firebase';
import {
  ensureUserProfile,
  isDesignatedSuperAdminEmail,
  resendVerificationEmail,
  resolveRoleHomeRoute,
  signInWithEmail,
  signInWithGoogle,
  signOutUser,
  signUpWithEmail,
  type RoleHomeRoute,
} from '../lib/auth';
import type { DeliveryPartnerProfile, MerchantProfile, UserProfile } from '../types';

interface AuthContextValue {
  user: User | null;
  profile: UserProfile | null;
  merchantProfile: MerchantProfile | null;
  partnerProfile: DeliveryPartnerProfile | null;
  isAdmin: boolean;
  roleHomeRoute: RoleHomeRoute;
  authReady: boolean;
  needsEmailVerification: boolean;
  refreshProfiles: () => Promise<void>;
  loginWithGoogle: () => Promise<User>;
  loginWithEmail: (email: string, password: string) => Promise<User>;
  registerWithEmail: (email: string, password: string, displayName: string) => Promise<User>;
  resendVerification: () => Promise<void>;
  reloadUser: () => Promise<boolean>;
  logout: () => Promise<void>;
}

const AuthContext = createContext<AuthContextValue | null>(null);

export const AuthProvider: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const [user, setUser] = useState<User | null>(null);
  const [profile, setProfile] = useState<UserProfile | null>(null);
  const [merchantProfile, setMerchantProfile] = useState<MerchantProfile | null>(null);
  const [partnerProfile, setPartnerProfile] = useState<DeliveryPartnerProfile | null>(null);
  const [isAdmin, setIsAdmin] = useState(false);
  const [authReady, setAuthReady] = useState(false);

  const loadRoleProfiles = useCallback(async (firebaseUser: User) => {
    if (!firebaseUser.emailVerified) {
      setProfile(null);
      setMerchantProfile(null);
      setPartnerProfile(null);
      setIsAdmin(false);
      return;
    }

    const designatedAdmin = isDesignatedSuperAdminEmail(firebaseUser.email) && firebaseUser.emailVerified;

    let ensured: UserProfile | null = null;
    try {
      ensured = await ensureUserProfile(firebaseUser);
      if (ensured) setProfile(ensured);
    } catch {
      // Proceed to admin & role checks even if profile write encountered a transient issue
    }

    try {
      const adminSnap = await getDoc(doc(db, 'admins', firebaseUser.uid));
      setIsAdmin(adminSnap.exists() || ensured?.role === 'super_admin' || designatedAdmin);
    } catch {
      setIsAdmin(ensured?.role === 'super_admin' || designatedAdmin);
    }

    try {
      const mSnap = await getDocs(
        query(collection(db, 'merchants'), where('ownerId', '==', firebaseUser.uid), limit(5))
      );
      const list = mSnap.docs.map((d) => d.data() as MerchantProfile);
      setMerchantProfile(list.find((m) => m.approvalStatus === 'approved') || list[0] || null);
    } catch {
      setMerchantProfile(null);
    }

    try {
      const pSnap = await getDocs(
        query(collection(db, 'deliveryPartners'), where('ownerId', '==', firebaseUser.uid), limit(5))
      );
      const list = pSnap.docs.map((d) => d.data() as DeliveryPartnerProfile);
      setPartnerProfile(list.find((p) => p.approvalStatus === 'approved') || list[0] || null);
    } catch {
      setPartnerProfile(null);
    }
  }, []);

  useEffect(() => {
    let unsubUserDoc: (() => void) | undefined;

    const unsubAuth = onAuthStateChanged(auth, async (firebaseUser) => {
      if (unsubUserDoc) {
        unsubUserDoc();
        unsubUserDoc = undefined;
      }

      setUser(firebaseUser);

      if (!firebaseUser) {
        setProfile(null);
        setMerchantProfile(null);
        setPartnerProfile(null);
        setIsAdmin(false);
        setAuthReady(true);
        return;
      }

      if (!firebaseUser.emailVerified) {
        setProfile(null);
        setMerchantProfile(null);
        setPartnerProfile(null);
        setIsAdmin(false);
        setAuthReady(true);
        return;
      }

      try {
        await loadRoleProfiles(firebaseUser);
        unsubUserDoc = onSnapshot(
          doc(db, 'users', firebaseUser.uid),
          (snap) => {
            if (snap.exists()) {
              const data = snap.data() as UserProfile;
              setProfile(data);
              if (data.role === 'super_admin') setIsAdmin(true);
            }
          },
          () => {
            // Handled via auth refresh
          }
        );
      } finally {
        setAuthReady(true);
      }
    });

    return () => {
      unsubAuth();
      if (unsubUserDoc) unsubUserDoc();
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

  const roleHomeRoute = useMemo(
    () => resolveRoleHomeRoute({ isAdmin, profile, merchantProfile, partnerProfile }),
    [isAdmin, profile, merchantProfile, partnerProfile]
  );

  return (
    <AuthContext.Provider
      value={{
        user,
        profile,
        merchantProfile,
        partnerProfile,
        isAdmin,
        roleHomeRoute,
        authReady,
        needsEmailVerification: Boolean(user && !user.emailVerified),
        refreshProfiles,
        loginWithGoogle,
        loginWithEmail,
        registerWithEmail,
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

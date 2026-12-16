/**
 * Trusted local Super Admin bootstrap script for ZINGO (zingo-app-007).
 *
 * Prerequisites:
 *   1. Download a Firebase service account JSON from Firebase Console -> Project Settings -> Service Accounts
 *      and save it OUTSIDE the repository (never commit service-account credentials).
 *   2. Set GOOGLE_APPLICATION_CREDENTIALS=/path/to/service-account.json
 *   3. Ensure the target user (jeetendrakulkarni1@gmail.com) has signed in at least once OR exists in Firebase Auth.
 *   4. Run:
 *        npx firebase-admin-check || node scripts/bootstrap-admin.mjs
 *      (Requires `firebase-admin` installed globally or temporarily in a local ops folder.)
 */

import process from 'node:process';

const DESIGNATED_ADMIN_EMAIL = 'jeetendrakulkarni1@gmail.com';
const FIRESTORE_DATABASE_ID =
  process.env.VITE_FIREBASE_DATABASE_ID || 'ai-studio-23db0c4f-7b72-40a0-bbfc-6d76cbcba169';

async function main() {
  if (!process.env.GOOGLE_APPLICATION_CREDENTIALS) {
    console.error(
      'Missing GOOGLE_APPLICATION_CREDENTIALS. Point it to a local Firebase service account JSON outside the repo.'
    );
    process.exit(1);
  }

  let admin;
  try {
    admin = await import('firebase-admin');
  } catch {
    console.error(
      'Install firebase-admin locally (e.g. `npm i --no-save firebase-admin`) before running this bootstrap script.'
    );
    process.exit(1);
  }

  const { initializeApp, applicationDefault } = admin.app ? admin : admin.default;
  const { getAuth } = await import('firebase-admin/auth');
  const { getFirestore, FieldValue } = await import('firebase-admin/firestore');

  initializeApp({
    credential: applicationDefault(),
    projectId: process.env.VITE_FIREBASE_PROJECT_ID || 'zingo-app-007',
  });

  const auth = getAuth();
  const db = getFirestore(FIRESTORE_DATABASE_ID);

  const userRecord = await auth.getUserByEmail(DESIGNATED_ADMIN_EMAIL);
  await auth.setCustomUserClaims(userRecord.uid, { role: 'super_admin' });

  await db.doc(`admins/${userRecord.uid}`).set({
    uid: userRecord.uid,
    email: DESIGNATED_ADMIN_EMAIL,
    role: 'super_admin',
    createdAt: FieldValue.serverTimestamp(),
  });

  await db.doc(`users/${userRecord.uid}`).set(
    {
      uid: userRecord.uid,
      email: DESIGNATED_ADMIN_EMAIL,
      displayName: userRecord.displayName || 'ZINGO Super Admin',
      role: 'super_admin',
      status: 'active',
      createdAt: FieldValue.serverTimestamp(),
      updatedAt: FieldValue.serverTimestamp(),
    },
    { merge: true }
  );

  console.log(`Super Admin bootstrapped for ${DESIGNATED_ADMIN_EMAIL} (uid=${userRecord.uid}).`);
}

main().catch((err) => {
  console.error('Bootstrap failed:', err);
  process.exit(1);
});

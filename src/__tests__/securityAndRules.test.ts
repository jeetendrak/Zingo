import fs from 'fs';
import path from 'path';
import { describe, expect, it } from 'vitest';

const root = process.cwd();
const rules = fs.readFileSync(path.join(root, 'firestore.rules'), 'utf8');
const draftRules = fs.readFileSync(path.join(root, 'DRAFT_firestore.rules'), 'utf8');

describe('Firestore Security Rules & Secret Hygiene Invariants', () => {
  it('keeps DRAFT_firestore.rules synchronized with deployed firestore.rules', () => {
    expect(rules).toBe(draftRules);
  });

  it('enforces fail-closed default deny at the top of rules', () => {
    expect(rules).toContain('match /{document=**}');
    expect(rules).toContain('allow read, write: if false;');
  });

  it('locks designated Super Admin bootstrap strictly to verified jeetendrakulkarni1@gmail.com', () => {
    expect(rules).toContain("request.auth.token.email.lower() == 'jeetendrakulkarni1@gmail.com'");
    expect(rules).toContain('request.auth.token.email_verified == true');
    expect(rules).toMatch(/match \/admins\/\{userId\}[\s\S]*allow update, delete: if false;/);
  });

  it('prevents self-escalation of roles on /users, /merchants, and /deliveryPartners', () => {
    expect(rules).toContain("incoming().role == 'customer'");
    expect(rules).toContain('incoming().role == existing().role');
    expect(rules).toContain("incoming().approvalStatus == 'pending'");
    expect(rules).toContain('incoming().approvalStatus == existing().approvalStatus');
    expect(rules).toContain('incoming().completedDeliveries == existing().completedDeliveries');
    expect(rules).toContain('incoming().totalEarnings == existing().totalEarnings');
  });

  it('locks immutable order line items, totals, and enforces OTP hash + expiry via getAfter', () => {
    expect(rules).toContain('incoming().items == existing().items');
    expect(rules).toContain('incoming().total == existing().total');
    expect(rules).toContain("hashing.sha256((incoming().submittedOtp + ':' + existing().otpSalt).toUtf8()).toHexString().lower() == existing().otpHash");
    expect(rules).toContain('request.time < existing().expiresAt');
    expect(rules).toContain('getAfter(/databases/$(database)/documents/orderSecrets/$(orderId)).data.used == true');
  });

  it('keeps orderSecrets unreadable by delivery partners and listable only by admin', () => {
    const secretMatch = rules.match(/match \/orderSecrets\/\{orderId\}[\s\S]*?allow delete: if isAdmin\(\);/);
    expect(secretMatch).not.toBeNull();
    const block = secretMatch![0];
    expect(block).toContain('allow get: if isValidId(orderId) && isSignedIn() && (isAdmin() || (resource != null && existing().customerId == request.auth.uid));');
    expect(block).toContain('allow list: if isAdmin();');
  });

  it('keeps auditLogs immutable (no update or delete)', () => {
    expect(rules).toMatch(/match \/auditLogs\/\{logId\}[\s\S]*allow update, delete: if false;/);
  });

  it('enforces < 10 stock threshold and owner/admin scoping on /refillAlerts', () => {
    expect(rules).toContain('match /refillAlerts/{alertId}');
    expect(rules).toContain('incoming().currentStock < 10');
    expect(rules).toContain('incoming().threshold == 10');
    expect(rules).toContain('resource.data.merchantOwnerId == request.auth.uid');
    expect(rules).toContain("data.type in ['order', 'delivery', 'promo', 'system', 'low_stock']");
  });

  it('does not expose any private service account keys or secrets inside src/', () => {
    const srcFiles: string[] = [];
    const walk = (dir: string) => {
      for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
        if (entry.name === '__tests__') continue;
        const full = path.join(dir, entry.name);
        if (entry.isDirectory()) walk(full);
        else if (/\.(ts|tsx|js|jsx)$/.test(entry.name)) srcFiles.push(full);
      }
    };
    walk(path.join(root, 'src'));

    for (const file of srcFiles) {
      const content = fs.readFileSync(file, 'utf8');
      expect(content).not.toContain('BEGIN PRIVATE KEY');
      expect(content).not.toContain('service_account');
    }
  });
});

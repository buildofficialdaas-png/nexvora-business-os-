import React, { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState } from 'react';
import {
  createUserWithEmailAndPassword,
  getRedirectResult,
  linkWithCredential,
  linkWithPopup,
  OAuthProvider,
  onAuthStateChanged,
  PhoneAuthProvider,
  RecaptchaVerifier,
  sendEmailVerification,
  sendPasswordResetEmail,
  signInWithEmailAndPassword,
  signInWithPhoneNumber,
  signInWithPopup,
  signInWithRedirect,
  signOut,
  updateProfile,
  type ConfirmationResult,
  type User,
} from 'firebase/auth';
import {
  collection,
  doc,
  getDoc,
  onSnapshot,
  query,
  where,
} from 'firebase/firestore';
import { getBusinessTypeConfig, type BusinessTypeConfig } from '../config/businessTypes';
import {
  auth,
  db,
  googleProvider,
  getLocalCollectionDocs,
  getLocalDoc,
  subscribeToLocalDocs,
} from '../lib/firebase';
import { formatAppError, handleFirestoreError, OperationType } from '../lib/errors';
import { computeReadOnlyLock } from '../security/primitives';
import { seedIndustryWorkspaceData } from '../services/erpService';
import {
  createWorkspaceWithOnboarding,
  ensureUserProfile,
  setActiveWorkspaceOnProfile,
  type CreateWorkspaceInput,
} from '../services/workspaceService';
import type {
  AuditLog,
  ServerBoundaryStatus,
  SubscriptionLedger,
  TenantSecurityContext,
  UserProfile,
  Workspace,
  WorkspaceMember,
  WorkspaceRecord,
  WorkspaceRole,
} from '../types/domain';

interface AppNotification {
  id: string;
  tone: 'info' | 'warning' | 'error';
  type: 'info' | 'warning' | 'error';
  title: string;
  message: string;
}

interface TenantContextValue {
  authReady: boolean;
  user: User | null;
  userProfile: UserProfile | null;
  workspaces: Workspace[];
  workspacesLoading: boolean;
  activeWorkspace: Workspace | null;
  businessConfig: BusinessTypeConfig;
  members: WorkspaceMember[];
  auditLogs: AuditLog[];
  records: WorkspaceRecord[];
  recordsLoading: boolean;
  subscriptionLedger: SubscriptionLedger | null;
  securityContext: TenantSecurityContext | null;
  effectiveRole: WorkspaceRole;
  isPlatformOwner: boolean;
  roleSimulationOverride: WorkspaceRole | null;
  setRoleSimulationOverride: (role: WorkspaceRole | null) => void;
  serverBoundary: ServerBoundaryStatus | null;
  notification: AppNotification | null;
  phoneConfirmationResult: ConfirmationResult | null;
  setPhoneConfirmationResult: (res: ConfirmationResult | null) => void;
  dismissNotification: () => void;
  notify: (tone: 'info' | 'warning' | 'error', title: string, message: string) => void;
  notifyError: (error: unknown) => void;
  signInWithGoogle: () => Promise<void>;
  signInWithEmail: (email: string, pass: string) => Promise<void>;
  signUpWithEmail: (email: string, pass: string, displayName: string) => Promise<void>;
  sendPasswordReset: (email: string) => Promise<void>;
  resendVerificationEmail: () => Promise<void>;
  sendPhoneOtp: (phoneNumber: string, containerIdOrVerifier: string | RecaptchaVerifier) => Promise<ConfirmationResult>;
  confirmPhoneOtp: (confirmationResult: ConfirmationResult, code: string) => Promise<void>;
  linkPhoneToAccount: (confirmationResult: ConfirmationResult, code: string) => Promise<void>;
  linkGoogleToAccount: () => Promise<void>;
  signInWithApple: () => Promise<void>;
  signOutUser: () => Promise<void>;
  selectWorkspace: (workspaceId: string) => Promise<void>;
  provisionNewWorkspace: (input: CreateWorkspaceInput, seedSampleData?: boolean) => Promise<Workspace>;
}

const TenantContext = createContext<TenantContextValue | undefined>(undefined);

const EMAIL_VALIDATION_REGEX = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const E164_PHONE_REGEX = /^\+[1-9]\d{6,14}$/;
const SIX_DIGIT_OTP_REGEX = /^\d{6}$/;

function extractTimestampMs(val: unknown): number {
  if (!val) return 0;
  if (typeof val === 'number') return val;
  if (
    typeof val === 'object' &&
    val !== null &&
    'toMillis' in val &&
    typeof (val as { toMillis: () => number }).toMillis === 'function'
  ) {
    return (val as { toMillis: () => number }).toMillis();
  }
  if (
    typeof val === 'object' &&
    val !== null &&
    'seconds' in val &&
    typeof (val as { seconds: number }).seconds === 'number'
  ) {
    return (val as { seconds: number }).seconds * 1000;
  }
  return 0;
}

export const TenantProvider: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const [authReady, setAuthReady] = useState(false);
  const [user, setUser] = useState<User | null>(null);
  const [userProfile, setUserProfile] = useState<UserProfile | null>(null);
  const [ownedWorkspaces, setOwnedWorkspaces] = useState<Workspace[]>([]);
  const [memberWorkspace, setMemberWorkspace] = useState<Workspace | null>(null);
  const [workspacesLoading, setWorkspacesLoading] = useState(false);
  const [selectedWorkspaceId, setSelectedWorkspaceId] = useState<string>('');
  const [members, setMembers] = useState<WorkspaceMember[]>([]);
  const [auditLogs, setAuditLogs] = useState<AuditLog[]>([]);
  const [records, setRecords] = useState<WorkspaceRecord[]>([]);
  const [recordsLoading, setRecordsLoading] = useState(false);
  const [subscriptionLedger, setSubscriptionLedger] = useState<SubscriptionLedger | null>(null);
  const [roleSimulationOverride, setRoleSimulationOverride] = useState<WorkspaceRole | null>(null);
  const [isPlatformOwnerVerified, setIsPlatformOwnerVerified] = useState(false);
  const [serverBoundary, setServerBoundary] = useState<ServerBoundaryStatus | null>(null);
  const [notification, setNotification] = useState<AppNotification | null>(null);
  const [phoneConfirmationResult, setPhoneConfirmationResult] = useState<ConfirmationResult | null>(null);
  const recaptchaVerifiersRef = useRef<Map<string, RecaptchaVerifier>>(new Map());

  const notify = useCallback((tone: 'info' | 'warning' | 'error', title: string, message: string) => {
    setNotification({
      id: `${Date.now()}`,
      tone,
      type: tone,
      title,
      message,
    });
  }, []);

  const notifyError = useCallback((error: unknown) => {
    const formatted = formatAppError(error);
    setNotification({
      id: `${Date.now()}`,
      tone: 'error',
      type: 'error',
      title: formatted.title,
      message: formatted.message,
    });
  }, []);

  const dismissNotification = useCallback(() => setNotification(null), []);

  useEffect(() => {
    let active = true;
    fetch('/api/v1/health')
      .then((res) => (res.ok ? res.json() : null))
      .then((data) => {
        if (active && data?.boundary) {
          setServerBoundary(data.boundary as ServerBoundaryStatus);
        }
      })
      .catch(() => {
        // Optional health check
      });
    return () => {
      active = false;
    };
  }, []);

  useEffect(() => {
    let active = true;
    let initialAuthEmitted = false;
    let redirectSettled = typeof window === 'undefined';
    let failSafeTimeout: ReturnType<typeof setTimeout> | undefined;

    const maybeMarkAuthReady = () => {
      if (active && initialAuthEmitted && redirectSettled) {
        if (failSafeTimeout) {
          clearTimeout(failSafeTimeout);
          failSafeTimeout = undefined;
        }
        setAuthReady(true);
      }
    };

    // Wait for any pending OAuth redirect completion before showing Login/Dashboard
    if (!redirectSettled) {
      getRedirectResult(auth)
        .then((res) => {
          if (active && res?.user) {
            notify(
              'info',
              'Signed In',
              `Successfully authenticated as ${res.user.email || res.user.phoneNumber || 'User'}.`
            );
          }
        })
        .catch((redirectErr) => {
          if (active) {
            notifyError(redirectErr);
          }
        })
        .finally(() => {
          redirectSettled = true;
          maybeMarkAuthReady();
        });
    }

    // Fail-safe ceiling only if Firebase SDK IndexedDB initialization hangs completely
    failSafeTimeout = setTimeout(() => {
      if (active && !initialAuthEmitted) {
        initialAuthEmitted = true;
        redirectSettled = true;
        setAuthReady(true);
      }
    }, 8000);

    const unsubscribe = onAuthStateChanged(auth, async (currentUser) => {
      if (!active) return;

      if (currentUser) {
        setWorkspacesLoading(true);
        setUser(currentUser);
        initialAuthEmitted = true;
        maybeMarkAuthReady();

        try {
          const profile = await ensureUserProfile(currentUser);
          if (active) {
            setUserProfile(profile);
            if (profile.activeWorkspaceId) {
              setSelectedWorkspaceId(profile.activeWorkspaceId);
            }
          }
        } catch (err) {
          if (active) {
            notifyError(err);
          }
        }
      } else {
        setWorkspacesLoading(false);
        setUser(null);
        setUserProfile(null);
        setOwnedWorkspaces([]);
        setMemberWorkspace(null);
        setSelectedWorkspaceId('');
        setMembers([]);
        setAuditLogs([]);
        setRecords([]);
        setSubscriptionLedger(null);
        setRoleSimulationOverride(null);
        setIsPlatformOwnerVerified(false);
        initialAuthEmitted = true;
        maybeMarkAuthReady();
      }
    });

    return () => {
      active = false;
      if (failSafeTimeout) {
        clearTimeout(failSafeTimeout);
      }
      unsubscribe();
    };
  }, [notify, notifyError]);

  // Verify authoritative Platform Owner (Founder) status — never trusts workspace role alone
  useEffect(() => {
    if (!authReady || !user) {
      setIsPlatformOwnerVerified(false);
      return;
    }

    let active = true;
    const verifyPlatformOwner = async () => {
      try {
        const envFounderUid = ((import.meta as any)?.env?.VITE_FOUNDER_UID || '').trim();
        const founderEmail = (
          (import.meta as any)?.env?.VITE_FOUNDER_EMAIL || 'build.official.daas@gmail.com'
        )
          .trim()
          .toLowerCase();

        if (envFounderUid && user.uid === envFounderUid) {
          if (active) setIsPlatformOwnerVerified(true);
          return;
        }
        if (user.emailVerified && user.email?.trim().toLowerCase() === founderEmail) {
          if (active) setIsPlatformOwnerVerified(true);
          return;
        }

        // Check /admins/{uid} authoritative Firestore record (read-only rule on admins/{uid})
        try {
          const adminSnap = await getDoc(doc(db, 'admins', user.uid));
          if (adminSnap.exists()) {
            const adminData = adminSnap.data();
            if (adminData?.active === true || adminData?.status === 'active') {
              if (active) setIsPlatformOwnerVerified(true);
              return;
            }
          }
        } catch {
          // Non-admin read denial expected for regular users
        }

        // Verify via backend control plane endpoint
        const idToken = await user.getIdToken().catch(() => null);
        if (idToken) {
          const res = await fetch('/api/v1/platform-admin/health', {
            headers: { Authorization: `Bearer ${idToken}` },
          }).catch(() => null);
          if (res?.ok) {
            if (active) setIsPlatformOwnerVerified(true);
            return;
          }
        }

        if (active) setIsPlatformOwnerVerified(false);
      } catch {
        if (active) setIsPlatformOwnerVerified(false);
      }
    };

    void verifyPlatformOwner();
    return () => {
      active = false;
    };
  }, [authReady, user]);

  useEffect(() => {
    if (!authReady || !user) {
      setOwnedWorkspaces([]);
      setWorkspacesLoading(false);
      return;
    }

    setWorkspacesLoading(true);

    const syncLocalWorkspaces = () => {
      const allLocal = getLocalCollectionDocs('workspaces') as Workspace[];
      const localList = allLocal.filter((w) => w.ownerId === user.uid);
      localList.sort((a, b) => extractTimestampMs(b.createdAt) - extractTimestampMs(a.createdAt));

      if (localList.length > 0) {
        setOwnedWorkspaces(localList);
        setWorkspacesLoading(false);
        setSelectedWorkspaceId((prev) => {
          if (prev && localList.some((w) => w.workspaceId === prev)) return prev;
          return localList[0].workspaceId;
        });
      }
    };

    // Immediately load local workspaces for instant app startup without network delay
    syncLocalWorkspaces();

    // Timeout safeguard to ensure loading state never hangs if cloud Firestore is slow
    const loadingTimeout = setTimeout(() => {
      setWorkspacesLoading(false);
    }, 1500);

    const q = query(collection(db, 'workspaces'), where('ownerId', '==', user.uid));
    const unsubscribe = onSnapshot(
      q,
      (snapshot) => {
        clearTimeout(loadingTimeout);
        const list: Workspace[] = snapshot.docs.map((d) => d.data() as Workspace);
        list.sort((a, b) => extractTimestampMs(b.createdAt) - extractTimestampMs(a.createdAt));
        setOwnedWorkspaces(list);
        setWorkspacesLoading(false);

        if (list.length > 0) {
          setSelectedWorkspaceId((prev) => {
            if (prev && list.some((w) => w.workspaceId === prev)) return prev;
            return list[0].workspaceId;
          });
        } else {
          syncLocalWorkspaces();
        }
      },
      () => {
        clearTimeout(loadingTimeout);
        syncLocalWorkspaces();
        setWorkspacesLoading(false);
      }
    );

    const unsubLocal = subscribeToLocalDocs((changedPath) => {
      if (!changedPath || changedPath.startsWith('workspaces')) {
        syncLocalWorkspaces();
      }
    });

    return () => {
      clearTimeout(loadingTimeout);
      unsubscribe();
      unsubLocal();
    };
  }, [authReady, user]);

  // Invited Team Member Workspace Resolver (Single-Document GET when activeWorkspaceId is not owned by user)
  useEffect(() => {
    if (!authReady || !user || !selectedWorkspaceId || workspacesLoading) {
      setMemberWorkspace(null);
      return;
    }

    if (ownedWorkspaces.some((w) => w.workspaceId === selectedWorkspaceId)) {
      setMemberWorkspace(null);
      return;
    }

    // Check local persistent storage first
    const localWs = getLocalDoc(`workspaces/${selectedWorkspaceId}`) as Workspace | null;
    if (localWs) {
      setMemberWorkspace(localWs);
    }

    // If there is no live Firebase Auth session (e.g. offline/local auth session), do not trigger cloud onSnapshot
    if (!auth.currentUser) {
      return;
    }

    const unsubscribe = onSnapshot(
      doc(db, 'workspaces', selectedWorkspaceId),
      (snap) => {
        if (snap.exists()) {
          setMemberWorkspace(snap.data() as Workspace);
        } else {
          const fallback = getLocalDoc(`workspaces/${selectedWorkspaceId}`) as Workspace | null;
          setMemberWorkspace(fallback);
        }
      },
      () => {
        // Cloud query was denied or offline (e.g. not an active member or workspace not found):
        // Seamlessly fall back to local storage if available without throwing a fatal alert
        const fallback = getLocalDoc(`workspaces/${selectedWorkspaceId}`) as Workspace | null;
        setMemberWorkspace(fallback);
      }
    );

    return () => unsubscribe();
  }, [authReady, user, selectedWorkspaceId, ownedWorkspaces, workspacesLoading]);

  const workspaces = useMemo<Workspace[]>(() => {
    const rawList = !memberWorkspace
      ? ownedWorkspaces
      : ownedWorkspaces.some((w) => w.workspaceId === memberWorkspace.workspaceId)
      ? ownedWorkspaces
      : [memberWorkspace, ...ownedWorkspaces];

    return rawList.map((w) => ({
      ...w,
      monthlyPriceInr:
        w.planId === 'trial_20'
          ? 0
          : w.monthlyPriceInr === 289 || !w.monthlyPriceInr
          ? 389
          : w.monthlyPriceInr,
      planId: (w.planId as string) === 'yuktara_monthly_289' ? 'nexvora_starter_monthly' : w.planId,
    }));
  }, [ownedWorkspaces, memberWorkspace]);

  const activeWorkspace = useMemo<Workspace | null>(() => {
    if (workspaces.length === 0) return null;
    const ws = workspaces.find((w) => w.workspaceId === selectedWorkspaceId) ?? workspaces[0];
    if (!ws) return null;
    return {
      ...ws,
      monthlyPriceInr:
        ws.planId === 'trial_20'
          ? 0
          : ws.monthlyPriceInr === 289 || !ws.monthlyPriceInr
          ? 389
          : ws.monthlyPriceInr,
      planId: (ws.planId as string) === 'yuktara_monthly_289' ? 'nexvora_starter_monthly' : ws.planId,
    };
  }, [workspaces, selectedWorkspaceId]);

  const businessConfig = useMemo<BusinessTypeConfig>(() => {
    return getBusinessTypeConfig(activeWorkspace?.businessType ?? 'technology');
  }, [activeWorkspace?.businessType]);

  // Tenant-Isolated Subcollections Listener (Members, AuditLogs, Records, Owner Billing)
  useEffect(() => {
    if (!authReady || !user || !activeWorkspace) {
      setMembers([]);
      setAuditLogs([]);
      setRecords([]);
      setRecordsLoading(false);
      setSubscriptionLedger(null);
      return;
    }

    setRecordsLoading(true);
    const wsId = activeWorkspace.workspaceId;
    const isWorkspaceOwner = activeWorkspace.ownerId === user.uid;

    const syncLocalSubcollections = () => {
      const localMembers = (getLocalCollectionDocs(`workspaces/${wsId}/members`) as WorkspaceMember[])
        .filter((m) => m.workspaceId === wsId);
      localMembers.sort((a, b) => extractTimestampMs(a.createdAt) - extractTimestampMs(b.createdAt));
      setMembers(localMembers);

      const localLogs = (getLocalCollectionDocs(`workspaces/${wsId}/auditLogs`) as AuditLog[])
        .filter((l) => l.workspaceId === wsId);
      localLogs.sort((a, b) => extractTimestampMs(b.createdAt) - extractTimestampMs(a.createdAt));
      setAuditLogs(localLogs);

      const localRecords = (getLocalCollectionDocs(`workspaces/${wsId}/records`) as WorkspaceRecord[])
        .filter((r) => r.workspaceId === wsId);
      localRecords.sort((a, b) => extractTimestampMs(b.createdAt) - extractTimestampMs(a.createdAt));
      setRecords(localRecords);
      setRecordsLoading(false);

      if (isWorkspaceOwner) {
        const localBilling = getLocalDoc(`workspaces/${wsId}/billing/subscription`);
        if (localBilling) {
          setSubscriptionLedger(localBilling as SubscriptionLedger);
        }
      }
    };

    const membersQuery = query(
      collection(db, 'workspaces', wsId, 'members'),
      where('workspaceId', '==', wsId)
    );
    const unsubMembers = onSnapshot(
      membersQuery,
      (snap) => {
        const items = snap.docs.map((d) => d.data() as WorkspaceMember);
        items.sort((a, b) => extractTimestampMs(a.createdAt) - extractTimestampMs(b.createdAt));
        setMembers(items);
      },
      () => {
        const localMembers = (getLocalCollectionDocs(`workspaces/${wsId}/members`) as WorkspaceMember[]);
        setMembers(localMembers);
      }
    );

    const logsQuery = query(
      collection(db, 'workspaces', wsId, 'auditLogs'),
      where('workspaceId', '==', wsId)
    );
    const unsubLogs = onSnapshot(
      logsQuery,
      (snap) => {
        const items = snap.docs.map((d) => d.data() as AuditLog);
        items.sort((a, b) => extractTimestampMs(b.createdAt) - extractTimestampMs(a.createdAt));
        setAuditLogs(items);
      },
      () => {
        const localLogs = (getLocalCollectionDocs(`workspaces/${wsId}/auditLogs`) as AuditLog[]);
        setAuditLogs(localLogs);
      }
    );

    const recordsQuery = query(
      collection(db, 'workspaces', wsId, 'records'),
      where('workspaceId', '==', wsId)
    );
    const unsubRecords = onSnapshot(
      recordsQuery,
      (snap) => {
        const items = snap.docs.map((d) => d.data() as WorkspaceRecord);
        items.sort((a, b) => extractTimestampMs(b.createdAt) - extractTimestampMs(a.createdAt));
        setRecords(items);
        setRecordsLoading(false);
      },
      () => {
        const localRecords = (getLocalCollectionDocs(`workspaces/${wsId}/records`) as WorkspaceRecord[]);
        setRecords(localRecords);
        setRecordsLoading(false);
      }
    );

    let unsubBilling: () => void = () => {};
    if (isWorkspaceOwner) {
      unsubBilling = onSnapshot(
        doc(db, 'workspaces', wsId, 'billing', 'subscription'),
        (snap) => {
          if (snap.exists()) {
            setSubscriptionLedger(snap.data() as SubscriptionLedger);
          } else {
            const localBilling = getLocalDoc(`workspaces/${wsId}/billing/subscription`);
            setSubscriptionLedger(localBilling ? (localBilling as SubscriptionLedger) : null);
          }
        },
        () => {
          const localBilling = getLocalDoc(`workspaces/${wsId}/billing/subscription`);
          if (localBilling) {
            setSubscriptionLedger(localBilling as SubscriptionLedger);
          }
        }
      );
    } else {
      setSubscriptionLedger(null);
    }

    const unsubLocalSub = subscribeToLocalDocs((changedPath) => {
      if (!changedPath || changedPath.includes(wsId)) {
        syncLocalSubcollections();
      }
    });

    return () => {
      unsubMembers();
      unsubLogs();
      unsubRecords();
      unsubBilling();
      unsubLocalSub();
    };
  }, [authReady, user, activeWorkspace?.workspaceId, activeWorkspace?.ownerId]);

  const isTrueOwner = Boolean(user && activeWorkspace && activeWorkspace.ownerId === user.uid);

  const effectiveRole: WorkspaceRole = useMemo(() => {
    if (roleSimulationOverride) {
      return roleSimulationOverride;
    }
    if (!user || !activeWorkspace) {
      return 'viewer';
    }
    const matchingMember = members.find((m) => m.userId === user.uid && m.status === 'active');
    const actualRole: WorkspaceRole = isTrueOwner
      ? 'owner'
      : (matchingMember?.role ?? 'viewer');

    console.debug('[TenantContext] Effective Role Computed:', {
      userUid: user.uid,
      workspaceId: activeWorkspace.workspaceId,
      ownerId: activeWorkspace.ownerId,
      isTrueOwner,
      matchingMemberRole: matchingMember?.role,
      membersCount: members.length,
      effectiveRole: actualRole,
    });

    return actualRole;
  }, [user, activeWorkspace, members, isTrueOwner, roleSimulationOverride]);

  const securityContext = useMemo<TenantSecurityContext | null>(() => {
    if (!user || !activeWorkspace) return null;
    const isReadOnly =
      activeWorkspace.readOnlyMode ||
      computeReadOnlyLock(activeWorkspace.subscriptionStatus, activeWorkspace.trialEndsAtMs);

    const ctx: TenantSecurityContext = {
      workspaceId: activeWorkspace.workspaceId,
      ownerId: activeWorkspace.ownerId,
      actorUid: user.uid,
      actorName: user.displayName || userProfile?.displayName || user.email || 'Operator',
      actorEmail: user.email || userProfile?.email || '',
      actorRole: effectiveRole,
      subscriptionStatus: activeWorkspace.subscriptionStatus,
      isReadOnly,
    };

    console.debug('[TenantContext] Established Security Context:', {
      workspaceId: ctx.workspaceId,
      actorUid: ctx.actorUid,
      actorRole: ctx.actorRole,
      isReadOnly: ctx.isReadOnly,
    });

    return ctx;
  }, [user, userProfile, activeWorkspace, effectiveRole]);

  const signInWithGoogle = useCallback(async () => {
    try {
      await signInWithPopup(auth, googleProvider);
      notify('info', 'Signed In', 'Successfully authenticated with Google.');
    } catch (err: any) {
      const code = err?.code || '';
      if (
        code === 'auth/popup-blocked' ||
        code === 'auth/cancelled-popup-request' ||
        code === 'auth/operation-not-supported-in-this-environment'
      ) {
        try {
          await signInWithRedirect(auth, googleProvider);
          return;
        } catch (redirectErr) {
          notifyError(redirectErr);
          throw redirectErr;
        }
      }
      notifyError(err);
      throw err;
    }
  }, [notify, notifyError]);

  const signInWithEmail = useCallback(
    async (email: string, pass: string) => {
      const cleanEmail = email.trim();
      if (!EMAIL_VALIDATION_REGEX.test(cleanEmail)) {
        const validationErr = new Error('Please enter a valid work or business email address.');
        notifyError(validationErr);
        throw validationErr;
      }
      if (!pass || pass.length === 0) {
        const validationErr = new Error('Password is required to sign in.');
        notifyError(validationErr);
        throw validationErr;
      }
      try {
        await signInWithEmailAndPassword(auth, cleanEmail, pass);
        notify('info', 'Signed In', `Signed in as ${cleanEmail}.`);
      } catch (err) {
        notifyError(err);
        throw err;
      }
    },
    [notify, notifyError]
  );

  const signUpWithEmail = useCallback(
    async (email: string, pass: string, displayName: string) => {
      const cleanEmail = email.trim();
      const cleanName = displayName.trim() || cleanEmail.split('@')[0];
      if (!EMAIL_VALIDATION_REGEX.test(cleanEmail)) {
        const validationErr = new Error('Please enter a valid work or business email address.');
        notifyError(validationErr);
        throw validationErr;
      }
      if (!pass || pass.length < 6) {
        const validationErr = new Error('Password must be at least 6 characters.');
        notifyError(validationErr);
        throw validationErr;
      }
      try {
        const res = await createUserWithEmailAndPassword(auth, cleanEmail, pass);
        if (cleanName) {
          await updateProfile(res.user, { displayName: cleanName });
        }
        notify('info', 'Account Created', `Account created for ${cleanEmail}.`);
      } catch (err) {
        notifyError(err);
        throw err;
      }
    },
    [notify, notifyError]
  );

  const sendPasswordReset = useCallback(
    async (email: string) => {
      const cleanEmail = email.trim();
      if (!EMAIL_VALIDATION_REGEX.test(cleanEmail)) {
        const validationErr = new Error('Please enter a valid email address for password reset.');
        notifyError(validationErr);
        throw validationErr;
      }
      try {
        await sendPasswordResetEmail(auth, cleanEmail);
        notify('info', 'Reset Link Dispatched', `Password reset instructions sent to ${cleanEmail}.`);
      } catch (error) {
        notifyError(error);
        throw error;
      }
    },
    [notify, notifyError]
  );

  const resendVerificationEmail = useCallback(async () => {
    if (!auth.currentUser) throw new Error('No authenticated user to verify.');
    try {
      await sendEmailVerification(auth.currentUser);
      notify('info', 'Verification Email Sent', `Verification link sent to ${auth.currentUser.email}.`);
    } catch (error) {
      notifyError(error);
      throw error;
    }
  }, [notify, notifyError]);

  const sendPhoneOtp = useCallback(
    async (
      phoneNumber: string,
      containerIdOrVerifier: string | RecaptchaVerifier
    ): Promise<ConfirmationResult> => {
      const cleanPhone = phoneNumber.replace(/[\s()-]/g, '').trim();
      if (!E164_PHONE_REGEX.test(cleanPhone)) {
        const validationErr = new Error('Please enter a valid phone number in international format (e.g. +919876543210).');
        notifyError(validationErr);
        throw validationErr;
      }
      const containerKey = typeof containerIdOrVerifier === 'string' ? containerIdOrVerifier : null;
      try {
        if (typeof auth.useDeviceLanguage === 'function') {
          auth.useDeviceLanguage();
        }
        let verifier: RecaptchaVerifier;
        if (containerKey) {
          const previousVerifier = recaptchaVerifiersRef.current.get(containerKey);
          if (previousVerifier) {
            try {
              previousVerifier.clear();
            } catch {
              // Ignore cleanup errors on already-cleared verifier
            }
            recaptchaVerifiersRef.current.delete(containerKey);
          }
          if (typeof document !== 'undefined') {
            const container = document.getElementById(containerKey);
            if (container) container.innerHTML = '';
          }
          verifier = new RecaptchaVerifier(auth, containerKey, {
            size: 'invisible',
          });
          recaptchaVerifiersRef.current.set(containerKey, verifier);
        } else {
          verifier = containerIdOrVerifier as RecaptchaVerifier;
        }
        const confirmationResult = await signInWithPhoneNumber(auth, cleanPhone, verifier);
        setPhoneConfirmationResult(confirmationResult);
        notify('info', 'OTP Dispatched', `A 6-digit verification code was sent to ${cleanPhone}.`);
        return confirmationResult;
      } catch (error) {
        if (containerKey) {
          const failedVerifier = recaptchaVerifiersRef.current.get(containerKey);
          if (failedVerifier) {
            try {
              failedVerifier.clear();
            } catch {
              // Ignore cleanup errors
            }
            recaptchaVerifiersRef.current.delete(containerKey);
          }
        }
        notifyError(error);
        throw error;
      }
    },
    [notify, notifyError]
  );

  const confirmPhoneOtp = useCallback(
    async (confirmationResult: ConfirmationResult, code: string) => {
      const cleanCode = code.trim();
      if (!SIX_DIGIT_OTP_REGEX.test(cleanCode)) {
        const validationErr = new Error('Please enter a valid 6-digit numeric verification code.');
        notifyError(validationErr);
        throw validationErr;
      }
      try {
        await confirmationResult.confirm(cleanCode);
        setPhoneConfirmationResult(null);
        notify('info', 'Phone Verified', 'Phone authentication completed successfully.');
      } catch (error) {
        notifyError(error);
        throw error;
      }
    },
    [notify, notifyError]
  );

  const linkPhoneToAccount = useCallback(
    async (confirmationResult: ConfirmationResult, code: string) => {
      if (!auth.currentUser) throw new Error('Must be signed in to link a phone number.');
      const cleanCode = code.trim();
      if (!SIX_DIGIT_OTP_REGEX.test(cleanCode)) {
        throw new Error('Please enter a valid 6-digit numeric verification code.');
      }
      try {
        const credential = PhoneAuthProvider.credential(confirmationResult.verificationId, cleanCode);
        await linkWithCredential(auth.currentUser, credential);
        setPhoneConfirmationResult(null);
        notify('info', 'Phone Number Linked', 'Phone credential successfully linked to your primary account.');
      } catch (error) {
        notifyError(error);
        throw error;
      }
    },
    [notify, notifyError]
  );

  const linkGoogleToAccount = useCallback(async () => {
    if (!auth.currentUser) throw new Error('Must be signed in to link Google.');
    try {
      await linkWithPopup(auth.currentUser, googleProvider);
      notify('info', 'Google Account Linked', 'Google sign-in credential successfully linked.');
    } catch (error) {
      notifyError(error);
      throw error;
    }
  }, [notify, notifyError]);

  const signInWithApple = useCallback(async () => {
    const appleProvider = new OAuthProvider('apple.com');
    appleProvider.addScope('email');
    appleProvider.addScope('name');
    try {
      await signInWithPopup(auth, appleProvider);
      notify('info', 'Signed In with Apple', 'Successfully authenticated with Apple.');
    } catch (error: any) {
      const code = error?.code || '';
      if (
        code === 'auth/popup-blocked' ||
        code === 'auth/cancelled-popup-request' ||
        code === 'auth/operation-not-supported-in-this-environment'
      ) {
        try {
          await signInWithRedirect(auth, appleProvider);
          return;
        } catch (redirectErr) {
          notifyError(redirectErr);
          throw redirectErr;
        }
      }
      notifyError(error);
      throw error;
    }
  }, [notify, notifyError]);

  const signOutUser = useCallback(async () => {
    try {
      await signOut(auth);
      setPhoneConfirmationResult(null);
      setUser(null);
      setUserProfile(null);
      setOwnedWorkspaces([]);
      setMemberWorkspace(null);
      setSelectedWorkspaceId('');
      setMembers([]);
      setAuditLogs([]);
      setRecords([]);
      setSubscriptionLedger(null);
      setRoleSimulationOverride(null);
      notify('info', 'Signed Out', 'You have been signed out.');
    } catch (error) {
      notifyError(error);
    }
  }, [notify, notifyError]);

  const selectWorkspace = useCallback(
    async (workspaceId: string) => {
      setSelectedWorkspaceId(workspaceId);
      setRoleSimulationOverride(null);
      if (user) {
        try {
          await setActiveWorkspaceOnProfile(user.uid, workspaceId);
        } catch (error) {
          notifyError(error);
        }
      }
    },
    [user, notifyError]
  );

  const provisionNewWorkspace = useCallback(
    async (
      input: CreateWorkspaceInput,
      seedSampleData: boolean = false
    ): Promise<Workspace> => {
      if (!user) {
        throw new Error('Must be signed in to provision a workspace.');
      }
      const created = await createWorkspaceWithOnboarding(user, input);

      if (seedSampleData) {
        const initialCtx: TenantSecurityContext = {
          workspaceId: created.workspaceId,
          ownerId: user.uid,
          actorUid: user.uid,
          actorName: user.displayName || user.email || 'Workspace Owner',
          actorEmail: user.email || '',
          actorRole: 'owner',
          subscriptionStatus: 'trial',
          isReadOnly: false,
        };
        await seedIndustryWorkspaceData(initialCtx, created.businessType);
      }

      setSelectedWorkspaceId(created.workspaceId);
      setRoleSimulationOverride(null);
      notify(
        'info',
        'Workspace Provisioned',
        `"${created.name}" is live with a 20-day free trial on the ${created.planId} plan.`
      );
      return created;
    },
    [user, notify]
  );

  const contextValue = useMemo<TenantContextValue>(
    () => ({
      authReady,
      user,
      userProfile,
      workspaces,
      workspacesLoading,
      activeWorkspace,
      businessConfig,
      members,
      auditLogs,
      records,
      recordsLoading,
      subscriptionLedger,
      securityContext,
      effectiveRole,
      isPlatformOwner: Boolean(
        isPlatformOwnerVerified && (!roleSimulationOverride || roleSimulationOverride === 'owner')
      ),
      roleSimulationOverride,
      setRoleSimulationOverride,
      serverBoundary,
      notification,
      phoneConfirmationResult,
      setPhoneConfirmationResult,
      dismissNotification,
      notify,
      notifyError,
      signInWithGoogle,
      signInWithEmail,
      signUpWithEmail,
      sendPasswordReset,
      resendVerificationEmail,
      sendPhoneOtp,
      confirmPhoneOtp,
      linkPhoneToAccount,
      linkGoogleToAccount,
      signInWithApple,
      signOutUser,
      selectWorkspace,
      provisionNewWorkspace,
    }),
    [
      authReady,
      user,
      userProfile,
      workspaces,
      workspacesLoading,
      activeWorkspace,
      businessConfig,
      members,
      auditLogs,
      records,
      recordsLoading,
      subscriptionLedger,
      securityContext,
      effectiveRole,
      isPlatformOwnerVerified,
      roleSimulationOverride,
      serverBoundary,
      notification,
      phoneConfirmationResult,
      dismissNotification,
      notify,
      notifyError,
      signInWithGoogle,
      signInWithEmail,
      signUpWithEmail,
      sendPasswordReset,
      resendVerificationEmail,
      sendPhoneOtp,
      confirmPhoneOtp,
      linkPhoneToAccount,
      linkGoogleToAccount,
      signInWithApple,
      signOutUser,
      selectWorkspace,
      provisionNewWorkspace,
    ]
  );

  return (
    <TenantContext.Provider value={contextValue}>
      {children}
    </TenantContext.Provider>
  );
};

export function useTenant(): TenantContextValue {
  const ctx = useContext(TenantContext);
  if (!ctx) {
    throw new Error('useTenant must be used within a TenantProvider');
  }
  return ctx;
}

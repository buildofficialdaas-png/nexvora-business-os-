import { auth } from './firebase';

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

/**
 * Mandatory structured Firestore error handler per Firebase security guidelines.
 */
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

export type NexvoraErrorCode =
  | 'AUTH_REQUIRED'
  | 'TENANT_ISOLATION_VIOLATION'
  | 'TENANT_SUSPENDED'
  | 'CROSS_TENANT_BREACH_ATTEMPT'
  | 'SECURITY_RATE_LIMIT_EXCEEDED'
  | 'RBAC_PERMISSION_DENIED'
  | 'OWNER_ONLY_BILLING_REQUIRED'
  | 'SUBSCRIPTION_READ_ONLY_LOCK'
  | 'SUBSCRIPTION_BUSINESS_LIMIT_EXCEEDED'
  | 'SUBSCRIPTION_USER_LIMIT_EXCEEDED'
  | 'SUBSCRIPTION_INVENTORY_LIMIT_EXCEEDED'
  | 'SUBSCRIPTION_FEATURE_LOCKED'
  | 'SUBSCRIPTION_AI_QUOTA_EXCEEDED'
  | 'VALIDATION_ERROR'
  | 'MATERIAL_SHORTAGE'
  | 'FIRESTORE_OPERATION_FAILED'
  | 'SERVICE_UNAVAILABLE'
  | 'FOUNDER_AUTHORITY_REQUIRED'
  | 'SELF_DEMOTION_BLOCKED'
  | 'OWNER_ASSIGNMENT_RESTRICTED'
  | 'OWNER_PROTECTION_VIOLATION'
  | 'NOT_FOUND'
  | 'CONCURRENT_EXECUTION_BLOCKED'
  | 'SELF_PROMOTION_BLOCKED'
  | 'SELF_REMOVAL_BLOCKED';

export class NexvoraAppError extends Error {
  public readonly code: NexvoraErrorCode;
  public readonly context?: Record<string, unknown>;

  constructor(code: NexvoraErrorCode, message: string, context?: Record<string, unknown>) {
    super(message);
    this.name = 'NexvoraAppError';
    this.code = code;
    this.context = context;
  }
}


export function getAuthErrorCode(error: unknown): string | null {
  if (typeof (error as { code?: unknown })?.code === 'string') {
    const code = String((error as { code: string }).code);
    if (code.startsWith('auth/')) return code;
  }
  const rawMessage =
    error instanceof Error
      ? error.message
      : typeof (error as { message?: unknown })?.message === 'string'
      ? String((error as { message: string }).message)
      : String(error ?? '');
  const match = rawMessage.match(/\(auth\/([a-z0-9\-]+)\)/);
  return match ? `auth/${match[1]}` : null;
}

export function formatAppError(error: unknown): {
  code: string;
  title: string;
  message: string;
  isQuotaError: boolean;
} {
  if (error instanceof NexvoraAppError) {
    const titles: Record<NexvoraErrorCode, string> = {
      AUTH_REQUIRED: 'Authentication Required',
      TENANT_ISOLATION_VIOLATION: 'Tenant Boundary Violation Blocked',
      TENANT_SUSPENDED: 'Business Workspace Suspended by Administration',
      CROSS_TENANT_BREACH_ATTEMPT: 'Cross-Tenant Access Breach Blocked',
      SECURITY_RATE_LIMIT_EXCEEDED: 'Security Rate Limit Exceeded',
      RBAC_PERMISSION_DENIED: 'Role Permission Denied',
      OWNER_ONLY_BILLING_REQUIRED: 'Owner-Only Billing Boundary',
      SUBSCRIPTION_READ_ONLY_LOCK: 'Workspace in Safe Read-Only Mode',
      SUBSCRIPTION_BUSINESS_LIMIT_EXCEEDED: 'Subscription Business Limit Reached',
      SUBSCRIPTION_USER_LIMIT_EXCEEDED: 'Subscription Team Seat Limit Reached',
      SUBSCRIPTION_INVENTORY_LIMIT_EXCEEDED: 'Subscription Inventory SKU Limit Reached',
      SUBSCRIPTION_FEATURE_LOCKED: 'Feature Requires Plan Upgrade',
      SUBSCRIPTION_AI_QUOTA_EXCEEDED: 'Monthly AI Query Limit Reached',
      VALIDATION_ERROR: 'Payload Validation Failed',
      MATERIAL_SHORTAGE: 'Raw Material Stock Shortage',
      FIRESTORE_OPERATION_FAILED: 'Database Operation Rejected',
      FOUNDER_AUTHORITY_REQUIRED: 'Founder Authority Required',
      SELF_DEMOTION_BLOCKED: 'Self Demotion Blocked',
      OWNER_ASSIGNMENT_RESTRICTED: 'Owner Assignment Restricted',
      OWNER_PROTECTION_VIOLATION: 'Owner Protection Violation',
      NOT_FOUND: 'Resource Not Found',
      CONCURRENT_EXECUTION_BLOCKED: 'Concurrent Execution Blocked',
      SELF_PROMOTION_BLOCKED: 'Self Promotion Blocked',
      SELF_REMOVAL_BLOCKED: 'Self Removal Blocked',
    };
    return {
      code: error.code,
      title: titles[error.code],
      message: error.message,
      isQuotaError: false,
    };
  }

  const rawMessage =
    error instanceof Error
      ? error.message
      : typeof (error as { message?: unknown })?.message === 'string'
      ? String((error as { message: string }).message)
      : String(error);

  if (rawMessage.includes('Quota exceeded')) {
    return {
      code: 'QUOTA_EXCEEDED',
      title: 'Daily Firestore Quota Reached',
      message:
        'Firestore free-tier usage quota has been reached for today. Quota resets the next day.',
      isQuotaError: true,
    };
  }

  try {
    const parsed = JSON.parse(rawMessage) as Partial<FirestoreErrorInfo>;
    if (parsed && typeof parsed.error === 'string' && parsed.operationType) {
      const innerMsg = parsed.error.toLowerCase();
      if (innerMsg.includes('permission') || innerMsg.includes('insufficient permissions')) {
        return {
          code: `FIRESTORE_${parsed.operationType.toUpperCase()}`,
          title: 'Workspace Permission Required',
          message: 'You do not have permission to perform this action in the selected workspace.',
          isQuotaError: false,
        };
      }
      if (
        innerMsg.includes('offline') ||
        innerMsg.includes('unavailable') ||
        innerMsg.includes('could not reach') ||
        innerMsg.includes('network')
      ) {
        return {
          code: 'NETWORK_ERROR',
          title: 'Connection Interrupted',
          message: 'Network error. Please check your internet connection and try again.',
          isQuotaError: false,
        };
      }
      return {
        code: `FIRESTORE_${parsed.operationType.toUpperCase()}`,
        title: 'Security Rule Enforcement',
        message: `${parsed.error} (Path: ${parsed.path ?? 'unknown'})`,
        isQuotaError: parsed.error.includes('Quota exceeded'),
      };
    }
  } catch {
    // Plain error message
  }

  // Friendly network / offline / timeout detection
  const lowerMsg = rawMessage.toLowerCase();
  if (
    lowerMsg.includes('failed to fetch') ||
    lowerMsg.includes('networkerror') ||
    lowerMsg.includes('load failed') ||
    lowerMsg.includes('network error') ||
    lowerMsg.includes('err_internet_disconnected') ||
    lowerMsg.includes('err_network') ||
    lowerMsg.includes('could not reach cloud firestore') ||
    lowerMsg.includes('client is offline') ||
    lowerMsg.includes('auth/network-request-failed') ||
    lowerMsg.includes('network-request-failed') ||
    lowerMsg.includes('econnrefused') ||
    lowerMsg.includes('etimedout') ||
    lowerMsg.includes('aborterror')
  ) {
    return {
      code: 'NETWORK_ERROR',
      title: 'Connection Interrupted',
      message: 'Network error. Please check your internet connection and try again.',
      isQuotaError: false,
    };
  }

  if (
    lowerMsg.includes('429') ||
    lowerMsg.includes('resource_exhausted') ||
    lowerMsg.includes('rate limit')
  ) {
    return {
      code: 'RATE_LIMITED',
      title: 'Too Many Requests',
      message: 'Our servers are handling high traffic right now. Please wait a few seconds and try again.',
      isQuotaError: false,
    };
  }

  // Detect Firebase Auth errors via error.code or message
  const authCode = getAuthErrorCode(error);

  if (authCode) {
    const authErrorMap: Record<string, { title: string; message: string }> = {
      'auth/credential-already-in-use': {
        title: 'Account Conflict — Credential Already Linked',
        message:
          'This credential (phone or email) is already associated with another user account. For your security, NEXVORA never silently merges accounts. Please sign in with the original account.',
      },
      'auth/account-exists-with-different-credential': {
        title: 'Existing Account Detected',
        message:
          'An account already exists with this email address under a different sign-in method. Please sign in using your existing provider to link your credentials.',
      },
      'auth/email-already-in-use': {
        title: 'Email Already Registered',
        message:
          'This email address is already in use by an existing account. Please sign in or use password reset.',
      },
      'auth/invalid-credential': {
        title: 'Invalid Credentials',
        message: 'Invalid email or password provided. Please verify your credentials or reset your password.',
      },
      'auth/wrong-password': {
        title: 'Incorrect Password',
        message: 'The password provided is incorrect. Please retry or click "Forgot password?".',
      },
      'auth/user-not-found': {
        title: 'Account Not Found',
        message: 'No account was found with this email address. Please register a new account.',
      },
      'auth/invalid-email': {
        title: 'Invalid Email Address',
        message: 'Please enter a valid email address (for example, name@company.com).',
      },
      'auth/weak-password': {
        title: 'Weak Password',
        message: 'Password is too weak. Please use at least 6 characters.',
      },
      'auth/too-many-requests': {
        title: 'Rate Limit — Access Restricted',
        message:
          'Too many failed attempts. Access has been temporarily restricted for abuse protection. Please wait a few minutes before retrying.',
      },
      'auth/invalid-verification-code': {
        title: 'Invalid Verification Code',
        message: 'The 6-digit SMS verification code entered is invalid. Please check the code and retry.',
      },
      'auth/code-expired': {
        title: 'SMS Code Expired',
        message: 'The SMS verification code has expired. Please request a new verification code.',
      },
      'auth/invalid-phone-number': {
        title: 'Invalid Phone Number',
        message: 'Please enter a valid phone number in international format with country code.',
      },
      'auth/missing-phone-number': {
        title: 'Phone Number Required',
        message: 'Please enter your mobile number before requesting an SMS verification code.',
      },
      'auth/captcha-check-failed': {
        title: 'Verification Check Failed',
        message: 'Security verification (reCAPTCHA) failed. Please refresh and try again.',
      },
      'auth/invalid-app-credential': {
        title: 'Domain Verification Required',
        message: 'Firebase app verification failed. Please ensure this domain is listed under Authorized domains in Firebase Authentication.',
      },
      'auth/quota-exceeded': {
        title: 'SMS Quota Temporarily Reached',
        message: 'Firebase SMS OTP quota has been reached. Please try again later or sign in using Google.',
      },
      'auth/operation-not-allowed': {
        title: 'Sign-In Provider Not Enabled',
        message:
          'This sign-in method is currently disabled in your Firebase project. Enable it in Firebase Console → Authentication → Sign-in method, or use Google Sign-In now.',
      },
      'auth/configuration-not-found': {
        title: 'Sign-In Provider Not Configured',
        message:
          'This sign-in provider has not been enabled yet in Firebase Authentication. Enable it in Firebase Console or continue with Google.',
      },
      'auth/unauthorized-domain': {
        title: 'Domain Not Authorized',
        message:
          'This app domain is not yet added to Firebase Authorized Domains. Add it in Firebase Console → Authentication → Settings → Authorized domains.',
      },
      'auth/popup-blocked': {
        title: 'Popup Blocked by Browser',
        message: 'Your browser blocked the sign-in popup window. Please allow popups for this site and try again.',
      },
      'auth/popup-closed-by-user': {
        title: 'Sign-In Cancelled',
        message: 'The authentication window was closed before completing sign-in.',
      },
      'auth/cancelled-popup-request': {
        title: 'Sign-In Request Superseded',
        message: 'A previous sign-in popup was cancelled because another sign-in attempt started.',
      },
      'auth/user-disabled': {
        title: 'Account Disabled',
        message: 'This user account has been disabled. Please contact your workspace administrator.',
      },
      'auth/requires-recent-login': {
        title: 'Recent Sign-In Required',
        message: 'For account security, please sign out and sign in again before performing this change.',
      },
      'auth/network-request-failed': {
        title: 'Connection Interrupted',
        message: 'Network error. Please check your internet connection and try again.',
      },
    };

    if (authErrorMap[authCode]) {
      return {
        code: authCode,
        title: authErrorMap[authCode].title,
        message: authErrorMap[authCode].message,
        isQuotaError: false,
      };
    }
  }

  return {
    code: 'APPLICATION_ERROR',
    title: 'Something Went Wrong',
    message:
      rawMessage && rawMessage !== 'undefined' && rawMessage !== 'null'
        ? rawMessage
        : 'Unable to complete this action right now. Please try again.',
    isQuotaError: false,
  };
}

// Compatibility aliases removed - fully rebranded.



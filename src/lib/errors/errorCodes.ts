/**
 * THE ERROR CODES A RESPONSE CAN CARRY, and the message each one shows (Phase B,
 * PR 3). The server says WHAT happened with a code; the screen says it in the
 * reader's language. A route's `message` stays English: it is for logs and for
 * whoever calls the API, and no screen shows it (lint: "Raw error text").
 *
 * The value is the full path of a message in messages/{en,bg}.json. `null` means
 * the code adds nothing a person can use, so the screen shows its own fallback.
 *
 * Adding a code: add the line here; TypeScript then accepts it in errorBody(),
 * and errorCodes.test.ts checks that its message exists in both languages.
 */
export const ERROR_MESSAGE_KEYS = {
  // Anyone
  UNAUTHORIZED: 'errors.signedOut',
  INVALID_INPUT: 'errors.invalidInput',
  /** The request body is not JSON (readJsonBody). */
  INVALID_JSON: 'errors.invalidInput',
  INTERNAL_ERROR: null,
  // Categories
  HOUSEHOLD_REQUIRED: 'errors.householdRequired',
  CATEGORY_NAME_TAKEN: 'errors.categoryNameTaken',
  CATEGORY_NOT_FOUND: 'errors.categoryNotFound',
  CATEGORY_PREDEFINED: 'errors.categoryPredefined',
  CATEGORY_OWNER_ONLY: 'errors.categoryOwnerOnly',
  CATEGORY_ADMIN_ONLY: 'errors.categoryAdminOnly',
  /** The delete dialog answers these two itself, with the count. */
  CATEGORY_SHARED_IN_USE: null,
  CATEGORY_HAS_TRANSACTIONS: null,
  REASSIGN_TARGET_INVALID: 'errors.reassignTargetInvalid',
  EXPENSE_CATEGORY_ONLY: 'errors.expenseCategoryOnly',
  // Transactions
  AMOUNT_NOT_POSITIVE: 'validation.amountPositive',
  AMOUNT_TOO_PRECISE: 'validation.amountMaxDecimals',
  CATEGORY_REQUIRED: 'validation.categoryRequired',
  DATE_REQUIRED: 'validation.dateRequired',
  DATE_IN_FUTURE: 'errors.dateInFuture',
  CATEGORY_TYPE_MISMATCH: 'errors.categoryTypeMismatch',
  ALLOWANCE_NOT_ALLOWED: 'errors.allowanceNotAllowed',
  TRANSACTION_NOT_FOUND: 'errors.transactionNotFound',
  // Goals, values
  GOAL_NOT_FOUND: 'errors.goalNotFound',
  /**
   * No ECB rate today from the contributor's currency into the goal's (T6). The
   * text needs both currencies, which the contribution form knows, so the form
   * renders it itself (goals.contributionRateUnavailable); no generic text.
   */
  CONTRIBUTION_RATE_UNAVAILABLE: null,
  /** No ECB rate today for something the change must convert (T4): nothing was changed. */
  CURRENCY_RATES_UNAVAILABLE: 'settings.currencyChangeRefused',
  DEADLINE_NOT_FUTURE: 'validation.deadlineFuture',
  VALUE_NAME_TAKEN: 'values.duplicateName',
  // Invitations
  INVITATION_INVALID: 'join.errorInvalid',
  INVITATION_NOT_PENDING: 'join.errorUsed',
  INVITATION_EXPIRED: 'join.errorExpired',
  INVITATION_EMAIL_MISMATCH: 'join.errorEmailMismatch',
  ALREADY_IN_HOUSEHOLD: 'join.errorAlreadyMember',
  // Insights, notifications, profile picture
  /** The refresh button answers this itself, with the time left. */
  RATE_LIMITED: null,
  PUSH_NOT_CONFIGURED: 'errors.pushNotConfigured',
  INVALID_REQUEST: 'errors.invalidInput',
  CONFIGURATION_ERROR: null,
  INVALID_URL: null,
} as const satisfies Record<string, string | null>;

export type ErrorCode = keyof typeof ERROR_MESSAGE_KEYS;

export const isErrorCode = (value: unknown): value is ErrorCode =>
  typeof value === 'string' && Object.prototype.hasOwnProperty.call(ERROR_MESSAGE_KEYS, value);

type Extra = Record<string, unknown>;

/** The error body most routes use: `{ error: { message, code } }`. */
export const errorBody = (code: ErrorCode, message: string, extra: Extra = {}) => ({
  error: { message, code, ...extra },
});

/** The older flat body (categories, transactions, sessions, insights): `{ error, code }`. */
export const flatErrorBody = (code: ErrorCode, message: string, extra: Extra = {}) => ({
  error: message,
  code,
  ...extra,
});

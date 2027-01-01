import type { AccountNotice } from '@/lib/accountNotices/noticeMessage';
import type {
  ComebackResponse,
  DisclosureResponse,
  ReengagementResponse,
} from '@/types/database.types';

/** The one thing the server decided for the home page's attention slot (spec section 4). */
export type AttentionItem =
  | { kind: 'notices'; notices: AccountNotice[] }
  | { kind: 'firstTransaction' }
  | { kind: 'welcomeBack'; reengagement: ReengagementResponse }
  | { kind: 'comeback'; comeback: ComebackResponse };

export interface AttentionResponse {
  /** The first of notices, the first transaction, welcome back, the comeback challenge; or null. */
  item: AttentionItem | null;
  /**
   * Only when `item` is null: the feature introductions. The slot shows one only if no budget is
   * over or near its limit (step 5, decided on the client from the budgets the home page already
   * loads for its tile, so the budgets are not read twice).
   */
  disclosure?: DisclosureResponse;
}

export const ATTENTION_KEY = '/api/attention';

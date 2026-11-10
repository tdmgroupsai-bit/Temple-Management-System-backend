import { CampaignStatus as S, CampaignType } from '@prisma/client';
import { AppException } from '../../common/errors/app.exception';
import { ErrorCode } from '../../common/errors/error-codes';

/** Every move in the §11.4 state machine. */
export type CampaignAction =
  | 'PUBLISH' // TEMPLE: DRAFT → SCHEDULED/LIVE
  | 'APPROVE' // PERSONAL: PENDING_APPROVAL → SCHEDULED/LIVE
  | 'REJECT' // PERSONAL: PENDING_APPROVAL → REJECTED
  | 'RESUBMIT' // PERSONAL: REJECTED → PENDING_APPROVAL (devotee edits)
  | 'CANCEL' // PERSONAL: PENDING_APPROVAL / REJECTED → CANCELLED (devotee)
  | 'PAUSE' // LIVE → PAUSED
  | 'RESUME' // PAUSED → LIVE
  | 'CLOSE' // SCHEDULED / LIVE / PAUSED → CLOSED
  | 'START' // job: SCHEDULED → LIVE when startDate ≤ today
  | 'EXPIRE'; // job: LIVE / PAUSED → CLOSED when endDate < today

/** SCHEDULED when the start date is after today (IST), else LIVE. */
export function goLiveStatus(startDate: string, today: string): S {
  return startDate > today ? S.SCHEDULED : S.LIVE;
}

interface Rule {
  types: CampaignType[];
  from: S[];
  to: (startDate: string, today: string) => S;
}

const BOTH = [CampaignType.TEMPLE, CampaignType.PERSONAL];
const RULES: Record<CampaignAction, Rule> = {
  PUBLISH: { types: [CampaignType.TEMPLE], from: [S.DRAFT], to: goLiveStatus },
  APPROVE: { types: [CampaignType.PERSONAL], from: [S.PENDING_APPROVAL], to: goLiveStatus },
  REJECT: { types: [CampaignType.PERSONAL], from: [S.PENDING_APPROVAL], to: () => S.REJECTED },
  RESUBMIT: { types: [CampaignType.PERSONAL], from: [S.REJECTED], to: () => S.PENDING_APPROVAL },
  CANCEL: { types: [CampaignType.PERSONAL], from: [S.PENDING_APPROVAL, S.REJECTED], to: () => S.CANCELLED },
  PAUSE: { types: BOTH, from: [S.LIVE], to: () => S.PAUSED },
  RESUME: { types: BOTH, from: [S.PAUSED], to: () => S.LIVE },
  CLOSE: { types: BOTH, from: [S.SCHEDULED, S.LIVE, S.PAUSED], to: () => S.CLOSED },
  START: { types: BOTH, from: [S.SCHEDULED], to: () => S.LIVE },
  EXPIRE: { types: BOTH, from: [S.LIVE, S.PAUSED], to: () => S.CLOSED },
};

/** The status after `action`, or 409 INVALID_STATUS_TRANSITION. */
export function nextCampaignStatus(
  type: CampaignType,
  from: S,
  action: CampaignAction,
  startDate: string,
  today: string,
): S {
  const rule = RULES[action];
  if (!rule.types.includes(type) || !rule.from.includes(from)) {
    throw AppException.conflict(
      ErrorCode.INVALID_STATUS_TRANSITION,
      `A ${type.toLowerCase()} campaign cannot ${action.toLowerCase()} while ${from}`,
    );
  }
  return rule.to(startDate, today);
}

/** Statuses the public may see (§10.15). */
export const PUBLIC_STATUSES: S[] = [S.LIVE, S.SCHEDULED, S.CLOSED];

/** After approval the devotee may change only these (§11.4). */
export const POST_APPROVAL_EDITABLE = new Set(['story', 'coverImageFileId', 'imageFileIds']);

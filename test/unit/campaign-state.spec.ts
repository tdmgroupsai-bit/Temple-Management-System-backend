import { CampaignStatus as S, CampaignType as T } from '@prisma/client';
import { AppException } from '../../src/common/errors/app.exception';
import { CampaignAction, goLiveStatus, nextCampaignStatus } from '../../src/modules/campaigns/campaign-state';

const TODAY = '2026-11-10';
const FUTURE = '2026-11-20';

const next = (type: T, from: S, action: CampaignAction, start = TODAY) =>
  nextCampaignStatus(type, from, action, start, TODAY);

function expectRejected(type: T, from: S, action: CampaignAction) {
  try {
    next(type, from, action);
    throw new Error(`expected ${type} ${from} --${action}--> to be rejected`);
  } catch (e) {
    expect(e).toBeInstanceOf(AppException);
    expect((e as AppException).getStatus()).toBe(409);
    expect((e as AppException).code).toBe('INVALID_STATUS_TRANSITION');
  }
}

describe('campaign state machine (§11.4)', () => {
  it('goes LIVE when the start date is today or past, SCHEDULED when in the future', () => {
    expect(goLiveStatus(TODAY, TODAY)).toBe(S.LIVE);
    expect(goLiveStatus('2026-11-01', TODAY)).toBe(S.LIVE);
    expect(goLiveStatus(FUTURE, TODAY)).toBe(S.SCHEDULED);
  });

  describe('allowed transitions', () => {
    it.each([
      [T.TEMPLE, S.DRAFT, 'PUBLISH', TODAY, S.LIVE],
      [T.TEMPLE, S.DRAFT, 'PUBLISH', FUTURE, S.SCHEDULED],
      [T.PERSONAL, S.PENDING_APPROVAL, 'APPROVE', TODAY, S.LIVE],
      [T.PERSONAL, S.PENDING_APPROVAL, 'APPROVE', FUTURE, S.SCHEDULED],
      [T.PERSONAL, S.PENDING_APPROVAL, 'REJECT', TODAY, S.REJECTED],
      [T.PERSONAL, S.REJECTED, 'RESUBMIT', TODAY, S.PENDING_APPROVAL],
      [T.PERSONAL, S.PENDING_APPROVAL, 'CANCEL', TODAY, S.CANCELLED],
      [T.PERSONAL, S.REJECTED, 'CANCEL', TODAY, S.CANCELLED],
      [T.TEMPLE, S.LIVE, 'PAUSE', TODAY, S.PAUSED],
      [T.PERSONAL, S.LIVE, 'PAUSE', TODAY, S.PAUSED],
      [T.TEMPLE, S.PAUSED, 'RESUME', TODAY, S.LIVE],
      [T.PERSONAL, S.PAUSED, 'RESUME', TODAY, S.LIVE],
      [T.TEMPLE, S.SCHEDULED, 'CLOSE', TODAY, S.CLOSED],
      [T.TEMPLE, S.LIVE, 'CLOSE', TODAY, S.CLOSED],
      [T.PERSONAL, S.PAUSED, 'CLOSE', TODAY, S.CLOSED],
      [T.TEMPLE, S.SCHEDULED, 'START', TODAY, S.LIVE],
      [T.PERSONAL, S.SCHEDULED, 'START', TODAY, S.LIVE],
      [T.TEMPLE, S.LIVE, 'EXPIRE', TODAY, S.CLOSED],
      [T.PERSONAL, S.PAUSED, 'EXPIRE', TODAY, S.CLOSED],
    ] as [T, S, CampaignAction, string, S][])('%s %s --%s--> (start %s) = %s', (type, from, action, start, to) => {
      expect(next(type, from, action, start)).toBe(to);
    });
  });

  describe('rejected transitions', () => {
    it.each([
      [T.PERSONAL, S.PENDING_APPROVAL, 'PUBLISH'],
      [T.TEMPLE, S.LIVE, 'PUBLISH'],
      [T.TEMPLE, S.DRAFT, 'APPROVE'],
      [T.PERSONAL, S.LIVE, 'APPROVE'],
      [T.PERSONAL, S.REJECTED, 'APPROVE'],
      [T.TEMPLE, S.DRAFT, 'REJECT'],
      [T.PERSONAL, S.LIVE, 'REJECT'],
      [T.PERSONAL, S.PENDING_APPROVAL, 'RESUBMIT'],
      [T.TEMPLE, S.DRAFT, 'CANCEL'],
      [T.PERSONAL, S.LIVE, 'CANCEL'],
      [T.TEMPLE, S.DRAFT, 'PAUSE'],
      [T.TEMPLE, S.SCHEDULED, 'PAUSE'],
      [T.TEMPLE, S.LIVE, 'RESUME'],
      [T.TEMPLE, S.DRAFT, 'CLOSE'],
      [T.PERSONAL, S.PENDING_APPROVAL, 'CLOSE'],
      [T.TEMPLE, S.CLOSED, 'CLOSE'],
      [T.TEMPLE, S.CLOSED, 'RESUME'],
      [T.PERSONAL, S.CANCELLED, 'RESUBMIT'],
      [T.TEMPLE, S.LIVE, 'START'],
      [T.TEMPLE, S.SCHEDULED, 'EXPIRE'],
    ] as [T, S, CampaignAction][])('%s %s --%s--> is 409', (type, from, action) => {
      expectRejected(type, from, action);
    });
  });
});

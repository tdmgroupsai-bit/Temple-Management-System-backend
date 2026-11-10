import { sanitizeUser } from '../../src/common/utils/sanitize-user';

describe('sanitizeUser', () => {
  it('removes passwordHash and tokenVersion and keeps everything else', () => {
    const safe = sanitizeUser({ id: 'u1', firstName: 'Rahul', passwordHash: 'hash', tokenVersion: 3 });
    expect(safe).toEqual({ id: 'u1', firstName: 'Rahul' });
    expect(Object.keys(safe)).not.toContain('passwordHash');
    expect(Object.keys(safe)).not.toContain('tokenVersion');
  });
});

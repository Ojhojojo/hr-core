import { describe, expect, it } from 'vitest';
import { addPersonSavedMessage, EmployeeCard } from './employee-directory.api';

const card = (inviteStatus?: EmployeeCard['inviteStatus'], inviteNote?: string): EmployeeCard =>
  ({ inviteStatus, inviteNote }) as EmployeeCard;

describe('addPersonSavedMessage', () => {
  it('says the invite was not sent when it was not asked for', () => {
    expect(addPersonSavedMessage(card('not_sent'), 'a@b.co')).toBe(
      'Person saved. Invite not sent.',
    );
    expect(addPersonSavedMessage(card(), 'a@b.co')).toBe('Person saved. Invite not sent.');
  });

  it('names the address when the invite went out', () => {
    expect(addPersonSavedMessage(card('sent'), 'a@b.co')).toBe(
      'Person saved. Invite sent to a@b.co.',
    );
  });

  it('says queued, not sent, when the daily limit holds it back', () => {
    expect(addPersonSavedMessage(card('queued'), 'a@b.co')).toContain('queued');
    expect(addPersonSavedMessage(card('queued'), 'a@b.co')).not.toContain('sent to');
  });

  it('gives the reason when the invite failed', () => {
    expect(addPersonSavedMessage(card('failed', 'No Auth user.'), 'a@b.co')).toBe(
      'Person saved. Invite not sent: No Auth user.',
    );
  });
});

describe('addPersonSavedMessage without an email', () => {
  it('says there is no login yet', () => {
    expect(addPersonSavedMessage(card(), '')).toContain('No email yet');
  });
});

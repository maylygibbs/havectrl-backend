import { BadRequestException } from '@nestjs/common';
import { describe, expect, it } from 'vitest';
import {
  assertTrainingTransition,
  assessmentOutcome,
  normalizeAttendance,
  normalizeCertificate,
  normalizeCourse,
  normalizeEnrollment,
  normalizeListings,
  normalizeParticipant,
  normalizeProgram,
  normalizeSession,
} from './training.util';

describe('normalizeListings', () => {
  it('keeps Crew and Training together and rejects an empty choice', () => {
    expect(normalizeListings(['training', 'crew', 'training'])).toEqual(['crew', 'training']);
    expect(() => normalizeListings([])).toThrow(BadRequestException);
    expect(() => normalizeListings(['sms'])).toThrow(BadRequestException);
  });
});

describe('training transitions', () => {
  it('allows the center states and blocks a skip', () => {
    expect(assertTrainingTransition('program', 'draft', 'active')).toBe('active');
    expect(assertTrainingTransition('session', 'draft', 'scheduled')).toBe('scheduled');
    expect(assertTrainingTransition('session', 'scheduled', 'confirmed')).toBe('confirmed');
    expect(assertTrainingTransition('session', 'signed', 'credited')).toBe('credited');
    expect(assertTrainingTransition('assessment', 'scored', 'published')).toBe('published');
    expect(assertTrainingTransition('certificate', 'draft', 'issued')).toBe('issued');
    expect(() => assertTrainingTransition('session', 'draft', 'credited')).toThrow(BadRequestException);
    expect(() => assertTrainingTransition('session', 'draft', 'published')).toThrow(BadRequestException);
  });
});

describe('training records', () => {
  it('requires a program code and an audience from the catalog', () => {
    const row = normalizeProgram({ code: ' PPL ', edition: '1', title: 'Private', audience: 'internal' });
    expect(row).toMatchObject({ code: 'PPL', audience: 'internal' });
    expect(() => normalizeProgram({ title: 'Private' })).toThrow(BadRequestException);
  });

  it('rejects a course that ends before it starts', () => {
    expect(() =>
      normalizeCourse({
        programId: 'p1',
        code: 'C1',
        title: 'May',
        startsOn: '2026-05-10',
        endsOn: '2026-05-01',
        capacity: 8,
      }),
    ).toThrow(BadRequestException);
  });

  it('requires a worker for an internal participant and a name for an external one', () => {
    expect(() => normalizeParticipant({ code: 'A1', type: 'internal' })).toThrow(/workerId/);
    expect(normalizeParticipant({ code: 'A1', type: 'external', fullName: 'Ana Ejemplo' }).fullName).toBe(
      'Ana Ejemplo',
    );
  });

  it('keeps an enrollment on a person and a course', () => {
    expect(normalizeEnrollment({ participantId: 'p', courseId: 'c' })).toMatchObject({
      participantId: 'p',
      courseId: 'c',
    });
  });

  it('rejects a session that does not move forward in time', () => {
    expect(() =>
      normalizeSession({
        courseId: 'c',
        title: 'Brief',
        activity: 'theory',
        startsAt: '2026-05-01T10:00:00.000Z',
        endsAt: '2026-05-01T10:00:00.000Z',
      }),
    ).toThrow(BadRequestException);
  });

  it('keeps simulator log fields off a theory session', () => {
    expect(() =>
      normalizeSession({
        courseId: 'c',
        title: 'Brief',
        activity: 'theory',
        simDevice: 'FNPT II',
      }),
    ).toThrow(/Simulator log/);
    expect(
      normalizeSession({
        courseId: 'c',
        title: 'Sim 1',
        activity: 'simulator',
        simDevice: 'FNPT II',
        simMinutes: 60,
      }),
    ).toMatchObject({ simDevice: 'FNPT II', simMinutes: 60 });
  });

  it('calculates pass or fail from the template minimum and rejects an override-shaped score', () => {
    expect(assessmentOutcome(80, 70)).toBe('pass');
    expect(assessmentOutcome(69.9, 70)).toBe('fail');
    expect(assessmentOutcome(0, null)).toBe('pass');
    expect(() => assessmentOutcome(101, 70)).toThrow(BadRequestException);
  });

  it('records attendance against a session and an enrollment', () => {
    expect(normalizeAttendance({ sessionId: 's', enrollmentId: 'e', state: 'present' })).toMatchObject({
      state: 'present',
    });
    expect(() => normalizeAttendance({ sessionId: 's', enrollmentId: 'e', state: 'maybe' })).toThrow(
      BadRequestException,
    );
  });

  it('requires a statement for an internal certificate', () => {
    expect(normalizeCertificate({ participantId: 'p', statement: 'Completed PPL ground' }).statement).toBe(
      'Completed PPL ground',
    );
    expect(() => normalizeCertificate({ participantId: 'p' })).toThrow(BadRequestException);
  });
});

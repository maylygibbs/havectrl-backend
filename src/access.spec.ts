import { describe, expect, it } from 'vitest';
import {
  canPublishRoster,
  canReadSmsFile,
  crewRosterActions,
  canReviewCrewDocument,
  canSeeCrewFile,
  canWriteAircraft,
  canWriteTraining,
  flightsAccess,
  modulesFor,
  sessionCapabilities,
} from './access';

describe('access matrix (iteración 1A / ACC-02 module scope)', () => {
  it('admin sees all modules including settings and Training', () => {
    expect(modulesFor('admin')).toContain('settings');
    expect(modulesFor('admin')).toContain('crew');
    expect(modulesFor('admin')).toContain('training');
    expect(canWriteTraining('admin')).toBe(true);
    expect(canWriteAircraft('admin')).toBe(true);
    expect(flightsAccess('admin')).toBe('full');
  });

  it('piloto does not see settings, maintenance or Training', () => {
    const mods = modulesFor('piloto');
    expect(mods).not.toContain('settings');
    expect(mods).not.toContain('maintenance');
    expect(mods).not.toContain('training');
    expect(mods).toContain('sms');
    expect(canWriteTraining('piloto')).toBe(false);
    expect(canWriteAircraft('piloto')).toBe(false);
    expect(flightsAccess('piloto')).toBe('full');
    expect(canPublishRoster('piloto')).toBe(false);
  });

  it('SMS file read is limited to admin and jefe_sms', () => {
    expect(canReadSmsFile('admin')).toBe(true);
    expect(canReadSmsFile('jefe_sms')).toBe(true);
    expect(canReadSmsFile('piloto')).toBe(false);
    expect(canReadSmsFile('tecnico')).toBe(false);
    expect(canReadSmsFile('jefe_operaciones')).toBe(false);
  });

  it('unites modules of several roles and keeps SMS reserved', () => {
    const mods = modulesFor(['piloto', 'tecnico']);
    expect(mods).toContain('operations');
    expect(mods).toContain('maintenance');
    expect(mods).not.toContain('settings');
    expect(canReadSmsFile(['piloto', 'tecnico'])).toBe(false);
    expect(canReadSmsFile(['piloto', 'jefe_sms'])).toBe(true);
  });

  it('gives jefe de operaciones flight-ops modules and keeps the SMS file closed', () => {
    const mods = modulesFor('jefe_operaciones');
    expect(mods).toContain('flights');
    expect(mods).toContain('operations');
    expect(mods).not.toContain('settings');
    expect(mods).not.toContain('maintenance');
    expect(canReadSmsFile('jefe_operaciones')).toBe(false);
    expect(canWriteAircraft('jefe_operaciones')).toBe(false);
    expect(flightsAccess('jefe_operaciones')).toBe('full');
    expect(canPublishRoster('jefe_operaciones')).toBe(true);
  });

  it('lets academic roles open Training and only three of them write', () => {
    expect(modulesFor('jefe_instruccion')).toContain('training');
    expect(modulesFor('alumno_interno')).toEqual(expect.arrayContaining(['home', 'crew', 'library', 'training']));
    expect(modulesFor('alumno_externo')).toEqual(expect.arrayContaining(['home', 'library', 'training']));
    expect(modulesFor('alumno_externo')).not.toContain('settings');
    expect(canWriteTraining('jefe_instruccion')).toBe(true);
    expect(canWriteTraining('coordinador_formacion')).toBe(true);
    expect(canWriteTraining('instructor')).toBe(false);
    expect(canWriteTraining('alumno_interno')).toBe(false);
  });

  it('keeps aircraft writes on the technical profiles and flights LOG-only on mx', () => {
    expect(canWriteAircraft('jefe_mantenimiento')).toBe(true);
    expect(canWriteAircraft('tecnico')).toBe(true);
    expect(canWriteAircraft('jefe_pilotos')).toBe(false);
    expect(flightsAccess('jefe_mantenimiento')).toBe('log');
    expect(flightsAccess('tecnico')).toBe('log');
    expect(flightsAccess('jefe_sms')).toBe('none');
  });

  it('keeps Solicitar cambio off the publisher and on the worker own duty', () => {
    expect(crewRosterActions('admin', 'admin@demoa.local', 'ana@demoa.local', 'operations')).toEqual({
      canPublish: true,
      canRequestChange: false,
    });
    expect(crewRosterActions('jefe_cabina', 'marta@demoa.local', 'nora@demoa.local', 'cabin')).toEqual({
      canPublish: true,
      canRequestChange: false,
    });
    expect(crewRosterActions('jefe_cabina', 'marta@demoa.local', 'ana@demoa.local', 'operations')).toEqual({
      canPublish: false,
      canRequestChange: false,
    });
    expect(crewRosterActions('piloto', 'ana@demoa.local', 'ana@demoa.local', 'operations')).toEqual({
      canPublish: false,
      canRequestChange: true,
    });
    expect(crewRosterActions('piloto', 'ana@demoa.local', 'luis@demoa.local', 'operations')).toEqual({
      canPublish: false,
      canRequestChange: false,
    });
  });

  it('lets each chief publish a roster and not a line dispatcher or technician', () => {
    expect(canPublishRoster('jefe_pilotos')).toBe(true);
    expect(canPublishRoster('jefe_cabina')).toBe(true);
    expect(canPublishRoster('jefe_despacho')).toBe(true);
    expect(canPublishRoster('jefe_mantenimiento')).toBe(true);
    expect(canPublishRoster('despachador')).toBe(false);
    expect(canPublishRoster('tecnico')).toBe(false);
  });

  it('opens a coworker file to the team chief and not to a line technician', () => {
    expect(canSeeCrewFile('tecnico', 'tec@demoa.local', 'other@demoa.local', 'maintenance')).toBe(false);
    expect(canSeeCrewFile('jefe_mantenimiento', 'mx@demoa.local', 'tec@demoa.local', 'maintenance')).toBe(true);
    expect(canSeeCrewFile('piloto', 'p@demoa.local', 'p@demoa.local', 'operations')).toBe(true);
    expect(canReviewCrewDocument('piloto', 'p@demoa.local', 'p@demoa.local', 'operations')).toBe(false);
    expect(canReviewCrewDocument('jefe_cabina', 'c@demoa.local', 'a@demoa.local', 'cabin')).toBe(true);
    expect(canReviewCrewDocument('jefe_cabina', 'c@demoa.local', 'a@demoa.local', 'maintenance')).toBe(false);
  });

  it('exposes session capabilities for the front without opening the SMS file to operations', () => {
    expect(sessionCapabilities('jefe_operaciones')).toEqual({
      aircraftWrite: false,
      flights: 'full',
      rosterPublish: true,
      smsFile: false,
      trainingWrite: false,
      settingsAdmin: false,
    });
    expect(sessionCapabilities('tecnico')).toMatchObject({ aircraftWrite: true, flights: 'log', rosterPublish: false });
    expect(sessionCapabilities('admin').settingsAdmin).toBe(true);
  });
});

import type { AircraftDefinition } from '../shared/aircraft.ts';
import { trimFor } from '../shared/fixed-wing.ts';

/** The speed in metres a second at which the wheels fold: above that aircraft's approach, below its cruise. */
export const gearSpeed = (definition: AircraftDefinition) =>
  definition.model === 'fixed-wing' ? 1.45 * trimFor(definition.aerodynamics).stallSpeed : Infinity;

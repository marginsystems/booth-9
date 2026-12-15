import type { VehicleModelId } from './types.ts';

/**
 * Exact highway X stopping coordinate per vehicle so that EVERY car's
 * US left-hand driver-side window aligns dead center in front of Booth 9.
 * Matches VEHICLE_SPECS[id].stopX in src/render/vehicle-controller.ts.
 */
export const VEHICLE_STOP_X: Record<VehicleModelId, number> = {
  sedan: 0.44,
  wagon: 0.44,
  hatch: 0.36,
  pickup: 0.46,
  van: 1.34,
  police: 0.44,
  taxi: 0.56,
  ambulance: 1.38,
  coupe: 0.26,
  suv: 0.42,
};

import type { VehicleModelId } from './types.ts';

/**
 * Exact highway X stopping coordinate per vehicle so that EVERY car's
 * US left-hand driver-side window aligns dead center in front of Booth 9.
 * Matches VEHICLE_SPECS[id].stopX in src/render/vehicle-controller.ts.
 */
export const VEHICLE_STOP_X: Record<VehicleModelId, number> = {
  sedan: 0.12,
  wagon: 0.12,
  hatch: 0.19,
  pickup: 0.09,
  van: 1.16,
  police: 0.11,
  taxi: 0.38,
  ambulance: 1.22,
  coupe: -0.07,
  suv: 0.20,
};

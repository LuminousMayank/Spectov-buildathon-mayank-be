import { z } from 'zod';
import { id } from './contracts.ts';

export const dimensions = 6;
export const maxUpdateNorm = 0.35;
export const vector = z.array(z.number().finite().min(-2).max(2)).length(dimensions);
export const modelUpdate = z.strictObject({ roundId: id, modelVersion: z.number().int().positive(), update: vector });

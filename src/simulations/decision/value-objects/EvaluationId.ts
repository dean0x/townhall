import { createContentIdFactory } from '../../../shared/contentId';
import type { Brand } from '../../../shared/types';

export type EvaluationId = Brand<string, 'EvaluationId'>;

export const EvaluationIdGenerator = createContentIdFactory('EvaluationId');

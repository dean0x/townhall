import { createContentIdFactory } from '../../../shared/contentId';
import type { Brand } from '../../../shared/types';

export type ObjectionId = Brand<string, 'ObjectionId'>;

export const ObjectionIdGenerator = createContentIdFactory('ObjectionId');

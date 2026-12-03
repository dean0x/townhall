import { createContentIdFactory } from '../../../shared/contentId';
import type { Brand } from '../../../shared/types';

export type ProposalId = Brand<string, 'ProposalId'>;

export const ProposalIdGenerator = createContentIdFactory('ProposalId');

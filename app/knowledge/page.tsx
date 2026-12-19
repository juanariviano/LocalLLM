import { Suspense } from 'react';
import { KnowledgeWorkspace } from './knowledge-workspace';

export default function KnowledgePage() {
  return <Suspense><KnowledgeWorkspace /></Suspense>;
}

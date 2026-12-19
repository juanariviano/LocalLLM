import { Suspense } from 'react';
import { MemoryWorkspace } from './memory-workspace';

export default function MemoryPage() {
  return <Suspense><MemoryWorkspace /></Suspense>;
}
